import { Injectable, BadRequestException, ForbiddenException, Logger } from '@nestjs/common';
import axios from 'axios';
import { supabaseService } from '../supabase/supabase.service';
import { ShopFinanceService } from './shop-finance.service';
import { ShopInventoryService } from './shop-inventory.service';

@Injectable()
export class ShopAiService {
    private readonly logger = new Logger(ShopAiService.name);

    constructor(
        private readonly financeService: ShopFinanceService,
        private readonly inventoryService: ShopInventoryService,
    ) { }

    private get db() {
        return supabaseService.getClient();
    }

    private isAdminOrEditor(user: any): boolean {
        const role = user?.role?.toLowerCase();
        return role === 'admin' || role === 'editor';
    }

    private async getGeminiConfig(storeId: string): Promise<{ apiKey: string | null; model: string }> {
        // 1. Check store-specific settings first, then global settings, then env var
        const { data: storeSettings } = await this.db
            .from('settings')
            .select('key, value')
            .eq('store_id', storeId)
            .in('key', ['gemini_api_key', 'gemini_model']);

        const storeMap = new Map((storeSettings || []).map(s => [s.key, s.value]));
        let apiKey = storeMap.get('gemini_api_key') || null;
        let model = storeMap.get('gemini_model') || '';

        if (!apiKey) {
            const { data: globalSetting } = await this.db
                .from('settings')
                .select('value')
                .eq('key', 'gemini_api_key')
                .not('value', 'is', null)
                .limit(1)
                .maybeSingle();
            apiKey = globalSetting?.value || process.env.GEMINI_API_KEY || null;
        }

        if (!model) {
            model = 'gemini-2.0-flash';
        }

        return { apiKey, model };
    }

    private async callGemini(params: {
        apiKey: string;
        model: string;
        systemPrompt: string;
        parts: any[];
        jsonMode?: boolean;
    }): Promise<string> {
        const modelsToTry = [params.model, 'gemini-2.0-flash', 'gemini-flash-latest'];
        const tried = new Set<string>();
        let lastErr: any = null;

        for (const m of modelsToTry) {
            if (!m || tried.has(m)) continue;
            tried.add(m);
            try {
                const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${params.apiKey}`;
                const payload: any = {
                    system_instruction: { parts: [{ text: params.systemPrompt }] },
                    contents: [{ role: 'user', parts: params.parts }],
                    generationConfig: {
                        temperature: params.jsonMode ? 0.1 : 0.4,
                        ...(params.jsonMode ? { responseMimeType: 'application/json' } : {}),
                    },
                };
                const res = await axios.post(url, payload, { timeout: 25000 });
                const text = res.data?.candidates?.[0]?.content?.parts?.[0]?.text;
                if (text) return text;
            } catch (err: any) {
                lastErr = err;
                this.logger.warn(`[ShopAI] Model ${m} failed: ${err.response?.data?.error?.message || err.message}`);
            }
        }

        throw new BadRequestException(
            lastErr?.response?.data?.error?.message || lastErr?.message || 'AI service unavailable. Please check Gemini API Key in Settings.'
        );
    }

    // ─── 1. AI SNAP-TO-ADD PRODUCT (Mobile Camera / Photo -> Auto-Fill) ─────────

    async scanProductPhoto(storeId: string, user: any, body: { imageBase64: string; mimeType?: string }) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can add products');
        }
        if (!body.imageBase64) {
            throw new BadRequestException('Product photo is required');
        }

        const { apiKey, model } = await this.getGeminiConfig(storeId);
        if (!apiKey) {
            throw new BadRequestException('Gemini API key is not configured. Please add your Gemini API key in Settings -> AI Agent.');
        }

        // Strip data URL prefix if present
        const cleanBase64 = body.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
        const mimeType = body.mimeType || 'image/jpeg';

        const systemPrompt = `You are a supermarket & retail product scanner AI.
Analyze the product photo carefully and extract structured product details as JSON.
Return ONLY valid JSON with these exact keys:
{
  "name": "Full product name including pack weight/size if visible (e.g. Wai Wai Chicken Noodles 75g)",
  "brand": "Brand name or empty string",
  "category": "One of: Grocery, Snacks, Beverages, Dairy, Personal Care, Household, Bakery, Electronics, Clothing, General",
  "unit": "One of: pcs, kg, ltr, pack, box, dozen",
  "barcode": "Numeric barcode digits if clearly readable, else empty string",
  "selling_price": 0,
  "expiry_date": "YYYY-MM-DD if clearly visible, else empty string",
  "confidence_note": "Short 1-sentence note of what was detected"
}
If MRP/price is printed (e.g. Rs. 25 or NPR 120), put the number in selling_price. Otherwise 0.`;

        const raw = await this.callGemini({
            apiKey,
            model,
            systemPrompt,
            jsonMode: true,
            parts: [
                { text: 'Scan this retail product photo and return the product JSON.' },
                { inlineData: { mimeType, data: cleanBase64 } },
            ],
        });

        try {
            const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim());
            // Save compressed product photo to Supabase Storage so it shows on POS Billing
            let uploadedImageUrl = '';
            try {
                uploadedImageUrl = await this.inventoryService.uploadProductImage(storeId, cleanBase64, mimeType);
            } catch (uploadErr: any) {
                this.logger.warn(`[ShopAI] Image upload failed (continuing without image_url): ${uploadErr.message}`);
            }

            return {
                success: true,
                product: {
                    name: String(parsed.name || '').trim(),
                    brand: String(parsed.brand || '').trim(),
                    category: String(parsed.category || 'General').trim(),
                    unit: ['pcs', 'kg', 'ltr', 'pack', 'box', 'dozen'].includes(parsed.unit) ? parsed.unit : 'pcs',
                    barcode: String(parsed.barcode || '').trim(),
                    selling_price: Number(parsed.selling_price || 0),
                    expiry_date: /^\d{4}-\d{2}-\d{2}$/.test(parsed.expiry_date || '') ? parsed.expiry_date : '',
                    image_url: uploadedImageUrl,
                },
                confidence_note: parsed.confidence_note || 'Product details extracted from photo.',
            };
        } catch {
            throw new BadRequestException('Could not parse product details from the photo. Please try a clearer photo.');
        }
    }

    // ─── 2. AI "ASK YOUR SHOP" ASSISTANT (English + Nepali / Romanized Nepali) ──

    async askShopAssistant(storeId: string, user: any, question: string) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can use the AI Business Assistant');
        }
        if (!question?.trim()) {
            throw new BadRequestException('Please enter a question');
        }

        const { apiKey, model } = await this.getGeminiConfig(storeId);
        if (!apiKey) {
            throw new BadRequestException('Gemini API key is not configured. Please add your Gemini API key in Settings -> AI Agent.');
        }

        // Gather live store-only context (strictly scoped to storeId)
        const [dashboard, products, khata] = await Promise.all([
            this.financeService.getDashboard(storeId, user, 30),
            this.inventoryService.getProducts(storeId, user),
            this.financeService.getKhataBook(storeId),
        ]);

        const lowStockItems = products
            .filter((p: any) => p.is_low_stock)
            .slice(0, 20)
            .map((p: any) => ({
                name: p.name,
                total_stock: p.total_stock,
                unit: p.unit,
                alert_level: p.min_stock_alert,
                locations: p.stock_by_location.map((l: any) => `${l.location_name}: ${l.quantity}`).join(', '),
            }));

        const topDebtors = (khata.customers || [])
            .filter((c: any) => Number(c.credit_balance) > 0)
            .slice(0, 10)
            .map((c: any) => ({ name: c.name, phone: c.phone, due: Number(c.credit_balance) }));

        const contextSnapshot = {
            store_name: user.store_name || 'Your Shop',
            today: dashboard.today,
            last_30_days: dashboard.period,
            receivables: dashboard.receivables,
            branches: dashboard.branches,
            top_selling_products: dashboard.top_products,
            total_active_products: products.length,
            low_stock_items: lowStockItems,
            expiring_soon: dashboard.expiring_soon,
            dead_stock: dashboard.dead_stock,
            top_khata_customers: topDebtors,
        };

        const systemPrompt = `You are a smart, friendly AI Business Assistant for a shopkeeper / supermarket owner.
You ONLY have access to THIS shopkeeper's live data provided below (currency is NPR / Rs.).
Rules:
1. Reply in the SAME language the user writes in (English, Nepali, or Romanized Nepali like "Aaja Rs. 15,000 sales bhayo").
2. Be clear, simple, practical, and concise — use bullet points and exact numbers from the data.
3. Never invent numbers that are not in the data snapshot.

LIVE STORE DATA:
${JSON.stringify(contextSnapshot, null, 2)}`;

        const answer = await this.callGemini({
            apiKey,
            model,
            systemPrompt,
            parts: [{ text: question.trim() }],
        });

        return { answer };
    }

    // ─── 3. AI EXPIRY, DEAD-STOCK & RESTOCK RESCUE ──────────────────────────────

    async getRescueInsights(storeId: string, user: any) {
        if (!this.isAdminOrEditor(user)) {
            throw new ForbiddenException('Only Store Admin or Editor can view AI rescue insights');
        }

        const [dashboard, products] = await Promise.all([
            this.financeService.getDashboard(storeId, user, 30),
            this.inventoryService.getProducts(storeId, user),
        ]);

        // Detect Warehouse -> Branch transfer opportunities
        const transferOpportunities: Array<{ product_name: string; branch_name: string; branch_qty: number; warehouse_name: string; warehouse_qty: number }> = [];
        for (const p of products as any[]) {
            const wh = (p.stock_by_location || []).find((l: any) => l.location_type === 'warehouse' && l.quantity > 0);
            if (!wh) continue;
            for (const b of (p.stock_by_location || []).filter((l: any) => l.location_type === 'branch')) {
                if (b.quantity <= Number(p.min_stock_alert || 5) && wh.quantity >= 5) {
                    transferOpportunities.push({
                        product_name: p.name,
                        branch_name: b.location_name,
                        branch_qty: b.quantity,
                        warehouse_name: wh.location_name,
                        warehouse_qty: wh.quantity,
                    });
                }
            }
        }

        const summaryData = {
            expiring_soon: dashboard.expiring_soon,
            dead_stock: dashboard.dead_stock,
            transfer_opportunities: transferOpportunities.slice(0, 10),
            top_sellers: dashboard.top_products.slice(0, 5),
        };

        const { apiKey, model } = await this.getGeminiConfig(storeId);
        let aiPlan = '';

        if (apiKey) {
            try {
                const systemPrompt = `You are a retail & supermarket profit-rescue advisor.
Based on the store's expiring items, dead stock, and warehouse-to-branch transfer opportunities, give 3 to 5 short, high-impact, practical action tips (bundle offers, clearance discounts, transfer actions) in simple bullet points. Use Rs. for currency.`;
                aiPlan = await this.callGemini({
                    apiKey,
                    model,
                    systemPrompt,
                    parts: [{ text: `Generate a rescue & restock action plan for this store data:\n${JSON.stringify(summaryData, null, 2)}` }],
                });
            } catch {
                aiPlan = '';
            }
        }

        if (!aiPlan) {
            const tips: string[] = [];
            if (dashboard.expiring_soon.length > 0) {
                tips.push(`• Offer 15–25% quick clearance discount on ${dashboard.expiring_soon.length} item(s) expiring within 30 days.`);
            }
            if (dashboard.dead_stock.length > 0) {
                tips.push(`• Bundle your ${dashboard.dead_stock.length} slow-moving/dead stock items with top-selling products to unlock tied-up cash.`);
            }
            if (transferOpportunities.length > 0) {
                tips.push(`• Dispatch stock from Main Warehouse to branches for ${transferOpportunities.length} low-stock branch item(s).`);
            }
            if (tips.length === 0) {
                tips.push('• Your inventory looks healthy! Keep recording sales and expiry dates to unlock smarter AI rescue insights.');
            }
            aiPlan = tips.join('\n');
        }

        return {
            ...summaryData,
            ai_plan: aiPlan,
        };
    }
}
