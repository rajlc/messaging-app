/**
 * Shared Master Products API v2 normalization & Supabase upsert helper.
 * Used by both the browser "Sync API" button and the server-side
 * `/api/webhooks/master-products` webhook receiver.
 */

export interface MasterPurchasePriceChange {
    old_price: number | null;
    new_price: number;
    diff_rs: number | null;
    diff_pct: number | null;
    source?: string;
    changed_by?: string | null;
    changed_at: string;
}

export interface MasterApiProduct {
    product_id: string;
    inventory_uuid?: string | null;
    source?: 'daraz_active' | 'qc_pass' | string;
    name?: string;
    title: string;
    description: string;
    category: string | null;
    price: number | null;
    currency?: string;
    images: string[];
    skus?: string[];
    updated_at?: string | null;
    daraz?: {
        title?: string | null;
        highlights_html?: string | null;
        highlights_text?: string | null;
        description_html?: string | null;
        description_text?: string | null;
        price?: number | null;
        accounts?: string[];
    };
    website?: {
        title?: string | null;
        highlights_html?: string | null;
        description_html?: string | null;
        category?: string | null;
        price?: number | null;
        suggested_price?: number | null;
        is_price_locked?: boolean;
    };
    facebook_marketplace?: {
        ready?: boolean;
        title?: string | null;
        description?: string | null;
        category?: string | null;
        price?: number | null;
    };
    pricing?: {
        daraz_price?: number | null;
        website_price?: number | null;
        fmarket_price?: number | null;
        purchase_price?: number | null;
        purchase_price_source?: string | null;
    };
    purchase_price?: number | null;
    last_purchase_price_change?: MasterPurchasePriceChange | null;
    purchase_price_history?: MasterPurchasePriceChange[];
    stock?: {
        qty?: number | null;
        in_stock?: boolean | null;
        is_shared_pool?: boolean;
        source?: string;
        base_product_name?: string | null;
        daraz_live_stock?: number | null;
    };
    highlights?: string | null;
}

function decodeHtmlEntities(input: string): string {
    return input
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/&#x27;/gi, "'");
}

/**
 * Extracts clean plain-text product highlights joined with " • "
 * suitable for single-row truncated display ("....") and full detail preview.
 */
export function extractCleanHighlights(ap: Partial<MasterApiProduct>): string {
    const raw =
        ap.daraz?.highlights_text ||
        ap.highlights ||
        ap.daraz?.highlights_html ||
        ap.website?.highlights_html ||
        '';
    if (!raw || typeof raw !== 'string') return '';

    const normalized = decodeHtmlEntities(
        raw
            .replace(/<\s*br\s*\/?>/gi, '\n')
            .replace(/<\/\s*(li|p|div|h[1-6])\s*>/gi, '\n')
            .replace(/<[^>]+>/g, ' ')
    );

    const parts = normalized
        .split(/\r?\n|[•●▪‣]+/)
        .map((line) => line.replace(/^[\s\-–—*·]+/, '').replace(/\s+/g, ' ').trim())
        .filter((line) => line.length > 0);

    const seen = new Set<string>();
    const unique: string[] = [];
    for (const p of parts) {
        const key = p.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            unique.push(p);
        }
    }
    return unique.join(' • ');
}

export interface NormalizedMasterProduct {
    product_id: string;
    inventory_uuid: string | null;
    title: string;
    description: string;
    category: string;
    price: number;
    purchase_price: number | null | undefined;
    purchase_price_source: string | null | undefined;
    last_purchase_price_change: MasterPurchasePriceChange | null | undefined;
    highlights: string;
    daraz_price: number | null;
    website_price: number | null;
    stock_qty: number | null | undefined;
    in_stock: boolean | null | undefined;
    images: string[];
    fb_ready: boolean;
    updated_at: string | null;
}

export function normalizeMasterApiProduct(ap: MasterApiProduct): NormalizedMasterProduct {
    const product_id = String(ap.product_id || '').trim();
    const inventory_uuid = ap.inventory_uuid ? String(ap.inventory_uuid).trim() : null;

    const title = String(
        ap.facebook_marketplace?.title ||
            ap.title ||
            ap.daraz?.title ||
            ap.name ||
            ''
    ).trim();

    const description = String(
        ap.facebook_marketplace?.description ||
            ap.description ||
            ap.daraz?.description_text ||
            ''
    ).trim();

    const category = String(
        ap.facebook_marketplace?.category ||
            ap.category ||
            'General'
    ).trim() || 'General';

    const rawPrice =
        ap.facebook_marketplace?.price ??
        ap.pricing?.fmarket_price ??
        ap.price ??
        ap.pricing?.website_price ??
        ap.pricing?.daraz_price ??
        0;
    const price = Number.isFinite(Number(rawPrice)) && Number(rawPrice) > 0 ? Number(rawPrice) : 0;

    // Preserve `undefined` when API key doesn't have include_purchase_price enabled,
    // so existing stored purchase_price is not wiped out.
    const hasPurchaseField =
        ap.pricing?.purchase_price !== undefined || ap.purchase_price !== undefined;
    let purchase_price: number | null | undefined = undefined;
    if (hasPurchaseField) {
        const rawCost = ap.pricing?.purchase_price ?? ap.purchase_price;
        purchase_price =
            rawCost !== null && rawCost !== undefined && Number.isFinite(Number(rawCost)) && Number(rawCost) > 0
                ? Number(rawCost)
                : null;
    }

    const purchase_price_source =
        ap.pricing?.purchase_price_source !== undefined ? ap.pricing.purchase_price_source : undefined;

    const last_purchase_price_change =
        ap.last_purchase_price_change !== undefined ? ap.last_purchase_price_change : undefined;

    const highlights = extractCleanHighlights(ap);

    const rawDaraz = ap.pricing?.daraz_price ?? ap.daraz?.price;
    const daraz_price =
        rawDaraz !== null && rawDaraz !== undefined && Number.isFinite(Number(rawDaraz)) && Number(rawDaraz) > 0
            ? Number(rawDaraz)
            : null;

    const rawWeb = ap.pricing?.website_price ?? ap.website?.price;
    const website_price =
        rawWeb !== null && rawWeb !== undefined && Number.isFinite(Number(rawWeb)) && Number(rawWeb) > 0
            ? Number(rawWeb)
            : null;

    const stock_qty =
        ap.stock && ap.stock.qty !== undefined
            ? ap.stock.qty === null
                ? null
                : Number(ap.stock.qty)
            : undefined;

    const in_stock =
        ap.stock && ap.stock.in_stock !== undefined
            ? ap.stock.in_stock === null
                ? null
                : Boolean(ap.stock.in_stock)
            : undefined;

    const images = (Array.isArray(ap.images) ? ap.images : [])
        .map((u) => (typeof u === 'string' ? u.trim() : ''))
        .filter(Boolean);

    return {
        product_id,
        inventory_uuid,
        title,
        description,
        category,
        price,
        purchase_price,
        purchase_price_source,
        last_purchase_price_change,
        highlights,
        daraz_price,
        website_price,
        stock_qty,
        in_stock,
        images,
        fb_ready: ap.facebook_marketplace?.ready !== false,
        updated_at: ap.updated_at || null,
    };
}

/**
 * Evaluates Marketplace Sales Price vs Purchase Price margin status:
 * - 'loss': salesPrice < purchasePrice (RED + warning)
 * - 'low':  purchasePrice <= salesPrice < purchasePrice * 1.10 (LIGHT YELLOW highlight)
 * - 'ok':   salesPrice >= purchasePrice * 1.10 or no purchasePrice (normal, no highlight)
 */
export function evaluatePriceMargin(
    salesPrice: number | null | undefined,
    purchasePrice: number | null | undefined
): {
    level: 'loss' | 'low' | 'ok';
    diffRs: number | null;
    marginPct: number | null;
} {
    const sp = Number(salesPrice);
    const pp = Number(purchasePrice);
    if (!Number.isFinite(pp) || pp <= 0 || !Number.isFinite(sp) || sp <= 0) {
        return { level: 'ok', diffRs: null, marginPct: null };
    }
    const diffRs = Number((sp - pp).toFixed(2));
    const marginPct = Number((((sp - pp) / pp) * 100).toFixed(1));
    if (sp < pp) {
        return { level: 'loss', diffRs, marginPct };
    }
    if (sp < pp * 1.1) {
        return { level: 'low', diffRs, marginPct };
    }
    return { level: 'ok', diffRs, marginPct };
}

export interface UpsertSyncOptions {
    fromWebhook?: boolean;
    webhookEvent?: string;
    /** When true, only update existing rows unless product is fb_ready or from product.created */
    insertIfMissing?: boolean;
}

/**
 * Upserts normalized Master Products into Supabase `marketplace_products`.
 * - Matches existing rows by inventory code (`_inventory_id`) OR inventory UUID (`_inventory_uuid`).
 * - New products received via webhook get a fresh `created_at` + `_webhook_received_at` so they show at the TOP of the list.
 * - Existing products updated via webhook apply fresh price / purchase_price / highlights / content immediately.
 */
export async function upsertMasterProductsToSupabase(
    supabase: any,
    apiProducts: MasterApiProduct[],
    profileNames: string[],
    existingRows: Array<{
        id: string;
        inventory_id?: string | null;
        description?: string;
        category?: string;
        location?: string;
        images?: string[];
        profile_data?: Record<string, any>;
        status_map?: Record<string, 'pending' | 'completed'>;
        created_at?: string;
    }>,
    opts: UpsertSyncOptions = {}
): Promise<{ added: number; updated: number; skipped: number; failed: number }> {
    const names = profileNames.length > 0 ? profileNames : ['Default'];

    const byCode = new Map<string, any>();
    const byUuid = new Map<string, any>();

    for (const row of existingRows) {
        const invCode = String(row.inventory_id || row.profile_data?._inventory_id || '').trim();
        const invUuid = String(row.profile_data?._inventory_uuid || '').trim();
        if (invCode) byCode.set(invCode, row);
        if (invUuid) byUuid.set(invUuid, row);
    }

    let added = 0;
    let updated = 0;
    let skipped = 0;
    let failed = 0;

    const fromWebhook = Boolean(opts.fromWebhook);
    const insertIfMissing = opts.insertIfMissing !== false;
    const baseTimeMs = Date.now();

    for (let idx = 0; idx < apiProducts.length; idx++) {
        const ap = apiProducts[idx];
        const norm = normalizeMasterApiProduct(ap);
        const matchKey = norm.product_id || norm.inventory_uuid || '';
        if (!matchKey) {
            skipped++;
            continue;
        }

        const prev =
            (norm.product_id ? byCode.get(norm.product_id) : undefined) ||
            (norm.inventory_uuid ? byUuid.get(norm.inventory_uuid) : undefined) ||
            (norm.inventory_uuid ? byCode.get(norm.inventory_uuid) : undefined);

        if (!prev && !insertIfMissing) {
            skipped++;
            continue;
        }
        // If inserting brand-new row without title/images, skip incomplete stub
        if (!prev && !norm.title) {
            skipped++;
            continue;
        }

        // Offset by idx ms so batch new items preserve order while all landing at the top
        const nowIso = new Date(baseTimeMs + (apiProducts.length - idx)).toISOString();

        const prevPD: Record<string, any> = prev?.profile_data || {};
        const locked: Record<string, boolean> = prevPD._locked || {};

        // On webhook updates, ERP Master Products is authoritative so updates show right away.
        // On manual "Sync API", respect manual local edit locks (except always updating cost/highlights/metadata).
        const respectTitleLock = !fromWebhook && Boolean(locked.title);
        const respectPriceLock = !fromWebhook && Boolean(locked.price);
        const respectDescLock = !fromWebhook && Boolean(locked.description);
        const respectCatLock = !fromWebhook && Boolean(locked.category);

        const nextProfileData: Record<string, any> = {
            ...prevPD,
            _inventory_id: norm.product_id || prevPD._inventory_id || matchKey,
            _inventory_uuid: norm.inventory_uuid || prevPD._inventory_uuid || null,
            _source: 'facebook-api',
            _highlights: norm.highlights || prevPD._highlights || '',
            _purchase_price:
                norm.purchase_price !== undefined ? norm.purchase_price : (prevPD._purchase_price ?? null),
            _purchase_price_source:
                norm.purchase_price_source !== undefined
                    ? norm.purchase_price_source
                    : (prevPD._purchase_price_source ?? null),
            _last_purchase_price_change:
                norm.last_purchase_price_change !== undefined
                    ? norm.last_purchase_price_change
                    : (prevPD._last_purchase_price_change ?? null),
            _daraz_price: norm.daraz_price ?? prevPD._daraz_price ?? null,
            _website_price: norm.website_price ?? prevPD._website_price ?? null,
            _stock_qty: norm.stock_qty !== undefined ? norm.stock_qty : (prevPD._stock_qty ?? null),
            _in_stock: norm.in_stock !== undefined ? norm.in_stock : (prevPD._in_stock ?? null),
        };

        if (Object.keys(locked).length > 0 && !fromWebhook) {
            nextProfileData._locked = locked;
        } else if (fromWebhook && Object.keys(locked).length > 0) {
            // Keep non-overridden locks intact, clear price lock if price updated from ERP
            const nextLocked = { ...locked };
            if (opts.webhookEvent === 'price.updated') delete nextLocked.price;
            if (opts.webhookEvent === 'product.updated' || opts.webhookEvent === 'product.created') {
                delete nextLocked.title;
                delete nextLocked.description;
                delete nextLocked.category;
                delete nextLocked.price;
            }
            if (Object.keys(nextLocked).length > 0) nextProfileData._locked = nextLocked;
            else delete nextProfileData._locked;
        }

        if (fromWebhook && !prev) {
            nextProfileData._webhook_received_at = nowIso;
            nextProfileData._is_webhook_new = true;
            nextProfileData._webhook_event = opts.webhookEvent || 'product.created';
        } else if (fromWebhook && prev) {
            nextProfileData._webhook_updated_at = nowIso;
            nextProfileData._webhook_event = opts.webhookEvent || 'product.updated';
        }

        for (const name of names) {
            const existingP = prevPD[name] || {};
            const nextTitle =
                respectTitleLock && existingP.title
                    ? existingP.title
                    : (norm.title || existingP.title || 'Untitled');
            const nextPrice =
                respectPriceLock && existingP.price !== undefined
                    ? Number(existingP.price) || 0
                    : (norm.price > 0 ? norm.price : Number(existingP.price) || 0);
            const nextFinalDesc =
                respectDescLock && existingP.final_description !== undefined
                    ? existingP.final_description
                    : (norm.description || existingP.final_description || '');

            nextProfileData[name] = {
                title: nextTitle,
                price: nextPrice,
                final_description: nextFinalDesc,
            };
        }

        const status_map: Record<string, 'pending' | 'completed'> = { ...(prev?.status_map || {}) };
        for (const name of names) {
            if (!status_map[name]) status_map[name] = 'pending';
        }

        const finalImages = norm.images.length > 0 ? norm.images : (prev?.images || []);

        const payload: Record<string, any> = {
            description: respectDescLock && prev ? (prev.description || '') : (norm.description || prev?.description || ''),
            category: respectCatLock && prev ? (prev.category || 'General') : (norm.category || prev?.category || 'General'),
            condition: 'New',
            location: prev?.location || 'Kathmandu',
            images: finalImages,
            profile_data: nextProfileData,
            status_map,
            updated_at: nowIso,
        };

        if (!prev) {
            payload.created_at = nowIso;
        }

        const query = prev
            ? supabase.from('marketplace_products').update(payload).eq('id', prev.id).select('id').maybeSingle()
            : supabase.from('marketplace_products').insert(payload).select('id').maybeSingle();

        const { data: savedRow, error } = await query;
        if (error) {
            console.error('[MasterProductsSync] upsert failed for', matchKey, error.message || error);
            failed++;
        } else if (prev) {
            // Update local lookup cache in case duplicate product IDs appear in same batch
            const merged = { ...prev, ...payload, id: prev.id };
            if (norm.product_id) byCode.set(norm.product_id, merged);
            if (norm.inventory_uuid) byUuid.set(norm.inventory_uuid, merged);
            updated++;
        } else {
            const inserted = { ...payload, id: savedRow?.id || `new-${idx}` };
            if (norm.product_id) byCode.set(norm.product_id, inserted);
            if (norm.inventory_uuid) byUuid.set(norm.inventory_uuid, inserted);
            added++;
        }
    }

    return { added, updated, skipped, failed };
}
