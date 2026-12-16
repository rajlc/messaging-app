'use server';

/**
 * Server-side client for the Facebook Marketplace Products API.
 * The API key/secret are read from server env vars and never reach the browser.
 */

export interface ApiMarketplaceProduct {
    product_id: string;
    title: string;
    description: string;
    category: string;
    price: number;
    currency: string;
    images: string[];
    updated_at: string;
}

const BASE_URL =
    process.env.MP_API_URL ||
    'https://www.daraz.sajhacart.com.np/api/public/marketplace/products';

// Short in-memory cache (30s) as recommended by the API docs
let cache: { at: number; data: ApiMarketplaceProduct[] } | null = null;
const CACHE_MS = 30_000;

export async function fetchFacebookApiProducts(
    opts: { force?: boolean; updatedSince?: string } = {}
): Promise<{ success: boolean; products: ApiMarketplaceProduct[]; error?: string }> {
    const key = process.env.MP_API_KEY;
    const secret = process.env.MP_API_SECRET;
    if (!key || !secret) {
        return {
            success: false,
            products: [],
            error: 'MP_API_KEY / MP_API_SECRET are not set in frontend/.env.local (restart the dev server after adding them).',
        };
    }

    if (!opts.force && !opts.updatedSince && cache && Date.now() - cache.at < CACHE_MS) {
        return { success: true, products: cache.data };
    }

    const all: ApiMarketplaceProduct[] = [];
    const limit = 100;
    let offset = 0;
    let total = Infinity;

    try {
        while (offset < total) {
            const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
            if (opts.updatedSince) qs.set('updated_since', opts.updatedSince);

            const res = await fetch(`${BASE_URL}?${qs.toString()}`, {
                headers: { 'X-API-Key': key, 'X-API-Secret': secret },
                cache: 'no-store',
            });
            const json = await res.json().catch(() => null);

            if (!res.ok || !json?.success) {
                return {
                    success: false,
                    products: [],
                    error: json?.error || `API request failed (HTTP ${res.status})`,
                };
            }

            const batch: ApiMarketplaceProduct[] = json.products || [];
            all.push(...batch);
            total = Number(json.total) || 0;
            if (batch.length === 0) break;
            offset += limit;
        }
    } catch (e: any) {
        return { success: false, products: [], error: e?.message || 'Network error calling Marketplace API' };
    }

    if (!opts.updatedSince) cache = { at: Date.now(), data: all };
    return { success: true, products: all };
}
