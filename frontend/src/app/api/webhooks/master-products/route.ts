import { NextRequest, NextResponse } from 'next/server';
import { createHmac, timingSafeEqual } from 'crypto';
import { createClient } from '@supabase/supabase-js';
import {
    upsertMasterProductsToSupabase,
    type MasterApiProduct,
} from '@/lib/marketplace-sync-helper';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const SUPABASE_URL =
    process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://jrcluodakvudjkwlrrxi.supabase.co';
const SUPABASE_KEY =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpyY2x1b2Rha3Z1ZGprd2xycnhpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjkxODQ3NzgsImV4cCI6MjA4NDc2MDc3OH0.XtZdrmmG1YUAj22GPCZB0E48TtY-CdPlmdIGZYECk0s';

const DEFAULT_MP_API_URL =
    'https://www.daraz.sajhacart.com.np/api/public/marketplace/products';

function getServerSupabase() {
    return createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
    });
}

interface WebhookLogEntry {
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

async function getStoredWebhookConfig(supabase: any): Promise<{
    webhook_secret: string;
    auto_accept_new_products: boolean;
}> {
    let dbSecret = '';
    let autoAccept = true;
    try {
        const { data } = await supabase
            .from('settings')
            .select('value')
            .eq('key', 'MARKETPLACE_WEBHOOK_CONFIG')
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle();
        if (data?.value) {
            const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
            dbSecret = String(parsed?.webhook_secret || '').trim();
            if (parsed?.auto_accept_new_products === false) autoAccept = false;
        }
    } catch {
        // ignore
    }
    const envSecret = (process.env.MP_WEBHOOK_SECRET || '').trim();
    return {
        webhook_secret: dbSecret || envSecret,
        auto_accept_new_products: autoAccept,
    };
}

async function appendWebhookLog(supabase: any, entry: WebhookLogEntry) {
    try {
        const { data } = await supabase
            .from('settings')
            .select('key, value')
            .eq('key', 'MARKETPLACE_WEBHOOK_LOGS')
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle();
        let logs: WebhookLogEntry[] = [];
        if (data?.value) {
            const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
            if (Array.isArray(parsed)) logs = parsed;
        }
        const next = [entry, ...logs].slice(0, 25);
        const now = new Date().toISOString();
        const serialized = JSON.stringify(next);
        if (data) {
            await supabase
                .from('settings')
                .update({ value: serialized, updated_at: now })
                .eq('key', 'MARKETPLACE_WEBHOOK_LOGS');
        } else {
            await supabase
                .from('settings')
                .insert({ key: 'MARKETPLACE_WEBHOOK_LOGS', value: serialized, updated_at: now });
        }
    } catch (e) {
        console.warn('[MasterWebhook] Failed to write webhook log:', e);
    }
}

function verifySignature(rawBody: string, signatureHeader: string, secret: string): boolean {
    if (!secret) return true;
    if (!signatureHeader) return false;
    const expectedHex = createHmac('sha256', secret).update(rawBody).digest('hex');
    const providedHex = signatureHeader.replace(/^sha256=/i, '').trim();
    if (expectedHex.length !== providedHex.length) return false;
    try {
        return timingSafeEqual(Buffer.from(expectedHex, 'utf8'), Buffer.from(providedHex, 'utf8'));
    } catch {
        return false;
    }
}

async function fetchMasterApiProducts(opts: {
    productId?: string;
    productIds?: string[];
    updatedSince?: string;
    scope?: 'complete' | 'all';
}): Promise<{ ok: boolean; products: MasterApiProduct[]; error?: string }> {
    const apiKey = process.env.MP_API_KEY?.trim();
    const apiSecret = process.env.MP_API_SECRET?.trim();
    if (!apiKey || !apiSecret) {
        return { ok: false, products: [], error: 'MP_API_KEY / MP_API_SECRET not configured on server' };
    }

    const baseUrl = (process.env.MP_API_URL || DEFAULT_MP_API_URL).trim();
    const scope = opts.scope || 'all';
    const all: MasterApiProduct[] = [];
    const limit = 100;
    let offset = 0;
    let total = Infinity;

    const targetIds = new Set<string>();
    if (opts.productId) targetIds.add(opts.productId.trim());
    for (const id of opts.productIds || []) {
        if (id && id.trim()) targetIds.add(id.trim());
    }

    try {
        // Safety cap: at most 10 pages per webhook call (1000 products)
        for (let page = 0; page < 10 && offset < total; page++) {
            const qs = new URLSearchParams({
                limit: String(limit),
                offset: String(offset),
                scope,
            });
            if (opts.productId) qs.set('product_id', opts.productId.trim());
            else if (opts.productIds && opts.productIds.length > 0) {
                qs.set('product_ids', opts.productIds.map((s) => s.trim()).filter(Boolean).join(','));
            }
            if (opts.updatedSince) qs.set('updated_since', opts.updatedSince);

            const res = await fetch(`${baseUrl}?${qs.toString()}`, {
                headers: {
                    'X-API-Key': apiKey,
                    'X-API-Secret': apiSecret,
                },
                cache: 'no-store',
            });
            const json = await res.json().catch(() => null);
            if (!res.ok || !json?.success) {
                return {
                    ok: false,
                    products: [],
                    error: json?.error || `Master API HTTP ${res.status}`,
                };
            }
            const batch: MasterApiProduct[] = Array.isArray(json.products) ? json.products : [];
            all.push(...batch);
            total = Number(json.total) || batch.length;
            if (batch.length === 0 || all.length >= total) break;
            offset += limit;
        }
    } catch (e: any) {
        return { ok: false, products: [], error: e?.message || 'Failed reaching Master Products API' };
    }

    // If caller passed targetIds and the upstream server didn't support `product_ids` yet,
    // filter cleanly so we only upsert the targeted items.
    const filtered =
        targetIds.size > 0
            ? all.filter(
                  (p) =>
                      targetIds.has(String(p.product_id || '').trim()) ||
                      (p.inventory_uuid ? targetIds.has(String(p.inventory_uuid).trim()) : false)
              )
            : all;

    return { ok: true, products: filtered };
}

/**
 * GET /api/webhooks/master-products
 * Quick health check + status summary for verifying the webhook URL is reachable.
 */
export async function GET() {
    const supabase = getServerSupabase();
    const config = await getStoredWebhookConfig(supabase);
    return NextResponse.json({
        ok: true,
        service: 'Messages Order Webapp — Master Products Webhook Receiver',
        endpoint: '/api/webhooks/master-products',
        api_configured: Boolean(process.env.MP_API_KEY?.trim() && process.env.MP_API_SECRET?.trim()),
        secret_configured: Boolean(config.webhook_secret),
        auto_accept_new_products: config.auto_accept_new_products,
        supported_events: [
            'product.created',
            'product.updated',
            'price.updated',
            'purchase_price.changed',
            'webhook.test',
        ],
    });
}

/**
 * POST /api/webhooks/master-products
 * Receives HMAC-SHA256 signed real-time webhooks from Bagmati Traders ERP Master Products.
 */
export async function POST(req: NextRequest) {
    const supabase = getServerSupabase();
    const receivedAt = new Date().toISOString();
    const logId = `whlog_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    let rawBody = '';
    try {
        rawBody = await req.text();
    } catch {
        return NextResponse.json({ ok: false, error: 'Unable to read request body' }, { status: 400 });
    }

    const config = await getStoredWebhookConfig(supabase);
    const sigHeader = req.headers.get('x-webhook-signature') || '';
    const headerEvent = req.headers.get('x-webhook-event') || '';

    if (config.webhook_secret && !verifySignature(rawBody, sigHeader, config.webhook_secret)) {
        await appendWebhookLog(supabase, {
            id: logId,
            event: headerEvent || 'unknown',
            received_at: receivedAt,
            ok: false,
            added: 0,
            updated: 0,
            skipped: 0,
            message: 'Invalid HMAC signature (check Webhook Secret in Settings)',
        });
        return NextResponse.json({ ok: false, error: 'Invalid webhook signature' }, { status: 401 });
    }

    let body: any = {};
    try {
        body = rawBody ? JSON.parse(rawBody) : {};
    } catch {
        return NextResponse.json({ ok: false, error: 'Invalid JSON payload' }, { status: 400 });
    }

    const event = String(headerEvent || body?.event || 'unknown').trim();
    const data: Record<string, any> = (body?.data && typeof body.data === 'object' ? body.data : body) || {};

    // 1. Handle webhook.test immediately
    if (event === 'webhook.test') {
        await appendWebhookLog(supabase, {
            id: logId,
            event: 'webhook.test',
            received_at: receivedAt,
            ok: true,
            added: 0,
            updated: 0,
            skipped: 0,
            message: String(data?.message || 'Test webhook received successfully!'),
        });
        return NextResponse.json({
            ok: true,
            event: 'webhook.test',
            received_at: receivedAt,
            message: 'Webhook connected and verified!',
        });
    }

    // 2. Load current profiles and existing marketplace products
    const [{ data: profileRows }, { data: existingRows }] = await Promise.all([
        supabase.from('marketplace_profiles').select('name').order('created_at', { ascending: true }),
        supabase.from('marketplace_products').select('*'),
    ]);

    const allProfileNames: string[] = Array.isArray(profileRows)
        ? profileRows.map((p: any) => String(p.name || '').trim()).filter(Boolean)
        : [];
    const realProfileNames = allProfileNames.filter((n) => n.toLowerCase() !== 'default');
    const profileNames: string[] =
        realProfileNames.length > 0
            ? realProfileNames
            : allProfileNames.length > 0
            ? allProfileNames
            : ['Default'];
    const existingList: any[] = Array.isArray(existingRows) ? existingRows : [];

    // 3. Collect target product IDs from webhook payload
    const targetIds: string[] = [];
    if (data.product_id) targetIds.push(String(data.product_id).trim());
    if (Array.isArray(data.product_ids)) {
        for (const id of data.product_ids) {
            if (id) targetIds.push(String(id).trim());
        }
    }
    if (Array.isArray(data.items)) {
        for (const it of data.items) {
            if (it?.product_id) targetIds.push(String(it.product_id).trim());
        }
    }
    const uniqueTargetIds = Array.from(new Set(targetIds.filter(Boolean)));

    let added = 0;
    let updated = 0;
    let skipped = 0;
    let failed = 0;
    let note = '';

    // 4. Pull authoritative product payloads from ERP Master Products Public API
    let fetchedProducts: MasterApiProduct[] = [];
    if (uniqueTargetIds.length === 1) {
        const res = await fetchMasterApiProducts({ productId: uniqueTargetIds[0], scope: 'all' });
        if (res.ok) fetchedProducts = res.products;
        else note = res.error || '';
    } else if (uniqueTargetIds.length > 1 && uniqueTargetIds.length <= 80) {
        const res = await fetchMasterApiProducts({ productIds: uniqueTargetIds, scope: 'all' });
        if (res.ok) fetchedProducts = res.products;
        else note = res.error || '';
    } else {
        // Bulk update (e.g. Website Auto-Rule or full Daraz Sync): pull products updated in the last 30 min
        const sinceIso = new Date(Date.now() - 30 * 60 * 1000).toISOString();
        const res = await fetchMasterApiProducts({ updatedSince: sinceIso, scope: 'complete' });
        if (res.ok) fetchedProducts = res.products;
        else note = res.error || '';
    }

    // 5. Upsert fetched products (new products from webhook appear at TOP of list!)
    if (fetchedProducts.length > 0) {
        const allowInsert =
            config.auto_accept_new_products &&
            (event === 'product.created' || event === 'product.updated' || event === 'price.updated');
        const syncRes = await upsertMasterProductsToSupabase(
            supabase,
            fetchedProducts,
            profileNames,
            existingList,
            {
                fromWebhook: true,
                webhookEvent: event,
                insertIfMissing: allowInsert,
            }
        );
        added += syncRes.added;
        updated += syncRes.updated;
        skipped += syncRes.skipped;
        failed += syncRes.failed;
    }

    // 6. Direct payload fallback/patch for `purchase_price.changed` & single `price.updated`
    // Ensures even if API key doesn't yet have Include Purchase Price turned ON,
    // real-time purchase cost & F.Market price changes still reflect immediately!
    if (
        uniqueTargetIds.length === 1 &&
        (event === 'purchase_price.changed' || (event === 'price.updated' && data.fmarket_price !== undefined))
    ) {
        const needle = uniqueTargetIds[0];
        const matchRow = existingList.find((r: any) => {
            const code = String(r.inventory_id || r.profile_data?._inventory_id || '').trim();
            const uuid = String(r.profile_data?._inventory_uuid || '').trim();
            return code === needle || uuid === needle;
        });

        if (matchRow) {
            const pd: Record<string, any> = { ...(matchRow.profile_data || {}) };
            let dirty = false;

            if (event === 'purchase_price.changed' && Number(data.new_price) > 0) {
                pd._purchase_price = Number(data.new_price);
                pd._last_purchase_price_change = {
                    old_price: data.old_price != null ? Number(data.old_price) : null,
                    new_price: Number(data.new_price),
                    diff_rs: data.diff_rs != null ? Number(data.diff_rs) : null,
                    diff_pct: data.diff_pct != null ? Number(data.diff_pct) : null,
                    source: data.source || 'webhook',
                    changed_at: data.changed_at || receivedAt,
                };
                pd._webhook_updated_at = receivedAt;
                pd._webhook_event = event;
                dirty = true;
            }

            if (event === 'price.updated' && Number(data.fmarket_price) > 0) {
                const newFmPrice = Number(data.fmarket_price);
                for (const name of profileNames) {
                    if (pd[name]) {
                        pd[name] = { ...pd[name], price: newFmPrice };
                    }
                }
                pd._webhook_updated_at = receivedAt;
                pd._webhook_event = event;
                dirty = true;
            }

            if (dirty && fetchedProducts.length === 0) {
                const { error } = await supabase
                    .from('marketplace_products')
                    .update({ profile_data: pd, updated_at: receivedAt })
                    .eq('id', matchRow.id);
                if (!error) updated++;
                else failed++;
            } else if (dirty && event === 'purchase_price.changed') {
                // Re-apply purchase price on top in case API key had include_purchase_price=false
                const { data: latestRow } = await supabase
                    .from('marketplace_products')
                    .select('profile_data')
                    .eq('id', matchRow.id)
                    .maybeSingle();
                const latestPd = { ...(latestRow?.profile_data || pd) };
                if (!latestPd._purchase_price || Number(latestPd._purchase_price) !== Number(data.new_price)) {
                    latestPd._purchase_price = Number(data.new_price);
                    latestPd._last_purchase_price_change = pd._last_purchase_price_change;
                    await supabase
                        .from('marketplace_products')
                        .update({ profile_data: latestPd, updated_at: receivedAt })
                        .eq('id', matchRow.id);
                }
            }
        }
    }

    const summaryMsg =
        note && added === 0 && updated === 0
            ? `Webhook received (${event}), API fetch note: ${note}`
            : `Processed ${event}: ${added} added, ${updated} updated${skipped ? `, ${skipped} skipped` : ''}${failed ? `, ${failed} failed` : ''}`;

    await appendWebhookLog(supabase, {
        id: logId,
        event,
        received_at: receivedAt,
        ok: failed === 0,
        added,
        updated,
        skipped,
        message: summaryMsg,
        product_id: uniqueTargetIds[0] || null,
    });

    return NextResponse.json({
        ok: failed === 0,
        event,
        received_at: receivedAt,
        added,
        updated,
        skipped,
        failed,
        message: summaryMsg,
    });
}
