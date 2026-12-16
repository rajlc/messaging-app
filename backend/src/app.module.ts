import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { WebhooksController } from './messaging/webhooks.controller';
import { FacebookController } from './messaging/facebook.controller';
import { ConversationsController } from './messaging/conversations.controller';
import { MessagesController } from './messaging/messages.controller';
import { ConfigModule } from '@nestjs/config';

import { TemplatesController } from './templates/templates.controller';
import { SettingsModule } from './settings/settings.module';
import { CommentsModule } from './comments/comments.module';

import { LogisticsModule } from './logistics/logistics.module';

import { PagesController } from './messaging/pages/pages.controller';
import { UsersModule } from './users/users.module';
import { AuthModule } from './auth/auth.module';
import { UploadController } from './messaging/upload.controller';

import { OrdersModule } from './orders/orders.module';
import { MessagingModule } from './messaging/messaging.module';
import { TemplatesModule } from './templates/templates.module';
import { SocketModule } from './socket/socket.module';
import { AdsManagementModule } from './ads-management/ads-management.module';
import { SettlementsModule } from './settlements/settlements.module';
import { RiderInventoryModule } from './rider-inventory/rider-inventory.module';
import { PublishingModule } from './publishing/publishing.module';
import { MarketplaceModule } from './marketplace/marketplace.module';
import { KeepAliveModule } from './keep-alive/keep-alive.module';
import { GrowthModule } from './growth/growth.module';
import { SuperadminModule } from './superadmin/superadmin.module';
import { ShopInventoryModule } from './shop-inventory/shop-inventory.module';

import { AppService } from './app.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    SettingsModule,
    CommentsModule,
    LogisticsModule,
    UsersModule,
    AuthModule,
    SuperadminModule,
    ShopInventoryModule,
    OrdersModule,
    MessagingModule,
    TemplatesModule,
    SocketModule,
    AdsManagementModule,
    SettlementsModule,
    RiderInventoryModule,
    PublishingModule,
    MarketplaceModule,
    KeepAliveModule,
    GrowthModule,
  ],
  controllers: [
    AppController,
    TemplatesController,
  ],
  providers: [AppService],
})
export class AppModule { }
