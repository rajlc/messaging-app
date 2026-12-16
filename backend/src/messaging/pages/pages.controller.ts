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
        const pages = await supabaseService.getPages(req.user?.store_id);
        return pages.map(p => ({
            ...p,
            isOnline: PagesController.isProfileOnline(p.page_id)
        }));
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

        const page = await supabaseService.createPage({
            platform: platform,
            pageName: pageName,
            pageId: cleanPageId,
            accessToken: cleanAccessToken || 'none',
            storeId: req.user?.store_id,
        });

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

    // In-memory cache for online marketplace profiles (profileId -> lastActiveTimestamp)
    public static onlineMarketplaceProfiles = new Map<string, number>();
    public static pendingMarketplaceSends = new Map<string, Array<{ recipientId: string; text: string; messageId: string }>>();

    public static isProfileOnline(profileId: string): boolean {
        const lastActive = this.onlineMarketplaceProfiles.get(profileId);
        if (!lastActive) return false;
        // Consider online if active within last 25 seconds
        return (Date.now() - lastActive) < 25000;
    }

    @Post('heartbeat')
    async registerHeartbeat(@Body() body: { pageId: string; platform: string }) {
        if (body.pageId && body.platform === 'facebook_marketplace') {
            PagesController.onlineMarketplaceProfiles.set(body.pageId, Date.now());
            return { success: true, status: 'acknowledged' };
        }
        return { success: false, error: 'Invalid profile or platform' };
    }

    @Get('pending-messages/:pageId')
    getPendingMessages(@Param('pageId') pageId: string) {
        const queue = PagesController.pendingMarketplaceSends.get(pageId) || [];
        return queue;
    }

    @Post('pending-messages/sent')
    markMessageSent(@Body() body: { pageId: string; messageId: string }) {
        const queue = PagesController.pendingMarketplaceSends.get(body.pageId) || [];
        const filtered = queue.filter(m => m.messageId !== body.messageId);
        PagesController.pendingMarketplaceSends.set(body.pageId, filtered);
        return { success: true };
    }
}
