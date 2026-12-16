import { Injectable, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { supabaseService } from '../supabase/supabase.service';

@Injectable()
export class ShopInventoryService {
    private get db() {
        return supabaseService.getClient();
    }

    private isAdminOrEditor(user: any): boolean {
        const role = user?.role?.toLowerCase();
        return role === 'admin' || role === 'editor';
    }

    private generateBarcode(): string {
        const randomDigits = Math.floor(100000000000 + Math.random() * 900000000000).toString();
        return randomDigits;
    }

    /**
     * Generate a guaranteed-unique Product ID per store (e.g. PRD-1001, PRD-1002...)
     */
    async generateUniqueProductCode(storeId: string): Promise<string> {
        const { data: rows } = await this.db
            .from('shop_products')
            .select('product_code')
            .eq('store_id', storeId)
            .not('product_code', 'is', null);

        let maxNum = 1000;
        const existingSet = new Set<string>();
        for (const r of rows || []) {
            if (r.product_code) {
                existingSet.add(r.product_code.toUpperCase());
                const m = /^PRD-(\d+)$/i.exec(r.product_code.trim());
                if (m) {
                    const num = parseInt(m[1], 10);
                    if (num > maxNum) maxNum = num;
                }
            }
        }

        let candidate = `PRD-${maxNum + 1}`;
        let tries = 0;
        while (existingSet.has(candidate.toUpperCase()) && tries < 100) {
            maxNum += 1;
            candidate = `PRD-${maxNum + 1}`;
            tries += 1;
        }
        return candidate;
    }

    /**
     * Upload compressed product image to Supabase Storage and return public URL
     */
    async uploadProductImage(storeId: string, base64Data: string, mimeType = 'image/jpeg'): Promise<string> {
        const cleanBase64 = base64Data.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
        const buffer = Buffer.from(cleanBase64, 'base64');
        const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
        const fileName = `shop-products/${storeId}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
        return supabaseService.uploadFile(buffer, fileName, mimeType, 'content');
    }

    /**
     * Ensure every vendor store has at least 1 default "Main Warehouse" location.
     */
    async ensureDefaultWarehouse(storeId: string) {
        const { data: existing } = await this.db
            .from('shop_locations')
            .select('*')
            .eq('store_id', storeId)
            .order('is_default', { ascending: false })
            .order('created_at', { ascending: true });

        if (existing && existing.length > 0) {
            return existing;
        }

        const { data: created, error } = await this.db
            .from('shop_locations')
            .insert({
                store_id: storeId,
                name: 'Main Warehouse',
                type: 'warehouse',
                is_default: true,
                is_active: true,
            })
            .select()
            .single();

        if (error) throw error;
        return [created];
    }

    // ─── LOCATIONS (Main Warehouse + Shop Branches) ─────────────────────────────

    async getLocations(storeId: string, user: any) {
        const locations = await this.ensureDefaultWarehouse(storeId);

        // Fetch stock levels to compute per-location stock count & value
        const { data: levels } = await this.db
            .from('shop_stock_levels')
            .select('location_id, quantity, product:shop_products(cost_price, selling_price)')
            .eq('store_id', storeId);

        const canSeeCost = this.isAdminOrEditor(user);
        const statsMap = new Map<string, { total_units: number; total_skus: number; stock_value_cost: number; stock_value_retail: number }>();

        for (const row of levels || []) {
            const qty = Number(row.quantity || 0);
            const prod: any = Array.isArray(row.product) ? row.product[0] : row.product;
            const cost = Number(prod?.cost_price || 0);
            const retail = Number(prod?.selling_price || 0);

            const curr = statsMap.get(row.location_id) || { total_units: 0, total_skus: 0, stock_value_cost: 0, stock_value_retail: 0 };
            curr.total_units += qty;
            if (qty > 0) curr.total_skus += 1;
            curr.stock_value_cost += qty * cost;
            curr.stock_value_retail += qty * retail;
            statsMap.set(row.location_id, curr);
        }

        return locations.map((loc: any) => {
            const stats = statsMap.get(loc.id) || { total_units: 0, total_skus: 0, stock_value_cost: 0, stock_value_retail: 0 };
            return {
                ...loc,
                total_units: stats.total_units,
                total_skus: stats.total_skus,
                stock_value_retail: stats.stock_value_retail,
                ...(canSeeCost ? { stock_value_cost: stats.stock_value_cost } : {}),
            };
        });
    }

    async createLocation(storeId: string, user: any, body: { name: string; type?: 'warehouse' | 'branch'; address?: string; phone?: string }) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can add locations');
        }
        if (!body.name?.trim()) {
            throw new BadRequestException('Location name is required');
        }

        const { data, error } = await this.db
            .from('shop_locations')
            .insert({
                store_id: storeId,
                name: body.name.trim(),
                type: body.type === 'warehouse' ? 'warehouse' : 'branch',
                address: body.address?.trim() || '',
                phone: body.phone?.trim() || '',
                is_default: false,
                is_active: true,
            })
            .select()
            .single();

        if (error) throw error;
        return data;
    }

    async updateLocation(storeId: string, user: any, id: string, body: any) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can update locations');
        }

        const payload: any = { updated_at: new Date().toISOString() };
        if (body.name !== undefined) payload.name = body.name.trim();
        if (body.type !== undefined) payload.type = body.type === 'warehouse' ? 'warehouse' : 'branch';
        if (body.address !== undefined) payload.address = body.address.trim();
        if (body.phone !== undefined) payload.phone = body.phone.trim();
        if (body.is_active !== undefined) payload.is_active = Boolean(body.is_active);

        const { data, error } = await this.db
            .from('shop_locations')
            .update(payload)
            .eq('id', id)
            .eq('store_id', storeId)
            .select()
            .single();

        if (error) throw error;
        return data;
    }

    async deleteLocation(storeId: string, user: any, id: string) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can delete locations');
        }

        const { data: loc } = await this.db
            .from('shop_locations')
            .select('id, is_default')
            .eq('id', id)
            .eq('store_id', storeId)
            .maybeSingle();

        if (!loc) throw new NotFoundException('Location not found');
        if (loc.is_default) throw new BadRequestException('Cannot delete the default Main Warehouse');

        const { error } = await this.db
            .from('shop_locations')
            .delete()
            .eq('id', id)
            .eq('store_id', storeId);

        if (error) throw error;
        return { success: true };
    }

    // ─── PRODUCTS & MULTI-LOCATION STOCK ────────────────────────────────────────

    async getProducts(storeId: string, user: any, filters?: { search?: string; locationId?: string; lowStockOnly?: boolean }) {
        const locations = await this.ensureDefaultWarehouse(storeId);
        const canSeeCost = this.isAdminOrEditor(user);

        let query = this.db
            .from('shop_products')
            .select('*')
            .eq('store_id', storeId)
            .eq('is_active', true)
            .order('created_at', { ascending: false });

        if (filters?.search?.trim()) {
            const q = filters.search.trim();
            query = query.or(`name.ilike.%${q}%,product_code.ilike.%${q}%,barcode.ilike.%${q}%,sku.ilike.%${q}%,category.ilike.%${q}%`);
        }

        const { data: products, error } = await query;
        if (error) throw error;

        const { data: levels } = await this.db
            .from('shop_stock_levels')
            .select('product_id, location_id, quantity')
            .eq('store_id', storeId);

        const locMap = new Map(locations.map((l: any) => [l.id, l]));
        const stockByProduct = new Map<string, Array<{ location_id: string; location_name: string; location_type: string; quantity: number }>>();

        for (const lvl of levels || []) {
            const loc: any = locMap.get(lvl.location_id);
            if (!loc) continue;
            const arr = stockByProduct.get(lvl.product_id) || [];
            arr.push({
                location_id: lvl.location_id,
                location_name: loc.name,
                location_type: loc.type,
                quantity: Number(lvl.quantity || 0),
            });
            stockByProduct.set(lvl.product_id, arr);
        }

        let enriched = (products || []).map((p: any) => {
            const breakdown = stockByProduct.get(p.id) || [];
            const totalStock = breakdown.reduce((sum, b) => sum + b.quantity, 0);
            const locationStock = filters?.locationId
                ? (breakdown.find(b => b.location_id === filters.locationId)?.quantity ?? 0)
                : totalStock;

            const result: any = {
                ...p,
                total_stock: totalStock,
                location_stock: locationStock,
                is_low_stock: locationStock <= Number(p.min_stock_alert || 0),
                stock_by_location: breakdown,
            };

            // Role-Based Cashier Privacy: hide purchase cost from non-admin/editor staff
            if (!canSeeCost) {
                delete result.cost_price;
            }
            return result;
        });

        if (filters?.lowStockOnly) {
            enriched = enriched.filter((p: any) => p.is_low_stock);
        }

        return enriched;
    }

    async createProduct(storeId: string, user: any, body: any) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can add products');
        }
        if (!body.name?.trim()) {
            throw new BadRequestException('Product name is required');
        }

        const productCode = body.product_code?.trim()
            ? body.product_code.trim().toUpperCase()
            : await this.generateUniqueProductCode(storeId);

        // Enforce no duplicate Product ID within this store
        const { data: dupCode } = await this.db
            .from('shop_products')
            .select('id')
            .eq('store_id', storeId)
            .eq('product_code', productCode)
            .maybeSingle();
        if (dupCode) {
            throw new BadRequestException(`Product ID "${productCode}" already exists in your store. Product IDs cannot be duplicated.`);
        }

        const barcode = body.barcode?.trim() || productCode;
        const sku = body.sku?.trim() || productCode;

        const { data: product, error } = await this.db
            .from('shop_products')
            .insert({
                store_id: storeId,
                product_code: productCode,
                name: body.name.trim(),
                sku,
                barcode,
                category: body.category?.trim() || 'General',
                brand: body.brand?.trim() || '',
                unit: body.unit?.trim() || 'pcs',
                cost_price: Number(body.cost_price || 0),
                selling_price: Number(body.selling_price || 0),
                wholesale_price: Number(body.wholesale_price || 0),
                tax_rate: Number(body.tax_rate || 0),
                min_stock_alert: Number(body.min_stock_alert ?? 5),
                expiry_date: body.expiry_date || null,
                image_url: body.image_url || '',
                created_by: user.id,
            })
            .select()
            .single();

        if (error) throw error;

        // If opening stock was provided, record it in stock_levels + immutable stock_ledger
        const openingQty = Number(body.opening_stock || 0);
        if (openingQty > 0) {
            let targetLocationId = body.location_id;
            if (!targetLocationId) {
                const locs = await this.ensureDefaultWarehouse(storeId);
                targetLocationId = locs[0].id;
            }
            await this.recordStockChange({
                storeId,
                productId: product.id,
                locationId: targetLocationId,
                movementType: 'OPENING_STOCK',
                quantityChange: openingQty,
                unitCost: Number(product.cost_price || 0),
                referenceType: 'product_init',
                referenceId: product.id,
                referenceCode: product.sku,
                notes: 'Initial opening stock',
                user,
            });
        }

        return product;
    }

    async updateProduct(storeId: string, user: any, id: string, body: any) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can edit products');
        }

        const payload: any = { updated_at: new Date().toISOString() };
        const fields = ['name', 'product_code', 'sku', 'barcode', 'category', 'brand', 'unit', 'image_url'];
        for (const f of fields) {
            if (body[f] !== undefined) payload[f] = typeof body[f] === 'string' ? body[f].trim() : body[f];
        }
        if (payload.product_code) {
            payload.product_code = payload.product_code.toUpperCase();
            const { data: dupCode } = await this.db
                .from('shop_products')
                .select('id')
                .eq('store_id', storeId)
                .eq('product_code', payload.product_code)
                .neq('id', id)
                .maybeSingle();
            if (dupCode) {
                throw new BadRequestException(`Product ID "${payload.product_code}" already exists in your store.`);
            }
        }
        const numFields = ['cost_price', 'selling_price', 'wholesale_price', 'tax_rate', 'min_stock_alert'];
        for (const f of numFields) {
            if (body[f] !== undefined) payload[f] = Number(body[f] || 0);
        }
        if (body.expiry_date !== undefined) payload.expiry_date = body.expiry_date || null;

        const { data, error } = await this.db
            .from('shop_products')
            .update(payload)
            .eq('id', id)
            .eq('store_id', storeId)
            .select()
            .single();

        if (error) throw error;
        return data;
    }

    async deleteProduct(storeId: string, user: any, id: string) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can delete products');
        }

        // Soft delete so historical ledger & invoices remain intact
        const { error } = await this.db
            .from('shop_products')
            .update({ is_active: false, updated_at: new Date().toISOString() })
            .eq('id', id)
            .eq('store_id', storeId);

        if (error) throw error;
        return { success: true };
    }

    // ─── CORE STOCK LEDGER ENGINE (Used by Adjust, Purchase, POS, Transfer) ─────

    async recordStockChange(params: {
        storeId: string;
        productId: string;
        locationId: string;
        movementType: 'OPENING_STOCK' | 'PURCHASE' | 'POS_SALE' | 'SALE_RETURN' | 'TRANSFER_OUT' | 'TRANSFER_IN' | 'ADJUSTMENT' | 'DAMAGE' | 'ONLINE_ORDER';
        quantityChange: number;
        unitCost?: number;
        referenceType?: string;
        referenceId?: string;
        referenceCode?: string;
        notes?: string;
        user?: any;
    }) {
        const { data: existingLevel } = await this.db
            .from('shop_stock_levels')
            .select('id, quantity')
            .eq('store_id', params.storeId)
            .eq('product_id', params.productId)
            .eq('location_id', params.locationId)
            .maybeSingle();

        const qtyBefore = Number(existingLevel?.quantity || 0);
        const qtyAfter = qtyBefore + Number(params.quantityChange);

        if (existingLevel) {
            const { error: updErr } = await this.db
                .from('shop_stock_levels')
                .update({ quantity: qtyAfter, updated_at: new Date().toISOString() })
                .eq('id', existingLevel.id);
            if (updErr) throw updErr;
        } else {
            const { error: insErr } = await this.db
                .from('shop_stock_levels')
                .insert({
                    store_id: params.storeId,
                    product_id: params.productId,
                    location_id: params.locationId,
                    quantity: qtyAfter,
                    updated_at: new Date().toISOString(),
                });
            if (insErr) throw insErr;
        }

        const { data: ledgerRow, error: ledErr } = await this.db
            .from('shop_stock_ledger')
            .insert({
                store_id: params.storeId,
                product_id: params.productId,
                location_id: params.locationId,
                movement_type: params.movementType,
                quantity_change: params.quantityChange,
                qty_before: qtyBefore,
                qty_after: qtyAfter,
                unit_cost: Number(params.unitCost || 0),
                reference_type: params.referenceType || '',
                reference_id: params.referenceId || '',
                reference_code: params.referenceCode || '',
                notes: params.notes || '',
                created_by: params.user?.id || null,
                created_by_name: params.user?.full_name || params.user?.email || 'System',
            })
            .select()
            .single();

        if (ledErr) throw ledErr;
        return { qtyBefore, qtyAfter, ledger: ledgerRow };
    }

    async adjustStock(storeId: string, user: any, body: {
        productId: string;
        locationId: string;
        quantityChange: number;
        movementType?: 'ADJUSTMENT' | 'DAMAGE' | 'OPENING_STOCK';
        notes?: string;
    }) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can adjust stock');
        }
        if (!body.productId || !body.locationId || !body.quantityChange) {
            throw new BadRequestException('productId, locationId, and non-zero quantityChange are required');
        }

        // Verify product and location belong to this store
        const [{ data: prod }, { data: loc }] = await Promise.all([
            this.db.from('shop_products').select('id, cost_price, sku').eq('id', body.productId).eq('store_id', storeId).maybeSingle(),
            this.db.from('shop_locations').select('id').eq('id', body.locationId).eq('store_id', storeId).maybeSingle(),
        ]);

        if (!prod) throw new NotFoundException('Product not found in your store');
        if (!loc) throw new NotFoundException('Location not found in your store');

        const type = body.movementType || 'ADJUSTMENT';
        const delta = type === 'DAMAGE' ? -Math.abs(Number(body.quantityChange)) : Number(body.quantityChange);

        return this.recordStockChange({
            storeId,
            productId: body.productId,
            locationId: body.locationId,
            movementType: type,
            quantityChange: delta,
            unitCost: Number(prod.cost_price || 0),
            referenceType: 'manual',
            referenceCode: prod.sku || 'ADJ',
            notes: body.notes?.trim() || (type === 'DAMAGE' ? 'Damaged / expired stock write-off' : 'Manual stock adjustment'),
            user,
        });
    }

    async getStockLedger(storeId: string, filters?: { locationId?: string; productId?: string; movementType?: string; limit?: number }) {
        let query = this.db
            .from('shop_stock_ledger')
            .select(`
                *,
                product:shop_products(id, name, sku, barcode, unit),
                location:shop_locations(id, name, type)
            `)
            .eq('store_id', storeId)
            .order('created_at', { ascending: false })
            .limit(filters?.limit || 200);

        if (filters?.locationId) query = query.eq('location_id', filters.locationId);
        if (filters?.productId) query = query.eq('product_id', filters.productId);
        if (filters?.movementType) query = query.eq('movement_type', filters.movementType);

        const { data, error } = await query;
        if (error) throw error;
        return data || [];
    }

    // ─── STORE STAFF & OWNERS (Store Management) ────────────────────────────────

    async getShopStaff(storeId: string) {
        const { data, error } = await this.db
            .from('shop_staff')
            .select('*, location:shop_locations(id, name, type)')
            .eq('store_id', storeId)
            .order('created_at', { ascending: true });
        if (error) throw error;
        return data || [];
    }

    async createShopStaff(storeId: string, user: any, body: { name: string; phone?: string; role?: string; locationId?: string }) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can add store staff');
        }
        if (!body.name?.trim()) {
            throw new BadRequestException('Staff / Owner name is required');
        }
        const validRoles = ['owner', 'manager', 'cashier', 'staff'];
        const role = validRoles.includes((body.role || '').toLowerCase()) ? body.role!.toLowerCase() : 'staff';

        const { data, error } = await this.db
            .from('shop_staff')
            .insert({
                store_id: storeId,
                location_id: body.locationId || null,
                name: body.name.trim(),
                phone: body.phone?.trim() || '',
                role,
                is_active: true,
            })
            .select('*, location:shop_locations(id, name, type)')
            .single();
        if (error) throw error;
        return data;
    }

    async updateShopStaff(storeId: string, user: any, id: string, body: any) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can update store staff');
        }
        const payload: any = { updated_at: new Date().toISOString() };
        if (body.name !== undefined) payload.name = body.name.trim();
        if (body.phone !== undefined) payload.phone = body.phone.trim();
        if (body.role !== undefined) payload.role = body.role;
        if (body.locationId !== undefined) payload.location_id = body.locationId || null;
        if (body.is_active !== undefined) payload.is_active = Boolean(body.is_active);

        const { data, error } = await this.db
            .from('shop_staff')
            .update(payload)
            .eq('id', id)
            .eq('store_id', storeId)
            .select('*, location:shop_locations(id, name, type)')
            .single();
        if (error) throw error;
        return data;
    }

    async deleteShopStaff(storeId: string, user: any, id: string) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can delete store staff');
        }
        const { error } = await this.db
            .from('shop_staff')
            .delete()
            .eq('id', id)
            .eq('store_id', storeId);
        if (error) throw error;
        return { success: true };
    }
}
