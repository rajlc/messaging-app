import { Module } from '@nestjs/common';
import { ShopInventoryController } from './shop-inventory.controller';
import { ShopInventoryService } from './shop-inventory.service';
import { ShopOperationsService } from './shop-operations.service';
import { ShopFinanceService } from './shop-finance.service';
import { ShopAiService } from './shop-ai.service';

@Module({
    controllers: [ShopInventoryController],
    providers: [ShopInventoryService, ShopOperationsService, ShopFinanceService, ShopAiService],
    exports: [ShopInventoryService, ShopOperationsService, ShopFinanceService, ShopAiService],
})
export class ShopInventoryModule { }
