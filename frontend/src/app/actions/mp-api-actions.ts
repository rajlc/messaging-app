'use server';

/**
 * Server-side client for the Bagmati Traders ERP Master Products Public API (v2).
 * API key & secret stay strictly on the server and are never sent to the browser.
 */

import type { MasterApiProduct } from '@/lib/marketplace-sync-helper';

export type ApiMarketplaceProduct = MasterApiProduct;

export interface ApiPermissionsInfo {
    include_purchase_price: boolean;
    include_stock: boolean;
}

const DEFAULT_BASE_URL = 'https://www.daraz.sajhacart.com.np/api/public/marketplace/products';

function getApiBaseUrl(): string {
    return (process.env.MP_API_URL || DEFAULT_BASE_URL).trim();
}

// Short in-memory cache (30s) as recommended by the API docs
let cache: { at: number; scope: string; data: ApiMarketplaceProduct[]; permissions?: ApiPermissionsInfo } | null = null;
const CACHE_MS = 30_000;

export async function fetchFacebookApiProducts(
    opts: {
        force?: boolean;
        updatedSince?: string;
        productId?: string;
        productIds?: string[];
        scope?: 'complete' | 'all' | 'qc_pass';
    } = {}
): Promise<{
    success: boolean;
    products: ApiMarketplaceProduct[];
    permissions?: ApiPermissionsInfo;
    error?: string;
}> {
    const key = process.env.MP_API_KEY?.trim();
    const secret = process.env.MP_API_SECRET?.trim();
    if (!key || !secret) {
        return {
            success: false,
            products: [],
            error: 'MP_API_KEY / MP_API_SECRET are not set in frontend/.env.local (or Vercel Environment Variables).',
        };
    }

    const scope = opts.scope || 'complete';
    const isFiltered = Boolean(opts.updatedSince || opts.productId || (opts.productIds && opts.productIds.length > 0));

    if (!opts.force && !isFiltered && cache && cache.scope === scope && Date.now() - cache.at < CACHE_MS) {
        return { success: true, products: cache.data, permissions: cache.permissions };
    }

    const baseUrl = getApiBaseUrl();
    const all: ApiMarketplaceProduct[] = [];
    const limit = 100;
    let offset = 0;
    let total = Infinity;
    let permissions: ApiPermissionsInfo | undefined = undefined;

    try {
        while (offset < total) {
            const qs = new URLSearchParams({
                limit: String(limit),
                offset: String(offset),
                scope,
            });
            if (opts.updatedSince) qs.set('updated_since', opts.updatedSince);
            if (opts.productId) qs.set('product_id', opts.productId);
            if (opts.productIds && opts.productIds.length > 0) {
                qs.set('product_ids', opts.productIds.join(','));
            }

            const res = await fetch(`${baseUrl}?${qs.toString()}`, {
                headers: {
                    'X-API-Key': key,
                    'X-API-Secret': secret,
                },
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

            if (json.permissions && typeof json.permissions === 'object') {
                permissions = {
                    include_purchase_price: Boolean(json.permissions.include_purchase_price),
                    include_stock: json.permissions.include_stock !== false,
                };
            }

            const batch: ApiMarketplaceProduct[] = Array.isArray(json.products) ? json.products : [];
            all.push(...batch);
            total = Number(json.total) || batch.length;
            if (batch.length === 0 || all.length >= total) break;
            offset += limit;
        }
    } catch (e: any) {
        return {
            success: false,
            products: [],
            error: e?.message || 'Network error calling Master Products API',
        };
    }

    if (!isFiltered) {
        cache = { at: Date.now(), scope, data: all, permissions };
    }
    return { success: true, products: all, permissions };
}

export async function getApiIntegrationStatus(): Promise<{
    apiConfigured: boolean;
    apiUrl: string;
    envWebhookSecretSet: boolean;
}> {
    return {
        apiConfigured: Boolean(process.env.MP_API_KEY?.trim() && process.env.MP_API_SECRET?.trim()),
        apiUrl: getApiBaseUrl(),
        envWebhookSecretSet: Boolean(process.env.MP_WEBHOOK_SECRET?.trim()),
    };
}
