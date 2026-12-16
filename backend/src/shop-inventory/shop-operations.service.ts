import { Injectable, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { supabaseService } from '../supabase/supabase.service';
import { ShopInventoryService } from './shop-inventory.service';

@Injectable()
export class ShopOperationsService {
    constructor(private readonly inventoryService: ShopInventoryService) { }

    private get db() {
        return supabaseService.getClient();
    }

    private isAdminOrEditor(user: any): boolean {
        const role = user?.role?.toLowerCase();
        return role === 'admin' || role === 'editor';
    }

    private genCode(prefix: string): string {
        const now = new Date();
        const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
        const rand = Math.floor(1000 + Math.random() * 9000);
        return `${prefix}-${datePart}-${rand}`;
    }

    // ─── CUSTOMERS (Quick Lookup & Create for POS / Khata) ──────────────────────

    async getCustomers(storeId: string, search?: string) {
        let query = this.db
            .from('shop_customers')
            .select('*')
            .eq('store_id', storeId)
            .order('created_at', { ascending: false });

        if (search?.trim()) {
            const q = search.trim();
            query = query.or(`name.ilike.%${q}%,phone.ilike.%${q}%`);
        }

        const { data, error } = await query;
        if (error) throw error;
        return data || [];
    }

    async createCustomer(storeId: string, body: { name: string; phone?: string; address?: string; notes?: string }) {
        if (!body.name?.trim()) throw new BadRequestException('Customer name is required');
        const { data, error } = await this.db
            .from('shop_customers')
            .insert({
                store_id: storeId,
                name: body.name.trim(),
                phone: body.phone?.trim() || '',
                address: body.address?.trim() || '',
                notes: body.notes?.trim() || '',
                credit_balance: 0,
            })
            .select()
            .single();
        if (error) throw error;
        return data;
    }

    // ─── SUPPLIERS ──────────────────────────────────────────────────────────────

    async getSuppliers(storeId: string, user: any) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can view suppliers');
        }
        const { data, error } = await this.db
            .from('shop_suppliers')
            .select('*')
            .eq('store_id', storeId)
            .order('created_at', { ascending: false });
        if (error) throw error;
        return data || [];
    }

    async createSupplier(storeId: string, user: any, body: { name: string; phone?: string; address?: string; pan_vat?: string }) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can add suppliers');
        }
        if (!body.name?.trim()) throw new BadRequestException('Supplier name is required');

        const { data, error } = await this.db
            .from('shop_suppliers')
            .insert({
                store_id: storeId,
                name: body.name.trim(),
                phone: body.phone?.trim() || '',
                address: body.address?.trim() || '',
                pan_vat: body.pan_vat?.trim() || '',
                due_balance: 0,
            })
            .select()
            .single();
        if (error) throw error;
        return data;
    }

    // ─── PURCHASES (STOCK-IN) ───────────────────────────────────────────────────

    async getPurchases(storeId: string, user: any) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can view purchases');
        }
        const { data, error } = await this.db
            .from('shop_purchases')
            .select(`
                *,
                location:shop_locations(id, name, type),
                items:shop_purchase_items(*)
            `)
            .eq('store_id', storeId)
            .order('created_at', { ascending: false })
            .limit(100);
        if (error) throw error;
        return data || [];
    }

    async createPurchase(storeId: string, user: any, body: {
        locationId: string;
        supplierId?: string;
        supplierName?: string;
        billNumber?: string;
        discount?: number;
        tax?: number;
        paidAmount?: number;
        paymentMethod?: string;
        notes?: string;
        items: Array<{ productId: string; quantity: number; unitCost: number; expiryDate?: string }>;
    }) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can record purchases');
        }
        if (!body.locationId || !Array.isArray(body.items) || body.items.length === 0) {
            throw new BadRequestException('Destination location and at least one item are required');
        }

        const { data: loc } = await this.db
            .from('shop_locations')
            .select('id, name')
            .eq('id', body.locationId)
            .eq('store_id', storeId)
            .maybeSingle();
        if (!loc) throw new NotFoundException('Destination location not found in your store');

        const productIds = body.items.map(i => i.productId);
        const { data: products } = await this.db
            .from('shop_products')
            .select('id, name, cost_price')
            .eq('store_id', storeId)
            .in('id', productIds);
        const prodMap = new Map((products || []).map(p => [p.id, p]));

        let subtotal = 0;
        const preparedItems = body.items.map(item => {
            const prod = prodMap.get(item.productId);
            if (!prod) throw new NotFoundException(`Product ${item.productId} not found in your store`);
            const qty = Number(item.quantity || 0);
            const cost = Number(item.unitCost ?? prod.cost_price ?? 0);
            if (qty <= 0) throw new BadRequestException('Quantity must be greater than 0');
            const lineTotal = qty * cost;
            subtotal += lineTotal;
            return {
                product_id: prod.id,
                product_name: prod.name,
                quantity: qty,
                unit_cost: cost,
                line_total: lineTotal,
                expiry_date: item.expiryDate || null,
            };
        });

        const discount = Number(body.discount || 0);
        const tax = Number(body.tax || 0);
        const totalAmount = Math.max(0, subtotal - discount + tax);
        const paidAmount = body.paidAmount !== undefined ? Number(body.paidAmount) : totalAmount;
        const dueAmount = Math.max(0, totalAmount - paidAmount);
        const billNumber = body.billNumber?.trim() || this.genCode('PUR');

        // Resolve supplier name if supplierId passed
        let supplierName = body.supplierName?.trim() || 'Walk-in Supplier';
        if (body.supplierId) {
            const { data: sup } = await this.db
                .from('shop_suppliers')
                .select('id, name, due_balance')
                .eq('id', body.supplierId)
                .eq('store_id', storeId)
                .maybeSingle();
            if (sup) {
                supplierName = sup.name;
                if (dueAmount > 0) {
                    await this.db
                        .from('shop_suppliers')
                        .update({ due_balance: Number(sup.due_balance || 0) + dueAmount, updated_at: new Date().toISOString() })
                        .eq('id', sup.id);
                }
            }
        }

        const { data: purchase, error: purErr } = await this.db
            .from('shop_purchases')
            .insert({
                store_id: storeId,
                location_id: body.locationId,
                supplier_id: body.supplierId || null,
                supplier_name: supplierName,
                bill_number: billNumber,
                subtotal,
                discount,
                tax,
                total_amount: totalAmount,
                paid_amount: paidAmount,
                due_amount: dueAmount,
                payment_method: body.paymentMethod || 'cash',
                notes: body.notes?.trim() || '',
                created_by: user.id,
                created_by_name: user.full_name || user.email,
            })
            .select()
            .single();

        if (purErr) throw purErr;

        const itemRows = preparedItems.map(i => ({ ...i, store_id: storeId, purchase_id: purchase.id }));
        const { error: itemsErr } = await this.db.from('shop_purchase_items').insert(itemRows);
        if (itemsErr) throw itemsErr;

        // Increase stock & update product latest cost / expiry
        for (const item of preparedItems) {
            await this.inventoryService.recordStockChange({
                storeId,
                productId: item.product_id,
                locationId: body.locationId,
                movementType: 'PURCHASE',
                quantityChange: item.quantity,
                unitCost: item.unit_cost,
                referenceType: 'purchase',
                referenceId: purchase.id,
                referenceCode: billNumber,
                notes: `Purchase from ${supplierName}`,
                user,
            });

            const prodUpdate: any = { cost_price: item.unit_cost, updated_at: new Date().toISOString() };
            if (item.expiry_date) prodUpdate.expiry_date = item.expiry_date;
            await this.db
                .from('shop_products')
                .update(prodUpdate)
                .eq('id', item.product_id)
                .eq('store_id', storeId);
        }

        return { ...purchase, items: preparedItems };
    }

    // ─── POS SALES (SUPERMARKET BILLING) ────────────────────────────────────────

    async getSales(storeId: string, user: any, filters?: { locationId?: string; limit?: number; todayOnly?: boolean }) {
        const canSeeCost = this.isAdminOrEditor(user);

        let query = this.db
            .from('shop_sales')
            .select(`
                *,
                location:shop_locations(id, name, type),
                items:shop_sale_items(*)
            `)
            .eq('store_id', storeId)
            .order('created_at', { ascending: false })
            .limit(filters?.limit || 200);

        if (filters?.locationId) query = query.eq('location_id', filters.locationId);
        if (filters?.todayOnly) {
            const now = new Date();
            const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
            query = query.gte('created_at', startOfToday);
        }

        const { data, error } = await query;
        if (error) throw error;

        if (canSeeCost) return data || [];

        // Role-Based Cashier Privacy: hide cost & profit from cashiers
        return (data || []).map((sale: any) => {
            const { total_cost, total_profit, ...safeSale } = sale;
            return {
                ...safeSale,
                items: (sale.items || []).map((it: any) => {
                    const { unit_cost, line_profit, ...safeItem } = it;
                    return safeItem;
                }),
            };
        });
    }

    async createSale(storeId: string, user: any, body: {
        locationId: string;
        customerId?: string;
        customerName?: string;
        customerPhone?: string;
        discount?: number;
        tax?: number;
        cashPaid?: number;
        qrPaid?: number;
        creditAmount?: number;
        paymentMethod?: string;
        notes?: string;
        staffName?: string;
        items: Array<{ productId: string; quantity: number; unitPrice?: number }>;
    }) {
        if (!body.locationId || !Array.isArray(body.items) || body.items.length === 0) {
            throw new BadRequestException('Branch location and at least one item are required');
        }

        const { data: loc } = await this.db
            .from('shop_locations')
            .select('id, name')
            .eq('id', body.locationId)
            .eq('store_id', storeId)
            .maybeSingle();
        if (!loc) throw new NotFoundException('Branch location not found in your store');

        const productIds = body.items.map(i => i.productId);
        const { data: products } = await this.db
            .from('shop_products')
            .select('id, name, cost_price, selling_price, unit')
            .eq('store_id', storeId)
            .in('id', productIds);
        const prodMap = new Map((products || []).map(p => [p.id, p]));

        let subtotal = 0;
        let totalCost = 0;

        const preparedItems = body.items.map(item => {
            const prod = prodMap.get(item.productId);
            if (!prod) throw new NotFoundException(`Product not found in your store`);
            const qty = Number(item.quantity || 0);
            if (qty <= 0) throw new BadRequestException('Quantity must be greater than 0');

            const unitPrice = item.unitPrice !== undefined ? Number(item.unitPrice) : Number(prod.selling_price || 0);
            const unitCost = Number(prod.cost_price || 0);
            const lineTotal = qty * unitPrice;
            const lineCost = qty * unitCost;
            const lineProfit = lineTotal - lineCost;

            subtotal += lineTotal;
            totalCost += lineCost;

            return {
                product_id: prod.id,
                product_name: prod.name,
                quantity: qty,
                unit_price: unitPrice,
                unit_cost: unitCost,
                line_total: lineTotal,
                line_profit: lineProfit,
            };
        });

        const discount = Number(body.discount || 0);
        const tax = Number(body.tax || 0);
        const totalAmount = Math.max(0, subtotal - discount + tax);
        const totalProfit = totalAmount - totalCost;

        const cashPaid = Number(body.cashPaid || 0);
        const qrPaid = Number(body.qrPaid || 0);
        const creditAmount = Number(body.creditAmount || 0);

        let customerId = body.customerId || null;
        let customerName = body.customerName?.trim() || 'Walk-in Customer';
        let customerPhone = body.customerPhone?.trim() || '';

        // If selling on credit (Khata / Udharo), ensure customer exists & update credit_balance
        if (creditAmount > 0) {
            if (!customerId) {
                if (!body.customerName?.trim()) {
                    throw new BadRequestException('Customer name is required for Credit / Khata sales');
                }
                const newCust = await this.createCustomer(storeId, {
                    name: body.customerName,
                    phone: body.customerPhone,
                });
                customerId = newCust.id;
                customerName = newCust.name;
                customerPhone = newCust.phone || '';
            }

            const { data: cust } = await this.db
                .from('shop_customers')
                .select('id, name, phone, credit_balance')
                .eq('id', customerId)
                .eq('store_id', storeId)
                .maybeSingle();

            if (cust) {
                customerName = cust.name;
                customerPhone = cust.phone || customerPhone;
                await this.db
                    .from('shop_customers')
                    .update({
                        credit_balance: Number(cust.credit_balance || 0) + creditAmount,
                        updated_at: new Date().toISOString(),
                    })
                    .eq('id', cust.id);
            }
        } else if (customerId) {
            const { data: cust } = await this.db
                .from('shop_customers')
                .select('name, phone')
                .eq('id', customerId)
                .eq('store_id', storeId)
                .maybeSingle();
            if (cust) {
                customerName = cust.name;
                customerPhone = cust.phone || '';
            }
        }

        const invoiceNumber = this.genCode('INV');
        const activeStaffName = body.staffName?.trim() || user.full_name || user.email;

        const { data: sale, error: saleErr } = await this.db
            .from('shop_sales')
            .insert({
                store_id: storeId,
                location_id: body.locationId,
                invoice_number: invoiceNumber,
                customer_id: customerId,
                customer_name: customerName,
                customer_phone: customerPhone,
                subtotal,
                discount,
                tax,
                total_amount: totalAmount,
                total_cost: totalCost,
                total_profit: totalProfit,
                cash_paid: cashPaid,
                qr_paid: qrPaid,
                credit_amount: creditAmount,
                payment_method: body.paymentMethod || (creditAmount > 0 ? 'credit' : qrPaid > 0 && cashPaid === 0 ? 'qr' : 'cash'),
                status: 'completed',
                notes: body.notes?.trim() || '',
                cashier_id: user.id,
                cashier_name: activeStaffName,
            })
            .select()
            .single();

        if (saleErr) throw saleErr;

        const saleItemRows = preparedItems.map(i => ({ ...i, store_id: storeId, sale_id: sale.id }));
        const { error: itemsErr } = await this.db.from('shop_sale_items').insert(saleItemRows);
        if (itemsErr) throw itemsErr;

        // Deduct stock from this branch & log in immutable Stock Ledger with Staff Name
        const staffActor = { ...user, full_name: activeStaffName };
        for (const item of preparedItems) {
            await this.inventoryService.recordStockChange({
                storeId,
                productId: item.product_id,
                locationId: body.locationId,
                movementType: 'POS_SALE',
                quantityChange: -item.quantity,
                unitCost: item.unit_cost,
                referenceType: 'sale',
                referenceId: sale.id,
                referenceCode: invoiceNumber,
                notes: `POS Sale to ${customerName} (Staff: ${activeStaffName})`,
                user: staffActor,
            });
        }

        const canSeeCost = this.isAdminOrEditor(user);
        const result: any = { ...sale, location: loc, items: preparedItems };
        if (!canSeeCost) {
            delete result.total_cost;
            delete result.total_profit;
            result.items = preparedItems.map(({ unit_cost, line_profit, ...rest }) => rest);
        }
        return result;
    }

    async returnSale(storeId: string, user: any, saleId: string) {
        const { data: sale } = await this.db
            .from('shop_sales')
            .select('*, items:shop_sale_items(*)')
            .eq('id', saleId)
            .eq('store_id', storeId)
            .maybeSingle();

        if (!sale) throw new NotFoundException('Invoice not found in your store');
        if (sale.status === 'returned') throw new BadRequestException('This invoice is already returned');

        await this.db
            .from('shop_sales')
            .update({ status: 'returned' })
            .eq('id', saleId)
            .eq('store_id', storeId);

        // Restore stock to branch
        for (const item of sale.items || []) {
            await this.inventoryService.recordStockChange({
                storeId,
                productId: item.product_id,
                locationId: sale.location_id,
                movementType: 'SALE_RETURN',
                quantityChange: Number(item.quantity),
                unitCost: Number(item.unit_cost || 0),
                referenceType: 'sale_return',
                referenceId: sale.id,
                referenceCode: sale.invoice_number,
                notes: `Returned invoice ${sale.invoice_number}`,
                user,
            });
        }

        // Reverse customer credit balance if credit was used
        if (Number(sale.credit_amount || 0) > 0 && sale.customer_id) {
            const { data: cust } = await this.db
                .from('shop_customers')
                .select('id, credit_balance')
                .eq('id', sale.customer_id)
                .maybeSingle();
            if (cust) {
                await this.db
                    .from('shop_customers')
                    .update({
                        credit_balance: Math.max(0, Number(cust.credit_balance || 0) - Number(sale.credit_amount)),
                        updated_at: new Date().toISOString(),
                    })
                    .eq('id', cust.id);
            }
        }

        return { success: true, sale_id: saleId, status: 'returned' };
    }

    // ─── STOCK TRANSFERS (MAIN WAREHOUSE <-> BRANCHES) ──────────────────────────

    async getTransfers(storeId: string) {
        const { data, error } = await this.db
            .from('shop_transfers')
            .select(`
                *,
                from_location:shop_locations!from_location_id(id, name, type),
                to_location:shop_locations!to_location_id(id, name, type),
                items:shop_transfer_items(*)
            `)
            .eq('store_id', storeId)
            .order('created_at', { ascending: false })
            .limit(100);
        if (error) throw error;
        return data || [];
    }

    async createTransfer(storeId: string, user: any, body: {
        fromLocationId: string;
        toLocationId: string;
        notes?: string;
        items: Array<{ productId: string; quantity: number }>;
    }) {
        if (!body.fromLocationId || !body.toLocationId) {
            throw new BadRequestException('Both source and destination locations are required');
        }
        if (body.fromLocationId === body.toLocationId) {
            throw new BadRequestException('Source and destination locations must be different');
        }
        if (!Array.isArray(body.items) || body.items.length === 0) {
            throw new BadRequestException('At least one item is required for transfer');
        }

        const [{ data: fromLoc }, { data: toLoc }] = await Promise.all([
            this.db.from('shop_locations').select('id, name').eq('id', body.fromLocationId).eq('store_id', storeId).maybeSingle(),
            this.db.from('shop_locations').select('id, name').eq('id', body.toLocationId).eq('store_id', storeId).maybeSingle(),
        ]);
        if (!fromLoc || !toLoc) throw new NotFoundException('Invalid source or destination location');

        const productIds = body.items.map(i => i.productId);
        const { data: products } = await this.db
            .from('shop_products')
            .select('id, name, cost_price')
            .eq('store_id', storeId)
            .in('id', productIds);
        const prodMap = new Map((products || []).map(p => [p.id, p]));

        const preparedItems = body.items.map(item => {
            const prod = prodMap.get(item.productId);
            if (!prod) throw new NotFoundException('Product not found in your store');
            const qty = Number(item.quantity || 0);
            if (qty <= 0) throw new BadRequestException('Transfer quantity must be > 0');
            return {
                product_id: prod.id,
                product_name: prod.name,
                quantity: qty,
                cost_price: Number(prod.cost_price || 0),
            };
        });

        const transferCode = this.genCode('TRF');

        const { data: transfer, error: trfErr } = await this.db
            .from('shop_transfers')
            .insert({
                store_id: storeId,
                transfer_code: transferCode,
                from_location_id: body.fromLocationId,
                to_location_id: body.toLocationId,
                status: 'in_transit',
                notes: body.notes?.trim() || '',
                sent_by: user.id,
                sent_by_name: user.full_name || user.email,
            })
            .select()
            .single();

        if (trfErr) throw trfErr;

        const { error: itemsErr } = await this.db
            .from('shop_transfer_items')
            .insert(preparedItems.map(i => ({
                store_id: storeId,
                transfer_id: transfer.id,
                product_id: i.product_id,
                product_name: i.product_name,
                quantity: i.quantity,
            })));
        if (itemsErr) throw itemsErr;

        // Deduct from source location immediately (In Transit)
        for (const item of preparedItems) {
            await this.inventoryService.recordStockChange({
                storeId,
                productId: item.product_id,
                locationId: body.fromLocationId,
                movementType: 'TRANSFER_OUT',
                quantityChange: -item.quantity,
                unitCost: item.cost_price,
                referenceType: 'transfer',
                referenceId: transfer.id,
                referenceCode: transferCode,
                notes: `Dispatched to ${toLoc.name}`,
                user,
            });
        }

        return { ...transfer, from_location: fromLoc, to_location: toLoc, items: preparedItems };
    }

    async receiveTransfer(storeId: string, user: any, transferId: string) {
        const { data: transfer } = await this.db
            .from('shop_transfers')
            .select('*, from_location:shop_locations!from_location_id(name), items:shop_transfer_items(*)')
            .eq('id', transferId)
            .eq('store_id', storeId)
            .maybeSingle();

        if (!transfer) throw new NotFoundException('Transfer not found');
        if (transfer.status !== 'in_transit') {
            throw new BadRequestException(`Transfer is already ${transfer.status}`);
        }

        const { error: updErr } = await this.db
            .from('shop_transfers')
            .update({
                status: 'received',
                received_by: user.id,
                received_by_name: user.full_name || user.email,
                received_at: new Date().toISOString(),
            })
            .eq('id', transferId)
            .eq('store_id', storeId);
        if (updErr) throw updErr;

        const fromName = (Array.isArray(transfer.from_location) ? transfer.from_location[0]?.name : transfer.from_location?.name) || 'Source';

        for (const item of transfer.items || []) {
            await this.inventoryService.recordStockChange({
                storeId,
                productId: item.product_id,
                locationId: transfer.to_location_id,
                movementType: 'TRANSFER_IN',
                quantityChange: Number(item.quantity),
                referenceType: 'transfer',
                referenceId: transfer.id,
                referenceCode: transfer.transfer_code,
                notes: `Received from ${fromName}`,
                user,
            });
        }

        return { success: true, transfer_id: transferId, status: 'received' };
    }

    async cancelTransfer(storeId: string, user: any, transferId: string) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can cancel a transfer');
        }
        const { data: transfer } = await this.db
            .from('shop_transfers')
            .select('*, items:shop_transfer_items(*)')
            .eq('id', transferId)
            .eq('store_id', storeId)
            .maybeSingle();

        if (!transfer) throw new NotFoundException('Transfer not found');
        if (transfer.status !== 'in_transit') {
            throw new BadRequestException(`Cannot cancel a transfer that is ${transfer.status}`);
        }

        await this.db
            .from('shop_transfers')
            .update({ status: 'cancelled' })
            .eq('id', transferId)
            .eq('store_id', storeId);

        // Return stock to source location
        for (const item of transfer.items || []) {
            await this.inventoryService.recordStockChange({
                storeId,
                productId: item.product_id,
                locationId: transfer.from_location_id,
                movementType: 'ADJUSTMENT',
                quantityChange: Number(item.quantity),
                referenceType: 'transfer_cancel',
                referenceId: transfer.id,
                referenceCode: transfer.transfer_code,
                notes: `Transfer ${transfer.transfer_code} cancelled — stock returned`,
                user,
            });
        }

        return { success: true, transfer_id: transferId, status: 'cancelled' };
    }
}
