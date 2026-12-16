import { Controller, Get, Headers, Query, UnauthorizedException } from '@nestjs/common';
import { PublishingService } from './publishing.service';
import { TikTokCrosspostService } from './tiktok-crosspost.service';

/**
 * Public cron trigger endpoints — NO JWT required.
 * Can be called by external schedulers (cron-job.org, UptimeRobot, GitHub Actions)
 * in addition to the built-in NestJS background intervals.
 * Optionally protected via CRON_SECRET env variable (pass in `x-cron-secret` header or `?secret=` query param).
 */
@Controller('api/publish/cron')
export class PublishingCronController {
    constructor(
        private readonly publishingService: PublishingService,
        private readonly tiktokCrosspostService: TikTokCrosspostService,
    ) {}

    private verifySecret(headerSecret?: string, querySecret?: string) {
        const expectedSecret = process.env.CRON_SECRET;
        if (expectedSecret && headerSecret !== expectedSecret && querySecret !== expectedSecret) {
            throw new UnauthorizedException('Invalid cron secret');
        }
    }

    @Get('trigger')
    async cronTrigger(
        @Headers('x-cron-secret') headerSecret?: string,
        @Query('secret') querySecret?: string,
    ) {
        this.verifySecret(headerSecret, querySecret);
        await this.publishingService.checkAndPublishScheduledPosts();
        const tiktokSync = await this.tiktokCrosspostService.runScheduledAutoSyncForAllStores(false);
        return { ok: true, triggered: new Date().toISOString(), tiktokSync };
    }

    @Get('tiktok-sync')
    async cronTikTokSync(
        @Headers('x-cron-secret') headerSecret?: string,
        @Query('secret') querySecret?: string,
        @Query('force') force?: string,
    ) {
        this.verifySecret(headerSecret, querySecret);
        const result = await this.tiktokCrosspostService.runScheduledAutoSyncForAllStores(force === 'true');
        return { ok: true, triggered: new Date().toISOString(), ...result };
    }
}
