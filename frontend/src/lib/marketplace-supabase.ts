import { createClient } from '@supabase/supabase-js';
import { getInvSupabaseClient } from '@/lib/inv-supabase';
import {
    upsertMasterProductsToSupabase,
    type MasterApiProduct,
    type MasterPurchasePriceChange,
} from '@/lib/marketplace-sync-helper';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://jrcluodakvudjkwlrrxi.supabase.co';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpyY2x1b2Rha3Z1ZGprd2xycnhpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjkxODQ3NzgsImV4cCI6MjA4NDc2MDc3OH0.XtZdrmmG1YUAj22GPCZB0E48TtY-CdPlmdIGZYECk0s';

export const marketplaceSupabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export interface MarketplaceProfile {
    id: string;
    name: string;
    last_description?: string;
}

export function isRealMarketplaceProfile(profile?: { name?: string } | string | null): boolean {
    const raw = typeof profile === 'string' ? profile : profile?.name;
    const trimmed = String(raw || '').trim();
    return trimmed.length > 0 && trimmed.toLowerCase() !== 'default';
}

export interface MarketplaceCategory {
    id: string;
    name: string;
}

export interface MarketplaceLocation {
    id: string;
    name: string;
}

export interface ImageFolderSetting {
    folder_path: string;
    auto_clean: boolean;
}

export interface ProductItem {
    id: string;
    inventory_id?: string | null;
    inventory_uuid?: string | null;
    description: string;
    highlights?: string;
    purchase_price?: number | null;
    purchase_price_source?: string | null;
    last_purchase_price_change?: MasterPurchasePriceChange | null;
    daraz_price?: number | null;
    website_price?: number | null;
    stock_qty?: number | null;
    in_stock?: boolean | null;
    webhook_received_at?: string | null;
    webhook_updated_at?: string | null;
    is_webhook_new?: boolean;
    category: string;
    condition: string;
    location: string;
    images: string[];
    profile_data: Record<string, any>;
    status_map: Record<string, 'pending' | 'completed'>;
    created_at?: string;
    updated_at?: string;
}

export interface WebhookConfigSetting {
    webhook_secret: string;
    auto_accept_new_products: boolean;
    updated_at?: string;
}

export interface WebhookLogEntry {
    id: string;
    event: string;
    received_at: string;
    ok: boolean;
    added: number;
    updated: number;
    skipped: number;
    message: string;
    product_id?: string | null;
}

export interface InventoryProductRef {
    id: string;
    product_id: number;
    product_name: string;
    special_price?: number;
    regular_price?: number;
    image_url?: string;
    other_images?: string[];
    category_name?: string;
    marketplace_category?: string;
    description?: string;
    marketplace_sync_status?: string;
}

/* ─────────────────── SETTINGS API ─────────────────── */

export async function fetchMarketplaceSettings(): Promise<{
    profiles: MarketplaceProfile[];
    categories: MarketplaceCategory[];
    locations: MarketplaceLocation[];
}> {
    try {
        const [profRes, catRes, locRes] = await Promise.all([
            marketplaceSupabase.from('marketplace_profiles').select('*').order('created_at', { ascending: true }),
            marketplaceSupabase.from('marketplace_categories').select('*').order('name', { ascending: true }),
            marketplaceSupabase.from('marketplace_locations').select('*').order('name', { ascending: true }),
        ]);

        const profiles = (profRes.data || []) as MarketplaceProfile[];
        const categories = (catRes.data || []) as MarketplaceCategory[];
        const locations = (locRes.data || []) as MarketplaceLocation[];

        return { profiles, categories, locations };
    } catch (e) {
        console.error('[Marketplace Supabase] Error fetching settings:', e);
        return {
            profiles: [],
            categories: [],
            locations: [{ id: 'loc-1', name: 'Kathmandu' }]
        };
    }
}

export async function addMarketplaceProfile(name: string, last_description: string = ''): Promise<MarketplaceProfile | null> {
    const cleanName = name.trim();
    if (!cleanName || cleanName.toLowerCase() === 'default') {
        throw new Error('Profile name cannot be "Default". Please enter a real Marketplace profile name.');
    }

    const { data, error } = await marketplaceSupabase
        .from('marketplace_profiles')
        .insert({ name: cleanName, last_description: last_description.trim() })
        .select()
        .single();

    if (error) {
        console.error('[Marketplace Supabase] Add profile error:', error);
        throw new Error(error.message);
    }
    return data as MarketplaceProfile;
}

export async function updateMarketplaceProfile(id: string, name: string, last_description: string = ''): Promise<{ migrated: number }> {
    const cleanName = name.trim();
    if (!cleanName || cleanName.toLowerCase() === 'default') {
        throw new Error('Profile name cannot be "Default". Please enter a real Marketplace profile name.');
    }

    // Check previous profile name so we can migrate existing product profile_data & status_map seamlessly
    const { data: prevProf } = await marketplaceSupabase
        .from('marketplace_profiles')
        .select('name')
        .eq('id', id)
        .maybeSingle();
    const oldName = String(prevProf?.name || '').trim();

    const { error } = await marketplaceSupabase
        .from('marketplace_profiles')
        .update({
            name: cleanName,
            last_description: last_description.trim(),
            updated_at: new Date().toISOString()
        })
        .eq('id', id);

    if (error) {
        console.error('[Marketplace Supabase] Update profile error:', error);
        throw new Error(error.message);
    }

    let migrated = 0;
    if (oldName && oldName !== cleanName) {
        try {
            const { data: allRows } = await marketplaceSupabase
                .from('marketplace_products')
                .select('id, profile_data, status_map');

            const rowsToMigrate = (allRows || []).filter((r: any) => {
                const hasPD = r.profile_data && Object.prototype.hasOwnProperty.call(r.profile_data, oldName);
                const hasStatus = r.status_map && Object.prototype.hasOwnProperty.call(r.status_map, oldName);
                return hasPD || hasStatus;
            });

            // Migrate in parallel batches of 25 for speed
            const BATCH = 25;
            for (let i = 0; i < rowsToMigrate.length; i += BATCH) {
                const slice = rowsToMigrate.slice(i, i + BATCH);
                await Promise.all(
                    slice.map(async (r: any) => {
                        const nextPD = { ...(r.profile_data || {}) };
                        if (Object.prototype.hasOwnProperty.call(nextPD, oldName)) {
                            if (!nextPD[cleanName]) nextPD[cleanName] = nextPD[oldName];
                            delete nextPD[oldName];
                        }
                        const nextStatus = { ...(r.status_map || {}) };
                        if (Object.prototype.hasOwnProperty.call(nextStatus, oldName)) {
                            if (!nextStatus[cleanName]) nextStatus[cleanName] = nextStatus[oldName];
                            delete nextStatus[oldName];
                        }
                        const { error: uErr } = await marketplaceSupabase
                            .from('marketplace_products')
                            .update({ profile_data: nextPD, status_map: nextStatus })
                            .eq('id', r.id);
                        if (!uErr) migrated++;
                    })
                );
            }
        } catch (e) {
            console.warn('[Marketplace Supabase] Profile key migration warning:', e);
        }
    }

    return { migrated };
}

export async function deleteMarketplaceProfile(id: string): Promise<boolean> {
    const { error } = await marketplaceSupabase
        .from('marketplace_profiles')
        .delete()
        .eq('id', id);

    if (error) {
        console.error('[Marketplace Supabase] Delete profile error:', error);
        throw new Error(error.message);
    }
    return true;
}

export async function addMarketplaceCategory(name: string): Promise<MarketplaceCategory | null> {
    const { data, error } = await marketplaceSupabase
        .from('marketplace_categories')
        .insert({ name: name.trim() })
        .select()
        .single();

    if (error) {
        console.error('[Marketplace Supabase] Add category error:', error);
        throw new Error(error.message);
    }
    return data as MarketplaceCategory;
}

export async function deleteMarketplaceCategory(id: string): Promise<boolean> {
    const { error } = await marketplaceSupabase
        .from('marketplace_categories')
        .delete()
        .eq('id', id);

    if (error) {
        console.error('[Marketplace Supabase] Delete category error:', error);
        throw new Error(error.message);
    }
    return true;
}

export async function addMarketplaceLocation(name: string): Promise<MarketplaceLocation | null> {
    const { data, error } = await marketplaceSupabase
        .from('marketplace_locations')
        .insert({ name: name.trim() })
        .select()
        .single();

    if (error) {
        console.error('[Marketplace Supabase] Add location error:', error);
        throw new Error(error.message);
    }
    return data as MarketplaceLocation;
}

export async function deleteMarketplaceLocation(id: string): Promise<boolean> {
    const { error } = await marketplaceSupabase
        .from('marketplace_locations')
        .delete()
        .eq('id', id);

    if (error) {
        console.error('[Marketplace Supabase] Delete location error:', error);
        throw new Error(error.message);
    }
    return true;
}

async function upsertSettingRow(key: string, value: string): Promise<void> {
    const now = new Date().toISOString();
    const { data: existing, error: selErr } = await marketplaceSupabase
        .from('settings')
        .select('key')
        .eq('key', key)
        .limit(1)
        .maybeSingle();

    if (selErr) {
        console.error(`[Marketplace Supabase] Select setting ${key} error:`, selErr);
        throw new Error(selErr.message);
    }

    if (existing) {
        const { error: updErr } = await marketplaceSupabase
            .from('settings')
            .update({ value, updated_at: now })
            .eq('key', key);
        if (updErr) {
            console.error(`[Marketplace Supabase] Update setting ${key} error:`, updErr);
            throw new Error(updErr.message);
        }
    } else {
        const { error: insErr } = await marketplaceSupabase
            .from('settings')
            .insert({ key, value, updated_at: now });
        if (insErr) {
            console.error(`[Marketplace Supabase] Insert setting ${key} error:`, insErr);
            throw new Error(insErr.message);
        }
    }
}

export async function fetchImageFolderSetting(): Promise<ImageFolderSetting> {
    try {
        const { data } = await marketplaceSupabase
            .from('settings')
            .select('value')
            .eq('key', 'MARKETPLACE_IMAGE_FOLDER')
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle();

        if (data && data.value) {
            return JSON.parse(data.value);
        }
    } catch (e) {
        console.error('[Marketplace Supabase] Error loading image folder setting:', e);
    }
    return {
        folder_path: 'C:\\Users\\Bagmati Traders\\Downloads\\Marketplace_Images',
        auto_clean: true
    };
}

export async function saveImageFolderSetting(setting: ImageFolderSetting): Promise<boolean> {
    await upsertSettingRow('MARKETPLACE_IMAGE_FOLDER', JSON.stringify(setting));
    return true;
}

export async function fetchWebhookConfig(): Promise<WebhookConfigSetting> {
    try {
        const { data } = await marketplaceSupabase
            .from('settings')
            .select('value')
            .eq('key', 'MARKETPLACE_WEBHOOK_CONFIG')
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle();
        if (data?.value) {
            const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
            return {
                webhook_secret: String(parsed?.webhook_secret || ''),
                auto_accept_new_products: parsed?.auto_accept_new_products !== false,
                updated_at: parsed?.updated_at,
            };
        }
    } catch (e) {
        console.error('[Marketplace Supabase] Error loading webhook config:', e);
    }
    return { webhook_secret: '', auto_accept_new_products: true };
}

export async function saveWebhookConfig(config: WebhookConfigSetting): Promise<boolean> {
    const payload: WebhookConfigSetting = {
        webhook_secret: String(config.webhook_secret || '').trim(),
        auto_accept_new_products: config.auto_accept_new_products !== false,
        updated_at: new Date().toISOString(),
    };
    await upsertSettingRow('MARKETPLACE_WEBHOOK_CONFIG', JSON.stringify(payload));
    return true;
}

export async function fetchWebhookLogs(): Promise<WebhookLogEntry[]> {
    try {
        const { data } = await marketplaceSupabase
            .from('settings')
            .select('value')
            .eq('key', 'MARKETPLACE_WEBHOOK_LOGS')
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle();
        if (data?.value) {
            const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
            return Array.isArray(parsed) ? parsed : [];
        }
    } catch (e) {
        console.error('[Marketplace Supabase] Error loading webhook logs:', e);
    }
    return [];
}

/* ─────────────────── INVENTORY INTEGRATION API ─────────────────── */

export async function searchInventoryProducts(query: string): Promise<InventoryProductRef[]> {
    try {
        const invSupabase = getInvSupabaseClient();
        let req = invSupabase
            .from('products')
            .select('id, product_id, product_name, special_price, regular_price, image_url, other_images, category_name, marketplace_category, description, marketplace_sync_status')
            .eq('is_deleted', false);

        if (query && query.trim()) {
            const clean = query.trim();
            if (!isNaN(Number(clean))) {
                req = req.or(`product_name.ilike.%${clean}%,product_id.eq.${clean}`);
            } else {
                req = req.ilike('product_name', `%${clean}%`);
            }
        }

        const { data, error } = await req.order('created_at', { ascending: false }).limit(30);
        if (error) {
            console.error('[Marketplace Supabase] searchInventoryProducts error:', error);
            return [];
        }
        return (data || []) as InventoryProductRef[];
    } catch (e) {
        console.error('[Marketplace Supabase] searchInventoryProducts exception:', e);
        return [];
    }
}

export async function fetchListedInventoryIds(): Promise<Set<string>> {
    try {
        const { data, error } = await marketplaceSupabase
            .from('marketplace_products')
            .select('*');

        if (error) {
            console.error('[Marketplace Supabase] fetchListedInventoryIds error:', error);
            return new Set();
        }

        const idSet = new Set<string>();
        (data || []).forEach((row: any) => {
            const invId = row.inventory_id || row.profile_data?._inventory_id;
            if (invId) {
                idSet.add(String(invId).trim());
            }
        });
        return idSet;
    } catch (e) {
        console.error('[Marketplace Supabase] fetchListedInventoryIds exception:', e);
        return new Set();
    }
}

export async function fetchPendingInventoryProducts(): Promise<InventoryProductRef[]> {
    try {
        const invSupabase = getInvSupabaseClient();
        const listedIds = await fetchListedInventoryIds();

        const { data, error } = await invSupabase
            .from('products')
            .select('id, product_id, product_name, special_price, regular_price, image_url, other_images, category_name, marketplace_category, description, marketplace_sync_status')
            .eq('is_deleted', false)
            .order('created_at', { ascending: false })
            .limit(500);

        if (error) {
            console.error('[Marketplace Supabase] fetchPendingInventoryProducts error:', error);
            return [];
        }

        const pending = (data || []).filter((item: any) => {
            const idMatch = listedIds.has(String(item.id).trim());
            const numMatch = item.product_id ? listedIds.has(String(item.product_id).trim()) : false;
            return !idMatch && !numMatch;
        });

        return pending as InventoryProductRef[];
    } catch (e) {
        console.error('[Marketplace Supabase] fetchPendingInventoryProducts exception:', e);
        return [];
    }
}

export async function updateInventoryMarketplaceStatus(inventoryId: string | number, status: 'Done' | 'Pending'): Promise<boolean> {
    try {
        const invSupabase = getInvSupabaseClient();
        let query = invSupabase.from('products').update({ marketplace_sync_status: status });
        const cleanStr = String(inventoryId).trim();

        if (!isNaN(Number(cleanStr))) {
            query = query.eq('product_id', Number(cleanStr));
        } else {
            query = query.eq('id', cleanStr);
        }

        const { error } = await query;
        if (error) console.error('[Marketplace Supabase] updateInventoryMarketplaceStatus error:', error);
        return !error;
    } catch (e) {
        console.error('[Marketplace Supabase] updateInventoryMarketplaceStatus exception:', e);
        return false;
    }
}

/* ─────────────────── PRODUCTS API ─────────────────── */

function mapRowToProductItem(row: any): ProductItem {
    const pd = row.profile_data || {};
    const rawPurchase = pd._purchase_price;
    const purchase_price =
        rawPurchase !== undefined && rawPurchase !== null && Number.isFinite(Number(rawPurchase)) && Number(rawPurchase) > 0
            ? Number(rawPurchase)
            : null;

    return {
        id: row.id,
        inventory_id: row.inventory_id || pd._inventory_id || null,
        inventory_uuid: pd._inventory_uuid || null,
        description: row.description || '',
        highlights: typeof pd._highlights === 'string' ? pd._highlights : '',
        purchase_price,
        purchase_price_source: pd._purchase_price_source || null,
        last_purchase_price_change: pd._last_purchase_price_change || null,
        daraz_price: pd._daraz_price != null ? Number(pd._daraz_price) : null,
        website_price: pd._website_price != null ? Number(pd._website_price) : null,
        stock_qty: pd._stock_qty != null ? Number(pd._stock_qty) : null,
        in_stock: pd._in_stock != null ? Boolean(pd._in_stock) : null,
        webhook_received_at: pd._webhook_received_at || null,
        webhook_updated_at: pd._webhook_updated_at || null,
        is_webhook_new: Boolean(pd._is_webhook_new),
        category: row.category || 'General',
        condition: row.condition || 'New',
        location: row.location || 'Kathmandu',
        images: Array.isArray(row.images) ? row.images : [],
        profile_data: pd,
        status_map: row.status_map || {},
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
}

export async function fetchMarketplaceProducts(): Promise<ProductItem[]> {
    try {
        const { data, error } = await marketplaceSupabase
            .from('marketplace_products')
            .select('*')
            .order('created_at', { ascending: false });

        if (error) {
            console.error('[Marketplace Supabase] fetchProducts error:', error);
            return [];
        }
        const mapped = (data || []).map(mapRowToProductItem);
        // Always ensure new products received via webhook appear at the TOP of the list
        mapped.sort((a, b) => {
            const aTime = Math.max(
                a.webhook_received_at ? Date.parse(a.webhook_received_at) || 0 : 0,
                a.created_at ? Date.parse(a.created_at) || 0 : 0
            );
            const bTime = Math.max(
                b.webhook_received_at ? Date.parse(b.webhook_received_at) || 0 : 0,
                b.created_at ? Date.parse(b.created_at) || 0 : 0
            );
            return bTime - aTime;
        });
        return mapped;
    } catch (e) {
        console.error('[Marketplace Supabase] fetchProducts exception:', e);
        return [];
    }
}

export async function saveMarketplaceProduct(product: Partial<ProductItem>): Promise<ProductItem> {
    const profileData = { ...(product.profile_data || {}) };

    // When editing an existing item, preserve API/webhook metadata & remember manual edit locks
    if (product.id && !product.id.startsWith('mp-temp')) {
        const { data: prevRow } = await marketplaceSupabase
            .from('marketplace_products')
            .select('description, category, profile_data')
            .eq('id', product.id)
            .maybeSingle();
        const prev: any = prevRow?.profile_data || {};
        for (const metaKey of [
            '_source',
            '_inventory_uuid',
            '_purchase_price',
            '_purchase_price_source',
            '_last_purchase_price_change',
            '_highlights',
            '_daraz_price',
            '_website_price',
            '_stock_qty',
            '_in_stock',
            '_webhook_received_at',
            '_webhook_updated_at',
            '_is_webhook_new',
            '_webhook_event',
        ]) {
            if (prev[metaKey] !== undefined && profileData[metaKey] === undefined) {
                profileData[metaKey] = prev[metaKey];
            }
        }
        const locked: Record<string, boolean> = { ...(prev._locked || {}) };
        for (const k of Object.keys(profileData)) {
            if (k.startsWith('_') || !prev[k]) continue;
            if (String(profileData[k]?.title || '').trim() !== String(prev[k]?.title || '').trim()) locked.title = true;
            if (Number(profileData[k]?.price) !== Number(prev[k]?.price)) locked.price = true;
        }
        if (prevRow) {
            if ((product.description || '').trim() !== (prevRow.description || '').trim()) locked.description = true;
            if ((product.category || '') !== (prevRow.category || '')) locked.category = true;
        }
        if (Object.keys(locked).length) profileData._locked = locked;
    }

    if (product.purchase_price !== undefined) {
        const pp = product.purchase_price === null ? null : Number(product.purchase_price);
        profileData._purchase_price = pp !== null && Number.isFinite(pp) && pp > 0 ? pp : null;
    }
    if (product.highlights !== undefined) {
        profileData._highlights = String(product.highlights || '').trim();
    }
    if (product.inventory_id) {
        const cleanInvId = String(product.inventory_id).trim();
        const { data: existingRows } = await marketplaceSupabase
            .from('marketplace_products')
            .select('*');

        const duplicate = (existingRows || []).find((row: any) => {
            if (product.id && row.id === product.id) return false;
            const rInv = row.inventory_id || row.profile_data?._inventory_id;
            return rInv && String(rInv).trim() === cleanInvId;
        });

        if (duplicate) {
            throw new Error(`Product #${cleanInvId} is already added in Marketplace Listing. Duplicate listings are not allowed.`);
        }
        profileData._inventory_id = cleanInvId;
    }

    const payload: any = {
        description: product.description || '',
        category: product.category || 'General',
        condition: product.condition || 'New',
        location: product.location || 'Kathmandu',
        images: product.images || [],
        profile_data: profileData,
        status_map: product.status_map || {},
        updated_at: new Date().toISOString()
    };

    let savedItem: ProductItem;

    if (product.id && !product.id.startsWith('mp-temp')) {
        const { data, error } = await marketplaceSupabase
            .from('marketplace_products')
            .update(payload)
            .eq('id', product.id)
            .select()
            .single();

        if (error) throw new Error(error.message);
        savedItem = mapRowToProductItem(data);
    } else {
        const { data, error } = await marketplaceSupabase
            .from('marketplace_products')
            .insert(payload)
            .select()
            .single();

        if (error) throw new Error(error.message);
        savedItem = mapRowToProductItem(data);
    }

    // Auto update inventory status to Done if linked
    if (product.inventory_id) {
        await updateInventoryMarketplaceStatus(product.inventory_id, 'Done');
    }

    return savedItem;
}

export async function deleteMarketplaceProduct(id: string): Promise<boolean> {
    // 1. Check if the product was linked to an inventory item
    let invId: string | null = null;
    try {
        const { data: existing } = await marketplaceSupabase
            .from('marketplace_products')
            .select('id, profile_data')
            .eq('id', id)
            .maybeSingle();

        if (existing?.profile_data?._inventory_id) {
            invId = existing.profile_data._inventory_id;
        }
    } catch (_) {}

    // 2. Delete the marketplace product
    const { error } = await marketplaceSupabase
        .from('marketplace_products')
        .delete()
        .eq('id', id);

    if (error) throw new Error(error.message);

    // 3. Revert inventory marketplace_sync_status to Pending
    if (invId) {
        await updateInventoryMarketplaceStatus(invId, 'Pending');
    }

    return true;
}

export async function batchUpdateProductStatus(productIds: string[], targetProfile: string, status: 'completed' | 'pending', allProfiles: MarketplaceProfile[]): Promise<boolean> {
    const { data: rows, error: fetchErr } = await marketplaceSupabase
        .from('marketplace_products')
        .select('id, status_map')
        .in('id', productIds);

    if (fetchErr || !rows) throw new Error(fetchErr?.message || 'Failed to fetch products');

    for (const row of rows) {
        const nextMap = { ...(row.status_map || {}) };
        if (targetProfile === 'all') {
            allProfiles.forEach(p => { nextMap[p.name] = status; });
        } else {
            nextMap[targetProfile] = status;
        }

        await marketplaceSupabase
            .from('marketplace_products')
            .update({ status_map: nextMap, updated_at: new Date().toISOString() })
            .eq('id', row.id);
    }

    return true;
}

/* ─────────────────── MASTER PRODUCTS API v2 SYNC ─────────────────── */

export type ApiSyncProduct = MasterApiProduct;

/**
 * Upsert products coming from the ERP Master Products Public API.
 * Matched by inventory code (_inventory_id) or UUID (_inventory_uuid).
 * Preserves status_map / location; refreshes purchase_price, highlights, prices & content.
 */
export async function syncApiProductsToListing(
    apiProducts: ApiSyncProduct[],
    profiles: MarketplaceProfile[],
    existing: ProductItem[]
): Promise<{ added: number; updated: number; failed: number }> {
    const realNames = profiles.filter(isRealMarketplaceProfile).map((p) => p.name);
    const profileNames = realNames.length > 0 ? realNames : (profiles.length ? profiles.map((p) => p.name) : ['Default']);
    const result = await upsertMasterProductsToSupabase(
        marketplaceSupabase,
        apiProducts,
        profileNames,
        existing,
        { fromWebhook: false, insertIfMissing: true }
    );
    return { added: result.added, updated: result.updated, failed: result.failed };
}
