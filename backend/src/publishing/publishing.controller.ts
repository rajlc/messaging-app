import { Controller, Get, Post, Patch, Delete, Body, Param, UseGuards, Request } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { StoreUserGuard } from '../auth/store-user.guard';
import { PublishingService } from './publishing.service';
import { TikTokCrosspostService } from './tiktok-crosspost.service';
import { CreatePostDto, TikTokCrosspostConfig } from './publishing.types';

@UseGuards(AuthGuard('jwt'), StoreUserGuard)
@Controller('api/publish')
export class PublishingController {
    constructor(
        private readonly publishingService: PublishingService,
        private readonly tiktokCrosspostService: TikTokCrosspostService,
    ) {}

    @Get()
    async getPosts(@Request() req) {
        return await this.publishingService.getPosts(req.user?.store_id);
    }

    /* ─── TikTok → Facebook Reels Auto-Sync Settings & Trigger (declared BEFORE :id) ─── */

    @Get('tiktok-crosspost/settings')
    async getTikTokCrosspostSettings(@Request() req) {
        return await this.tiktokCrosspostService.getSettingsBundle(req.user?.store_id);
    }

    @Post('tiktok-crosspost/settings')
    async saveTikTokCrosspostSettings(@Request() req, @Body() body: Partial<TikTokCrosspostConfig>) {
        const config = await this.tiktokCrosspostService.saveConfig(body, req.user?.store_id);
        return { success: true, config };
    }

    @Post('tiktok-crosspost/sync-now')
    async triggerTikTokCrosspostSync(
        @Request() req,
        @Body() body?: { mode?: 'new' | 'latest_one' },
    ) {
        const mode = body?.mode === 'latest_one' ? 'latest_one' : 'new';
        const result = await this.tiktokCrosspostService.syncTikTokToFacebookReels({
            storeId: req.user?.store_id,
            trigger: mode === 'latest_one' ? 'test' : 'manual',
            mode,
        });
        return { success: true, result };
    }

    /* ─── Individual Post CRUD & Actions ─── */

    @Get(':id')
    async getPost(@Request() req, @Param('id') id: string) {
        return await this.publishingService.getPostById(id, req.user?.store_id);
    }

    @Post('create')
    async createPost(@Request() req, @Body() dto: CreatePostDto) {
        return await this.publishingService.createPost(dto, req.user?.store_id);
    }

    @Patch(':id')
    async updatePost(@Request() req, @Param('id') id: string, @Body() dto: CreatePostDto) {
        return await this.publishingService.updatePost(id, dto, req.user?.store_id);
    }

    @Post(':id/reschedule')
    async reschedulePost(
        @Param('id') id: string,
        @Body() body: { scheduledAt?: string | null; publishNow?: boolean },
    ) {
        return await this.publishingService.reschedulePost(id, body);
    }

    @Delete(':id')
    async deletePost(@Param('id') id: string) {
        return await this.publishingService.deletePost(id);
    }

    @Post(':id/retry')
    async retryPublish(@Param('id') id: string) {
        await this.publishingService.executePublishing(id);
        return await this.publishingService.getPostById(id);
    }

    @Post('sync')
    async syncPosts(@Body() body?: { pageId?: string; platform?: string }) {
        return await this.publishingService.syncExternalPosts(body?.pageId, body?.platform);
    }
}
