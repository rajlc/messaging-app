import { Controller, Get, Post, Delete, Body, Param, UseInterceptors, UploadedFile, UseGuards, Request } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SettingsService } from './settings.service';
import { AuthGuard } from '@nestjs/passport';
import { StoreUserGuard } from '../auth/store-user.guard';

@UseGuards(AuthGuard('jwt'), StoreUserGuard)
@Controller('api/settings')
export class SettingsController {
    constructor(private readonly settingsService: SettingsService) { }

    @Get()
    async getSettings(@Request() req) {
        return this.settingsService.getAllSettings(req.user?.store_id);
    }

    @Post()
    async updateSettings(@Request() req, @Body() body: { [key: string]: string }) {
        const results = {};
        for (const [key, value] of Object.entries(body)) {
            results[key] = await this.settingsService.setSetting(key, value, req.user?.store_id);
        }
        return { success: true, results };
    }

    // ─── Pathao Parcel ────────────────────────────────────────────────────────────

    @Get('courier')
    async getCourierSettings(@Request() req) {
        const settings = await this.settingsService.getCourierSettings('pathao', req.user?.store_id);
        return settings || {};
    }

    @Post('courier')
    async saveCourierSettings(@Request() req, @Body() body: any) {
        try {
            const result = await this.settingsService.saveCourierSettings({ ...body, provider: 'pathao' }, req.user?.store_id);
            return { success: true, data: result };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    // ─── Pick & Drop ──────────────────────────────────────────────────────────────

    @Get('courier/pickdrop')
    async getPickDropSettings(@Request() req) {
        const settings = await this.settingsService.getCourierSettings('pickdrop', req.user?.store_id);
        return settings || {};
    }

    @Post('courier/pickdrop')
    async savePickDropSettings(@Request() req, @Body() body: any) {
        try {
            const result = await this.settingsService.saveCourierSettings({ ...body, provider: 'pickdrop' }, req.user?.store_id);
            return { success: true, data: result };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    // ─── Nepal Can Move (NCM) ──────────────────────────────────────────────────────

    @Get('courier/ncm')
    async getNcmSettings(@Request() req) {
        const settings = await this.settingsService.getCourierSettings('ncm', req.user?.store_id);
        return settings || {};
    }

    @Post('courier/ncm')
    async saveNcmSettings(@Request() req, @Body() body: any) {
        try {
            const result = await this.settingsService.saveCourierSettings({ ...body, provider: 'ncm' }, req.user?.store_id);
            return { success: true, data: result };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    // ─── Marketplace Products Catalog ──────────────────────────────────────────────

    @Get('marketplace-products')
    async getMarketplaceProducts() {
        return this.settingsService.getMarketplaceProducts();
    }

    @Delete('marketplace-products/:id')
    async deleteMarketplaceProduct(@Param('id') id: string) {
        try {
            await this.settingsService.deleteMarketplaceProduct(id);
            return { success: true };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    @Post('marketplace-products/clear')
    async clearMarketplaceProducts() {
        try {
            await this.settingsService.clearMarketplaceProducts();
            return { success: true };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    @Post('marketplace-products/upload')
    @UseInterceptors(FileInterceptor('file'))
    async uploadMarketplaceProducts(@UploadedFile() file: any) {
        if (!file) {
            return { success: false, error: 'No file uploaded' };
        }
        try {
            const result = await this.settingsService.importMarketplaceProducts(file.buffer);
            return { success: true, count: result?.length || 0 };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    // ─── Page Post Configs (Per-post AI instructions) ────────────────────────────

    @Get('post-configs/:pageId')
    async getPostConfigs(@Param('pageId') pageId: string) {
        return this.settingsService.getPostConfigsByPageId(pageId);
    }

    @Post('post-configs')
    async createPostConfig(@Body() body: { pageId: string; postId: string; label?: string; aiInstructions: string }) {
        try {
            const result = await this.settingsService.createPostConfig(body);
            return { success: true, data: result };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    @Post('post-configs/:id/update')
    async updatePostConfig(@Param('id') id: string, @Body() body: { label?: string; postId?: string; aiInstructions?: string; isActive?: boolean }) {
        try {
            const result = await this.settingsService.updatePostConfig(id, body);
            return { success: true, data: result };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    @Delete('post-configs/:id')
    async deletePostConfig(@Param('id') id: string) {
        try {
            await this.settingsService.deletePostConfig(id);
            return { success: true };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    // ─── Messages Retention Endpoints ─────────────────────────────────────────────

    @Get('messages-retention')
    async getMessageRetentionSettings() {
        try {
            const data = await this.settingsService.getMessageRetentionSettings();
            return { success: true, data };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    @Post('messages-retention')
    async saveMessageRetentionSettings(@Body() body: { auto_delete_enabled: boolean; auto_delete_days: number }) {
        try {
            const data = await this.settingsService.saveMessageRetentionSettings(body);
            return { success: true, data };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }

    @Post('messages-retention/delete-before-date')
    async deleteMessagesBeforeDate(@Body() body: { date: string }) {
        try {
            if (!body.date) {
                return { success: false, error: 'Date is required' };
            }
            const result = await this.settingsService.cleanupMessagesBeforeDate(body.date);
            return { success: true, data: result };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }
}

