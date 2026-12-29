import { Controller, Get, Post, Delete, Patch, Body, Param, HttpException, HttpStatus, UseGuards, Request } from '@nestjs/common';
import { supabaseService } from '../../supabase/supabase.service';
import { FacebookService } from '../facebook.service';
import { AuthGuard } from '@nestjs/passport';
import { StoreUserGuard } from '../../auth/store-user.guard';
import axios from 'axios';

@UseGuards(AuthGuard('jwt'), StoreUserGuard)
@Controller('api/pages')
export class PagesController {
    constructor(private facebookService: FacebookService) { }

    @Get()
    async getPages(@Request() req) {
        const storeId = req.user?.store_id;
        const userId = req.user?.id;
        const isAdmin = String(req.user?.role || '').toLowerCase() === 'admin';
        const [pages, mktOwnersMap] = await Promise.all([
            supabaseService.getPages(storeId),
            supabaseService.getMarketplaceProfileOwnersMap(storeId),
        ]);

        // For facebook_marketplace profiles, show each logged-in user their own extension profile(s)
        // (and allow store admins to still see legacy unowned marketplace profiles until claimed).
        const visiblePages = pages.filter(p => {
            if (p.platform !== 'facebook_marketplace' || !userId) return true;
            const owner = mktOwnersMap.get(String(p.page_id));
            if (!owner) return isAdmin;
            return owner.userId === userId;
        });

        return visiblePages.map(p => {
            const owner = p.platform === 'facebook_marketplace' ? mktOwnersMap.get(String(p.page_id)) : undefined;
            return {
                ...p,
                isOnline: PagesController.isProfileOnline(p.page_id, storeId),
                ownerUserId: owner?.userId || null,
                ownerEmail: owner?.email || null,
            };
        });
    }

    @Post()
    async addPage(@Request() req, @Body() body: { pageId: string; accessToken?: string; platform?: string; pageName?: string }) {
        if (!body.pageId) {
            throw new HttpException('Page ID is required', HttpStatus.BAD_REQUEST);
        }

        const cleanPageId = body.pageId.trim();
        const cleanAccessToken = (body.accessToken || '').trim();
        const platform = body.platform || 'facebook';
        const isFacebookPage = platform === 'facebook';

        if (isFacebookPage && !cleanAccessToken) {
            throw new HttpException('Access Token is required for Facebook Pages', HttpStatus.BAD_REQUEST);
        }

        let pageName = body.pageName || 'Social Account';

        if (isFacebookPage) {
            const isValid = await this.facebookService.validatePageToken(cleanPageId, cleanAccessToken);
            if (!isValid) {
                throw new HttpException('Invalid Facebook Page ID or Access Token', HttpStatus.BAD_REQUEST);
            }

            if (!body.pageName) {
                try {
                    pageName = await this.facebookService.getPageName(cleanPageId, cleanAccessToken);
                } catch (error) {
                    console.warn('Could not fetch page name, using default');
                }
            }
        } else if (platform === 'instagram') {
            if (cleanAccessToken && cleanAccessToken !== 'none' && !body.pageName) {
                try {
                    let igData: any = null;
                    if (cleanAccessToken.startsWith('IG')) {
                        const igRes = await axios.get('https://graph.instagram.com/me', {
                            params: {
                                fields: 'id,username,name,profile_picture_url',
                                access_token: cleanAccessToken
                            }
                        });
                        igData = igRes.data;
                    } else {
                        const igRes = await axios.get(`https://graph.facebook.com/v21.0/${cleanPageId}`, {
                            params: {
                                fields: 'id,name,username,profile_picture_url',
                                access_token: cleanAccessToken
                            }
                        });
                        igData = igRes.data;
                    }

                    if (igData) {
                        pageName = igData.username ? `${igData.username} (${igData.name || 'Instagram'})` : (igData.name || pageName);
                    }
                } catch (err: any) {
                    console.warn('Could not fetch Instagram account name:', err.response?.data || err.message);
                }
            }
        } else if (!body.pageName) {
            pageName = `${platform.charAt(0).toUpperCase() + platform.slice(1)} Account (${cleanPageId})`;
        }

        if (platform === 'facebook_marketplace' && req.user?.store_id) {
            await supabaseService.claimOrphanMarketplaceData(cleanPageId, req.user.store_id);
        }

        const page = await supabaseService.createPage({
            platform: platform,
            pageName: pageName,
            pageId: cleanPageId,
            accessToken: cleanAccessToken || 'none',
            storeId: req.user?.store_id,
        });

        if (platform === 'facebook_marketplace') {
            if (req.user?.id) {
                await supabaseService.setMarketplaceProfileOwner(req.user?.store_id, cleanPageId, {
                    userId: req.user.id,
                    email: req.user.email,
                });
            }
            PagesController.markProfileOnline(cleanPageId, req.user?.store_id, req.user?.id);
        }

        return page;
    }

    @Delete(':id')
    async removePage(@Request() req, @Param('id') id: string) {
        return await supabaseService.deletePage(id, req.user?.store_id);
    }

    @Patch(':id')
    async updatePage(
        @Request() req,
        @Param('id') id: string,
        @Body() body: {
            is_ai_enabled?: boolean;
            custom_prompt?: string;
            cutoff_messages?: string;
            ai_max_message_count?: number;
            ai_cutoff_time_minutes?: number;
            is_ecommerce_ai_enabled?: boolean;
        }
    ) {
        return await supabaseService.updatePage(id, body, req.user?.store_id);
    }

    // In-memory cache for online marketplace profiles scoped by storeId:pageId
    public static onlineMarketplaceProfiles = new Map<string, { lastActive: number; userId?: string | null }>();
    public static pendingMarketplaceSends = new Map<string, Array<{ recipientId: string; text: string; messageId: string }>>();

    public static buildProfileScopeKey(pageId: string, storeId?: string | null): string {
        return `${storeId || 'global'}:${String(pageId || '').trim()}`;
    }

    public static markProfileOnline(pageId: string, storeId?: string | null, userId?: string | null): void {
        if (!pageId) return;
        const key = PagesController.buildProfileScopeKey(pageId, storeId);
        PagesController.onlineMarketplaceProfiles.set(key, { lastActive: Date.now(), userId: userId || null });
    }

    public static isProfileOnline(profileId: string, storeId?: string | null): boolean {
        if (!profileId) return false;
        const key = PagesController.buildProfileScopeKey(profileId, storeId);
        const entry = PagesController.onlineMarketplaceProfiles.get(key);
        if (!entry) return false;
        // Consider online if active within last 45 seconds (accommodates background Chrome timer throttling)
        return (Date.now() - entry.lastActive) < 45000;
    }

    public static enqueuePendingSend(
        storeId: string | null | undefined,
        pageId: string,
        item: { recipientId: string; text: string; messageId: string }
    ): void {
        const key = PagesController.buildProfileScopeKey(pageId, storeId);
        const queue = PagesController.pendingMarketplaceSends.get(key) || [];
        queue.push(item);
        PagesController.pendingMarketplaceSends.set(key, queue);
    }

    @Post('heartbeat')
    async registerHeartbeat(@Request() req, @Body() body: { pageId: string; platform: string; pageName?: string }) {
        if (body.pageId && body.platform === 'facebook_marketplace') {
            const storeId = req.user?.store_id;
            const userId = req.user?.id;
            const cleanPageId = String(body.pageId).trim();

            PagesController.markProfileOnline(cleanPageId, storeId, userId);

            if (userId) {
                await supabaseService.setMarketplaceProfileOwner(storeId, cleanPageId, {
                    userId,
                    email: req.user?.email,
                });
            }

            // Ensure page exists for this store (and claim any legacy orphan rows once)
            try {
                const existing = await supabaseService.getPageByFacebookId(cleanPageId, storeId);
                if (!existing) {
                    if (storeId) {
                        await supabaseService.claimOrphanMarketplaceData(cleanPageId, storeId);
                    }
                    await supabaseService.createPage({
                        platform: 'facebook_marketplace',
                        pageName: body.pageName || `Marketplace Profile (${cleanPageId})`,
                        pageId: cleanPageId,
                        accessToken: 'none',
                        storeId,
                    });
                }
            } catch (err: any) {
                console.warn('[Heartbeat] Auto-register page warning:', err?.message);
            }

            return {
                success: true,
                status: 'acknowledged',
                store_id: storeId || null,
                user_id: userId || null,
                pageId: cleanPageId,
            };
        }
        return { success: false, error: 'Invalid profile or platform' };
    }

    @Get('pending-messages/:pageId')
    getPendingMessages(@Request() req, @Param('pageId') pageId: string) {
        const key = PagesController.buildProfileScopeKey(pageId, req.user?.store_id);
        return PagesController.pendingMarketplaceSends.get(key) || [];
    }

    @Post('pending-messages/sent')
    markMessageSent(@Request() req, @Body() body: { pageId: string; messageId: string }) {
        const key = PagesController.buildProfileScopeKey(body.pageId, req.user?.store_id);
        const queue = PagesController.pendingMarketplaceSends.get(key) || [];
        const filtered = queue.filter(m => m.messageId !== body.messageId);
        PagesController.pendingMarketplaceSends.set(key, filtered);
        return { success: true };
    }
}
