import { Injectable, BadRequestException, NotFoundException, ForbiddenException } from '@nestjs/common';
import { supabaseService } from '../supabase/supabase.service';

@Injectable()
export class ShopFinanceService {
    private get db() {
        return supabaseService.getClient();
    }

    private isAdminOrEditor(user: any): boolean {
        const role = user?.role?.toLowerCase();
        return role === 'admin' || role === 'editor';
    }

    // ─── SHOP DASHBOARD & PROFIT ANALYTICS ──────────────────────────────────────

    async getDashboard(storeId: string, user: any, days = 30, locationId?: string) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can view profit & financial dashboard');
        }

        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
        const periodStart = new Date(now.getTime() - days * 86400000).toISOString();
        const todayDateStr = now.toISOString().split('T')[0];
        const periodDateStr = new Date(now.getTime() - days * 86400000).toISOString().split('T')[0];

        let salesQ = this.db
            .from('shop_sales')
            .select('id, location_id, total_amount, total_cost, total_profit, cash_paid, qr_paid, credit_amount, status, created_at, items:shop_sale_items(product_id, product_name, quantity, line_total, line_profit)')
            .eq('store_id', storeId)
            .eq('status', 'completed')
            .gte('created_at', periodStart);
        if (locationId) salesQ = salesQ.eq('location_id', locationId);

        let expQ = this.db
            .from('shop_expenses')
            .select('id, location_id, category, amount, payment_method, expense_date')
            .eq('store_id', storeId)
            .gte('expense_date', periodDateStr);
        if (locationId) expQ = expQ.eq('location_id', locationId);

        const [
            { data: sales },
            { data: expenses },
            { data: locations },
            { data: customers },
            { data: suppliers },
            { data: products },
            { data: stockLevels },
        ] = await Promise.all([
            salesQ,
            expQ,
            this.db.from('shop_locations').select('id, name, type').eq('store_id', storeId),
            this.db.from('shop_customers').select('credit_balance').eq('store_id', storeId),
            this.db.from('shop_suppliers').select('due_balance').eq('store_id', storeId),
            this.db.from('shop_products').select('id, name, unit, selling_price, cost_price, expiry_date, min_stock_alert').eq('store_id', storeId).eq('is_active', true),
            this.db.from('shop_stock_levels').select('product_id, location_id, quantity').eq('store_id', storeId),
        ]);

        const allSales = sales || [];
        const allExpenses = expenses || [];

        const todaySalesList = allSales.filter(s => s.created_at >= todayStart);
        const todayExpList = allExpenses.filter(e => e.expense_date >= todayDateStr);

        const sum = (arr: any[], key: string) => arr.reduce((acc, r) => acc + Number(r[key] || 0), 0);

        const todaySales = sum(todaySalesList, 'total_amount');
        const todayGrossProfit = sum(todaySalesList, 'total_profit');
        const todayExpenses = sum(todayExpList, 'amount');
        const todayNetProfit = todayGrossProfit - todayExpenses;

        const periodSales = sum(allSales, 'total_amount');
        const periodGrossProfit = sum(allSales, 'total_profit');
        const periodExpenses = sum(allExpenses, 'amount');
        const periodNetProfit = periodGrossProfit - periodExpenses;

        // Branch-by-branch breakdown
        const branchStats = (locations || []).map(loc => {
            const bSales = allSales.filter(s => s.location_id === loc.id);
            const bTodaySales = todaySalesList.filter(s => s.location_id === loc.id);
            const bExp = allExpenses.filter(e => e.location_id === loc.id);
            const rev = sum(bSales, 'total_amount');
            const gp = sum(bSales, 'total_profit');
            const exp = sum(bExp, 'amount');
            return {
                location_id: loc.id,
                name: loc.name,
                type: loc.type,
                today_sales: sum(bTodaySales, 'total_amount'),
                period_sales: rev,
                orders_count: bSales.length,
                gross_profit: gp,
                expenses: exp,
                net_profit: gp - exp,
            };
        });

        // Top selling products + sold product set for dead-stock check
        const prodSalesMap = new Map<string, { product_id: string; name: string; qty: number; revenue: number; profit: number }>();
        for (const s of allSales) {
            for (const it of (s.items || [])) {
                const curr = prodSalesMap.get(it.product_id) || { product_id: it.product_id, name: it.product_name, qty: 0, revenue: 0, profit: 0 };
                curr.qty += Number(it.quantity || 0);
                curr.revenue += Number(it.line_total || 0);
                curr.profit += Number(it.line_profit || 0);
                prodSalesMap.set(it.product_id, curr);
            }
        }
        const topProducts = Array.from(prodSalesMap.values())
            .sort((a, b) => b.revenue - a.revenue)
            .slice(0, 8);

        // Expiring soon (within 30 days) & Dead stock (stock > 0 and 0 sales in period)
        const totalStockByProd = new Map<string, number>();
        for (const lvl of stockLevels || []) {
            totalStockByProd.set(lvl.product_id, (totalStockByProd.get(lvl.product_id) || 0) + Number(lvl.quantity || 0));
        }

        const in30Days = new Date(now.getTime() + 30 * 86400000).toISOString().split('T')[0];
        const expiringSoon = (products || [])
            .filter(p => p.expiry_date && p.expiry_date <= in30Days && (totalStockByProd.get(p.id) || 0) > 0)
            .map(p => ({
                id: p.id,
                name: p.name,
                expiry_date: p.expiry_date,
                stock: totalStockByProd.get(p.id) || 0,
                unit: p.unit,
                is_expired: p.expiry_date < todayDateStr,
            }))
            .sort((a, b) => (a.expiry_date || '').localeCompare(b.expiry_date || ''));

        const deadStock = (products || [])
            .filter(p => (totalStockByProd.get(p.id) || 0) > 0 && !prodSalesMap.has(p.id))
            .map(p => ({
                id: p.id,
                name: p.name,
                stock: totalStockByProd.get(p.id) || 0,
                unit: p.unit,
                stock_value: (totalStockByProd.get(p.id) || 0) * Number(p.cost_price || 0),
            }))
            .slice(0, 10);

        return {
            days,
            today: {
                sales: todaySales,
                orders: todaySalesList.length,
                gross_profit: todayGrossProfit,
                expenses: todayExpenses,
                net_profit: todayNetProfit,
                cash: sum(todaySalesList, 'cash_paid'),
                qr: sum(todaySalesList, 'qr_paid'),
                credit: sum(todaySalesList, 'credit_amount'),
            },
            period: {
                sales: periodSales,
                orders: allSales.length,
                gross_profit: periodGrossProfit,
                expenses: periodExpenses,
                net_profit: periodNetProfit,
            },
            receivables: {
                khata_total: sum(customers || [], 'credit_balance'),
                supplier_due_total: sum(suppliers || [], 'due_balance'),
            },
            branches: branchStats,
            top_products: topProducts,
            expiring_soon: expiringSoon,
            dead_stock: deadStock,
        };
    }

    // ─── CUSTOMER KHATA (UDHARO) ────────────────────────────────────────────────

    async getKhataBook(storeId: string) {
        const [{ data: customers, error: cErr }, { data: payments }] = await Promise.all([
            this.db
                .from('shop_customers')
                .select('*')
                .eq('store_id', storeId)
                .order('credit_balance', { ascending: false }),
            this.db
                .from('shop_customer_payments')
                .select('*')
                .eq('store_id', storeId)
                .order('created_at', { ascending: false })
                .limit(100),
        ]);

        if (cErr) throw cErr;
        return {
            customers: customers || [],
            recent_payments: payments || [],
        };
    }

    async recordCustomerPayment(storeId: string, user: any, customerId: string, body: { amount: number; paymentMethod?: string; notes?: string }) {
        const amount = Number(body.amount || 0);
        if (amount <= 0) throw new BadRequestException('Payment amount must be greater than 0');

        const { data: cust } = await this.db
            .from('shop_customers')
            .select('id, name, credit_balance')
            .eq('id', customerId)
            .eq('store_id', storeId)
            .maybeSingle();

        if (!cust) throw new NotFoundException('Customer not found in your store');

        const { data: payment, error: pErr } = await this.db
            .from('shop_customer_payments')
            .insert({
                store_id: storeId,
                customer_id: customerId,
                amount,
                payment_method: body.paymentMethod || 'cash',
                notes: body.notes?.trim() || 'Khata payment received',
                created_by: user.id,
                created_by_name: user.full_name || user.email,
            })
            .select()
            .single();
        if (pErr) throw pErr;

        const nextBalance = Math.max(0, Number(cust.credit_balance || 0) - amount);
        await this.db
            .from('shop_customers')
            .update({ credit_balance: nextBalance, updated_at: new Date().toISOString() })
            .eq('id', customerId)
            .eq('store_id', storeId);

        return { payment, new_balance: nextBalance };
    }

    // ─── DAILY SHOP EXPENSES ────────────────────────────────────────────────────

    async getExpenses(storeId: string, locationId?: string) {
        let query = this.db
            .from('shop_expenses')
            .select('*, location:shop_locations(id, name)')
            .eq('store_id', storeId)
            .order('expense_date', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(150);

        if (locationId) query = query.eq('location_id', locationId);

        const { data, error } = await query;
        if (error) throw error;
        return data || [];
    }

    async createExpense(storeId: string, user: any, body: {
        locationId?: string;
        category: string;
        amount: number;
        paymentMethod?: string;
        notes?: string;
        expenseDate?: string;
    }) {
        const amount = Number(body.amount || 0);
        if (amount <= 0) throw new BadRequestException('Expense amount must be greater than 0');

        const { data, error } = await this.db
            .from('shop_expenses')
            .insert({
                store_id: storeId,
                location_id: body.locationId || null,
                category: body.category?.trim() || 'General',
                amount,
                payment_method: body.paymentMethod || 'cash',
                notes: body.notes?.trim() || '',
                expense_date: body.expenseDate || new Date().toISOString().split('T')[0],
                created_by: user.id,
                created_by_name: user.full_name || user.email,
            })
            .select('*, location:shop_locations(id, name)')
            .single();

        if (error) throw error;
        return data;
    }

    async deleteExpense(storeId: string, user: any, id: string) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can delete expenses');
        }
        const { error } = await this.db
            .from('shop_expenses')
            .delete()
            .eq('id', id)
            .eq('store_id', storeId);
        if (error) throw error;
        return { success: true };
    }

    // ─── CASHIER SHIFTS & DAY CLOSING ───────────────────────────────────────────

    async getShifts(storeId: string) {
        const { data, error } = await this.db
            .from('shop_shifts')
            .select('*, location:shop_locations(id, name, type)')
            .eq('store_id', storeId)
            .order('opened_at', { ascending: false })
            .limit(50);

        if (error) throw error;
        return data || [];
    }

    async openShift(storeId: string, user: any, body: { locationId: string; openingCash: number; notes?: string }) {
        if (!body.locationId) throw new BadRequestException('Branch location is required');

        // Check if branch already has an open shift
        const { data: openExisting } = await this.db
            .from('shop_shifts')
            .select('id')
            .eq('store_id', storeId)
            .eq('location_id', body.locationId)
            .eq('status', 'open')
            .maybeSingle();

        if (openExisting) {
            throw new BadRequestException('This branch already has an open shift. Close it first.');
        }

        const { data, error } = await this.db
            .from('shop_shifts')
            .insert({
                store_id: storeId,
                location_id: body.locationId,
                cashier_id: user.id,
                cashier_name: user.full_name || user.email,
                opening_cash: Number(body.openingCash || 0),
                status: 'open',
                notes: body.notes?.trim() || '',
                opened_at: new Date().toISOString(),
            })
            .select('*, location:shop_locations(id, name, type)')
            .single();

        if (error) throw error;
        return data;
    }

    async closeShift(storeId: string, user: any, shiftId: string, body: { actualCash: number; notes?: string }) {
        const { data: shift } = await this.db
            .from('shop_shifts')
            .select('*')
            .eq('id', shiftId)
            .eq('store_id', storeId)
            .maybeSingle();

        if (!shift) throw new NotFoundException('Shift not found');
        if (shift.status === 'closed') throw new BadRequestException('Shift is already closed');

        // Compute cash sales, cash khata receipts, and cash expenses since shift opened
        const [
            { data: cashSales },
            { data: cashKhata },
            { data: cashExpenses },
        ] = await Promise.all([
            this.db
                .from('shop_sales')
                .select('cash_paid')
                .eq('store_id', storeId)
                .eq('location_id', shift.location_id)
                .eq('status', 'completed')
                .gte('created_at', shift.opened_at),
            this.db
                .from('shop_customer_payments')
                .select('amount')
                .eq('store_id', storeId)
                .eq('payment_method', 'cash')
                .gte('created_at', shift.opened_at),
            this.db
                .from('shop_expenses')
                .select('amount')
                .eq('store_id', storeId)
                .eq('location_id', shift.location_id)
                .eq('payment_method', 'cash')
                .gte('created_at', shift.opened_at),
        ]);

        const totalCashSales = (cashSales || []).reduce((s, r) => s + Number(r.cash_paid || 0), 0);
        const totalCashKhata = (cashKhata || []).reduce((s, r) => s + Number(r.amount || 0), 0);
        const totalCashExp = (cashExpenses || []).reduce((s, r) => s + Number(r.amount || 0), 0);

        const expectedCash = Number(shift.opening_cash || 0) + totalCashSales + totalCashKhata - totalCashExp;
        const actualCash = Number(body.actualCash || 0);
        const cashDifference = actualCash - expectedCash;

        const { data: closed, error } = await this.db
            .from('shop_shifts')
            .update({
                expected_cash: expectedCash,
                actual_cash: actualCash,
                cash_difference: cashDifference,
                status: 'closed',
                notes: body.notes?.trim() ? `${shift.notes ? shift.notes + ' | ' : ''}${body.notes.trim()}` : shift.notes,
                closed_at: new Date().toISOString(),
            })
            .eq('id', shiftId)
            .eq('store_id', storeId)
            .select('*, location:shop_locations(id, name, type)')
            .single();

        if (error) throw error;
        return {
            ...closed,
            breakdown: {
                opening_cash: Number(shift.opening_cash || 0),
                cash_sales: totalCashSales,
                cash_khata: totalCashKhata,
                cash_expenses: totalCashExp,
            },
        };
    }
}
