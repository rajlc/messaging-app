import { Injectable, Logger, OnModuleInit, OnModuleDestroy, Inject, forwardRef } from '@nestjs/common';
import axios from 'axios';
import { supabaseService } from '../supabase/supabase.service';
import { SettingsService } from '../settings/settings.service';
import { AiService } from '../messaging/ai.service';
import { FacebookPublisher } from './publishers/facebook.publisher';
import { PublishingService } from './publishing.service';
import {
    PagePerformanceMetric,
    TikTokAccountMapping,
    TikTokCrosspostConfig,
    TikTokPublishMode,
    TikTokSyncLogEntry,
} from './publishing.types';

const CONFIG_KEY = 'tiktok_fb_crosspost_config';
const LOGS_KEY = 'tiktok_fb_crosspost_logs';

const DEFAULT_AI_INSTRUCTIONS = `Write a catchy, scroll-stopping Facebook Reel title and engaging caption tailored for Facebook shoppers in Nepal.
- Use a friendly English + Nepali mix (or match the product's language).
- Do NOT mention TikTok or use #fyp / #tiktok tags.
- Highlight the key product benefit and price if mentioned.
- End with a clear Call-To-Action (e.g., "DM us or comment 'Price' to order! Cash on Delivery available all over Nepal.").
- Include 6-10 high-reach Facebook Reels hashtags.`;

const DEFAULT_CONFIG: TikTokCrosspostConfig = {
    enabled: false,
    intervalMinutes: 60, // 1 hour default
    publishMode: 'draft',
    aiInstructions: DEFAULT_AI_INSTRUCTIONS,
    mappings: [],
    timezone: 'Asia/Kathmandu',
    lastSyncAt: null,
    lastSyncStatus: null,
    processedVideoIds: [],
};

@Injectable()
export class TikTokCrosspostService implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(TikTokCrosspostService.name);
    private cronInterval: NodeJS.Timeout | null = null;
    private runningStores = new Set<string>();

    constructor(
        private readonly settingsService: SettingsService,
        private readonly aiService: AiService,
        private readonly fbPublisher: FacebookPublisher,
        @Inject(forwardRef(() => PublishingService))
        private readonly publishingService: PublishingService,
    ) {}

    private get supabase() {
        return supabaseService.getClient();
    }

    onModuleInit() {
        this.logger.log('[TikTokCrosspost] Initializing automatic TikTok → Facebook Reels cron monitor (checks every 5 min, default sync interval 60 min)...');
        // Initial delayed check 45s after boot
        setTimeout(() => {
            this.runScheduledAutoSyncForAllStores().catch((err) =>
                this.logger.error(`[TikTokCrosspost] Initial cron tick error: ${err.message}`)
            );
        }, 45 * 1000);

        // Poll every 5 minutes to fire any store whose configured interval (default 1 hour) has elapsed
        this.cronInterval = setInterval(() => {
            this.runScheduledAutoSyncForAllStores().catch((err) =>
                this.logger.error(`[TikTokCrosspost] Cron tick error: ${err.message}`)
            );
        }, 5 * 60 * 1000);
    }

    onModuleDestroy() {
        if (this.cronInterval) {
            clearInterval(this.cronInterval);
            this.cronInterval = null;
        }
    }

    /* ─────────────────── Settings & Logs Persistence ─────────────────── */

    async getConfig(storeId?: string): Promise<TikTokCrosspostConfig> {
        const raw = await this.settingsService.getSetting(CONFIG_KEY, storeId);
        if (!raw) {
            return { ...DEFAULT_CONFIG, mappings: [], processedVideoIds: [] };
        }
        try {
            const parsed = JSON.parse(raw);
            return {
                ...DEFAULT_CONFIG,
                ...parsed,
                intervalMinutes: Math.max(15, Number(parsed.intervalMinutes) || 60),
                publishMode: (['draft', 'publish', 'schedule'].includes(parsed.publishMode)
                    ? parsed.publishMode
                    : 'draft') as TikTokPublishMode,
                mappings: Array.isArray(parsed.mappings) ? parsed.mappings : [],
                processedVideoIds: Array.isArray(parsed.processedVideoIds) ? parsed.processedVideoIds : [],
            };
        } catch {
            return { ...DEFAULT_CONFIG, mappings: [], processedVideoIds: [] };
        }
    }

    async saveConfig(incoming: Partial<TikTokCrosspostConfig>, storeId?: string): Promise<TikTokCrosspostConfig> {
        const existing = await this.getConfig(storeId);
        const nowUnix = Math.floor(Date.now() / 1000);

        // Preserve existing baselineTimestamp for already-configured mappings; set current time as baseline
        // for brand-new mappings so enabling auto-sync never spams dozens of old historical TikTok videos!
        const existingMap = new Map<string, TikTokAccountMapping>();
        for (const m of existing.mappings || []) {
            existingMap.set(m.tiktokPageId, m);
        }

        const mergedMappings: TikTokAccountMapping[] = (incoming.mappings ?? existing.mappings).map((m) => {
            const prev = existingMap.get(m.tiktokPageId);
            const cleanFbIds = Array.from(new Set((m.facebookPageIds || []).filter(Boolean)));
            return {
                tiktokPageId: m.tiktokPageId,
                tiktokPageName: m.tiktokPageName || prev?.tiktokPageName || '',
                facebookPageIds: cleanFbIds,
                enabled: Boolean(m.enabled) && cleanFbIds.length > 0,
                baselineTimestamp: prev?.baselineTimestamp || m.baselineTimestamp || nowUnix,
            };
        });

        const next: TikTokCrosspostConfig = {
            ...existing,
            enabled: incoming.enabled !== undefined ? Boolean(incoming.enabled) : existing.enabled,
            intervalMinutes:
                incoming.intervalMinutes !== undefined
                    ? Math.max(15, Math.min(1440, Number(incoming.intervalMinutes) || 60))
                    : existing.intervalMinutes,
            publishMode:
                incoming.publishMode && ['draft', 'publish', 'schedule'].includes(incoming.publishMode)
                    ? incoming.publishMode
                    : existing.publishMode,
            aiInstructions:
                incoming.aiInstructions !== undefined ? incoming.aiInstructions : existing.aiInstructions,
            mappings: mergedMappings,
            timezone: incoming.timezone || existing.timezone || 'Asia/Kathmandu',
            processedVideoIds: existing.processedVideoIds || [],
        };

        await this.settingsService.setSetting(CONFIG_KEY, JSON.stringify(next), storeId);
        return next;
    }

    async getLogs(storeId?: string): Promise<TikTokSyncLogEntry[]> {
        const raw = await this.settingsService.getSetting(LOGS_KEY, storeId);
        if (!raw) return [];
        try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    private async appendLog(entry: TikTokSyncLogEntry, storeId?: string) {
        try {
            const logs = await this.getLogs(storeId);
            const next = [entry, ...logs].slice(0, 15);
            await this.settingsService.setSetting(LOGS_KEY, JSON.stringify(next), storeId);
        } catch (err: any) {
            this.logger.warn(`[TikTokCrosspost] Failed to persist sync log: ${err.message}`);
        }
    }

    async getSettingsBundle(storeId?: string) {
        const [config, aiConfig, logs] = await Promise.all([
            this.getConfig(storeId),
            this.aiService.getActiveAiConfig(storeId),
            this.getLogs(storeId),
        ]);
        return {
            config,
            aiConfig,
            logs,
        };
    }

    /* ─────────────────── Cron Runner (All Stores) ─────────────────── */

    async runScheduledAutoSyncForAllStores(force = false) {
        try {
            const { data: rows, error } = await this.supabase
                .from('settings')
                .select('store_id, value')
                .eq('key', CONFIG_KEY);

            if (error) {
                this.logger.error(`[TikTokCrosspost] Failed querying settings for cron: ${error.message}`);
                return { ranStores: 0 };
            }

            let ranStores = 0;
            const nowMs = Date.now();

            for (const row of rows || []) {
                let cfg: TikTokCrosspostConfig;
                try {
                    cfg = JSON.parse(row.value);
                } catch {
                    continue;
                }
                if (!cfg.enabled) continue;
                const activeMappings = (cfg.mappings || []).filter(
                    (m) => m.enabled && (m.facebookPageIds || []).length > 0
                );
                if (activeMappings.length === 0) continue;

                const intervalMs = Math.max(15, Number(cfg.intervalMinutes) || 60) * 60 * 1000;
                const lastMs = cfg.lastSyncAt ? new Date(cfg.lastSyncAt).getTime() : 0;

                if (!force && lastMs > 0 && nowMs - lastMs < intervalMs - 30_000) {
                    continue;
                }

                const storeId: string | undefined = row.store_id || undefined;
                this.logger.log(
                    `[TikTokCrosspost] Cron due for store ${storeId || 'default'} (interval ${cfg.intervalMinutes}m). Running sync...`
                );
                await this.syncTikTokToFacebookReels({
                    storeId,
                    trigger: 'cron',
                    mode: 'new',
                });
                ranStores++;
            }

            return { ranStores };
        } catch (err: any) {
            this.logger.error(`[TikTokCrosspost] Cron error: ${err.message}`);
            return { ranStores: 0, error: err.message };
        }
    }

    /* ─────────────────── Core Sync Pipeline ─────────────────── */

    async syncTikTokToFacebookReels(params: {
        storeId?: string;
        trigger: 'cron' | 'manual' | 'test';
        mode?: 'new' | 'latest_one'; // 'new' = only videos after baseline; 'latest_one' = test on newest unsynced TikTok video
    }): Promise<TikTokSyncLogEntry> {
        const storeKey = params.storeId || '__default__';
        const mode = params.mode || 'new';

        const logEntry: TikTokSyncLogEntry = {
            timestamp: new Date().toISOString(),
            trigger: params.trigger,
            checkedAccounts: 0,
            foundNewVideos: 0,
            createdPosts: 0,
            skippedVideos: 0,
            errors: [],
            details: [],
        };

        if (this.runningStores.has(storeKey)) {
            logEntry.errors.push('A TikTok sync is already running. Please wait a moment.');
            return logEntry;
        }

        this.runningStores.add(storeKey);

        try {
            const config = await this.getConfig(params.storeId);
            const activeMappings = (config.mappings || []).filter(
                (m) => m.enabled && (m.facebookPageIds || []).length > 0
            );

            if (activeMappings.length === 0) {
                logEntry.errors.push(
                    'No active TikTok → Facebook Page mappings configured. Open Settings in Manage Post to connect your accounts.'
                );
                await this.updateLastSyncState(config, 'No active mappings configured', params.storeId);
                await this.appendLog(logEntry, params.storeId);
                return logEntry;
            }

            // Load connected pages for this store
            let pagesQuery = this.supabase.from('pages').select('*');
            if (params.storeId) pagesQuery = pagesQuery.eq('store_id', params.storeId);
            const { data: allPages, error: pagesErr } = await pagesQuery;

            if (pagesErr || !allPages) {
                throw new Error(`Failed to fetch connected accounts: ${pagesErr?.message || 'none'}`);
            }

            const pageById = new Map<string, any>();
            for (const p of allPages) {
                pageById.set(p.id, p);
                if (p.page_id) pageById.set(p.page_id, p);
            }

            // Load existing cross-posted TikTok video IDs and upcoming scheduled times from DB
            let postsQuery = this.supabase
                .from('social_posts')
                .select('id, status, scheduled_at, platform_content, targets:social_post_targets(platform, platform_post_id)');
            if (params.storeId) postsQuery = postsQuery.eq('store_id', params.storeId);
            const { data: existingPosts } = await postsQuery;

            const alreadyCrosspostedIds = new Set<string>(config.processedVideoIds || []);
            const validCrosspostedInDbIds = new Set<string>();
            const alreadySyncedTikTokIds = new Set<string>();
            const occupiedScheduledIso: string[] = [];

            for (const ep of existingPosts || []) {
                const srcTtId = ep.platform_content?.source_tiktok_video_id;
                if (srcTtId) {
                    alreadyCrosspostedIds.add(String(srcTtId));
                    // Track posts that actually succeeded in getting the MP4 video
                    if (!ep.platform_content?.video_download_warning) {
                        validCrosspostedInDbIds.add(String(srcTtId));
                    }
                }
                if (ep.status === 'scheduled' && ep.scheduled_at) {
                    occupiedScheduledIso.push(ep.scheduled_at);
                }
                for (const t of ep.targets || []) {
                    if (t.platform === 'tiktok' && t.platform_post_id) {
                        alreadySyncedTikTokIds.add(String(t.platform_post_id));
                    }
                }
            }

            // Cache per-page Facebook analytics across videos in this run
            const fbAnalyticsCache = new Map<string, PagePerformanceMetric[]>();

            for (const mapping of activeMappings) {
                const ttPage = pageById.get(mapping.tiktokPageId);
                if (!ttPage || ttPage.platform !== 'tiktok') {
                    logEntry.errors.push(`TikTok account (${mapping.tiktokPageName || mapping.tiktokPageId}) not found.`);
                    continue;
                }

                const targetFbPages = (mapping.facebookPageIds || [])
                    .map((id) => pageById.get(id))
                    .filter((p) => p && p.platform === 'facebook' && p.access_token && p.access_token !== 'none');

                if (targetFbPages.length === 0) {
                    logEntry.errors.push(
                        `No valid connected Facebook Pages found for TikTok account "${ttPage.page_name}".`
                    );
                    continue;
                }

                logEntry.checkedAccounts++;
                this.logger.log(
                    `[TikTokCrosspost] Checking TikTok "${ttPage.page_name}" → [${targetFbPages.map((p) => p.page_name).join(', ')}] (mode=${mode}, publishMode=${config.publishMode})`
                );

                // Fetch latest videos from TikTok Display API (with automatic token refresh)
                let ttVideos: any[] = [];
                try {
                    ttVideos = await this.fetchTikTokVideosWithRefresh(ttPage);
                } catch (ttErr: any) {
                    const errMsg = `TikTok "${ttPage.page_name}": ${ttErr.message}`;
                    this.logger.warn(`[TikTokCrosspost] ${errMsg}`);
                    logEntry.errors.push(errMsg);
                    continue;
                }

                // Sort oldest-to-newest among candidates so chronological order is preserved
                const sortedVideos = [...ttVideos].sort(
                    (a, b) => (Number(a.create_time) || 0) - (Number(b.create_time) || 0)
                );

                let candidates: any[] = [];
                if (mode === 'latest_one') {
                    // Pick the newest video that does not yet have a valid MP4 cross-post in DB
                    // (allows re-testing a video if its earlier draft had an MP4 download error or was deleted)
                    const newestFirst = [...ttVideos].sort(
                        (a, b) => (Number(b.create_time) || 0) - (Number(a.create_time) || 0)
                    );
                    const nextVideo = newestFirst.find((v) => v.id && !validCrosspostedInDbIds.has(String(v.id)));
                    if (nextVideo) candidates = [nextVideo];
                } else {
                    // 'new' mode: videos created on/after baselineTimestamp (with 15-min safety buffer) and not yet cross-posted
                    const baseline = (mapping.baselineTimestamp || 0) - 15 * 60;
                    candidates = sortedVideos.filter((v) => {
                        if (!v.id) return false;
                        if (alreadyCrosspostedIds.has(String(v.id))) return false;
                        const ct = Number(v.create_time) || 0;
                        // If video has create_time, require it to be newer than the mapping baseline
                        if (baseline > 0 && ct > 0 && ct < baseline) return false;
                        return true;
                    });
                    // Cap per run to max 5 videos per TikTok account to respect Facebook's 30 Reels/24h limit
                    candidates = candidates.slice(-5);
                }

                logEntry.foundNewVideos += candidates.length;

                for (const tv of candidates) {
                    const videoId = String(tv.id);
                    const shareUrl = tv.share_url || (ttPage.username ? `https://www.tiktok.com/@${ttPage.username}/video/${videoId}` : '');
                    const ttCaption = tv.video_description || tv.title || '';
                    const targetNames = targetFbPages.map((p) => p.page_name);

                    try {
                        // 0. Ensure this TikTok video also appears in Manage Post's TikTok list if not already synced
                        if (!alreadySyncedTikTokIds.has(videoId)) {
                            await this.recordSyncedTikTokPost(ttPage, tv, params.storeId);
                            alreadySyncedTikTokIds.add(videoId);
                        }

                        // 1. Download no-watermark MP4 video from TikTok & host in Supabase Storage
                        let hostedVideoUrl: string | null = null;
                        let videoDownloadWarning: string | null = null;
                        try {
                            hostedVideoUrl = await this.downloadAndStoreTikTokVideo(videoId, shareUrl, ttPage.username);
                        } catch (dlErr: any) {
                            videoDownloadWarning = dlErr.message;
                            this.logger.warn(
                                `[TikTokCrosspost] MP4 download failed for TikTok video ${videoId}: ${dlErr.message}`
                            );
                        }

                        // 2. Generate fresh Facebook Reel Title, Caption & Hashtags via AI Agent Provider & Model
                        const aiPost = await this.aiService.generateFacebookReelFromTikTok({
                            tiktokTitle: tv.title || '',
                            tiktokCaption: ttCaption,
                            tiktokAccountName: ttPage.page_name,
                            targetFacebookPages: targetNames,
                            coverImageUrl: tv.cover_image_url || undefined,
                            customInstructions: config.aiInstructions,
                            storeId: params.storeId,
                        });

                        const hashtagArray = (aiPost.hashtags || '')
                            .split(/\s+/)
                            .map((h) => h.trim())
                            .filter(Boolean)
                            .map((h) => (h.startsWith('#') ? h : `#${h}`));

                        // If MP4 could not be downloaded, force save as draft with a clear warning so human can upload video
                        const effectiveMode: TikTokPublishMode = hostedVideoUrl ? config.publishMode : 'draft';

                        // 3. Determine schedule time if publishMode === 'schedule'
                        let scheduledAt: string | undefined;
                        let scheduleReason: string | undefined;

                        if (effectiveMode === 'schedule') {
                            const combinedMetrics: PagePerformanceMetric[] = [];
                            for (const fbPage of targetFbPages) {
                                if (!fbAnalyticsCache.has(fbPage.id)) {
                                    const pageMetrics = await this.fbPublisher.fetchPageAnalytics(
                                        fbPage.page_id,
                                        fbPage.access_token
                                    );
                                    fbAnalyticsCache.set(fbPage.id, pageMetrics);
                                }
                                combinedMetrics.push(...(fbAnalyticsCache.get(fbPage.id) || []));
                            }

                            const schedResult = await this.aiService.chooseOptimalScheduleTime({
                                metrics: combinedMetrics,
                                occupiedScheduledIso,
                                targetFacebookPages: targetNames,
                                reelTitle: aiPost.title,
                                timezoneOffsetMinutes: 345, // Asia/Kathmandu (UTC+5:45)
                                storeId: params.storeId,
                            });

                            scheduledAt = schedResult.scheduledAt;
                            scheduleReason = schedResult.reason;
                            occupiedScheduledIso.push(scheduledAt);
                        }

                        // 4. Create the Facebook Reel post in Manage Post (social_posts + social_post_targets)
                        const platformContent: Record<string, any> = {
                            facebook: {
                                title: aiPost.title,
                                caption: aiPost.caption,
                                hashtags: hashtagArray.join(' '),
                                postFormat: 'reel',
                            },
                            is_synced: false,
                            origin: 'tiktok_auto_crosspost',
                            auto_crosspost: true,
                            post_format: 'reel',
                            reel_title: aiPost.title,
                            source_tiktok_video_id: videoId,
                            source_tiktok_account: ttPage.page_name,
                            source_tiktok_page_id: ttPage.id,
                            source_tiktok_url: shareUrl || null,
                            source_tiktok_cover_url: tv.cover_image_url || null,
                            source_tiktok_caption: ttCaption,
                            ai_provider: aiPost.provider,
                            ai_model: aiPost.model,
                            ai_generated: aiPost.success,
                            ai_note: aiPost.message || null,
                            ai_schedule_reason: scheduleReason || null,
                            video_download_warning: videoDownloadWarning,
                        };

                        const createdPost = await this.publishingService.createPost(
                            {
                                caption: aiPost.caption,
                                hashtags: hashtagArray,
                                mediaUrl: hostedVideoUrl || tv.cover_image_url || undefined,
                                mediaType: hostedVideoUrl ? 'video' : 'video',
                                targets: targetFbPages.map((fb) => ({
                                    pageId: fb.id,
                                    platform: 'facebook',
                                })),
                                platformContent,
                                scheduledAt: effectiveMode === 'schedule' ? scheduledAt : undefined,
                                action: effectiveMode === 'draft' ? 'draft' : 'publish',
                            },
                            params.storeId
                        );

                        // Mark TikTok video ID as processed so it's never duplicated
                        alreadyCrosspostedIds.add(videoId);
                        logEntry.createdPosts++;

                        logEntry.details.push({
                            tiktokAccount: ttPage.page_name,
                            tiktokVideoId: videoId,
                            targetPages: targetNames,
                            mode: effectiveMode,
                            status:
                                effectiveMode === 'publish'
                                    ? 'published'
                                    : effectiveMode === 'schedule'
                                    ? 'scheduled'
                                    : 'draft',
                            postId: createdPost?.id,
                            scheduledAt,
                            scheduleReason,
                            error: videoDownloadWarning || undefined,
                        });

                        this.logger.log(
                            `[TikTokCrosspost] ✅ Processed TikTok video ${videoId} → FB Reel post ${createdPost?.id} (mode=${effectiveMode}, targets=${targetNames.join(', ')})`
                        );
                    } catch (vidErr: any) {
                        const msg = `Video ${videoId} (${ttPage.page_name}): ${vidErr.message}`;
                        this.logger.error(`[TikTokCrosspost] ${msg}`);
                        logEntry.errors.push(msg);
                        logEntry.details.push({
                            tiktokAccount: ttPage.page_name,
                            tiktokVideoId: videoId,
                            targetPages: targetNames,
                            mode: config.publishMode,
                            status: 'error',
                            error: vidErr.message,
                        });
                    }
                }
            }

            // Persist updated processedVideoIds & lastSyncAt
            config.processedVideoIds = Array.from(alreadyCrosspostedIds).slice(-500);
            const summaryStatus =
                logEntry.createdPosts > 0
                    ? `Created ${logEntry.createdPosts} Reel post(s) from ${logEntry.foundNewVideos} new TikTok video(s)`
                    : logEntry.errors.length > 0
                    ? `Completed with ${logEntry.errors.length} issue(s)`
                    : `Checked ${logEntry.checkedAccounts} TikTok account(s) — no new videos`;

            await this.updateLastSyncState(config, summaryStatus, params.storeId);
            await this.appendLog(logEntry, params.storeId);
            return logEntry;
        } catch (err: any) {
            this.logger.error(`[TikTokCrosspost] Sync fatal error: ${err.message}`);
            logEntry.errors.push(err.message);
            await this.appendLog(logEntry, params.storeId);
            return logEntry;
        } finally {
            this.runningStores.delete(storeKey);
        }
    }

    private async updateLastSyncState(config: TikTokCrosspostConfig, status: string, storeId?: string) {
        const updated: TikTokCrosspostConfig = {
            ...config,
            lastSyncAt: new Date().toISOString(),
            lastSyncStatus: status,
        };
        await this.settingsService.setSetting(CONFIG_KEY, JSON.stringify(updated), storeId);
    }

    /* ─────────────────── TikTok API & Token Refresh ─────────────────── */

    private getTikTokClientKey(): string {
        return (process.env.TIKTOK_CLIENT_KEY || 'sbaw0vxyrl88absiib').trim();
    }

    private getTikTokClientSecret(): string {
        return (process.env.TIKTOK_CLIENT_SECRET || 'FsLSzB4m3It73dZZOyJ5LZ3IeAbtiX06').trim();
    }

    private async refreshTikTokAccessToken(ttPage: any): Promise<string> {
        if (!ttPage.tiktok_refresh_token) {
            throw new Error('TikTok token expired and no refresh token is available. Please reconnect TikTok in Settings → Integrations.');
        }

        this.logger.log(`[TikTokCrosspost] Refreshing TikTok OAuth token for "${ttPage.page_name}"...`);
        const body = new URLSearchParams({
            client_key: this.getTikTokClientKey(),
            client_secret: this.getTikTokClientSecret(),
            grant_type: 'refresh_token',
            refresh_token: ttPage.tiktok_refresh_token,
        });

        const res = await axios.post('https://open.tiktokapis.com/v2/oauth/token/', body.toString(), {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            timeout: 20000,
        });

        const raw = res.data || {};
        const tokenData = (raw.access_token ? raw : raw.data) || {};
        if (!tokenData.access_token) {
            const detail = raw.error_description || raw.error?.message || raw.error || 'Token refresh failed';
            throw new Error(`TikTok token refresh failed (${detail}). Please reconnect TikTok.`);
        }

        const newAccessToken: string = tokenData.access_token;
        const newRefreshToken: string = tokenData.refresh_token || ttPage.tiktok_refresh_token;
        const expiresInSec = Number(tokenData.expires_in) || 86400;
        const refreshExpiresInSec = Number(tokenData.refresh_expires_in) || 365 * 86400;

        await this.supabase
            .from('pages')
            .update({
                access_token: newAccessToken,
                tiktok_refresh_token: newRefreshToken,
                tiktok_token_expires_at: new Date(Date.now() + expiresInSec * 1000).toISOString(),
                tiktok_refresh_expires_at: new Date(Date.now() + refreshExpiresInSec * 1000).toISOString(),
                updated_at: new Date().toISOString(),
            })
            .eq('id', ttPage.id);

        ttPage.access_token = newAccessToken;
        ttPage.tiktok_refresh_token = newRefreshToken;
        this.logger.log(`[TikTokCrosspost] ✅ Refreshed TikTok token for "${ttPage.page_name}".`);
        return newAccessToken;
    }

    private async fetchTikTokVideosWithRefresh(ttPage: any): Promise<any[]> {
        let token = ttPage.access_token;

        // Proactively refresh if token expires within 10 minutes
        if (ttPage.tiktok_token_expires_at) {
            const expMs = new Date(ttPage.tiktok_token_expires_at).getTime();
            if (!isNaN(expMs) && expMs - Date.now() < 10 * 60 * 1000 && ttPage.tiktok_refresh_token) {
                try {
                    token = await this.refreshTikTokAccessToken(ttPage);
                } catch (e: any) {
                    this.logger.warn(`[TikTokCrosspost] Proactive refresh warning: ${e.message}`);
                }
            }
        }

        const callVideoList = async (accessToken: string) => {
            const url =
                'https://open.tiktokapis.com/v2/video/list/?fields=id,create_time,title,video_description,duration,cover_image_url,embed_link,share_url,view_count,like_count,comment_count,share_count';
            const res = await axios.post(
                url,
                { max_count: 20 },
                {
                    headers: {
                        Authorization: `Bearer ${accessToken}`,
                        'Content-Type': 'application/json',
                    },
                    timeout: 25000,
                }
            );
            const errCode = res.data?.error?.code;
            if (errCode && errCode !== 'ok') {
                const err: any = new Error(res.data?.error?.message || `TikTok API error: ${errCode}`);
                err.ttCode = errCode;
                throw err;
            }
            return res.data?.data?.videos || [];
        };

        try {
            return await callVideoList(token);
        } catch (err: any) {
            const isAuthErr =
                err.response?.status === 401 ||
                err.ttCode === 'access_token_invalid' ||
                err.response?.data?.error?.code === 'access_token_invalid';
            if (isAuthErr && ttPage.tiktok_refresh_token) {
                const refreshed = await this.refreshTikTokAccessToken(ttPage);
                return await callVideoList(refreshed);
            }
            throw new Error(err.response?.data?.error?.message || err.message);
        }
    }

    /* ─────────────────── TikTok MP4 Resolution & Supabase Upload ─────────────────── */

    private async downloadAndStoreTikTokVideo(
        videoId: string,
        shareUrl: string,
        username?: string
    ): Promise<string> {
        const candidatePageUrl =
            shareUrl ||
            (username
                ? `https://www.tiktok.com/@${username.replace(/^@/, '')}/video/${videoId}`
                : `https://www.tiktok.com/@tiktok/video/${videoId}`);

        const BROWSER_UA =
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

        interface Mp4Candidate {
            provider: string;
            url: string;
            referer?: string;
        }

        // Resolve candidate MP4 URLs across multiple independent cloud-friendly providers
        const tryDownloadCandidate = async (cand: Mp4Candidate): Promise<Buffer | null> => {
            try {
                const headers: Record<string, string> = { 'User-Agent': BROWSER_UA };
                if (cand.referer) headers.Referer = cand.referer;

                const dlRes = await axios.get(cand.url, {
                    responseType: 'arraybuffer',
                    timeout: 90000,
                    maxRedirects: 6,
                    maxContentLength: 200 * 1024 * 1024,
                    maxBodyLength: 200 * 1024 * 1024,
                    headers,
                });
                const buf = Buffer.from(dlRes.data);
                const ct = String(dlRes.headers['content-type'] || '').toLowerCase();
                const hasFtyp = buf.subarray(0, 64).includes(Buffer.from('ftyp'));
                const isVideoContent = ct.includes('video') || ct.includes('octet-stream') || hasFtyp;

                if (buf.length > 20_000 && isVideoContent && !ct.includes('text/html') && !ct.includes('audio/')) {
                    this.logger.log(
                        `[TikTokCrosspost] ✅ Downloaded ${(buf.length / (1024 * 1024)).toFixed(2)} MB MP4 via ${cand.provider} (video ${videoId})`
                    );
                    return buf;
                }
                this.logger.debug(
                    `[TikTokCrosspost] ${cand.provider} returned non-MP4 response (ct=${ct || 'none'}, bytes=${buf.length}, ftyp=${hasFtyp})`
                );
                return null;
            } catch (e: any) {
                this.logger.debug(`[TikTokCrosspost] ${cand.provider} binary download failed: ${e.response?.status || e.message}`);
                return null;
            }
        };

        const providerResolvers: Array<{ name: string; resolve: () => Promise<Mp4Candidate[]> }> = [
            // Provider 1: TikMate JSON REST API (cloud/Render-friendly, returns no-watermark HD MP4)
            {
                name: 'TikMate',
                resolve: async () => {
                    const res = await axios.post(
                        'https://api.tikmate.app/api/lookup',
                        new URLSearchParams({ url: candidatePageUrl }).toString(),
                        {
                            headers: {
                                'Content-Type': 'application/x-www-form-urlencoded',
                                'User-Agent': BROWSER_UA,
                                Accept: 'application/json',
                            },
                            timeout: 20000,
                        }
                    );
                    const d = res.data || {};
                    const out: Mp4Candidate[] = [];
                    if (d.success && d.token && d.id) {
                        out.push({
                            provider: 'TikMate (HD)',
                            url: `https://tikmate.app/download/${d.token}/${d.id}.mp4?hd=1`,
                            referer: 'https://tikmate.app/',
                        });
                        out.push({
                            provider: 'TikMate (SD)',
                            url: `https://tikmate.app/download/${d.token}/${d.id}.mp4`,
                            referer: 'https://tikmate.app/',
                        });
                    }
                    return out;
                },
            },
            // Provider 2: TikVideo / SnapCDN API (returns MP4 HD + direct TikTok CDN MP4)
            {
                name: 'TikVideo',
                resolve: async () => {
                    const res = await axios.post(
                        'https://tikvideo.app/api/ajaxSearch',
                        new URLSearchParams({ q: candidatePageUrl, lang: 'en' }).toString(),
                        {
                            headers: {
                                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                                Origin: 'https://tikvideo.app',
                                Referer: 'https://tikvideo.app/en',
                                'X-Requested-With': 'XMLHttpRequest',
                                'User-Agent': BROWSER_UA,
                            },
                            timeout: 20000,
                        }
                    );
                    const html = String(res.data?.data || '');
                    const anchors = [...html.matchAll(/<a[^>]+href="(https:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
                    const out: Mp4Candidate[] = [];
                    // Prioritize HD MP4, then other MP4 links, explicitly excluding MP3 audio
                    const sorted = anchors
                        .map(([, href, rawLabel]) => ({
                            href,
                            label: rawLabel.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().toLowerCase(),
                        }))
                        .filter((a) => !a.label.includes('mp3') && !a.href.includes('.mp3') && (a.label.includes('mp4') || a.href.includes('snapcdn') || a.href.includes('tiktokcdn')))
                        .sort((a, b) => (b.label.includes('hd') ? 1 : 0) - (a.label.includes('hd') ? 1 : 0));

                    for (const item of sorted) {
                        out.push({
                            provider: `TikVideo (${item.label || 'mp4'})`,
                            url: item.href,
                            referer: 'https://tikvideo.app/',
                        });
                    }
                    return out;
                },
            },
            // Provider 3: SSSTik / TikCDN (token fetch + no-watermark download)
            {
                name: 'SSSTik',
                resolve: async () => {
                    const home = await axios.get('https://ssstik.io/en', {
                        headers: { 'User-Agent': BROWSER_UA },
                        timeout: 15000,
                    });
                    const ttMatch = String(home.data || '').match(/s_tt\s*=\s*'([^']+)'/);
                    if (!ttMatch) return [];
                    const res = await axios.post(
                        'https://ssstik.io/abc?url=dl',
                        new URLSearchParams({ id: candidatePageUrl, locale: 'en', tt: ttMatch[1] }).toString(),
                        {
                            headers: {
                                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                                Origin: 'https://ssstik.io',
                                Referer: 'https://ssstik.io/en',
                                'User-Agent': BROWSER_UA,
                            },
                            timeout: 20000,
                        }
                    );
                    const html = String(res.data || '');
                    const anchors = [...html.matchAll(/<a[^>]+href="(https:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
                    const out: Mp4Candidate[] = [];
                    for (const [, href, rawLabel] of anchors) {
                        const label = rawLabel.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
                        if (label.includes('mp3') || href.includes('/m/')) continue;
                        if (href.includes('tikcdn') || label.includes('watermark') || label.includes('download')) {
                            out.push({
                                provider: 'SSSTik',
                                url: href,
                                referer: 'https://ssstik.io/',
                            });
                        }
                    }
                    return out;
                },
            },
            // Provider 4: TikWM with full browser XHR headers
            {
                name: 'TikWM',
                resolve: async () => {
                    const res = await axios.post(
                        'https://www.tikwm.com/api/',
                        new URLSearchParams({ url: candidatePageUrl, hd: '1' }).toString(),
                        {
                            headers: {
                                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                                Accept: 'application/json, text/javascript, */*; q=0.01',
                                'X-Requested-With': 'XMLHttpRequest',
                                Origin: 'https://www.tikwm.com',
                                Referer: 'https://www.tikwm.com/',
                                'User-Agent': BROWSER_UA,
                            },
                            timeout: 20000,
                        }
                    );
                    const data = res.data?.data;
                    const out: Mp4Candidate[] = [];
                    if (res.data?.code === 0 && data) {
                        for (const u of [data.hdplay, data.play, data.wmplay]) {
                            if (typeof u === 'string' && u.startsWith('http')) {
                                out.push({ provider: 'TikWM', url: u, referer: 'https://www.tikwm.com/' });
                            }
                        }
                    }
                    return out;
                },
            },
        ];

        // Optional Provider 5: RapidAPI TikTok downloader if TIKTOK_RAPIDAPI_KEY env var is configured
        if (process.env.TIKTOK_RAPIDAPI_KEY) {
            providerResolvers.unshift({
                name: 'RapidAPI-TikTok',
                resolve: async () => {
                    const host = process.env.TIKTOK_RAPIDAPI_HOST || 'tiktok-video-no-watermark2.p.rapidapi.com';
                    const res = await axios.get(`https://${host}/`, {
                        params: { url: candidatePageUrl, hd: 1 },
                        headers: {
                            'X-RapidAPI-Key': process.env.TIKTOK_RAPIDAPI_KEY!,
                            'X-RapidAPI-Host': host,
                        },
                        timeout: 20000,
                    });
                    const data = res.data?.data;
                    const out: Mp4Candidate[] = [];
                    if (data) {
                        for (const u of [data.hdplay, data.play, data.wmplay]) {
                            if (typeof u === 'string' && u.startsWith('http')) {
                                out.push({ provider: 'RapidAPI-TikTok', url: u });
                            }
                        }
                    }
                    return out;
                },
            });
        }

        // Waterfall: try each provider in order until we obtain a verified MP4 binary
        let videoBuffer: Buffer | null = null;
        const providerErrors: string[] = [];

        for (const p of providerResolvers) {
            try {
                this.logger.log(`[TikTokCrosspost] Trying ${p.name} to resolve MP4 for video ${videoId}...`);
                const candidates = await p.resolve();
                if (!candidates || candidates.length === 0) {
                    providerErrors.push(`${p.name}: no MP4 URL`);
                    continue;
                }
                for (const cand of candidates) {
                    const buf = await tryDownloadCandidate(cand);
                    if (buf) {
                        videoBuffer = buf;
                        break;
                    }
                }
                if (videoBuffer) break;
                providerErrors.push(`${p.name}: download failed`);
            } catch (err: any) {
                const status = err.response?.status ? `HTTP ${err.response.status}` : err.message;
                providerErrors.push(`${p.name}: ${status}`);
                this.logger.debug(`[TikTokCrosspost] ${p.name} resolver failed: ${status}`);
            }
        }

        if (!videoBuffer) {
            throw new Error(
                `Could not download MP4 for TikTok video (${providerErrors.join('; ')}). Saved as Draft so you can attach the video manually.`
            );
        }

        // Upload permanent MP4 to Supabase Storage ('content' bucket) so Facebook Reels & preview both work reliably
        const fileName = `tiktok_reel_${videoId}_${Date.now()}.mp4`;
        this.logger.log(
            `[TikTokCrosspost] Uploading ${(videoBuffer.length / (1024 * 1024)).toFixed(2)} MB MP4 to Supabase Storage (${fileName})...`
        );
        const publicUrl = await supabaseService.uploadFile(videoBuffer, fileName, 'video/mp4', 'content');
        return publicUrl;
    }

    /**
     * Also record a newly found TikTok video into social_posts so Manage Post stays synced with TikTok
     */
    private async recordSyncedTikTokPost(ttPage: any, tv: any, storeId?: string) {
        try {
            const caption = tv.video_description || tv.title || '';
            const createdIso = tv.create_time
                ? new Date(Number(tv.create_time) * 1000).toISOString()
                : new Date().toISOString();

            const insertPayload: any = {
                caption,
                media_url: tv.cover_image_url || null,
                media_type: 'video',
                status: 'published',
                platform_content: {
                    is_synced: true,
                    origin: 'platform_sync',
                    share_url: tv.share_url || null,
                },
                created_at: createdIso,
                updated_at: createdIso,
            };
            if (storeId) insertPayload.store_id = storeId;

            const { data: newPost, error } = await this.supabase
                .from('social_posts')
                .insert(insertPayload)
                .select()
                .single();

            if (!error && newPost) {
                await this.supabase.from('social_post_targets').insert({
                    post_id: newPost.id,
                    page_id: ttPage.id,
                    platform: 'tiktok',
                    page_name: ttPage.page_name,
                    status: 'success',
                    platform_post_id: String(tv.id),
                    published_at: createdIso,
                    ...(storeId ? { store_id: storeId } : {}),
                });
            }
        } catch (err: any) {
            this.logger.debug(`[TikTokCrosspost] Record synced TikTok video warning: ${err.message}`);
        }
    }
}
