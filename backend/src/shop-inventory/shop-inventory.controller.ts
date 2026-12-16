import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards, Request, BadRequestException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { StoreUserGuard } from '../auth/store-user.guard';
import { ShopInventoryService } from './shop-inventory.service';
import { ShopOperationsService } from './shop-operations.service';
import { ShopFinanceService } from './shop-finance.service';
import { ShopAiService } from './shop-ai.service';

@UseGuards(AuthGuard('jwt'), StoreUserGuard)
@Controller('api/shop')
export class ShopInventoryController {
    constructor(
        private readonly shopService: ShopInventoryService,
        private readonly opsService: ShopOperationsService,
        private readonly financeService: ShopFinanceService,
        private readonly aiService: ShopAiService,
    ) { }

    private getStoreId(req: any): string {
        if (!req.user?.store_id) {
            throw new BadRequestException('No store associated with this account');
        }
        return req.user.store_id;
    }

    // ─── Locations (Main Warehouse + Shop Branches) ─────────────────────────────

    @Get('locations')
    async getLocations(@Request() req) {
        return this.shopService.getLocations(this.getStoreId(req), req.user);
    }

    @Post('locations')
    async createLocation(@Request() req, @Body() body: any) {
        return this.shopService.createLocation(this.getStoreId(req), req.user, body);
    }

    @Patch('locations/:id')
    async updateLocation(@Request() req, @Param('id') id: string, @Body() body: any) {
        return this.shopService.updateLocation(this.getStoreId(req), req.user, id, body);
    }

    @Delete('locations/:id')
    async deleteLocation(@Request() req, @Param('id') id: string) {
        return this.shopService.deleteLocation(this.getStoreId(req), req.user, id);
    }

    // ─── Products & Multi-Location Stock ────────────────────────────────────────

    @Get('products')
    async getProducts(
        @Request() req,
        @Query('search') search?: string,
        @Query('locationId') locationId?: string,
        @Query('lowStockOnly') lowStockOnly?: string,
    ) {
        return this.shopService.getProducts(this.getStoreId(req), req.user, {
            search,
            locationId,
            lowStockOnly: lowStockOnly === 'true',
        });
    }

    @Post('products')
    async createProduct(@Request() req, @Body() body: any) {
        return this.shopService.createProduct(this.getStoreId(req), req.user, body);
    }

    @Post('products/upload-image')
    async uploadProductImage(@Request() req, @Body() body: { imageBase64: string; mimeType?: string }) {
        if (!body.imageBase64) throw new BadRequestException('imageBase64 is required');
        const imageUrl = await this.shopService.uploadProductImage(this.getStoreId(req), body.imageBase64, body.mimeType || 'image/jpeg');
        return { success: true, image_url: imageUrl };
    }

    @Get('products/next-code')
    async getNextProductCode(@Request() req) {
        const product_code = await this.shopService.generateUniqueProductCode(this.getStoreId(req));
        return { product_code };
    }

    @Patch('products/:id')
    async updateProduct(@Request() req, @Param('id') id: string, @Body() body: any) {
        return this.shopService.updateProduct(this.getStoreId(req), req.user, id, body);
    }

    @Delete('products/:id')
    async deleteProduct(@Request() req, @Param('id') id: string) {
        return this.shopService.deleteProduct(this.getStoreId(req), req.user, id);
    }

    // ─── Stock Adjustments & Immutable Stock Ledger ─────────────────────────────

    @Post('stock/adjust')
    async adjustStock(@Request() req, @Body() body: any) {
        return this.shopService.adjustStock(this.getStoreId(req), req.user, body);
    }

    @Get('ledger')
    async getLedger(
        @Request() req,
        @Query('locationId') locationId?: string,
        @Query('productId') productId?: string,
        @Query('movementType') movementType?: string,
        @Query('limit') limit?: string,
    ) {
        return this.shopService.getStockLedger(this.getStoreId(req), {
            locationId,
            productId,
            movementType,
            limit: limit ? parseInt(limit, 10) : 200,
        });
    }

    // ─── Customers (POS & Khata) ────────────────────────────────────────────────

    @Get('customers')
    async getCustomers(@Request() req, @Query('search') search?: string) {
        return this.opsService.getCustomers(this.getStoreId(req), search);
    }

    @Post('customers')
    async createCustomer(@Request() req, @Body() body: any) {
        return this.opsService.createCustomer(this.getStoreId(req), body);
    }

    // ─── Suppliers & Purchases (Stock-In) ───────────────────────────────────────

    @Get('suppliers')
    async getSuppliers(@Request() req) {
        return this.opsService.getSuppliers(this.getStoreId(req), req.user);
    }

    @Post('suppliers')
    async createSupplier(@Request() req, @Body() body: any) {
        return this.opsService.createSupplier(this.getStoreId(req), req.user, body);
    }

    @Get('purchases')
    async getPurchases(@Request() req) {
        return this.opsService.getPurchases(this.getStoreId(req), req.user);
    }

    @Post('purchases')
    async createPurchase(@Request() req, @Body() body: any) {
        return this.opsService.createPurchase(this.getStoreId(req), req.user, body);
    }

    // ─── POS Sales (Supermarket Fast Billing) ───────────────────────────────────

    @Get('sales')
    async getSales(
        @Request() req,
        @Query('locationId') locationId?: string,
        @Query('limit') limit?: string,
        @Query('todayOnly') todayOnly?: string,
    ) {
        return this.opsService.getSales(this.getStoreId(req), req.user, {
            locationId,
            limit: limit ? parseInt(limit, 10) : 200,
            todayOnly: todayOnly === 'true',
        });
    }

    @Post('sales')
    async createSale(@Request() req, @Body() body: any) {
        return this.opsService.createSale(this.getStoreId(req), req.user, body);
    }

    @Post('sales/:id/return')
    async returnSale(@Request() req, @Param('id') id: string) {
        return this.opsService.returnSale(this.getStoreId(req), req.user, id);
    }

    // ─── Stock Transfers (Main Warehouse <-> Branches) ──────────────────────────

    @Get('transfers')
    async getTransfers(@Request() req) {
        return this.opsService.getTransfers(this.getStoreId(req));
    }

    @Post('transfers')
    async createTransfer(@Request() req, @Body() body: any) {
        return this.opsService.createTransfer(this.getStoreId(req), req.user, body);
    }

    @Patch('transfers/:id/receive')
    async receiveTransfer(@Request() req, @Param('id') id: string) {
        return this.opsService.receiveTransfer(this.getStoreId(req), req.user, id);
    }

    @Patch('transfers/:id/cancel')
    async cancelTransfer(@Request() req, @Param('id') id: string) {
        return this.opsService.cancelTransfer(this.getStoreId(req), req.user, id);
    }

    // ─── Shop Dashboard & Profit Analytics ──────────────────────────────────────

    @Get('dashboard')
    async getDashboard(
        @Request() req,
        @Query('days') days?: string,
        @Query('locationId') locationId?: string,
    ) {
        return this.financeService.getDashboard(
            this.getStoreId(req),
            req.user,
            days ? parseInt(days, 10) : 30,
            locationId,
        );
    }

    // ─── Customer Khata (Udharo) ────────────────────────────────────────────────

    @Get('khata')
    async getKhataBook(@Request() req) {
        return this.financeService.getKhataBook(this.getStoreId(req));
    }

    @Post('khata/:customerId/payment')
    async recordCustomerPayment(@Request() req, @Param('customerId') customerId: string, @Body() body: any) {
        return this.financeService.recordCustomerPayment(this.getStoreId(req), req.user, customerId, body);
    }

    // ─── Daily Shop Expenses ────────────────────────────────────────────────────

    @Get('expenses')
    async getExpenses(@Request() req, @Query('locationId') locationId?: string) {
        return this.financeService.getExpenses(this.getStoreId(req), locationId);
    }

    @Post('expenses')
    async createExpense(@Request() req, @Body() body: any) {
        return this.financeService.createExpense(this.getStoreId(req), req.user, body);
    }

    @Delete('expenses/:id')
    async deleteExpense(@Request() req, @Param('id') id: string) {
        return this.financeService.deleteExpense(this.getStoreId(req), req.user, id);
    }

    // ─── Cashier Shifts & Day Closing ───────────────────────────────────────────

    @Get('shifts')
    async getShifts(@Request() req) {
        return this.financeService.getShifts(this.getStoreId(req));
    }

    @Post('shifts/open')
    async openShift(@Request() req, @Body() body: any) {
        return this.financeService.openShift(this.getStoreId(req), req.user, body);
    }

    @Post('shifts/:id/close')
    async closeShift(@Request() req, @Param('id') id: string, @Body() body: any) {
        return this.financeService.closeShift(this.getStoreId(req), req.user, id, body);
    }

    // ─── AI Shopkeeper Tools (Snap-to-Add, Ask Your Shop, Expiry/Dead-Stock Rescue) ─

    @Post('ai/scan-product')
    async scanProductPhoto(@Request() req, @Body() body: { imageBase64: string; mimeType?: string }) {
        return this.aiService.scanProductPhoto(this.getStoreId(req), req.user, body);
    }

    @Post('ai/ask')
    async askShopAssistant(@Request() req, @Body() body: { question: string }) {
        return this.aiService.askShopAssistant(this.getStoreId(req), req.user, body.question);
    }

    @Get('ai/rescue-insights')
    async getRescueInsights(@Request() req) {
        return this.aiService.getRescueInsights(this.getStoreId(req), req.user);
    }

    // ─── Store Management (Store Owners & Staff) ────────────────────────────────

    @Get('staff')
    async getShopStaff(@Request() req) {
        return this.shopService.getShopStaff(this.getStoreId(req));
    }

    @Post('staff')
    async createShopStaff(@Request() req, @Body() body: any) {
        return this.shopService.createShopStaff(this.getStoreId(req), req.user, body);
    }

    @Patch('staff/:id')
    async updateShopStaff(@Request() req, @Param('id') id: string, @Body() body: any) {
        return this.shopService.updateShopStaff(this.getStoreId(req), req.user, id, body);
    }

    @Delete('staff/:id')
    async deleteShopStaff(@Request() req, @Param('id') id: string) {
        return this.shopService.deleteShopStaff(this.getStoreId(req), req.user, id);
    }
}
