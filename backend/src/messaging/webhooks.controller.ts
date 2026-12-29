import { Controller, Get, Post, Body, Query, Param, Req, Res, HttpStatus } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ConfigService } from '@nestjs/config';
import { MessagingGateway } from '../socket/messaging.gateway';
import { supabaseService } from '../supabase/supabase.service';
import { CommentsService } from '../comments/comments.service';
import { FacebookService } from './facebook.service';
import { SettingsService } from '../settings/settings.service';
import { AutoReplyService } from '../auto-reply/auto-reply.service';
import { aiContextService } from './ai-context.service';
import { JwtService } from '@nestjs/jwt';
import { AiService } from './ai.service';
import { ConversationTriageService } from './conversation-triage.service';
import { PagesController } from './pages/pages.controller';
import axios from 'axios';

@Controller(['webhooks', 'api/webhooks'])
export class WebhooksController {

    /**
     * IN-MEMORY REPLY CACHE — the single source of truth for duplicate prevention.
     * Key:   `profileId:customerId:normalizedMessageText`
     * Value: timestamp (ms) when a reply was last sent for this key.
     * TTL:   5 minutes (300,000 ms)
     *
     * Why static? So it lives for the entire server lifetime and is shared
     * across all concurrent requests (no Supabase replication lag).
     * The lock is SET before we send the reply, so concurrent duplicate calls
     * that arrive within milliseconds are blocked immediately.
     */
    private static readonly replyCache = new Map<string, number>();
    private static readonly REPLY_CACHE_TTL_MS = 10 * 1000; // 10 seconds for duplicate prevention

    /** Build the dedup cache key for a marketplace reply */
    private static buildReplyCacheKey(profileId: string, customerId: string, messageText: string): string {
        return `${profileId}:${customerId}:${messageText.trim().toLowerCase()}`;
    }

    /** Purge expired entries (called opportunistically) */
    private static purgeExpiredCacheEntries(): void {
        const now = Date.now();
        for (const [key, ts] of WebhooksController.replyCache.entries()) {
            if (now - ts > WebhooksController.REPLY_CACHE_TTL_MS) {
                WebhooksController.replyCache.delete(key);
            }
        }
    }

    constructor(
        private configService: ConfigService,
        private messagingGateway: MessagingGateway,
        private commentsService: CommentsService,
        private facebookService: FacebookService,
        private settingsService: SettingsService,
        private autoReplyService: AutoReplyService,
        private jwtService: JwtService,
        private aiService: AiService,
        private conversationTriageService: ConversationTriageService,
    ) { }

    // Meta (Facebook & Instagram) Webhook verification
    @Get('meta')
    verifyMetaWebhook(
        @Query('hub.mode') mode: string,
        @Query('hub.verify_token') token: string,
        @Query('hub.challenge') challenge: string,
        @Res() res: Response
    ) {
        const verifyToken = this.configService.get<string>('META_VERIFY_TOKEN');
        console.log(`[Webhook Verification] Expected: '${verifyToken}' | Received: '${token}' | Mode: '${mode}'`);
        if (mode === 'subscribe' && token === verifyToken) {
            console.log('META_WEBHOOK_VERIFIED');
            return res.status(HttpStatus.OK).send(challenge);
        }
        console.warn('[Webhook Verification Failed] Token mismatch or invalid mode');
        return res.status(HttpStatus.FORBIDDEN).send('Forbidden');
    }

    // Meta Webhook receiver
    @Post('meta')
    async handleMetaWebhook(@Body() body: any) {
        console.log(`[${new Date().toISOString()}] Meta Webhook received: object=${body?.object}`);

        if (body?.object === 'page') {
            body.entry.forEach((entry: any) => {
                if (entry.messaging) {
                    entry.messaging.forEach((messagingEvent: any) => {
                        const pageId = entry.id; // The ID of the Page receiving the webhook
                        const isFromPage = messagingEvent.sender.id === pageId;
                        const isEcho = messagingEvent.message?.is_echo;
                        const customerId = isFromPage ? messagingEvent.recipient.id : messagingEvent.sender.id;

                        // Extract referral data (entry point: which post/ad the user clicked)
                        // Only meaningful for the customer's first message — not for echoes from the page
                        const referral = (!isFromPage)
                            ? (messagingEvent.referral || messagingEvent.message?.referral)
                            : null;
                        const referralSource = referral?.source as string | undefined;   // 'POST', 'ADS', 'PAGE', etc.
                        const referralPostId = referral?.post_id as string | undefined;  // Facebook Post ID
                        const referralAdId = referral?.ad_id as string | undefined;      // Facebook Ad ID
                        // Use post_id if present, otherwise ad_id as the identifier
                        const referralEntryId = referralPostId || referralAdId;
                        
                        console.log(`[FACEBOOK WEBHOOK] Page ID: ${pageId} | Customer: ${customerId} | Echo: ${!!isEcho} | ReferralSource: ${referralSource || 'direct'} | PostID: ${referralEntryId || 'none'}`);

                        // Process messaging events
                        if (messagingEvent.message) {
                            // Determine who is the customer and who is the agent
                            const senderRole = isFromPage ? 'agent' : 'customer';
                            const messageId = messagingEvent.message.mid;

                            // Handling for messages with attachments (e.g. images, stickers)
                            let text = messagingEvent.message.text;
                            let imageUrl: string | undefined = undefined;
                            let fileType = 'text';

                            if (messagingEvent.message.attachments && messagingEvent.message.attachments.length > 0) {
                                const attachment = messagingEvent.message.attachments[0];
                                fileType = attachment.type;
                                if (attachment.payload && attachment.payload.url) {
                                    imageUrl = attachment.payload.url;
                                }

                                // Set descriptive text for the conversation list snippet
                                if (!text) {
                                    if (fileType === 'image') text = '📷 Sent an image';
                                    else if (fileType === 'sticker') text = '✨ Sent a sticker';
                                    else text = `📎 Sent an attachment: ${fileType}`;
                                }
                            }

                            // Fallback if still empty
                            if (!text) text = '[Content not supported]';

                            console.log(`[FACEBOOK] ${isFromPage ? (isEcho ? 'Echo (Agent Reply)' : 'Agent Message') : 'Customer Message'} | User: ${customerId} | Text: ${text}`);

                            // Save to Supabase (async, don't block)
                            (async () => {
                                try {
                                    // Fetch user profile from Facebook (always fetch the customer's profile)
                                    const userProfile = await this.facebookService.getUserProfile(customerId, pageId);
                                    const customerName = userProfile
                                        ? (userProfile.name || `${userProfile.first_name || ''} ${userProfile.last_name || ''}`.trim())
                                        : customerId;

                                    // Get or create conversation
                                    const conversation = await supabaseService.getOrCreateConversation({
                                        customerId: customerId,
                                        customerName: customerName,
                                        platform: 'facebook',
                                        pageId: pageId,
                                        customerProfilePic: userProfile?.profile_pic,
                                        referralSource: referralSource,
                                        referralPostId: referralEntryId,
                                    });

                                    // Save message to database
                                    const savedMessage = await supabaseService.saveMessage({
                                        conversationId: conversation.id,
                                        text: text,
                                        sender: senderRole,
                                        platform: 'facebook',
                                        messageId: messageId,
                                        pageId: pageId,
                                        imageUrl: imageUrl,
                                        fileType: fileType
                                    });

                                    // If message was already recorded (e.g. echo of AI reply), skip duplicate processing & broadcast
                                    if (savedMessage?.isDuplicate) {
                                        console.log(`[FACEBOOK WEBHOOK] Skipping duplicate webhook processing for messageId: ${messageId}`);
                                        return;
                                    }

                                    // 1. Broadcast the incoming message (customer message or echo) to frontend IMMEDIATELY so it appears first in live chat
                                    this.messagingGateway.broadcastIncomingMessage('facebook', {
                                        ...savedMessage,
                                        isOwnMessage: isEcho, // If it's an echo, it's our own message (agent)
                                        senderId: isEcho ? pageId : customerId,
                                        recipientId: isEcho ? customerId : pageId,
                                        conversationId: conversation.id,
                                        customerName: customerName,
                                        customerProfilePic: userProfile?.profile_pic,
                                        referralSource: referralSource,
                                        referralPostId: referralEntryId,
                                    });

                                    // If this is a regular message from a customer, handle AutoReply and AI
                                    if (!isFromPage) {
                                        // --- AUTO-REPLY LOGIC ---
                                        try {
                                            const matchingRule = await this.autoReplyService.findMatchingRule(pageId, text);
                                            if (matchingRule) {
                                                console.log(`[AutoReply] Match found for "${text}": "${matchingRule.reply_text}"`);
                                                
                                                // 1. Send to Facebook
                                                const fbRes = await this.facebookService.sendMessage(customerId, matchingRule.reply_text, pageId);
                                                const sentMsgId = fbRes?.message_id;

                                                // 2. Save Agent Reply to DB
                                                const savedArMsg = await supabaseService.saveMessage({
                                                    conversationId: conversation.id,
                                                    text: matchingRule.reply_text,
                                                    sender: 'agent',
                                                    platform: 'facebook',
                                                    pageId: pageId,
                                                    messageId: sentMsgId
                                                });

                                                // Broadcast AutoReply to frontend immediately
                                                this.messagingGateway.broadcastIncomingMessage('facebook', {
                                                    id: savedArMsg?.id || sentMsgId || Date.now().toString(),
                                                    text: matchingRule.reply_text,
                                                    senderId: pageId,
                                                    recipientId: customerId,
                                                    pageId: pageId,
                                                    conversationId: conversation.id,
                                                    timestamp: Date.now(),
                                                    isOwnMessage: true,
                                                    customerName: customerName,
                                                    customerProfilePic: userProfile?.profile_pic
                                                });

                                                console.log('[AutoReply] Reply sent via Facebook.');
                                            }
                                        } catch (arError) {
                                            console.error('[AutoReply] Error finding/sending reply:', arError);
                                        }

                                        // --- AI AGENT LOGIC ---
                                        try {
                                            const isGlobalEnabled = await this.settingsService.getSetting('is_ai_global_enabled');
                                            if (isGlobalEnabled === 'true') {
                                                const page = await supabaseService.getPageByFacebookId(pageId);
                                                if (page && page.is_ai_enabled) {
                                                    // --- PER-CUSTOMER RATE-LIMIT & CUT-OFF CHECK ---
                                                    let shouldGenerateAiReply = true;
                                                    const cutoffCheck = await supabaseService.checkAndUpdateAiCutoff(conversation.id, pageId);
                                                    if (cutoffCheck.isCutoff) {
                                                        console.log(`[AI RateLimit] AI is currently cut off for customer ${customerId} (conversation ${conversation.id}) until ${cutoffCheck.cutoffUntil}. Skipping AI reply, but updating triage.`);
                                                        shouldGenerateAiReply = false;
                                                    } else if (page.cutoff_messages) {
                                                        const cutoffList = page.cutoff_messages.split(',').map(m => m.trim().toLowerCase());
                                                        if (cutoffList.includes(text.trim().toLowerCase())) {
                                                            console.log(`[AI] Cut-off message detected: "${text}". Skipping AI reply, but updating triage.`);
                                                            shouldGenerateAiReply = false;
                                                        }
                                                    }

                                                    if (shouldGenerateAiReply) {
                                                        console.log('[AI] processing...');
                                                        const allRecent = await supabaseService.getLastMessages(conversation.id, 30);
                                                    const history = savedMessage ? allRecent.filter(m => m.id !== savedMessage.id) : allRecent;
                                                    
                                                    // Build Multi-Layer System Prompt (Page + Post/Ad + Ecommerce Catalog + Order context + Memory)
                                                    const systemPrompt = await aiContextService.buildSystemPrompt({
                                                        pagePrompt: page.custom_prompt,
                                                        customerId: customerId,
                                                        conversationId: conversation.id,
                                                        referralPostId: referralEntryId || conversation.referral_post_id,
                                                        customerMessage: text,
                                                        isEcommerceAiEnabled: Boolean(page.is_ecommerce_ai_enabled)
                                                    });

                                                    const replyText = await this.aiService.generateReply({
                                                        systemPrompt,
                                                        history,
                                                        userMessage: text
                                                    });

                                                    if (replyText) {
                                                        const fbRes = await this.facebookService.sendMessage(customerId, replyText, pageId);
                                                        const sentMsgId = fbRes?.message_id;

                                                        const savedAiMsg = await supabaseService.saveMessage({
                                                            conversationId: conversation.id,
                                                            text: replyText,
                                                            sender: 'agent',
                                                            platform: 'facebook',
                                                            pageId: pageId,
                                                            messageId: sentMsgId
                                                        });

                                                        // Increment AI reply count & check if limit reached
                                                        const limitResult = await supabaseService.incrementAiReplyCount(conversation.id, pageId);

                                                        // Broadcast AI reply to frontend immediately
                                                        this.messagingGateway.broadcastIncomingMessage('facebook', {
                                                            id: savedAiMsg?.id || sentMsgId || Date.now().toString(),
                                                            text: replyText,
                                                            senderId: pageId,
                                                            recipientId: customerId,
                                                            pageId: pageId,
                                                            conversationId: conversation.id,
                                                            timestamp: Date.now(),
                                                            isOwnMessage: true,
                                                            customerName: customerName,
                                                            customerProfilePic: userProfile?.profile_pic,
                                                            aiCutoffUntil: limitResult.cutoffUntil,
                                                            aiReplyCount: limitResult.newCount
                                                        });
                                                    }
                                                }
                                            }
                                        }
                                        } catch (aiError) {
                                            console.error('[AI] Error:', aiError.message);
                                        }
                                    }

                                    // Run conversation intelligence / triage asynchronously
                                    this.conversationTriageService.analyzeConversation(conversation.id)
                                        .then(triage => {
                                            this.messagingGateway.server.emit('conversationTriageUpdated', {
                                                conversationId: conversation.id,
                                                triage
                                            });
                                        })
                                        .catch(err => {
                                            console.warn(`[Triage] Async analysis error for conv ${conversation.id}:`, err.message);
                                        });
                                } catch (error) {
                                    console.error('❌ Error saving message to Supabase:', error);
                                }
                            })();
                        } else {
                            console.log('Skipping event: No message content');
                        }
                    });
                }

                // Process feed events (comments)
                if (entry.changes) {
                    console.log(`   🔄 Found ${entry.changes.length} change/feed event(s)`);
                    entry.changes.forEach((change: any) => {
                        console.log('Processing feed change event:', JSON.stringify(change, null, 2));
                        console.log(`      - Field: ${change.field}`);
                        console.log(`      - Item: ${change.value?.item}`);
                        console.log(`      - Verb: ${change.value?.verb}`);

                        if (change.field === 'feed' && change.value) {
                            const value = change.value;

                            // Handle comment_add event
                            if (value.item === 'comment' && value.verb === 'add') {
                                const commentId = value.comment_id;
                                const postId = value.post_id;
                                const parentId = value.parent_id;
                                const senderId = value.from?.id;
                                const senderName = value.from?.name;
                                const commentText = value.message;
                                const pageId = entry.id;

                                console.log(`[FACEBOOK] Comment event from ${senderName} (${senderId}) on post ${postId}: ${commentText}`);

                                // Check if comment was posted by the Facebook Page itself
                                if (senderId === pageId) {
                                    console.log(`[FACEBOOK] Comment posted by Page itself. Marking parent customer comment as replied.`);
                                    if (parentId) {
                                        this.commentsService.markAsRepliedByCommentId(parentId).catch(err => {
                                            console.error('Error marking parent comment as replied:', err);
                                        });
                                    }
                                    return;
                                }

                                // Save customer comment to database (async)
                                (async () => {
                                    try {
                                        // Fetch user profile from Facebook
                                        const userProfile = await this.facebookService.getUserProfile(senderId, pageId);

                                        const comment = await this.commentsService.createComment({
                                            comment_id: commentId,
                                            post_id: postId,
                                            customer_id: senderId,
                                            customer_name: senderName || userProfile?.name || senderId,
                                            comment_text: commentText,
                                            platform: 'facebook',
                                            page_id: pageId,
                                            customer_profile_pic: userProfile?.profile_pic
                                        });

                                        console.log('✅ Customer comment saved to database');

                                        // Emit WebSocket event for real-time update
                                        this.messagingGateway.server.emit('new-comment', {
                                            comment,
                                            customerId: senderId
                                        });
                                    } catch (error) {
                                        console.error('❌ Error saving comment:', error);
                                    }
                                })();
                            }

                            // Handle comment edited
                            if (value.item === 'comment' && value.verb === 'edited') {
                                console.log('[FACEBOOK] Comment edited:', value.comment_id);
                            }

                            // Handle comment removed
                            if (value.item === 'comment' && value.verb === 'remove') {
                                console.log('[FACEBOOK] Comment removed:', value.comment_id);
                            }
                        }
                    });
                } else {
                    console.log('No messaging events or changes found in entry');
                }
            });
        } else {
            console.log(`Received non-page event: ${body.object}`);
        }

        console.log('='.repeat(80));
        console.log('✅ Webhook processing complete\n');
        return 'OK';
    }

    // TikTok Webhook verification (GET)
    @Get('tiktok')
    verifyTikTokWebhook(@Query() query: any, @Res() res: Response) {
        console.log('Incoming TikTok Webhook GET verification:', query);
        const challenge = query.challenge || query['hub.challenge'] || query.echo;
        if (challenge) {
            return res.status(200).send(challenge);
        }
        return res.status(200).send('OK');
    }

    // TikTok Webhook receiver & challenge response (POST)
    @Post('tiktok')
    async handleTikTokWebhook(@Body() body: any, @Query() query: any, @Res() res: Response) {
        console.log('Incoming TikTok Webhook POST:', JSON.stringify(body, null, 2));

        // 1. Handle TikTok verification challenge
        const challenge = body?.challenge || body?.content?.challenge || query?.challenge;
        if (challenge) {
            console.log('Responding to TikTok verification challenge:', challenge);
            return res.status(200).json({ challenge });
        }

        // 2. Process TikTok events (messages, mentions, video publish updates)
        return res.status(200).send('OK');
    }

    /**
     * Authenticate a Chrome Extension Marketplace request via JWT or API key and resolve user + store_id.
     */
    private async authenticateMarketplaceRequest(req: any): Promise<{
        ok: boolean;
        status?: number;
        error?: string;
        userId: string | null;
        email: string | null;
        role: string | null;
        storeId: string | null;
    }> {
        const authHeader = req.headers['authorization'];
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return { ok: false, status: HttpStatus.UNAUTHORIZED, error: 'Unauthorized', userId: null, email: null, role: null, storeId: null };
        }
        const token = authHeader.split(' ')[1];
        if (token === process.env.INVENTORY_APP_API_KEY) {
            return { ok: true, userId: null, email: null, role: 'system', storeId: null };
        }
        try {
            const secret = this.configService.get<string>('JWT_SECRET') || 'fallback_secret';
            const decoded: any = this.jwtService.verify(token, { secret });
            const userId = decoded?.sub || null;
            const email = decoded?.email || null;
            const role = decoded?.role || null;
            let storeId: string | null = decoded?.store_id || null;

            if (String(role || '').toLowerCase() === 'superadmin') {
                return { ok: false, status: HttpStatus.FORBIDDEN, error: 'Superadmin cannot sync vendor marketplace data', userId, email, role, storeId };
            }

            if (!storeId && userId) {
                try {
                    const { data: userRow } = await supabaseService.getClient()
                        .from('users')
                        .select('store_id')
                        .eq('id', userId)
                        .maybeSingle();
                    if (userRow?.store_id) storeId = userRow.store_id;
                } catch {
                    // ignore
                }
            }
            return { ok: true, userId, email, role, storeId };
        } catch (e: any) {
            console.warn('JWT verification failed for marketplace webhook:', e.message);
            return { ok: false, status: HttpStatus.UNAUTHORIZED, error: 'Unauthorized', userId: null, email: null, role: null, storeId: null };
        }
    }

    /**
     * Fallback lookup of product price in `marketplace_products` (by product_name or profile_data title)
     * whenever Facebook hides the listing card price (e.g. "No longer available" or split DOM lines).
     */
    private async lookupMarketplaceProductPrice(productName?: string | null, storeId?: string | null): Promise<string | null> {
        const clean = String(productName || '').trim();
        if (!clean || clean.length < 3) return null;
        try {
            const client = supabaseService.getSupabaseClient();
            let query = client
                .from('marketplace_products')
                .select('product_name, price, profile_data')
                .limit(500);
            if (storeId) {
                query = query.or(`store_id.eq.${storeId},store_id.is.null`);
            }
            const { data: rows } = await query;
            if (!Array.isArray(rows) || rows.length === 0) return null;

            const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();
            const targetNorm = norm(clean);
            const targetWords = targetNorm.split(/\s+/).filter(w => w.length >= 2);
            if (targetWords.length === 0) return null;

            let bestScore = 0;
            let bestPrice: number | null = null;

            for (const row of rows) {
                const titles: string[] = [];
                let rowPrice: number | null = Number(row.price) > 0 ? Number(row.price) : null;
                if (row.product_name) titles.push(String(row.product_name));
                const pd = row.profile_data && typeof row.profile_data === 'object' ? row.profile_data : {};
                for (const [k, v] of Object.entries(pd)) {
                    if (k.startsWith('_') || !v || typeof v !== 'object') continue;
                    const entry = v as any;
                    if (entry.title) titles.push(String(entry.title));
                    if (!rowPrice && Number(entry.price) > 0) rowPrice = Number(entry.price);
                }
                if (!rowPrice || titles.length === 0) continue;

                for (const t of titles) {
                    const tn = norm(t);
                    if (!tn) continue;
                    let score = 0;
                    if (tn === targetNorm) score = 100;
                    else if (tn.includes(targetNorm) || targetNorm.includes(tn)) score = 80;
                    else {
                        const tWords = new Set(tn.split(/\s+/).filter(w => w.length >= 2));
                        let hits = 0;
                        for (const w of targetWords) if (tWords.has(w)) hits++;
                        const overlap = hits / Math.max(targetWords.length, 1);
                        if (hits >= 2 && overlap >= 0.45) score = Math.round(overlap * 70);
                    }
                    if (score > bestScore) {
                        bestScore = score;
                        bestPrice = rowPrice;
                    }
                }
            }

            if (bestScore >= 40 && bestPrice && bestPrice > 0) {
                return `Rs. ${bestPrice}`;
            }
        } catch (err: any) {
            console.warn('[Marketplace PriceLookup] Warning:', err?.message);
        }
        return null;
    }

    // Marketplace Thread History Sync (called by Chrome Extension on thread open or bulk sync — never triggers auto-reply)
    @Post('marketplace/sync-thread')
    async handleMarketplaceSyncThread(@Req() req: any, @Body() body: any, @Res() res: Response) {
        const auth = await this.authenticateMarketplaceRequest(req);
        if (!auth.ok) {
            return res.status(auth.status || HttpStatus.UNAUTHORIZED).json({ error: auth.error });
        }

        const {
            profileId,
            profileName,
            customerId,
            customerName,
            productName,
            productPrice,
            messages: threadMessages,
        } = body || {};

        if (!profileId || !customerId) {
            return res.status(HttpStatus.BAD_REQUEST).json({ error: 'profileId and customerId are required' });
        }

        try {
            PagesController.markProfileOnline(profileId, auth.storeId, auth.userId);
            if (auth.userId) {
                await supabaseService.setMarketplaceProfileOwner(auth.storeId, profileId, {
                    userId: auth.userId,
                    email: auth.email || undefined,
                });
            }
            if (auth.storeId) {
                await supabaseService.claimOrphanMarketplaceData(profileId, auth.storeId);
            }

            let page = await supabaseService.getPageByFacebookId(profileId, auth.storeId);
            if (!page) {
                page = await supabaseService.createPage({
                    platform: 'facebook_marketplace',
                    pageName: profileName || `Marketplace Account (${profileId})`,
                    pageId: profileId,
                    accessToken: 'none',
                    storeId: auth.storeId || undefined,
                });
            }

            const effectiveStoreId = auth.storeId || page?.store_id || undefined;
            const resolvedPrice = productPrice || (await this.lookupMarketplaceProductPrice(productName, effectiveStoreId));

            const conversation = await supabaseService.getOrCreateConversation({
                customerId,
                customerName: customerName || 'Customer',
                platform: 'facebook_marketplace',
                pageId: profileId,
                pageName: page.page_name,
                productName: productName || undefined,
                productPrice: resolvedPrice || undefined,
                storeId: effectiveStoreId,
            });

            const existingMsgs = await supabaseService.getLastMessages(conversation.id, 40);
            const existingSigs = new Set(
                (existingMsgs || []).map((m: any) => `${m.sender}:${String(m.text || '').trim().toLowerCase()}`)
            );

            let syncedCount = 0;
            const incomingList = Array.isArray(threadMessages) ? threadMessages.slice(-15) : [];
            for (const m of incomingList) {
                const txt = String(m?.text || '').trim();
                const sender: 'customer' | 'agent' = m?.sender === 'agent' ? 'agent' : 'customer';
                if (!txt) continue;
                const sig = `${sender}:${txt.toLowerCase()}`;
                if (existingSigs.has(sig)) continue;
                existingSigs.add(sig);

                await supabaseService.saveMessage({
                    conversationId: conversation.id,
                    text: txt,
                    sender,
                    platform: 'facebook_marketplace',
                    pageId: profileId,
                    storeId: effectiveStoreId,
                    metadata: { source: 'extension_history_sync', ...(m?.isAttachment ? { attachment: true } : {}) },
                });
                syncedCount++;
            }

            return res.status(HttpStatus.OK).json({
                success: true,
                conversationId: conversation.id,
                syncedCount,
                resolvedPrice: resolvedPrice || null,
            });
        } catch (err: any) {
            console.error('[Marketplace SyncThread] Error:', err?.message);
            return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ error: err?.message || 'Sync failed' });
        }
    }

    // Marketplace Webhook receiver (called by Chrome Extension)
    @Post('marketplace')
    async handleMarketplaceWebhook(@Req() req: any, @Body() body: any, @Res() res: Response) {
        console.log('--- Incoming Marketplace Webhook ---');
        console.log(JSON.stringify(body, null, 2));

        // 1. Authenticate Request & Resolve Logged-in User + Multivendor store_id
        const auth = await this.authenticateMarketplaceRequest(req);
        if (!auth.ok) {
            console.warn('Unauthorized attempt to POST to marketplace webhook');
            return res.status(auth.status || HttpStatus.UNAUTHORIZED).json({ error: auth.error });
        }
        const authUserId = auth.userId;
        const authUserEmail = auth.email;
        const authStoreId = auth.storeId;

        const {
            profileId,
            profileName,
            customerId,
            customerName,
            messageText,
            messageTexts,
            productName,
            productPrice,
            recentMessages,
        } = body;

        if (!profileId || !customerId || !messageText) {
            return res.status(HttpStatus.BAD_REQUEST).json({ error: 'profileId, customerId, and messageText are required' });
        }

        try {
            // Mark profile online & bind ownership to the logged-in user + store
            PagesController.markProfileOnline(profileId, authStoreId, authUserId);
            if (authUserId) {
                await supabaseService.setMarketplaceProfileOwner(authStoreId, profileId, {
                    userId: authUserId,
                    email: authUserEmail || undefined,
                });
            }
            if (authStoreId) {
                await supabaseService.claimOrphanMarketplaceData(profileId, authStoreId);
            }

            // 2. Auto-register Marketplace Profile/Page strictly scoped to this vendor store
            let page = await supabaseService.getPageByFacebookId(profileId, authStoreId);
            if (!page) {
                console.log(`Auto-registering marketplace profile: ${profileName || profileId} (store: ${authStoreId || 'global'})`);
                page = await supabaseService.createPage({
                    platform: 'facebook_marketplace',
                    pageName: profileName || `Marketplace Account (${profileId})`,
                    pageId: profileId,
                    accessToken: 'none',
                    storeId: authStoreId || undefined,
                });
            }

            const effectiveStoreId = authStoreId || page?.store_id || undefined;
            const resolvedProductPrice =
                productPrice ||
                (await this.lookupMarketplaceProductPrice(productName, effectiveStoreId)) ||
                undefined;

            // 3. Get or Create Conversation scoped to this vendor store
            const conversation = await supabaseService.getOrCreateConversation({
                customerId: customerId,
                customerName: customerName,
                platform: 'facebook_marketplace',
                pageId: profileId,
                pageName: page.page_name,
                productName: productName,
                productPrice: resolvedProductPrice,
                storeId: effectiveStoreId,
            });

            // Sync prior thread context messages (if sent by extension) before processing the new message
            if (Array.isArray(recentMessages) && recentMessages.length > 0) {
                try {
                    const existingHistory = await supabaseService.getLastMessages(conversation.id, 30);
                    const existingSigs = new Set(
                        (existingHistory || []).map((m: any) => `${m.sender}:${String(m.text || '').trim().toLowerCase()}`)
                    );
                    const currentSig = `customer:${String(messageText || '').trim().toLowerCase()}`;
                    for (const rm of recentMessages.slice(-10)) {
                        const rText = String(rm?.text || '').trim();
                        const rSender: 'customer' | 'agent' = rm?.sender === 'agent' ? 'agent' : 'customer';
                        if (!rText) continue;
                        const sig = `${rSender}:${rText.toLowerCase()}`;
                        if (sig === currentSig || existingSigs.has(sig)) continue;
                        existingSigs.add(sig);
                        await supabaseService.saveMessage({
                            conversationId: conversation.id,
                            text: rText,
                            sender: rSender,
                            platform: 'facebook_marketplace',
                            pageId: profileId,
                            storeId: effectiveStoreId,
                            metadata: { source: 'extension_context_sync' },
                        });
                    }
                } catch (ctxErr: any) {
                    console.warn('[Marketplace Context Sync] Warning:', ctxErr?.message);
                }
            }

            // 4. IN-MEMORY DUPLICATE GUARD — scoped by store + profile + customer + text
            const replyCacheKey = WebhooksController.buildReplyCacheKey(
                `${effectiveStoreId || 'global'}:${profileId}`,
                customerId,
                messageText
            );
            const lastRepliedAt = WebhooksController.replyCache.get(replyCacheKey) || 0;
            const nowMs = Date.now();
            if ((nowMs - lastRepliedAt) < WebhooksController.REPLY_CACHE_TTL_MS) {
                console.log(`[Marketplace Guard] ⚡ IN-MEMORY HIT — already replied to "${messageText.substring(0, 50)}" for customer ${customerId} ${Math.round((nowMs - lastRepliedAt) / 1000)}s ago. Skipping.`);
                return res.status(HttpStatus.OK).json({ replyText: null, skipped: true, reason: 'in_memory_cache_hit' });
            }

            // Lock the cache key immediately to prevent duplicate saves from concurrent processing of the same message
            WebhooksController.replyCache.set(replyCacheKey, nowMs);

            // Purge stale entries occasionally to avoid memory growth
            if (Math.random() < 0.05) WebhooksController.purgeExpiredCacheEntries();

            // Check if the last message in this conversation is already the exact same customer message
            try {
                const lastMessages = await supabaseService.getLastMessages(conversation.id, 2);
                if (lastMessages && lastMessages.length > 0) {
                    const lastMsg = lastMessages[0];
                    
                    // Case 1: Latest message in DB is already this customer message
                    if (lastMsg.sender === 'customer' && lastMsg.text === messageText) {
                        console.log(`[Marketplace Guard] 🛡️ Duplicate customer message detected (latest in DB) for conversation ${conversation.id}. Skipping duplicate.`);
                        return res.status(HttpStatus.OK).json({ replyText: null, skipped: true, reason: 'duplicate_message_db' });
                    }
                    
                    // Case 2: Latest message in DB is an agent reply saved very recently (within 45s), and the message before it is this customer message
                    if (lastMsg.sender === 'agent' && lastMessages.length > 1) {
                        const secondLastMsg = lastMessages[1];
                        const ageMs = Date.now() - new Date(lastMsg.created_at).getTime();
                        if (secondLastMsg.sender === 'customer' && secondLastMsg.text === messageText && ageMs < 45000) {
                            console.log(`[Marketplace Guard] 🛡️ Duplicate customer message detected (recently replied in DB, age ${Math.round(ageMs/1000)}s) for conversation ${conversation.id}. Skipping duplicate.`);
                            return res.status(HttpStatus.OK).json({ replyText: null, skipped: true, reason: 'duplicate_recent_reply_db' });
                        }
                    }
                }
            } catch (dbErr: any) {
                console.error('[Marketplace Guard] Error checking for duplicate message:', dbErr.message);
            }

            // 5. Save Customer Message to DB (always, scoped to vendor store)
            const savedMessage = await supabaseService.saveMessage({
                conversationId: conversation.id,
                text: messageText,
                sender: 'customer',
                platform: 'facebook_marketplace',
                pageId: profileId,
                storeId: effectiveStoreId,
            });

            // 6. Broadcast Customer Message to Frontend (strictly to vendor store room + owner metadata)
            this.messagingGateway.broadcastIncomingMessage('facebook_marketplace', {
                ...savedMessage,
                sender: 'customer',
                isOwnMessage: false,
                senderId: customerId,
                recipientId: profileId,
                pageId: profileId,
                pageName: page.page_name,
                conversationId: conversation.id,
                customerName: customerName,
                productName: conversation.product_name,
                productPrice: conversation.product_price,
                ownerUserId: authUserId,
                store_id: effectiveStoreId,
            }, effectiveStoreId);

            // Trigger triage analysis asynchronously (scoped to store room)
            this.conversationTriageService.analyzeConversation(conversation.id)
                .then(triage => {
                    this.messagingGateway.emitToStore(effectiveStoreId, 'conversationTriageUpdated', {
                        conversationId: conversation.id,
                        triage
                    });
                })
                .catch(err => {
                    console.warn(`[Triage] Async analysis error for conv ${conversation.id}:`, err.message);
                });

            // 7. Check templates (Auto-Reply Rules scoped to vendor store)
            const textsArray: string[] = (Array.isArray(messageTexts) && messageTexts.length > 0)
                ? messageTexts
                : [messageText];

            const matchedReplies: string[] = [];
            for (const text of textsArray) {
                const rule = await this.autoReplyService.findMatchingRule(profileId, text, effectiveStoreId);
                if (rule && rule.reply_text) {
                    const cleanReply = rule.reply_text.trim();
                    if (!matchedReplies.includes(cleanReply)) {
                        matchedReplies.push(cleanReply);
                    }
                }
            }

            if (matchedReplies.length > 0) {
                let combinedReply = matchedReplies.join('\n\n');

                // Dynamic templating replacement for Product Name and Price (with DB price fallback!)
                const replName = productName || conversation.product_name || '';
                let replPrice = resolvedProductPrice || conversation.product_price || '';
                if (!replPrice && replName) {
                    replPrice = (await this.lookupMarketplaceProductPrice(replName, effectiveStoreId)) || '';
                }

                // Strip redundant "Rs." / "NPR" prefix if the template already writes "Rs {{Price}}" or "Rs. {{Price}}"
                const numericPriceOnly = replPrice.replace(/^(?:NPR|Rs\.?|रु\.?)\s*/i, '').trim();
                const templateNeedsPrice = /\{\{\s*Price\s*\}\}/i.test(combinedReply);

                if (templateNeedsPrice && !numericPriceOnly) {
                    // NEVER send a broken "को Price Rs  हो" reply! Skip template so AI / human handles it cleanly.
                    console.warn(`[Marketplace Template] Skipping price template because price is unknown for "${replName}". Falling through to AI.`);
                } else {
                    const hasCurrencyBeforeToken = /(?:Rs\.?|NPR|रु\.?)\s*\{\{\s*Price\s*\}\}/i.test(combinedReply);
                    combinedReply = combinedReply
                        .replace(/\{\{\s*Product\s*Name\s*\}\}/gi, replName)
                        .replace(/\{\{\s*Price\s*\}\}/gi, hasCurrencyBeforeToken ? numericPriceOnly : replPrice)
                        .replace(/\s{2,}/g, ' ')
                        .trim();

                    console.log(`[Marketplace Template] Match found for ${JSON.stringify(textsArray)}: "${combinedReply}"`);

                    // LOCK the cache key RIGHT NOW before any async operation.
                    // This ensures concurrent duplicate requests see the lock immediately.
                    WebhooksController.replyCache.set(replyCacheKey, Date.now());
                    console.log(`[Marketplace Guard] 🔒 Cache key locked for customer ${customerId}: "${messageText.substring(0, 50)}"`);

                    // Save Agent Reply (scoped to vendor store)
                    await supabaseService.saveMessage({
                        conversationId: conversation.id,
                        text: combinedReply,
                        sender: 'agent',
                        platform: 'facebook_marketplace',
                        pageId: profileId,
                        storeId: effectiveStoreId,
                    });

                    // Broadcast Agent Reply (scoped to vendor store)
                    this.messagingGateway.broadcastIncomingMessage('facebook_marketplace', {
                        text: combinedReply,
                        senderId: profileId,
                        recipientId: customerId,
                        pageId: profileId,
                        pageName: page.page_name,
                        conversationId: conversation.id,
                        timestamp: Date.now(),
                        isOwnMessage: true,
                        customerName: customerName,
                        productName: conversation.product_name,
                        productPrice: conversation.product_price,
                        ownerUserId: authUserId,
                        store_id: effectiveStoreId,
                    }, effectiveStoreId);

                    return res.status(HttpStatus.OK).json({ replyText: combinedReply });
                }
            }

            // 7. Check Cut-off Messages
            let cutoffMessages = page?.cutoff_messages;
            if (!cutoffMessages && profileId !== 'facebook_marketplace') {
                try {
                    const genericPage = await supabaseService.getPageByFacebookId('facebook_marketplace', effectiveStoreId);
                    cutoffMessages = genericPage?.cutoff_messages;
                } catch (err) {
                    console.error('Failed to load fallback cutoff messages:', err.message);
                }
            }

            if (cutoffMessages) {
                const cutoffList = cutoffMessages.split(',').map((m: string) => m.trim().toLowerCase());
                if (cutoffList.includes(messageText.trim().toLowerCase())) {
                    console.log(`[Marketplace AI] Cutoff matched: "${messageText}". Stopping AI response.`);
                    return res.status(HttpStatus.OK).json({ replyText: null });
                }
            }

            // 8. Check AI Setting & Respond (scoped to vendor store)
            const isAiMarketplaceEnabled = await this.settingsService.getSetting('is_ai_marketplace_enabled', effectiveStoreId);
            
            let isAiEnabled = page?.is_ai_enabled;
            let customPrompt = page?.custom_prompt;

            if (profileId !== 'facebook_marketplace') {
                try {
                    const genericPage = await supabaseService.getPageByFacebookId('facebook_marketplace', effectiveStoreId);
                    if (genericPage) {
                        if (isAiEnabled === undefined || isAiEnabled === null || !page) {
                            isAiEnabled = genericPage.is_ai_enabled;
                        }
                        if (!customPrompt) {
                            customPrompt = genericPage.custom_prompt;
                        }
                    }
                } catch (err) {
                    console.error('Failed to load fallback page settings:', err.message);
                }
            }

            if (isAiMarketplaceEnabled === 'true' && isAiEnabled) {
                console.log(`[Marketplace AI] Processing message for profile ${profileId}`);

                // Get message history (up to 30 messages)
                const allRecent = await supabaseService.getLastMessages(conversation.id, 30);
                const history = savedMessage ? allRecent.filter(m => m.id !== savedMessage.id) : allRecent;

                // Get customer's orders to feed into AI context
                let ordersContext = '';
                try {
                    const customerOrders = await supabaseService.getOrdersByCustomerId(customerId, conversation.id);
                    if (customerOrders && customerOrders.length > 0) {
                        ordersContext = "\n\nCustomer's Order History:\n" + customerOrders.map(o => {
                            const itemsStr = (o.items && o.items.length > 0)
                                ? ` | Items: ` + o.items.map((it: any) => `${it.product_name || it.name} (x${it.qty || 1})`).join(', ')
                                : '';
                            return `- Order #${o.order_number}: Status=${o.order_status || 'New'}, Courier=${o.courier_provider || 'N/A'}, Tracking=${o.tracking_number || 'N/A'}, Amount=Rs ${o.total_amount || 0}, Created=${o.created_at?.split('T')[0] || 'N/A'}${itemsStr}`;
                        }).join('\n') + '\n';
                    }
                } catch (orderErr: any) {
                    console.error('Failed to load customer orders for AI context:', orderErr.message);
                }

                // Extract keywords to search in catalog
                const stopWords = new Set([
                    'xa', 'ko', 'available', 'kati', 'price', 'dinu', 'vane', 'hai', 'cha', 'chaa', 'ho', 'yo', 'hunxa', 'la', 'le', 'ma', 'ra',
                    'please', 'pls', 'hi', 'hello', 'is', 'the', 'a', 'an', 'and', 'or', 'for', 'to', 'in', 'on', 'at', 'with', 'about',
                    'saman', 'product', 'detail', 'details', 'price', 'kati', 'koti', 'rate', 'cost', 'charge', 'delivery',
                    'want', 'buy', 'need', 'interested', 'available', 'stock', 'available_products', 'available_product', 'kati ho', 'katicha', 'nepal'
                ]);

                const cleanWords = messageText
                    .toLowerCase()
                    .replace(/[^\w\s\u0900-\u097F]/g, ' ')
                    .split(/\s+/)
                    .map((w: string) => w.trim())
                    .filter((w: string) => w.length >= 2 && !stopWords.has(w));

                const listingKeywords = conversation.product_name
                    ? conversation.product_name
                        .toLowerCase()
                        .replace(/[^\w\s\u0900-\u097F]/g, ' ')
                        .split(/\s+/)
                        .map((w: string) => w.trim())
                        .filter((w: string) => w.length >= 2 && !stopWords.has(w))
                    : [];

                const allKeywords = Array.from(new Set([...cleanWords, ...listingKeywords]));

                let catalogContext = '';
                if (allKeywords.length > 0) {
                    try {
                        const orQuery = allKeywords.map(word => `product_name.ilike.%${word}%`).join(',');
                        const { data: matchedCatalog, error: catalogError } = await supabaseService.getSupabaseClient()
                            .from('marketplace_products')
                            .select('product_name, price')
                            .or(orQuery)
                            .limit(10);

                        if (catalogError) {
                            if (catalogError.code === '42P01') {
                                console.warn('[Supabase] marketplace_products table does not exist. Skipping catalog query.');
                            } else {
                                console.error('Failed to query marketplace products catalog:', catalogError.message);
                            }
                        } else if (matchedCatalog && matchedCatalog.length > 0) {
                            catalogContext = "\n\nAvailable Products from Catalog:\n" +
                                matchedCatalog.map(p => `- ${p.product_name}: Rs ${p.price}`).join('\n') + '\n' +
                                `If the customer asks about any of these items, refer to the exact prices and names listed above. Avoid suggesting other products unless relevant.`;
                        }
                    } catch (dbErr: any) {
                        console.error('Error querying marketplace catalog:', dbErr.message);
                    }
                }

                let productContext = '';
                if (conversation.product_name) {
                    productContext = `\nActive Listing Context: Product Name = "${conversation.product_name}"`;
                    if (conversation.product_price) {
                        productContext += `, Price = "${conversation.product_price}"`;
                    }
                    productContext += '\n';
                }

                const memoryGuideline = `\n\n=== CONVERSATION MEMORY RULES ===\n- Read prior messages in this conversation carefully before answering.\n- If the customer already provided their phone number, address, or product choice earlier, DO NOT ask them for it again.\n- If the customer asks "what is my order?" or about delivery status, check the order history and earlier messages to confirm their item and details.\n- Never claim you don't know what product they want if it was already discussed earlier in this chat.\n`;
                const systemPrompt = (customPrompt || 'You are a helpful Facebook Marketplace seller assistant.') + productContext + catalogContext + ordersContext + memoryGuideline;
                const replyText = await this.aiService.generateReply({
                    systemPrompt,
                    history,
                    userMessage: messageText
                });

                if (replyText) {
                    // Save Agent Reply (scoped to vendor store)
                    await supabaseService.saveMessage({
                        conversationId: conversation.id,
                        text: replyText,
                        sender: 'agent',
                        platform: 'facebook_marketplace',
                        pageId: profileId,
                        storeId: effectiveStoreId,
                    });

                    // Broadcast Agent Reply (scoped to vendor store)
                    this.messagingGateway.broadcastIncomingMessage('facebook_marketplace', {
                        text: replyText,
                        senderId: profileId,
                        recipientId: customerId,
                        pageId: profileId,
                        pageName: page.page_name,
                        conversationId: conversation.id,
                        timestamp: Date.now(),
                        isOwnMessage: true,
                        customerName: customerName,
                        productName: conversation.product_name,
                        productPrice: conversation.product_price,
                        ownerUserId: authUserId,
                        store_id: effectiveStoreId,
                    }, effectiveStoreId);

                    // Trigger triage analysis asynchronously (scoped to store)
                    this.conversationTriageService.analyzeConversation(conversation.id)
                        .then(triage => {
                            this.messagingGateway.emitToStore(effectiveStoreId, 'conversationTriageUpdated', {
                                conversationId: conversation.id,
                                triage
                            });
                        })
                        .catch(err => {
                            console.warn(`[Triage] Async analysis error for conv ${conversation.id}:`, err.message);
                        });

                    return res.status(HttpStatus.OK).json({ replyText });
                }
            }

            return res.status(HttpStatus.OK).json({ replyText: null });
        } catch (error: any) {
            console.error('Error in handleMarketplaceWebhook:', error);
            return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ error: error.message });
        }
    }

    @Get('debug-profile/:id')
    async debugProfile(@Param('id') id: string) {
        // Use default token for debug
        const profile = await this.facebookService.getUserProfile(id);
        return {
            id,
            profile,
            token_configured: true
        };
    }
}
