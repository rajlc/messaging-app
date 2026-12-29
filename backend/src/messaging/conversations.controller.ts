import { Controller, Get, Param, Query, UseGuards, Request, Post, Body } from '@nestjs/common';
import { supabaseService } from '../supabase/supabase.service';
import { AuthGuard } from '@nestjs/passport';
import { StoreUserGuard } from '../auth/store-user.guard';
import { MessagingGateway } from '../socket/messaging.gateway';
import { ConversationTriageService } from './conversation-triage.service';

@Controller('api/conversations')
export class ConversationsController {
    constructor(
        private messagingGateway: MessagingGateway,
        private conversationTriageService: ConversationTriageService
    ) {}

    /**
     * Get all conversations
     */
    @UseGuards(AuthGuard('jwt'), StoreUserGuard)
    @Get()
    async getConversations(
        @Request() req,
        @Query('limit') limit?: string,
        @Query('offset') offset?: string,
        @Query('customer_id') customerId?: string,
    ) {
        const limitNum = limit ? parseInt(limit) : 1000;
        const offsetNum = offset ? parseInt(offset) : 0;

        console.log('GET /api/conversations - User:', req.user ? `${req.user.username} (${req.user.role})` : 'No User');
        const conversations = await supabaseService.getConversations(limitNum, offsetNum, customerId, req.user);

        // Fetch all active triage statuses from settings
        let triageMap = new Map<string, any>();
        try {
            const { data: triageSettings } = await supabaseService.getClient()
                .from('settings')
                .select('key, value')
                .like('key', 'conv_triage_%');

            if (triageSettings) {
                for (const item of triageSettings) {
                    try {
                        const convId = item.key.replace('conv_triage_', '');
                        triageMap.set(convId, JSON.parse(item.value));
                    } catch { }
                }
            }
        } catch (err: any) {
            console.error('[ConversationsController] Failed to fetch triage cache:', err.message);
        }

        return conversations.map((conv: any) => {
            const triage = triageMap.get(conv.id) || null;
            return {
                ...conv,
                aiTriage: triage,
                aiTriageStatus: triage?.status || null
            };
        });
    }

    /**
     * Get or compute triage intelligence for a conversation
     */
    @Get(':id/triage')
    async getTriage(@Param('id') id: string) {
        let triage = await this.conversationTriageService.getConversationTriage(id);
        if (!triage) {
            triage = await this.conversationTriageService.analyzeConversation(id);
        } else {
            try {
                const latestMsg = await supabaseService.getLastMessages(id, 1);
                if (latestMsg && latestMsg.length > 0) {
                    const lastMsgTime = new Date(latestMsg[0].created_at).getTime();
                    const analyzedTime = triage.analyzed_at ? new Date(triage.analyzed_at).getTime() : 0;
                    if (lastMsgTime > (analyzedTime + 1000)) {
                        triage = await this.conversationTriageService.analyzeConversation(id);
                    }
                }
            } catch {
                // Return existing triage if refresh check fails
            }
        }
        return { success: true, data: triage };
    }

    /**
     * Force refresh triage summary and analysis
     */
    @Post(':id/triage/summary')
    async refreshTriage(@Param('id') id: string) {
        const triage = await this.conversationTriageService.analyzeConversation(id);
        this.messagingGateway.server.emit('conversationTriageUpdated', {
            conversationId: id,
            triage
        });
        return { success: true, data: triage };
    }

    /**
     * Mark conversation inquiry or issue as resolved / done
     */
    @Post(':id/triage/resolve')
    async resolveTriage(@Param('id') id: string) {
        const triage = await this.conversationTriageService.resolveConversation(id);
        this.messagingGateway.server.emit('conversationTriageUpdated', {
            conversationId: id,
            triage
        });
        return { success: true, data: triage };
    }

    /**
     * Get messages for a specific conversation
     */
    @UseGuards(AuthGuard('jwt'), StoreUserGuard)
    @Get(':id/messages')
    async getMessages(
        @Request() req,
        @Param('id') id: string,
        @Query('limit') limit?: string,
        @Query('offset') offset?: string,
    ) {
        const limitNum = limit ? parseInt(limit) : 10000;
        const offsetNum = offset ? parseInt(offset) : 0;

        const messages = await supabaseService.getMessages(id, limitNum, offsetNum, req.user?.store_id);
        return messages;
    }

    /**
     * Mark a conversation as read
     */
    @UseGuards(AuthGuard('jwt'), StoreUserGuard)
    @Post(':id/read')
    async markAsRead(@Request() req, @Param('id') id: string) {
        await supabaseService.markConversationAsRead(id);
        this.messagingGateway.emitToStore(req.user?.store_id, 'conversationRead', {
            conversationId: id,
            unreadCount: 0,
        });
        return { success: true };
    }

    /**
     * Sync/Update customer name for a conversation (scoped to user's store)
     */
    @UseGuards(AuthGuard('jwt'), StoreUserGuard)
    @Post('sync-name')
    async syncCustomerName(
        @Request() req,
        @Body() body: { customerId: string; customerName: string },
    ) {
        const { customerId, customerName } = body;
        if (!customerId || !customerName || customerName === 'Customer') {
            return { success: false, error: 'Invalid customer name or ID' };
        }

        const storeId = req.user?.store_id;

        try {
            let fetchQuery = supabaseService.getClient()
                .from('conversations')
                .select('id, customer_name')
                .eq('customer_id', customerId);
            if (storeId) {
                fetchQuery = fetchQuery.eq('store_id', storeId);
            }
            const { data: conv, error: fetchError } = await fetchQuery
                .order('last_message_at', { ascending: false })
                .limit(1)
                .maybeSingle();

            if (fetchError || !conv) {
                return { success: false, error: 'Conversation not found' };
            }

            // Prevent downgrading a real customer name
            if (conv.customer_name && conv.customer_name !== 'Customer' && conv.customer_name !== customerId) {
                return { success: true, message: 'Name already set, skipped update' };
            }

            const { error: updateError } = await supabaseService.getClient()
                .from('conversations')
                .update({ customer_name: customerName })
                .eq('id', conv.id);

            if (updateError) {
                console.error(`[Supabase] Failed to update customer name for ${customerId}:`, updateError.message);
                return { success: false, error: updateError.message };
            }

            console.log(`[Supabase] Synced customer name: ${customerId} -> "${customerName}" (store: ${storeId || 'global'})`);

            // Broadcast the update only to this vendor's store room
            this.messagingGateway.emitToStore(storeId, 'conversationNameUpdated', {
                conversationId: conv.id,
                customerId: customerId,
                customerName: customerName,
            });

            return { success: true };
        } catch (err: any) {
            console.error(`[Supabase] Exception in syncCustomerName:`, err.message);
            return { success: false, error: err.message };
        }
    }
}
