import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module';
import { MessagingModule } from '../messaging/messaging.module';
import { PublishingController } from './publishing.controller';
import { PublishingCronController } from './publishing.cron.controller';
import { PublishingService } from './publishing.service';
import { TikTokCrosspostService } from './tiktok-crosspost.service';
import { FacebookPublisher } from './publishers/facebook.publisher';
import { InstagramPublisher } from './publishers/instagram.publisher';
import { TikTokPublisher } from './publishers/tiktok.publisher';

@Module({
    imports: [SettingsModule, MessagingModule],
    controllers: [PublishingCronController, PublishingController],
    providers: [
        PublishingService,
        TikTokCrosspostService,
        FacebookPublisher,
        InstagramPublisher,
        TikTokPublisher,
    ],
    exports: [PublishingService, TikTokCrosspostService],
})
export class PublishingModule {}
