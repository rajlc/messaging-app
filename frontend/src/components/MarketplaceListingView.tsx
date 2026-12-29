"use client";

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
    Store, Upload, Download, Plus, Settings as SettingsIcon, FileSpreadsheet,
    CheckCircle2, Clock, Trash2, Eye, Edit3, X, Check, Copy, ChevronRight,
    MapPin, Tag, Sparkles, AlertCircle, Search, Filter, Layers, ExternalLink,
    CheckSquare, Square, RefreshCw, AlertTriangle, ShieldCheck, ArrowUpDown,
    Folder, Play, MonitorPlay, CheckCheck, Info,
    Package, Link2, Unlink, Webhook, BookOpen, KeyRound, TrendingUp, TrendingDown
} from 'lucide-react';
import * as xlsx from 'xlsx';
import {
    fetchMarketplaceSettings,
    addMarketplaceProfile,
    updateMarketplaceProfile,
    deleteMarketplaceProfile,
    addMarketplaceCategory,
    deleteMarketplaceCategory,
    addMarketplaceLocation,
    deleteMarketplaceLocation,
    fetchMarketplaceProducts,
    saveMarketplaceProduct,
    deleteMarketplaceProduct,
    batchUpdateProductStatus,
    fetchImageFolderSetting,
    saveImageFolderSetting,
    fetchWebhookConfig,
    saveWebhookConfig,
    fetchWebhookLogs,
    marketplaceSupabase,
    isRealMarketplaceProfile,
    searchInventoryProducts,
    fetchListedInventoryIds,
    fetchPendingInventoryProducts,
    syncApiProductsToListing,
    MarketplaceProfile,
    MarketplaceCategory,
    MarketplaceLocation,
    ProductItem,
    ImageFolderSetting,
    InventoryProductRef,
    WebhookConfigSetting,
    WebhookLogEntry
} from '@/lib/marketplace-supabase';
import { fetchFacebookApiProducts, getApiIntegrationStatus } from '@/app/actions/mp-api-actions';
import { evaluatePriceMargin } from '@/lib/marketplace-sync-helper';

/* ─── Smart pagination: 1 … 4 5 [6] 7 8 … 63, prev/next, first/last, jump-to-page, page size ─── */
function getPageItems(current: number, total: number): (number | '…')[] {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const items: (number | '…')[] = [1];
    const start = Math.max(2, current - 1);
    const end = Math.min(total - 1, current + 1);
    if (start > 2) items.push('…');
    for (let i = start; i <= end; i++) items.push(i);
    if (end < total - 1) items.push('…');
    items.push(total);
    return items;
}

function SmartPagination({ page, totalPages, total, pageSize, onPage, onPageSize }: {
    page: number; totalPages: number; total: number; pageSize: number;
    onPage: (p: number) => void; onPageSize: (n: number) => void;
}) {
    const [jump, setJump] = useState('');
    const from = (page - 1) * pageSize + 1;
    const to = Math.min(page * pageSize, total);
    const btn = 'min-w-[32px] h-8 px-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-indigo-50 hover:text-indigo-600 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-white cursor-pointer transition-all';
    const go = () => {
        const n = parseInt(jump, 10);
        if (!isNaN(n)) onPage(Math.min(Math.max(1, n), totalPages));
        setJump('');
    };

    return (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40">
            <div className="flex items-center gap-3 text-xs text-slate-500">
                <span>Showing <strong className="text-slate-700 dark:text-slate-200">{from}–{to}</strong> of <strong className="text-slate-700 dark:text-slate-200">{total}</strong></span>
                <select
                    value={pageSize}
                    onChange={(e) => onPageSize(Number(e.target.value))}
                    className="h-8 px-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                    {[10, 25, 50, 100].map(n => <option key={n} value={n}>{n} / page</option>)}
                </select>
            </div>

            <div className="flex items-center gap-1">
                <button className={btn} disabled={page === 1} onClick={() => onPage(1)} title="First page">«</button>
                <button className={btn} disabled={page === 1} onClick={() => onPage(page - 1)} title="Previous page">‹</button>
                {getPageItems(page, totalPages).map((it, i) =>
                    it === '…' ? (
                        <span key={`e${i}`} className="px-1.5 text-slate-400 text-xs select-none">…</span>
                    ) : (
                        <button
                            key={it}
                            onClick={() => onPage(it)}
                            className={`${btn} ${it === page ? '!bg-indigo-600 !text-white !border-indigo-600 hover:!bg-indigo-600' : ''}`}
                        >
                            {it}
                        </button>
                    )
                )}
                <button className={btn} disabled={page === totalPages} onClick={() => onPage(page + 1)} title="Next page">›</button>
                <button className={btn} disabled={page === totalPages} onClick={() => onPage(totalPages)} title="Last page">»</button>
            </div>

            <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <span>Go to</span>
                <input
                    value={jump}
                    onChange={(e) => setJump(e.target.value.replace(/\D/g, ''))}
                    onKeyDown={(e) => { if (e.key === 'Enter') go(); }}
                    placeholder={`1-${totalPages}`}
                    className="w-16 h-8 px-2 text-xs text-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 focus:outline-hidden"
                />
                <button className={btn} onClick={go}>Go</button>
            </div>
        </div>
    );
}

/* ─── Helper: safely read a profile's { title, price, final_description } (skipping _metadata keys) ─── */
function getProfileEntry(product: ProductItem, profileName?: string): { title: string; price: number; final_description: string } {
    const pd = product.profile_data || {};
    const isEntry = (v: any) => v && typeof v === 'object' && !Array.isArray(v) && ('title' in v || 'price' in v);

    if (profileName && isEntry(pd[profileName])) {
        return {
            title: String(pd[profileName].title || ''),
            price: Number(pd[profileName].price) || 0,
            final_description: String(pd[profileName].final_description || ''),
        };
    }
    if (isEntry(pd.Default)) {
        return {
            title: String(pd.Default.title || ''),
            price: Number(pd.Default.price) || 0,
            final_description: String(pd.Default.final_description || ''),
        };
    }
    for (const [k, v] of Object.entries(pd)) {
        if (!k.startsWith('_') && isEntry(v)) {
            return {
                title: String((v as any).title || ''),
                price: Number((v as any).price) || 0,
                final_description: String((v as any).final_description || ''),
            };
        }
    }
    return { title: '', price: 0, final_description: '' };
}

interface BulkQueueJob {
    id: string;
    status: 'running' | 'waiting_manual' | 'cooldown' | 'completed' | 'cancelled' | 'error';
    publishMode: 'manual' | 'auto';
    runBackground: boolean;
    profileName: string;
    totalListings: number;
    batchSize: number;
    totalBatches: number;
    currentBatch: number;
    currentBatchSize: number;
    currentBatchDone: number;
    currentBatchTitles: string[];
    completedCount: number;
    completedProductIds: string[];
    failedItems: { productId: string | null; title: string; reason: string }[];
    message: string;
    startedAt: number;
    finishedAt: number | null;
    isClientChunked?: boolean;
}

export default function MarketplaceListingView() {
    // Core Data State
    const [profiles, setProfiles] = useState<MarketplaceProfile[]>([]);
    const [categories, setCategories] = useState<MarketplaceCategory[]>([]);
    const [locations, setLocations] = useState<MarketplaceLocation[]>([]);
    const [products, setProducts] = useState<ProductItem[]>([]);
    const [loading, setLoading] = useState(true);

    // Real profiles exclude placeholder "Default" — required before Bulk Listing can run
    const realProfiles = useMemo(() => profiles.filter(isRealMarketplaceProfile), [profiles]);
    const hasRealProfile = realProfiles.length > 0;
    const displayProfiles = useMemo(
        () => (realProfiles.length > 0 ? realProfiles : profiles),
        [realProfiles, profiles]
    );

    // Image Folder Settings
    const [imageFolderSetting, setImageFolderSetting] = useState<ImageFolderSetting>({
        folder_path: 'C:\\Users\\Bagmati Traders\\Downloads\\Marketplace_Images',
        auto_clean: true
    });

    // Companion Connection Status & Live Auto-Batch Queue State
    const [companionOnline, setCompanionOnline] = useState<boolean | null>(null);
    const [companionSupportsQueue, setCompanionSupportsQueue] = useState<boolean>(false);
    const [activeQueueJob, setActiveQueueJob] = useState<BulkQueueJob | null>(null);
    const markedCompletedIdsRef = useRef<Set<string>>(new Set());
    const clientChunkCancelRef = useRef<boolean>(false);
    const clientChunkNextRef = useRef<(() => void) | null>(null);
    const profilesRef = useRef<MarketplaceProfile[]>(profiles);
    useEffect(() => { profilesRef.current = profiles; }, [profiles]);

    // Filter & Search State
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedProfileFilter, setSelectedProfileFilter] = useState('all');
    const [selectedStatusFilter, setSelectedStatusFilter] = useState('all');
    const [selectedPriceAlertFilter, setSelectedPriceAlertFilter] = useState<'all' | 'loss' | 'low'>('all');

    // Selection State
    const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(new Set());

    // Modals
    const [showSettingsModal, setShowSettingsModal] = useState(false);
    const [showAddListModal, setShowAddListModal] = useState(false);
    const [showViewModal, setShowViewModal] = useState<ProductItem | null>(null);
    const [editingProduct, setEditingProduct] = useState<ProductItem | null>(null);
    const [deleteConfirmItem, setDeleteConfirmItem] = useState<ProductItem | null>(null);
    const [showExportModal, setShowExportModal] = useState(false);
    const [showImportModal, setShowImportModal] = useState(false);
    const [showMarketplaceAddModal, setShowMarketplaceAddModal] = useState(false);
    const [showBulkListingModal, setShowBulkListingModal] = useState(false);

    // Settings Modal active tab
    const [settingsTab, setSettingsTab] = useState<'profile' | 'category' | 'location' | 'imageFolder' | 'apiWebhook'>('profile');

    /* ─── Initial Load (Direct from Supabase) + Live Webhook Auto-Refresh ─── */
    useEffect(() => {
        loadAllData();
        checkCompanion();

        // Live refresh when ERP webhook inserts/updates marketplace_products
        let refreshTimer: ReturnType<typeof setTimeout> | null = null;
        const channel = marketplaceSupabase
            .channel('marketplace_products_webhook_live')
            .on(
                'postgres_changes',
                { event: '*', schema: 'public', table: 'marketplace_products' },
                () => {
                    if (refreshTimer) clearTimeout(refreshTimer);
                    refreshTimer = setTimeout(() => {
                        loadAllData({ silent: true });
                    }, 600);
                }
            )
            .subscribe();

        return () => {
            if (refreshTimer) clearTimeout(refreshTimer);
            marketplaceSupabase.removeChannel(channel);
        };
    }, []);

    const markProductsCompletedIncremental = async (productIds: string[], profileName: string) => {
        if (!profileName || !Array.isArray(productIds) || productIds.length === 0) return;
        const freshIds = productIds.filter(id => id && !markedCompletedIdsRef.current.has(id));
        if (freshIds.length === 0) return;
        freshIds.forEach(id => markedCompletedIdsRef.current.add(id));

        try {
            const profList = profilesRef.current;
            await batchUpdateProductStatus(freshIds, profileName, 'completed', profList);
            const freshSet = new Set(freshIds);
            setProducts(prev => prev.map(p => {
                if (!freshSet.has(p.id)) return p;
                const nextMap = { ...p.status_map };
                if (profileName === 'all') {
                    profList.forEach(prof => { nextMap[prof.name] = 'completed'; });
                } else {
                    nextMap[profileName] = 'completed';
                }
                return { ...p, status_map: nextMap };
            }));
            setSelectedProductIds(prev => {
                const next = new Set(prev);
                freshIds.forEach(id => next.delete(id));
                return next;
            });
        } catch (err) {
            console.error('Incremental batch status update failed:', err);
            freshIds.forEach(id => markedCompletedIdsRef.current.delete(id));
        }
    };

    const checkCompanion = async () => {
        try {
            const res = await fetch('http://localhost:3000/api/status', { method: 'GET' });
            if (res.ok) {
                const data = await res.json().catch(() => ({}));
                setCompanionOnline(true);
                setCompanionSupportsQueue(!!data?.supportsQueue);
                if (data?.activeJob) {
                    setActiveQueueJob(data.activeJob);
                }
            } else {
                setCompanionOnline(false);
                setCompanionSupportsQueue(false);
            }
        } catch {
            setCompanionOnline(false);
            setCompanionSupportsQueue(false);
        }
    };

    // Poll server-managed Auto-Batch Queue job status live & mark completed items per batch
    useEffect(() => {
        if (!activeQueueJob || activeQueueJob.isClientChunked) return;
        const isLive = ['running', 'waiting_manual', 'cooldown'].includes(activeQueueJob.status);
        if (!isLive) {
            if (activeQueueJob.completedProductIds?.length > 0 && activeQueueJob.profileName) {
                markProductsCompletedIncremental(activeQueueJob.completedProductIds, activeQueueJob.profileName);
            }
            return;
        }

        let cancelled = false;
        const poll = async () => {
            try {
                const res = await fetch(`http://localhost:3000/api/jobs/${encodeURIComponent(activeQueueJob.id)}`);
                if (!res.ok || cancelled) return;
                const data = await res.json().catch(() => null);
                if (!data?.job || cancelled) return;
                const job: BulkQueueJob = data.job;
                setActiveQueueJob(job);
                if (job.completedProductIds?.length > 0 && job.profileName) {
                    await markProductsCompletedIncremental(job.completedProductIds, job.profileName);
                }
            } catch {
                // Keep trying until helper responds
            }
        };

        const timer = setInterval(poll, 1800);
        return () => {
            cancelled = true;
            clearInterval(timer);
        };
    }, [activeQueueJob?.id, activeQueueJob?.status, activeQueueJob?.isClientChunked]);

    const handleQueueNextBatch = async () => {
        if (!activeQueueJob) return;
        if (activeQueueJob.isClientChunked) {
            clientChunkNextRef.current?.();
            return;
        }
        try {
            const res = await fetch(`http://localhost:3000/api/jobs/${encodeURIComponent(activeQueueJob.id)}/next`, { method: 'POST' });
            if (res.ok) {
                const data = await res.json().catch(() => null);
                if (data?.job) setActiveQueueJob(data.job);
            }
        } catch (err) {
            console.error('Failed to trigger next batch:', err);
        }
    };

    const handleQueueCancel = async () => {
        if (!activeQueueJob) return;
        if (activeQueueJob.isClientChunked) {
            clientChunkCancelRef.current = true;
            clientChunkNextRef.current?.();
            setActiveQueueJob(prev => prev ? {
                ...prev,
                status: 'cancelled',
                finishedAt: Date.now(),
                message: `Queue stopped after ${prev.completedCount}/${prev.totalListings} product(s).`
            } : null);
            return;
        }
        try {
            const res = await fetch(`http://localhost:3000/api/jobs/${encodeURIComponent(activeQueueJob.id)}/cancel`, { method: 'POST' });
            if (res.ok) {
                const data = await res.json().catch(() => null);
                if (data?.job) setActiveQueueJob(data.job);
            }
        } catch (err) {
            console.error('Failed to cancel queue:', err);
        }
    };

    // Fallback chunk-by-chunk runner ONLY if the local helper is running an older server.js without supportsQueue
    const startLegacyClientChunkedQueue = async (
        mappedListings: any[],
        batchSize: number,
        publishMode: 'manual' | 'auto',
        runBackground: boolean,
        profileName: string
    ) => {
        markedCompletedIdsRef.current = new Set();
        clientChunkCancelRef.current = false;
        const totalBatches = Math.ceil(mappedListings.length / batchSize);
        const completedIds: string[] = [];
        const failedItems: { productId: string | null; title: string; reason: string }[] = [];
        const jobId = `client_job_${Date.now()}`;
        const startedAt = Date.now();

        setActiveQueueJob({
            id: jobId,
            status: 'running',
            publishMode,
            runBackground,
            profileName,
            totalListings: mappedListings.length,
            batchSize,
            totalBatches,
            currentBatch: 1,
            currentBatchSize: Math.min(batchSize, mappedListings.length),
            currentBatchDone: 0,
            currentBatchTitles: mappedListings.slice(0, batchSize).map(l => l.title),
            completedCount: 0,
            completedProductIds: [],
            failedItems: [],
            message: `Starting Batch 1/${totalBatches}...`,
            startedAt,
            finishedAt: null,
            isClientChunked: true,
        });

        for (let b = 0; b < totalBatches; b++) {
            if (clientChunkCancelRef.current) break;
            const chunk = mappedListings.slice(b * batchSize, (b + 1) * batchSize);
            const hasMore = b < totalBatches - 1;

            setActiveQueueJob(prev => prev ? {
                ...prev,
                status: 'running',
                currentBatch: b + 1,
                currentBatchSize: chunk.length,
                currentBatchDone: 0,
                currentBatchTitles: chunk.map(l => l.title),
                message: `Batch ${b + 1}/${totalBatches}: Running ${chunk.length} tab(s)...`
            } : null);

            try {
                const res = await fetch('http://localhost:3000/api/launch', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        listings: chunk,
                        publishMode,
                        runBackground,
                        imageFolder: imageFolderSetting.folder_path,
                        autoClean: imageFolderSetting.auto_clean
                    })
                });
                if (!res.ok) {
                    const errData = await res.json().catch(() => ({}));
                    throw new Error(errData.error || 'Helper request failed');
                }

                const chunkIds = chunk.map(c => c.productId).filter(Boolean);
                completedIds.push(...chunkIds);
                await markProductsCompletedIncremental(chunkIds, profileName);

                setActiveQueueJob(prev => prev ? {
                    ...prev,
                    currentBatchDone: chunk.length,
                    completedCount: completedIds.length,
                    completedProductIds: [...completedIds],
                } : null);

                if (hasMore && !clientChunkCancelRef.current) {
                    if (publishMode === 'manual') {
                        setActiveQueueJob(prev => prev ? {
                            ...prev,
                            status: 'waiting_manual',
                            message: `Batch ${b + 1}/${totalBatches} opened. Publish your tabs, then click "Launch Next Batch" (update server.js for auto-advance).`
                        } : null);
                        await new Promise<void>(resolve => {
                            clientChunkNextRef.current = () => {
                                clientChunkNextRef.current = null;
                                resolve();
                            };
                        });
                    } else {
                        setActiveQueueJob(prev => prev ? {
                            ...prev,
                            status: 'cooldown',
                            message: `Batch ${b + 1}/${totalBatches} complete! Launching Batch ${b + 2}/${totalBatches} in 3s...`
                        } : null);
                        await new Promise(r => setTimeout(r, 3000));
                    }
                }
            } catch (err: any) {
                chunk.forEach(c => failedItems.push({ productId: c.productId || null, title: c.title, reason: err?.message || 'Batch failed' }));
                setActiveQueueJob(prev => prev ? { ...prev, failedItems: [...failedItems] } : null);
                break;
            }
        }

        setActiveQueueJob(prev => prev ? {
            ...prev,
            status: clientChunkCancelRef.current ? 'cancelled' : (failedItems.length && completedIds.length === 0 ? 'error' : 'completed'),
            finishedAt: Date.now(),
            message: clientChunkCancelRef.current
                ? `Queue stopped after ${completedIds.length}/${mappedListings.length} product(s).`
                : `All done! Processed ${completedIds.length}/${mappedListings.length} product(s) across ${totalBatches} batch(es).`
        } : null);
    };

    const loadAllData = async (opts?: { silent?: boolean }) => {
        if (!opts?.silent) setLoading(true);
        try {
            const [settings, prods, folderSet] = await Promise.all([
                fetchMarketplaceSettings(),
                fetchMarketplaceProducts(),
                fetchImageFolderSetting()
            ]);

            setProfiles(settings.profiles || []);
            if (settings.categories?.length) setCategories(settings.categories);
            if (settings.locations?.length) setLocations(settings.locations);
            if (Array.isArray(prods)) setProducts(prods);
            if (folderSet) setImageFolderSetting(folderSet);
        } catch (e) {
            console.error('Failed to load marketplace data:', e);
        } finally {
            if (!opts?.silent) setLoading(false);
        }
    };

    /* ─── Sync products from ERP Master Products API ─── */
    const [syncing, setSyncing] = useState(false);
    const handleSyncFromApi = async () => {
        setSyncing(true);
        try {
            const res = await fetchFacebookApiProducts({ force: true, scope: 'complete' });
            if (!res.success) {
                alert(`API sync failed: ${res.error}`);
                return;
            }
            if (res.products.length === 0) {
                alert('API returned no generated products yet.');
                return;
            }
            const r = await syncApiProductsToListing(res.products, profiles, products);
            await loadAllData();
            const permNote =
                res.permissions && !res.permissions.include_purchase_price
                    ? '\n\nNote: Purchase Price was not returned by your ERP API Key. Enable "Include Purchase Price & Cost History" on this key in ERP -> Daraz Analysis -> Master Products -> API & Webhooks, then Sync again.'
                    : '';
            alert(`API sync complete: ${r.added} added, ${r.updated} updated${r.failed ? `, ${r.failed} failed` : ''}.${permNote}`);
        } catch (e: any) {
            alert(`API sync error: ${e?.message || e}`);
        } finally {
            setSyncing(false);
        }
    };

    /* ─── Price Alert Summary Counts ─── */
    const getProductAlertLevel = (p: ProductItem): 'loss' | 'low' | 'ok' => {
        if (!p.purchase_price || p.purchase_price <= 0) return 'ok';
        const targetProfiles =
            selectedProfileFilter !== 'all'
                ? displayProfiles.filter((pr) => pr.name === selectedProfileFilter)
                : displayProfiles;
        if (targetProfiles.length === 0) {
            const entry = getProfileEntry(p);
            return evaluatePriceMargin(entry.price, p.purchase_price).level;
        }
        let worst: 'loss' | 'low' | 'ok' = 'ok';
        for (const prof of targetProfiles) {
            const entry = getProfileEntry(p, prof.name);
            const m = evaluatePriceMargin(entry.price, p.purchase_price);
            if (m.level === 'loss') return 'loss';
            if (m.level === 'low') worst = 'low';
        }
        return worst;
    };

    const { lossCount, lowMarginCount } = useMemo(() => {
        let loss = 0;
        let low = 0;
        for (const p of products) {
            const lvl = getProductAlertLevel(p);
            if (lvl === 'loss') loss++;
            else if (lvl === 'low') low++;
        }
        return { lossCount: loss, lowMarginCount: low };
    }, [products, displayProfiles, selectedProfileFilter]);

    const handleOpenBulkListing = () => {
        if (!hasRealProfile) {
            alert('Please add a real Marketplace Profile name first (cannot be "Default") in Settings -> Marketplace Profile before using Bulk Listing.');
            setSettingsTab('profile');
            setShowSettingsModal(true);
            return;
        }
        if (selectedProductIds.size === 0) {
            alert('Please select at least one product using the checkboxes below to launch bulk listing.');
            return;
        }
        setShowBulkListingModal(true);
    };

    /* ─── Selection Helpers ─── */
    const filteredProducts = products.filter(p => {
        const q = searchQuery.trim().toLowerCase();
        const matchesSearch = !q ||
            Object.values(p.profile_data || {}).some((pd: any) => pd?.title?.toLowerCase?.().includes(q)) ||
            p.category?.toLowerCase().includes(q) ||
            p.location?.toLowerCase().includes(q) ||
            (p.highlights || '').toLowerCase().includes(q) ||
            (p.inventory_id || '').toLowerCase().includes(q);

        let matchesStatus = true;
        if (selectedStatusFilter !== 'all') {
            if (selectedProfileFilter !== 'all') {
                matchesStatus = (p.status_map?.[selectedProfileFilter] || 'pending') === selectedStatusFilter;
            } else {
                matchesStatus = Object.values(p.status_map || {}).some(st => st === selectedStatusFilter);
            }
        }

        let matchesPriceAlert = true;
        if (selectedPriceAlertFilter !== 'all') {
            matchesPriceAlert = getProductAlertLevel(p) === selectedPriceAlertFilter;
        }

        return matchesSearch && matchesStatus && matchesPriceAlert;
    });

    /* ─── Pagination ─── */
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
    const currentPage = Math.min(page, totalPages);
    const pagedProducts = filteredProducts.slice((currentPage - 1) * pageSize, currentPage * pageSize);

    // Back to page 1 whenever the filters / search / page size change
    useEffect(() => { setPage(1); }, [searchQuery, selectedProfileFilter, selectedStatusFilter, selectedPriceAlertFilter, pageSize]);

    const toggleSelectAll = () => {
        // Select / deselect every product on the CURRENT page (selection is kept across pages)
        const allOnPageSelected = pagedProducts.length > 0 && pagedProducts.every(p => selectedProductIds.has(p.id));
        const next = new Set(selectedProductIds);
        if (allOnPageSelected) {
            pagedProducts.forEach(p => next.delete(p.id));
        } else {
            pagedProducts.forEach(p => next.add(p.id));
        }
        setSelectedProductIds(next);
    };

    const toggleSelect = (id: string) => {
        const next = new Set(selectedProductIds);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        setSelectedProductIds(next);
    };

    /* ─── Delete Product ─── */
    const handleDeleteProduct = async (id: string) => {
        try {
            await deleteMarketplaceProduct(id);
            setProducts(prev => prev.filter(p => p.id !== id));
            setSelectedProductIds(prev => {
                const next = new Set(prev);
                next.delete(id);
                return next;
            });
            setDeleteConfirmItem(null);
        } catch (e) {
            console.error('Failed to delete product:', e);
        }
    };

    /* ─── Export to Excel ─── */
    const handleExportExcel = () => {
        if (products.length === 0) {
            alert('No products available to export.');
            return;
        }

        const wb = xlsx.utils.book_new();
        const headers: string[] = ['Inventory ID', 'Product Name', 'Purchase Price', 'Highlights'];
        for (const prof of profiles) {
            headers.push(`Product Name (${prof.name})`);
            headers.push(`Price (${prof.name})`);
        }
        headers.push('Category', 'Condition', 'Location', 'Description', 'Image 1', 'Image 2', 'Image 3', 'Image 4');

        const rows = products.map(p => {
            const firstProfName = profiles[0]?.name || 'Default';
            const row: Record<string, any> = {
                'Inventory ID': p.inventory_id || '',
                'Product Name': p.profile_data?.[firstProfName]?.title || 'Untitled',
                'Purchase Price': p.purchase_price ?? '',
                'Highlights': p.highlights || '',
            };
            for (const prof of profiles) {
                row[`Product Name (${prof.name})`] = p.profile_data?.[prof.name]?.title || '';
                row[`Price (${prof.name})`] = p.profile_data?.[prof.name]?.price || 0;
            }
            row['Category'] = p.category;
            row['Condition'] = p.condition;
            row['Location'] = p.location;
            row['Description'] = p.description;
            row['Image 1'] = p.images?.[0] || '';
            row['Image 2'] = p.images?.[1] || '';
            row['Image 3'] = p.images?.[2] || '';
            row['Image 4'] = p.images?.[3] || '';
            return row;
        });

        const ws = xlsx.utils.json_to_sheet(rows, { header: headers });
        xlsx.utils.book_append_sheet(wb, ws, 'Marketplace Listings');
        xlsx.writeFile(wb, `Marketplace_Listings_${new Date().toISOString().slice(0, 10)}.xlsx`);
    };

    return (
        <div className="flex-1 h-screen overflow-y-auto bg-slate-50 dark:bg-slate-900 p-4 md:p-6 pb-24">
            <div className="w-full space-y-4">
                {/* ─── 1. TOP HEADER ─── */}
                <div className="bg-white dark:bg-slate-800 p-4 lg:p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center text-white shadow-md shadow-indigo-500/20 flex-shrink-0">
                            <Store size={26} />
                        </div>
                        <div>
                            <h1 className="text-xl font-extrabold text-slate-800 dark:text-slate-100 tracking-tight flex items-center gap-2 flex-wrap">
                                Marketplace Listing Products
                                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400 border border-indigo-200/60 dark:border-indigo-800/60">
                                    {products.length} Products
                                </span>
                                <button
                                    onClick={() => {
                                        setSettingsTab('apiWebhook');
                                        setShowSettingsModal(true);
                                    }}
                                    className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-violet-50 text-violet-700 hover:bg-violet-100 dark:bg-violet-950/50 dark:text-violet-300 border border-violet-200/70 dark:border-violet-800/70 cursor-pointer transition-all"
                                    title="View Master Products API v2 Docs, Webhook URL & Live Webhook Logs"
                                >
                                    <Webhook size={11} /> API & Webhook
                                </button>
                            </h1>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                Manage, customize, export, and automate product listings for Facebook Marketplace
                            </p>
                        </div>
                    </div>

                    {/* Action Columns: 1. Helper Online | 2. Bulk Listing | 3. Import/Export | 4. Add List/Settings */}
                    <div className="flex items-center gap-2.5 flex-wrap">
                        {/* Column 1: Helper Status Indicator */}
                        <div
                            onClick={checkCompanion}
                            className={`inline-flex items-center justify-center gap-2 h-[68px] px-3.5 rounded-xl text-xs font-bold cursor-pointer transition-all shadow-2xs select-none active:scale-95 ${
                                companionOnline === true
                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800'
                                    : companionOnline === false
                                    ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800'
                                    : 'bg-slate-100 text-slate-500 border border-slate-200'
                            }`}
                            title="Click to recheck local automation companion status"
                        >
                            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${companionOnline ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
                            <div className="flex flex-col text-left">
                                <span className="text-[11px] font-extrabold leading-tight">
                                    {companionOnline ? 'Helper Online' : 'Helper Offline'}
                                </span>
                                <span className="text-[10px] font-medium opacity-70">
                                    {companionOnline ? 'Port 3000' : 'Disconnected'}
                                </span>
                            </div>
                        </div>

                        {/* Column 1b: Sync from Marketplace API */}
                        <button
                            onClick={handleSyncFromApi}
                            disabled={syncing}
                            className="inline-flex items-center justify-center gap-2 h-[68px] px-4 rounded-xl text-xs font-bold transition-all cursor-pointer active:scale-95 shadow-2xs bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200/80 disabled:opacity-60"
                            title="Fetch generated products (title, description, price, images) from the Marketplace API"
                        >
                            <RefreshCw size={15} className={`shrink-0 ${syncing ? 'animate-spin' : ''}`} />
                            <div className="flex flex-col text-left">
                                <span className="font-extrabold text-[12px] leading-tight">Sync API</span>
                                <span className="text-[10px] font-medium opacity-80">{syncing ? 'Fetching...' : 'Get products'}</span>
                            </div>
                        </button>

                        {/* Column 2: Bulk Listing Button (requires at least one real profile, not "Default") */}
                        <button
                            onClick={handleOpenBulkListing}
                            className={`inline-flex items-center justify-center gap-2 h-[68px] px-4 rounded-xl text-xs font-bold transition-all border-none cursor-pointer active:scale-95 shadow-sm ${
                                !hasRealProfile
                                    ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 hover:bg-amber-100 border border-amber-200 dark:border-amber-800'
                                    : selectedProductIds.size > 0
                                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-500/25 ring-2 ring-emerald-500/30'
                                    : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 hover:bg-emerald-100 border border-emerald-200/80 dark:border-emerald-900/60'
                            }`}
                            title={
                                !hasRealProfile
                                    ? 'Add a real Marketplace Profile name (not "Default") in Settings to enable Bulk Listing'
                                    : 'Directly launch selected products to Facebook Marketplace'
                            }
                        >
                            {!hasRealProfile ? <AlertTriangle size={15} className="shrink-0" /> : <Play size={15} className="fill-current shrink-0" />}
                            <div className="flex flex-col text-left">
                                <span className="font-extrabold text-[12px] leading-tight">Bulk Listing</span>
                                <span className="text-[10px] font-medium opacity-80">
                                    {!hasRealProfile
                                        ? 'Set real profile'
                                        : selectedProductIds.size > 0
                                        ? `${selectedProductIds.size} Selected`
                                        : 'Select items'}
                                </span>
                            </div>
                        </button>

                        {/* Column 3: Stacked Import & Export */}
                        <div className="flex flex-col gap-1.5">
                            <button
                                onClick={() => setShowImportModal(true)}
                                className="inline-flex items-center justify-center gap-1.5 h-[31px] px-3.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-700/80 hover:bg-slate-200 dark:hover:bg-slate-700 transition-all border-none cursor-pointer active:scale-95 shadow-2xs"
                                title="Import listings from Excel"
                            >
                                <Upload size={13} /> Import
                            </button>
                            <button
                                onClick={handleExportExcel}
                                className="inline-flex items-center justify-center gap-1.5 h-[31px] px-3.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-700/80 hover:bg-slate-200 dark:hover:bg-slate-700 transition-all border-none cursor-pointer active:scale-95 shadow-2xs"
                                title="Export current listings to Excel"
                            >
                                <Download size={13} /> Export
                            </button>
                        </div>

                        {/* Column 4: Stacked Add List & Settings */}
                        <div className="flex flex-col gap-1.5">
                            <button
                                onClick={() => {
                                    setEditingProduct(null);
                                    setShowAddListModal(true);
                                }}
                                className="inline-flex items-center justify-center gap-1.5 h-[31px] px-3.5 rounded-lg text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 active:scale-95 transition-all shadow-sm shadow-indigo-500/25 border-none cursor-pointer"
                                title="Create a new listing item"
                            >
                                <Plus size={14} /> Add List
                            </button>
                            <button
                                onClick={() => setShowSettingsModal(true)}
                                className="inline-flex items-center justify-center gap-1.5 h-[31px] px-3.5 rounded-lg text-xs font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 border border-indigo-200/80 dark:border-indigo-800/80 transition-all cursor-pointer active:scale-95 shadow-2xs"
                                title="Marketplace Settings (Profiles, Categories, Locations, Image Folder)"
                            >
                                <SettingsIcon size={13} /> Settings
                            </button>
                        </div>
                    </div>
                </div>

                {/* ─── 1b. REAL PROFILE REQUIRED BANNER ─── */}
                {!loading && !hasRealProfile && (
                    <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start sm:items-center gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                            <AlertTriangle size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                            <span>
                                <strong>Real Marketplace Profile Required for Bulk Listing:</strong> Profile name cannot be <code>Default</code>. Please add or rename your real Facebook Marketplace profile name in Settings.
                            </span>
                        </div>
                        <button
                            onClick={() => {
                                setSettingsTab('profile');
                                setShowSettingsModal(true);
                            }}
                            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white border-none cursor-pointer shrink-0 transition-all active:scale-95"
                        >
                            <SettingsIcon size={13} /> Configure Profile
                        </button>
                    </div>
                )}

                {/* ─── 1c. LIVE AUTO-BATCH QUEUE PROGRESS BANNER ─── */}
                {activeQueueJob && (() => {
                    const isRunning = ['running', 'waiting_manual', 'cooldown'].includes(activeQueueJob.status);
                    const pct = activeQueueJob.totalListings > 0
                        ? Math.min(100, Math.round((activeQueueJob.completedCount / activeQueueJob.totalListings) * 100))
                        : 0;
                    const tone =
                        activeQueueJob.status === 'completed'
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70'
                            : activeQueueJob.status === 'error'
                            ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/70'
                            : activeQueueJob.status === 'cancelled'
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70'
                            : 'bg-indigo-50/90 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800/70';
                    return (
                        <div className={`rounded-2xl border px-4 py-3.5 shadow-xs space-y-2.5 ${tone}`}>
                            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                                <div className="flex items-start sm:items-center gap-3 min-w-0">
                                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-white shadow-sm ${
                                        activeQueueJob.status === 'completed' ? 'bg-emerald-600'
                                        : activeQueueJob.status === 'error' ? 'bg-red-600'
                                        : activeQueueJob.status === 'cancelled' ? 'bg-amber-600'
                                        : 'bg-indigo-600'
                                    }`}>
                                        {isRunning ? <RefreshCw size={16} className="animate-spin" />
                                            : activeQueueJob.status === 'completed' ? <CheckCircle2 size={17} />
                                            : <AlertCircle size={17} />}
                                    </div>
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                                                Bulk Listing Auto-Queue
                                            </span>
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/80 dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-700">
                                                Batch {activeQueueJob.currentBatch} / {activeQueueJob.totalBatches} ({activeQueueJob.batchSize} tabs)
                                            </span>
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100/90 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300">
                                                {activeQueueJob.completedCount} / {activeQueueJob.totalListings} Completed ({pct}%)
                                            </span>
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                                {activeQueueJob.publishMode === 'auto' ? 'Auto Publish' : 'Manual Review'}
                                            </span>
                                            {activeQueueJob.failedItems?.length > 0 && (
                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-300">
                                                    {activeQueueJob.failedItems.length} Failed
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-snug">
                                            {activeQueueJob.message}
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                    {activeQueueJob.status === 'waiting_manual' && activeQueueJob.currentBatch < activeQueueJob.totalBatches && (
                                        <button
                                            type="button"
                                            onClick={handleQueueNextBatch}
                                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white border-none cursor-pointer shadow-sm active:scale-95 transition-all"
                                        >
                                            <Play size={12} className="fill-white" /> Launch Next Batch Now
                                        </button>
                                    )}
                                    {isRunning ? (
                                        <button
                                            type="button"
                                            onClick={handleQueueCancel}
                                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white border-none cursor-pointer shadow-sm active:scale-95 transition-all"
                                        >
                                            <Square size={11} className="fill-white" /> Stop Queue
                                        </button>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => setActiveQueueJob(null)}
                                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 bg-white/80 dark:bg-slate-800 hover:bg-white border border-slate-200 dark:border-slate-700 cursor-pointer"
                                        >
                                            <X size={13} /> Dismiss
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Progress Bar */}
                            <div className="w-full h-2 rounded-full bg-white/80 dark:bg-slate-800 overflow-hidden border border-slate-200/70 dark:border-slate-700">
                                <div
                                    className={`h-full rounded-full transition-all duration-500 ${
                                        activeQueueJob.status === 'error' ? 'bg-red-500'
                                        : activeQueueJob.status === 'cancelled' ? 'bg-amber-500'
                                        : 'bg-gradient-to-r from-indigo-500 to-emerald-500'
                                    }`}
                                    style={{ width: `${Math.max(pct, isRunning ? 4 : pct)}%` }}
                                />
                            </div>

                            {/* Current Batch Product Pills */}
                            {isRunning && activeQueueJob.currentBatchTitles?.length > 0 && (
                                <div className="flex items-center gap-1.5 flex-wrap text-[10px] text-slate-500 dark:text-slate-400">
                                    <span className="font-bold text-slate-600 dark:text-slate-300">Current batch:</span>
                                    {activeQueueJob.currentBatchTitles.map((t, idx) => (
                                        <span key={idx} className="px-2 py-0.5 rounded-md bg-white/70 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700 max-w-[200px] truncate">
                                            {t}
                                        </span>
                                    ))}
                                </div>
                            )}

                            {/* Failed Items Summary if any */}
                            {activeQueueJob.failedItems?.length > 0 && !isRunning && (
                                <div className="text-[11px] bg-white/80 dark:bg-slate-900/60 rounded-xl p-2.5 border border-red-200/80 dark:border-red-900/60 space-y-1">
                                    <div className="font-bold text-red-700 dark:text-red-400">Items needing manual review:</div>
                                    {activeQueueJob.failedItems.slice(0, 6).map((f, i) => (
                                        <div key={i} className="text-slate-600 dark:text-slate-300 truncate">
                                            • <strong>{f.title}</strong>: {f.reason}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    );
                })()}

                {/* ─── 2. FILTER & SEARCH BAR ─── */}
                <div className="bg-white dark:bg-slate-800 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-xs">
                    <div className="flex items-center gap-2.5 flex-1 max-w-md">
                        <div className="relative w-full">
                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search by product title, category, city..."
                                className="w-full pl-9 pr-4 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500"
                            />
                        </div>
                    </div>

                    <div className="flex items-center gap-2.5 flex-wrap">
                        {/* Price Alert Quick Filters */}
                        {(lossCount > 0 || lowMarginCount > 0) && (
                            <div className="flex items-center gap-1.5">
                                {lossCount > 0 && (
                                    <button
                                        onClick={() => setSelectedPriceAlertFilter(prev => prev === 'loss' ? 'all' : 'loss')}
                                        className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-all ${
                                            selectedPriceAlertFilter === 'loss'
                                                ? 'bg-red-600 text-white border-red-600 shadow-xs'
                                                : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800'
                                        }`}
                                        title="Filter products whose Marketplace Price is below Purchase Price"
                                    >
                                        <AlertTriangle size={12} /> Below Cost ({lossCount})
                                    </button>
                                )}
                                {lowMarginCount > 0 && (
                                    <button
                                        onClick={() => setSelectedPriceAlertFilter(prev => prev === 'low' ? 'all' : 'low')}
                                        className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-all ${
                                            selectedPriceAlertFilter === 'low'
                                                ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                                                : 'bg-yellow-50 text-amber-800 border-yellow-200 hover:bg-yellow-100 dark:bg-yellow-950/40 dark:text-yellow-300 dark:border-yellow-700'
                                        }`}
                                        title="Filter products whose Marketplace Price is less than 10% above Purchase Price"
                                    >
                                        &lt;10% Margin ({lowMarginCount})
                                    </button>
                                )}
                            </div>
                        )}

                        {/* Profile filter dropdown */}
                        <div className="flex items-center gap-1 text-xs font-semibold text-slate-500">
                            <span>Profile:</span>
                            <select
                                value={selectedProfileFilter}
                                onChange={(e) => setSelectedProfileFilter(e.target.value)}
                                className="h-8 px-2.5 rounded-lg text-xs font-semibold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-hidden"
                            >
                                <option value="all">All Profiles</option>
                                {realProfiles.map(p => (
                                    <option key={p.id} value={p.name}>{p.name}</option>
                                ))}
                            </select>
                        </div>

                        {/* Status filter dropdown */}
                        <div className="flex items-center gap-1 text-xs font-semibold text-slate-500">
                            <span>Status:</span>
                            <select
                                value={selectedStatusFilter}
                                onChange={(e) => setSelectedStatusFilter(e.target.value)}
                                className="h-8 px-2.5 rounded-lg text-xs font-semibold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-hidden"
                            >
                                <option value="all">All Status</option>
                                <option value="completed">Complete (Tick)</option>
                                <option value="pending">Pending (Red Dot)</option>
                            </select>
                        </div>
                    </div>
                </div>

                {/* ─── 3. MODERN LIST VIEW / TABLE ─── */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-xs">
                    {loading ? (
                        <div className="py-20 text-center text-slate-400 text-sm flex items-center justify-center gap-2">
                            <RefreshCw size={18} className="animate-spin text-indigo-600" />
                            Loading marketplace listing products...
                        </div>
                    ) : filteredProducts.length === 0 ? (
                        <div className="py-20 px-6 text-center">
                            <div className="w-16 h-16 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto mb-4 border border-indigo-100 dark:border-indigo-900/50 shadow-inner">
                                <Store size={28} />
                            </div>
                            <h3 className="text-base font-bold text-slate-800 dark:text-slate-100">
                                {searchQuery ? `No products match "${searchQuery}"` : 'No marketplace products yet'}
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mt-1 leading-relaxed">
                                Click <strong>Add List</strong> to create your first product or use <strong>Import</strong> to upload products from Excel spreadsheet.
                            </p>
                            <div className="mt-5 flex items-center justify-center gap-3">
                                <button
                                    onClick={() => setShowAddListModal(true)}
                                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-500/20 active:scale-95 transition-all border-none cursor-pointer"
                                >
                                    <Plus size={14} /> Add Product Now
                                </button>
                                <button
                                    onClick={() => setShowImportModal(true)}
                                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200 transition-all border-none cursor-pointer"
                                >
                                    <Upload size={14} /> Import From Excel
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="bg-slate-50 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-700 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                                        <th className="p-3.5 w-10 text-center">
                                            <button onClick={toggleSelectAll} className="cursor-pointer border-none bg-transparent text-slate-500">
                                                {pagedProducts.length > 0 && pagedProducts.every(p => selectedProductIds.has(p.id)) ? (
                                                    <CheckSquare size={16} className="text-indigo-600" />
                                                ) : (
                                                    <Square size={16} />
                                                )}
                                            </button>
                                        </th>
                                        <th className="p-3.5 w-16 text-center">Images</th>
                                        <th className="p-3.5 min-w-[260px]">Product Name (By Profile)</th>
                                        <th className="p-3.5 min-w-[115px]">Purchase Price</th>
                                        <th className="p-3.5 min-w-[170px]">Price</th>
                                        <th className="p-3.5 min-w-[150px]">Category & Location</th>
                                        <th className="p-3.5 min-w-[170px]">Status (By Profile)</th>
                                        <th className="p-3.5 w-32 text-right pr-5">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60 text-xs">
                                    {pagedProducts.map(product => {
                                        const isSelected = selectedProductIds.has(product.id);
                                        const rowPriceAlert = getProductAlertLevel(product);
                                        const isRecentWebhookNew =
                                            Boolean(product.webhook_received_at) &&
                                            Date.now() - Date.parse(product.webhook_received_at || '') < 7 * 24 * 60 * 60 * 1000;
                                        const isRecentWebhookUpdated =
                                            !isRecentWebhookNew &&
                                            Boolean(product.webhook_updated_at) &&
                                            Date.now() - Date.parse(product.webhook_updated_at || '') < 24 * 60 * 60 * 1000;
                                        const costDiff = product.last_purchase_price_change?.diff_rs;

                                        return (
                                            <tr
                                                key={product.id}
                                                className={`hover:bg-slate-50/80 dark:hover:bg-slate-750 transition-colors ${
                                                    isSelected ? 'bg-indigo-50/40 dark:bg-indigo-950/20' : ''
                                                }`}
                                            >
                                                {/* Selection Checkbox */}
                                                <td className="p-3.5 text-center">
                                                    <button onClick={() => toggleSelect(product.id)} className="cursor-pointer border-none bg-transparent text-slate-500">
                                                        {isSelected ? (
                                                            <CheckSquare size={16} className="text-indigo-600" />
                                                        ) : (
                                                            <Square size={16} />
                                                        )}
                                                    </button>
                                                </td>

                                                {/* Image Thumbnail */}
                                                <td className="p-3.5 text-center">
                                                    <div 
                                                        onClick={() => setShowViewModal(product)}
                                                        className="w-12 h-12 rounded-xl overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-700 relative cursor-pointer group shadow-2xs mx-auto"
                                                        title="Click to view all images"
                                                    >
                                                        {product.images?.[0] ? (
                                                            <img src={product.images[0]} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                                                        ) : (
                                                            <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-400 font-bold">
                                                                No img
                                                            </div>
                                                        )}
                                                        {product.images && product.images.length > 1 && (
                                                            <span className="absolute bottom-0 right-0 bg-black/70 text-white text-[9px] font-bold px-1 rounded-tl">
                                                                +{product.images.length - 1}
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>

                                                {/* Column 1: Product Name in different profiles + Single-row Highlights */}
                                                <td className="p-3.5 max-w-[420px]">
                                                    <div className="space-y-1.5">
                                                        {(product.inventory_id || isRecentWebhookNew || isRecentWebhookUpdated) && (
                                                            <div className="mb-1 flex items-center gap-1.5 flex-wrap">
                                                                {product.inventory_id && (
                                                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200/60 dark:border-indigo-800/60" title={`Linked to Inventory #${product.inventory_id}`}>
                                                                        <Package size={10} /> #{product.inventory_id}
                                                                    </span>
                                                                )}
                                                                {isRecentWebhookNew && (
                                                                    <span
                                                                        className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                                                                        title={`New product received via ERP webhook at ${new Date(product.webhook_received_at!).toLocaleString()}`}
                                                                    >
                                                                        <Webhook size={9} /> NEW
                                                                    </span>
                                                                )}
                                                                {isRecentWebhookUpdated && (
                                                                    <span
                                                                        className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/70"
                                                                        title={`Updated via ERP webhook at ${new Date(product.webhook_updated_at!).toLocaleString()}`}
                                                                    >
                                                                        Synced
                                                                    </span>
                                                                )}
                                                            </div>
                                                        )}
                                                        {displayProfiles.length > 0 ? displayProfiles.map(prof => {
                                                            const pData = getProfileEntry(product, prof.name);
                                                            const isPlaceholder = !isRealMarketplaceProfile(prof);
                                                            return (
                                                                <div key={prof.id} className="flex items-start gap-1.5 leading-snug">
                                                                    <span className={`inline-block px-1.5 py-0.2 rounded text-[10px] font-bold shrink-0 ${
                                                                        isPlaceholder
                                                                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                                                            : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                                                    }`}>
                                                                        {prof.name}:
                                                                    </span>
                                                                    <span className="font-semibold text-slate-800 dark:text-slate-100 line-clamp-1" title={pData.title || 'Untitled'}>
                                                                        {pData.title || <span className="text-slate-400 italic">Untitled</span>}
                                                                    </span>
                                                                </div>
                                                            );
                                                        }) : (() => {
                                                            const fallback = getProfileEntry(product);
                                                            return (
                                                                <div className="flex items-start gap-1.5 leading-snug">
                                                                    <span className="font-semibold text-slate-800 dark:text-slate-100 line-clamp-1" title={fallback.title || 'Untitled'}>
                                                                        {fallback.title || <span className="text-slate-400 italic">Untitled</span>}
                                                                    </span>
                                                                </div>
                                                            );
                                                        })()}
                                                        {/* Single-row truncated Product Highlights ("....") */}
                                                        {product.highlights && product.highlights.trim().length > 0 && (
                                                            <div
                                                                className="flex items-center gap-1.5 pt-0.5 text-[11px] text-slate-500 dark:text-slate-400 max-w-[360px] xl:max-w-[440px]"
                                                                title={product.highlights}
                                                            >
                                                                <Sparkles size={10} className="text-amber-500 shrink-0" />
                                                                <span className="truncate block min-w-0 flex-1">
                                                                    {product.highlights}
                                                                </span>
                                                            </div>
                                                        )}
                                                    </div>
                                                </td>

                                                {/* Column 2: Purchase Price */}
                                                <td className="p-3.5 whitespace-nowrap">
                                                    {product.purchase_price && product.purchase_price > 0 ? (
                                                        <div className="flex flex-col gap-0.5">
                                                            <span className="font-bold text-slate-700 dark:text-slate-200">
                                                                Rs. {Number(product.purchase_price).toLocaleString()}
                                                            </span>
                                                            {costDiff != null && costDiff !== 0 && (
                                                                <span
                                                                    className={`inline-flex items-center gap-0.5 text-[10px] font-semibold w-fit px-1.5 py-0.2 rounded ${
                                                                        costDiff > 0
                                                                            ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                                                                            : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                                                    }`}
                                                                    title={`Previous cost: Rs. ${product.last_purchase_price_change?.old_price ?? '—'} -> Rs. ${product.last_purchase_price_change?.new_price} (${product.last_purchase_price_change?.changed_at ? new Date(product.last_purchase_price_change.changed_at).toLocaleDateString() : ''})`}
                                                                >
                                                                    {costDiff > 0 ? <TrendingUp size={9} /> : <TrendingDown size={9} />}
                                                                    {costDiff > 0 ? `+Rs.${costDiff}` : `-Rs.${Math.abs(costDiff)}`}
                                                                </span>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <span className="text-slate-400 text-[11px]">—</span>
                                                    )}
                                                </td>

                                                {/* Column 3: Marketplace Price (Red warning if < Purchase, Light Yellow if < 10% above Purchase) */}
                                                <td
                                                    className={`p-3.5 transition-colors ${
                                                        rowPriceAlert === 'loss'
                                                            ? 'bg-red-50/55 dark:bg-red-950/25'
                                                            : rowPriceAlert === 'low'
                                                            ? 'bg-yellow-50/75 dark:bg-yellow-950/20'
                                                            : ''
                                                    }`}
                                                >
                                                    <div className="space-y-1.5">
                                                        {(displayProfiles.length > 0 ? displayProfiles : [{ id: '_fallback', name: '' }]).map(prof => {
                                                            const pData = getProfileEntry(product, prof.name || undefined);
                                                            const salesPrice = Number(pData.price || 0);
                                                            const margin = evaluatePriceMargin(salesPrice, product.purchase_price);

                                                            if (margin.level === 'loss') {
                                                                return (
                                                                    <div
                                                                        key={prof.id}
                                                                        className="flex flex-col gap-0.5 px-2 py-1 rounded-lg bg-red-100/80 dark:bg-red-950/60 border border-red-300/80 dark:border-red-800 w-fit"
                                                                        title={`WARNING: Sales price Rs. ${salesPrice} is below purchase price Rs. ${product.purchase_price} (Loss Rs. ${Math.abs(margin.diffRs || 0)})`}
                                                                    >
                                                                        <div className="flex items-center gap-1.5 leading-snug">
                                                                            <AlertTriangle size={12} className="text-red-600 dark:text-red-400 shrink-0" />
                                                                            {prof.name && (
                                                                                <span className="text-[10px] text-red-700/80 dark:text-red-300 font-semibold shrink-0">
                                                                                    {prof.name}:
                                                                                </span>
                                                                            )}
                                                                            <span className="font-extrabold text-red-700 dark:text-red-300">
                                                                                Rs. {salesPrice}
                                                                            </span>
                                                                        </div>
                                                                        <span className="text-[10px] font-bold text-red-600 dark:text-red-400 leading-tight">
                                                                            Below Cost (-Rs. {Math.abs(margin.diffRs || 0)})
                                                                        </span>
                                                                    </div>
                                                                );
                                                            }

                                                            if (margin.level === 'low') {
                                                                return (
                                                                    <div
                                                                        key={prof.id}
                                                                        className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-yellow-100/80 dark:bg-yellow-900/35 border border-yellow-300/80 dark:border-yellow-700/70 w-fit leading-snug"
                                                                        title={`Low margin: +${margin.marginPct}% (+Rs. ${margin.diffRs}) above purchase price Rs. ${product.purchase_price} (< 10%)`}
                                                                    >
                                                                        {prof.name && (
                                                                            <span className="text-[10px] text-amber-800/80 dark:text-yellow-300/80 font-semibold shrink-0">
                                                                                {prof.name}:
                                                                            </span>
                                                                        )}
                                                                        <span className="font-extrabold text-amber-900 dark:text-yellow-200">
                                                                            Rs. {salesPrice}
                                                                        </span>
                                                                        <span className="text-[10px] font-bold px-1 py-0.2 rounded bg-yellow-200/80 dark:bg-yellow-800/60 text-amber-900 dark:text-yellow-200">
                                                                            +{margin.marginPct}%
                                                                        </span>
                                                                    </div>
                                                                );
                                                            }

                                                            return (
                                                                <div key={prof.id} className="flex items-center gap-1.5 leading-snug">
                                                                    {prof.name && (
                                                                        <span className="text-[10px] text-slate-400 font-medium shrink-0">
                                                                            {prof.name}:
                                                                        </span>
                                                                    )}
                                                                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                                                                        Rs. {salesPrice}
                                                                    </span>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </td>

                                                {/* Column 3: Category (top row) & Location (below category in same column) */}
                                                <td className="p-3.5">
                                                    <div className="flex flex-col gap-1">
                                                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 px-2 py-0.5 rounded-md w-fit">
                                                            <Tag size={10} /> {product.category || 'General'}
                                                        </span>
                                                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                                                            <MapPin size={11} className="text-red-500" /> {product.location || 'Kathmandu'}
                                                        </span>
                                                    </div>
                                                </td>

                                                {/* Column 4: Status (Complete tick vs Pending red dot per profile) */}
                                                <td className="p-3.5">
                                                    <div className="space-y-1.5">
                                                        {displayProfiles.length > 0 ? displayProfiles.map(prof => {
                                                            const isComplete = product.status_map?.[prof.name] === 'completed';
                                                            return (
                                                                <div key={prof.id} className="flex items-center gap-2">
                                                                    <span className="text-[10px] text-slate-400 font-medium w-14 truncate">
                                                                        {prof.name}:
                                                                    </span>
                                                                    {isComplete ? (
                                                                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded-full">
                                                                            <CheckCircle2 size={11} className="text-emerald-600" /> Complete
                                                                        </span>
                                                                    ) : (
                                                                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-700/60 px-2 py-0.5 rounded-full">
                                                                            <span className="w-2 h-2 rounded-full bg-red-500" /> Pending
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            );
                                                        }) : (
                                                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300 px-2 py-0.5 rounded-full">
                                                                No profile set
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>

                                                {/* Column 5: Action buttons: View, Edit, Delete */}
                                                <td className="p-3.5 text-right pr-5">
                                                    <div className="flex items-center justify-end gap-1.5">
                                                        <button
                                                            onClick={() => setShowViewModal(product)}
                                                            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 transition-all border-none bg-transparent cursor-pointer"
                                                            title="View product details"
                                                        >
                                                            <Eye size={15} />
                                                        </button>
                                                        <button
                                                            onClick={() => {
                                                                setEditingProduct(product);
                                                                setShowAddListModal(true);
                                                            }}
                                                            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 transition-all border-none bg-transparent cursor-pointer"
                                                            title="Edit product"
                                                        >
                                                            <Edit3 size={15} />
                                                        </button>
                                                        <button
                                                            onClick={() => setDeleteConfirmItem(product)}
                                                            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 transition-all border-none bg-transparent cursor-pointer"
                                                            title="Delete product"
                                                        >
                                                            <Trash2 size={15} />
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                            {filteredProducts.length > 10 && (
                                <SmartPagination
                                    page={currentPage}
                                    totalPages={totalPages}
                                    total={filteredProducts.length}
                                    pageSize={pageSize}
                                    onPage={(p) => { setPage(p); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                                    onPageSize={setPageSize}
                                />
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* ─── 4. FLOATING BOTTOM BAR: "MARKETPLACE ADD" & "BULK LISTING" ─── */}
            {selectedProductIds.size > 0 && (
                <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-slate-900/95 backdrop-blur-md text-white px-5 py-3 rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-3 animate-in fade-in slide-in-from-bottom-4 duration-200">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                        <span className="w-5 h-5 rounded-full bg-indigo-600 text-white flex items-center justify-center text-[10px] font-bold">
                            {selectedProductIds.size}
                        </span>
                        <span>selected</span>
                    </div>

                    <div className="h-4 w-px bg-slate-700" />

                    {/* Direct Launch Bulk Listing Button */}
                    <button
                        onClick={handleOpenBulkListing}
                        className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold active:scale-95 text-white transition-all shadow-md border-none cursor-pointer ${
                            hasRealProfile
                                ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/30'
                                : 'bg-amber-600 hover:bg-amber-500 shadow-amber-600/30'
                        }`}
                    >
                        {hasRealProfile ? <Play size={13} className="fill-white" /> : <AlertTriangle size={13} />}
                        {hasRealProfile ? 'Launch Bulk Listing' : 'Add Real Profile First'}
                    </button>

                    {/* Button Name: "Marketplace Add" (Status Mark) */}
                    <button
                        onClick={() => setShowMarketplaceAddModal(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white transition-all shadow-md shadow-indigo-600/30 border-none cursor-pointer"
                    >
                        <CheckCircle2 size={13} /> Mark Complete
                    </button>

                    <button
                        onClick={() => setSelectedProductIds(new Set())}
                        className="text-xs text-slate-400 hover:text-white transition-colors cursor-pointer border-none bg-transparent"
                    >
                        Cancel
                    </button>
                </div>
            )}

            {/* ─── 5. SETTINGS MODAL (TWO-COLUMN POPUP) ─── */}
            {showSettingsModal && (
                <SettingsModal
                    profiles={profiles}
                    categories={categories}
                    locations={locations}
                    imageFolderSetting={imageFolderSetting}
                    activeTab={settingsTab}
                    setActiveTab={setSettingsTab}
                    onProfilesChanged={(updated) => setProfiles(updated)}
                    onProfileMigrated={() => loadAllData({ silent: true })}
                    onCategoriesChanged={(updated) => setCategories(updated)}
                    onLocationsChanged={(updated) => setLocations(updated)}
                    onImageFolderChanged={(updated) => setImageFolderSetting(updated)}
                    onClose={() => setShowSettingsModal(false)}
                />
            )}

            {/* ─── 6. ADD / EDIT LIST FORM MODAL ─── */}
            {showAddListModal && (
                <AddListModal
                    product={editingProduct}
                    profiles={profiles}
                    categories={categories}
                    locations={locations}
                    existingProducts={products}
                    onSave={async (savedItem) => {
                        setProducts(prev => {
                            const idx = prev.findIndex(p => p.id === savedItem.id);
                            if (idx >= 0) {
                                const copy = [...prev];
                                copy[idx] = savedItem;
                                return copy;
                            }
                            return [savedItem, ...prev];
                        });
                        setShowAddListModal(false);
                    }}
                    onClose={() => {
                        setShowAddListModal(false);
                        setEditingProduct(null);
                    }}
                />
            )}

            {/* ─── 7. VIEW MODAL ─── */}
            {showViewModal && (
                <ViewProductModal
                    product={showViewModal}
                    profiles={profiles}
                    onClose={() => setShowViewModal(null)}
                />
            )}

            {/* ─── 8. DELETE CONFIRMATION POPUP ─── */}
            {deleteConfirmItem && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
                    <div className="bg-white dark:bg-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-700 space-y-4">
                        <div className="flex items-center gap-3 text-red-600 dark:text-red-400">
                            <div className="w-10 h-10 rounded-xl bg-red-100 dark:bg-red-950/60 flex items-center justify-center flex-shrink-0">
                                <AlertTriangle size={20} />
                            </div>
                            <div>
                                <h3 className="text-base font-bold text-slate-800 dark:text-slate-100">
                                    Confirm Deletion
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                    This action cannot be undone.
                                </p>
                            </div>
                        </div>

                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            Are you sure you want to permanently delete this marketplace product from your database?
                        </p>

                        <div className="flex items-center justify-end gap-2.5 pt-2">
                            <button
                                onClick={() => setDeleteConfirmItem(null)}
                                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-all border-none bg-transparent cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={() => handleDeleteProduct(deleteConfirmItem.id)}
                                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-red-600 hover:bg-red-700 active:scale-95 shadow-md shadow-red-500/20 transition-all border-none cursor-pointer"
                            >
                                Yes, Delete Product
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ─── 9. MARKETPLACE ADD STATUS MODAL ─── */}
            {showMarketplaceAddModal && (
                <MarketplaceAddModal
                    profiles={profiles}
                    selectedCount={selectedProductIds.size}
                    onConfirm={async (targetProfile) => {
                        try {
                            await batchUpdateProductStatus(
                                Array.from(selectedProductIds),
                                targetProfile,
                                'completed',
                                profiles
                            );

                            // Update local state
                            setProducts(prev => prev.map(p => {
                                if (selectedProductIds.has(p.id)) {
                                    const nextMap = { ...p.status_map };
                                    if (targetProfile === 'all') {
                                        profiles.forEach(prof => { nextMap[prof.name] = 'completed'; });
                                    } else {
                                        nextMap[targetProfile] = 'completed';
                                    }
                                    return { ...p, status_map: nextMap };
                                }
                                return p;
                            }));
                            setSelectedProductIds(new Set());
                            setShowMarketplaceAddModal(false);
                        } catch (e) {
                            console.error('Batch status update error:', e);
                        }
                    }}
                    onClose={() => setShowMarketplaceAddModal(false)}
                />
            )}

            {/* ─── 10. LAUNCH BULK LISTING MODAL ─── */}
            {showBulkListingModal && (
                <LaunchBulkListingModal
                    selectedProducts={products.filter(p => selectedProductIds.has(p.id))}
                    profiles={realProfiles}
                    imageFolderSetting={imageFolderSetting}
                    companionOnline={companionOnline}
                    activeQueueJob={activeQueueJob}
                    onOpenProfileSettings={() => {
                        setShowBulkListingModal(false);
                        setSettingsTab('profile');
                        setShowSettingsModal(true);
                    }}
                    onQueueStarted={(job) => {
                        markedCompletedIdsRef.current = new Set();
                        setActiveQueueJob(job);
                        setShowBulkListingModal(false);
                    }}
                    onStartLegacyQueue={(mappedListings, batchSize, publishMode, runBackground, profileName) => {
                        setShowBulkListingModal(false);
                        startLegacyClientChunkedQueue(mappedListings, batchSize, publishMode, runBackground, profileName);
                    }}
                    onClose={() => setShowBulkListingModal(false)}
                />
            )}

            {/* ─── 11. EXPORT MODAL ─── */}
            {showExportModal && (
                <ExportModal
                    profiles={profiles}
                    products={products}
                    onClose={() => setShowExportModal(false)}
                />
            )}

            {/* ─── 12. IMPORT MODAL ─── */}
            {showImportModal && (
                <ImportModal
                    profiles={profiles}
                    categories={categories}
                    locations={locations}
                    onSuccess={() => {
                        setShowImportModal(false);
                        loadAllData();
                    }}
                    onClose={() => setShowImportModal(false)}
                />
            )}
        </div>
    );
}

/* ─────────────────────────────────────────────────────────────────────────────
   SETTINGS MODAL (Two-Column Layout: Left Sidebar + Right Details)
   Includes "Image Folder" Tab
   ───────────────────────────────────────────────────────────────────────────── */
function SettingsModal({
    profiles,
    categories,
    locations,
    imageFolderSetting,
    activeTab,
    setActiveTab,
    onProfilesChanged,
    onProfileMigrated,
    onCategoriesChanged,
    onLocationsChanged,
    onImageFolderChanged,
    onClose
}: {
    profiles: MarketplaceProfile[];
    categories: MarketplaceCategory[];
    locations: MarketplaceLocation[];
    imageFolderSetting: ImageFolderSetting;
    activeTab: 'profile' | 'category' | 'location' | 'imageFolder' | 'apiWebhook';
    setActiveTab: (tab: 'profile' | 'category' | 'location' | 'imageFolder' | 'apiWebhook') => void;
    onProfilesChanged: (profiles: MarketplaceProfile[]) => void;
    onProfileMigrated?: () => void;
    onCategoriesChanged: (cats: MarketplaceCategory[]) => void;
    onLocationsChanged: (locs: MarketplaceLocation[]) => void;
    onImageFolderChanged: (setting: ImageFolderSetting) => void;
    onClose: () => void;
}) {
    const [localProfiles, setLocalProfiles] = useState<MarketplaceProfile[]>(profiles);
    const [localCategories, setLocalCategories] = useState<MarketplaceCategory[]>(categories);
    const [localLocations, setLocalLocations] = useState<MarketplaceLocation[]>(locations);

    // Image folder local state
    const [folderPath, setFolderPath] = useState(imageFolderSetting.folder_path || 'C:\\Users\\Bagmati Traders\\Downloads\\Marketplace_Images');
    const [autoClean, setAutoClean] = useState(imageFolderSetting.auto_clean ?? true);

    // API & Webhook state
    const [webhookConfig, setWebhookConfig] = useState<WebhookConfigSetting>({
        webhook_secret: '',
        auto_accept_new_products: true,
    });
    const [webhookLogs, setWebhookLogs] = useState<WebhookLogEntry[]>([]);
    const [apiStatus, setApiStatus] = useState<{ apiConfigured: boolean; apiUrl: string; envWebhookSecretSet: boolean } | null>(null);
    const [loadingWebhookTab, setLoadingWebhookTab] = useState(false);
    const [copiedUrl, setCopiedUrl] = useState(false);
    const [webhookOrigin, setWebhookOrigin] = useState('');

    useEffect(() => {
        if (typeof window !== 'undefined') {
            setWebhookOrigin(window.location.origin);
        }
    }, []);

    const loadWebhookData = async () => {
        setLoadingWebhookTab(true);
        try {
            const [cfg, logs, st] = await Promise.all([
                fetchWebhookConfig(),
                fetchWebhookLogs(),
                getApiIntegrationStatus(),
            ]);
            setWebhookConfig(cfg);
            setWebhookLogs(logs);
            setApiStatus(st);
        } catch (e) {
            console.error('Failed to load webhook tab data:', e);
        } finally {
            setLoadingWebhookTab(false);
        }
    };

    useEffect(() => {
        if (activeTab === 'apiWebhook') {
            loadWebhookData();
        }
    }, [activeTab]);

    const handleSaveWebhookSettings = async () => {
        setSaving(true);
        try {
            await saveWebhookConfig(webhookConfig);
            triggerSaveFeedback('Webhook settings saved!');
        } catch (e: any) {
            alert(`Failed to save webhook settings: ${e?.message || e}`);
        } finally {
            setSaving(false);
        }
    };

    const webhookFullUrl = `${webhookOrigin || 'https://YOUR-MESSAGES-APP-DOMAIN'}/api/webhooks/master-products`;

    const [newProfileName, setNewProfileName] = useState('');
    const [showAddProfileInput, setShowAddProfileInput] = useState(false);

    const [newCategoryName, setNewCategoryName] = useState('');
    const [newLocationName, setNewLocationName] = useState('');

    const [saving, setSaving] = useState(false);
    const [saveSuccessMsg, setSaveSuccessMsg] = useState('');

    const triggerSaveFeedback = (msg: string) => {
        setSaveSuccessMsg(msg);
        setTimeout(() => setSaveSuccessMsg(''), 2500);
    };

    // Profiles Actions - Direct to Supabase (never allow "Default" as a real profile)
    const handleAddProfile = async () => {
        const name = newProfileName.trim();
        if (!name) return;
        if (name.toLowerCase() === 'default') {
            alert('Profile name cannot be "Default". Please enter your real Facebook Marketplace profile name.');
            return;
        }
        if (localProfiles.some(p => p.name.toLowerCase() === name.toLowerCase())) {
            alert('A profile with this name already exists.');
            return;
        }

        setSaving(true);
        try {
            const added = await addMarketplaceProfile(name, '');
            if (added) {
                const updated = [...localProfiles, added];
                setLocalProfiles(updated);
                onProfilesChanged(updated);
                setNewProfileName('');
                setShowAddProfileInput(false);
                triggerSaveFeedback(`Profile "${name}" added! Bulk Listing is ready.`);
            }
        } catch (e: any) {
            alert(`Error adding profile: ${e.message}`);
        } finally {
            setSaving(false);
        }
    };

    const handleUpdateProfile = async (id: string, name: string, last_description: string) => {
        const cleanName = name.trim();
        if (!cleanName || cleanName.toLowerCase() === 'default') {
            alert('Profile name cannot be "Default". Please enter your real Facebook Marketplace profile name.');
            return;
        }
        if (localProfiles.some(p => p.id !== id && p.name.toLowerCase() === cleanName.toLowerCase())) {
            alert('Another profile with this name already exists.');
            return;
        }
        setSaving(true);
        try {
            const res = await updateMarketplaceProfile(id, cleanName, last_description);
            const updated = localProfiles.map(p => p.id === id ? { ...p, name: cleanName, last_description } : p);
            setLocalProfiles(updated);
            onProfilesChanged(updated);
            if (res?.migrated > 0) {
                onProfileMigrated?.();
                triggerSaveFeedback(`Renamed to "${cleanName}" & migrated ${res.migrated} listings!`);
            } else {
                triggerSaveFeedback('Saved changes to database!');
            }
        } catch (e: any) {
            alert(`Error saving profile: ${e.message}`);
        } finally {
            setSaving(false);
        }
    };

    const handleDeleteProfile = async (id: string) => {
        const target = localProfiles.find(p => p.id === id);
        const isDefaultPlaceholder = target ? !isRealMarketplaceProfile(target) : false;
        if (!isDefaultPlaceholder && localProfiles.filter(isRealMarketplaceProfile).length <= 1 && localProfiles.length <= 1) {
            if (!confirm('Deleting your last profile will disable Bulk Listing until you add a new real profile. Continue?')) return;
        } else {
            if (!confirm(`Are you sure you want to delete profile "${target?.name || ''}"?`)) return;
        }
        setSaving(true);
        try {
            await deleteMarketplaceProfile(id);
            const updated = localProfiles.filter(p => p.id !== id);
            setLocalProfiles(updated);
            onProfilesChanged(updated);
            triggerSaveFeedback('Profile deleted from database.');
        } catch (e: any) {
            alert(`Error deleting profile: ${e.message}`);
        } finally {
            setSaving(false);
        }
    };

    // Categories Actions - Direct to Supabase
    const handleAddCategory = async () => {
        if (!newCategoryName.trim()) return;
        const name = newCategoryName.trim();
        if (localCategories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
            alert('This category already exists.');
            return;
        }
        setSaving(true);
        try {
            const added = await addMarketplaceCategory(name);
            if (added) {
                const updated = [...localCategories, added];
                setLocalCategories(updated);
                onCategoriesChanged(updated);
                setNewCategoryName('');
                triggerSaveFeedback(`Category "${name}" saved!`);
            }
        } catch (e: any) {
            alert(`Error saving category: ${e.message}`);
        } finally {
            setSaving(false);
        }
    };

    const handleDeleteCategory = async (id: string) => {
        setSaving(true);
        try {
            await deleteMarketplaceCategory(id);
            const updated = localCategories.filter(c => c.id !== id);
            setLocalCategories(updated);
            onCategoriesChanged(updated);
        } catch (e: any) {
            alert(`Error deleting category: ${e.message}`);
        } finally {
            setSaving(false);
        }
    };

    // Locations Actions - Direct to Supabase
    const handleAddLocation = async () => {
        if (!newLocationName.trim()) return;
        const name = newLocationName.trim();
        if (localLocations.some(l => l.name.toLowerCase() === name.toLowerCase())) {
            alert('This location already exists.');
            return;
        }
        setSaving(true);
        try {
            const added = await addMarketplaceLocation(name);
            if (added) {
                const updated = [...localLocations, added];
                setLocalLocations(updated);
                onLocationsChanged(updated);
                setNewLocationName('');
                triggerSaveFeedback(`Location "${name}" saved!`);
            }
        } catch (e: any) {
            alert(`Error saving location: ${e.message}`);
        } finally {
            setSaving(false);
        }
    };

    const handleDeleteLocation = async (id: string) => {
        setSaving(true);
        try {
            await deleteMarketplaceLocation(id);
            const updated = localLocations.filter(l => l.id !== id);
            setLocalLocations(updated);
            onLocationsChanged(updated);
        } catch (e: any) {
            alert(`Error deleting location: ${e.message}`);
        } finally {
            setSaving(false);
        }
    };

    // Image Folder Action - Direct to Supabase
    const handleSaveImageFolder = async () => {
        if (!folderPath.trim()) return;
        setSaving(true);
        try {
            const setting: ImageFolderSetting = {
                folder_path: folderPath.trim(),
                auto_clean: autoClean
            };
            await saveImageFolderSetting(setting);
            onImageFolderChanged(setting);
            triggerSaveFeedback('Image folder configuration saved!');
        } catch (e: any) {
            alert(`Error saving image folder: ${e.message}`);
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs animate-in fade-in duration-200">
            <div className="bg-white dark:bg-slate-800 rounded-3xl max-w-4xl w-full h-[640px] shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden">
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-700 flex-shrink-0">
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                            <SettingsIcon size={18} />
                        </div>
                        <div>
                            <h2 className="text-base font-bold text-slate-800 dark:text-slate-100">
                                Marketplace Settings
                            </h2>
                            <p className="text-[11px] text-slate-400">
                                Configure profiles, last descriptions, categories, delivery locations, and image download folder
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-3">
                        {saveSuccessMsg && (
                            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 animate-in fade-in">
                                <Check size={14} /> {saveSuccessMsg}
                            </span>
                        )}
                        <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-700 transition-all border-none bg-transparent cursor-pointer">
                            <X size={18} />
                        </button>
                    </div>
                </div>

                {/* Two-Column Body: Left Sidebar + Right Content */}
                <div className="flex-1 flex min-h-0 overflow-hidden">
                    {/* LEFT SIDEBAR */}
                    <div className="w-56 border-r border-slate-100 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-850 p-3 space-y-1.5 flex-shrink-0">
                        <button
                            onClick={() => setActiveTab('profile')}
                            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold text-left transition-all border-none cursor-pointer ${
                                activeTab === 'profile'
                                    ? 'bg-white dark:bg-slate-750 text-indigo-600 dark:text-indigo-400 shadow-xs'
                                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <span className="flex items-center gap-2">
                                <Store size={15} /> Marketplace Profile
                            </span>
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600">
                                {localProfiles.length}
                            </span>
                        </button>

                        <button
                            onClick={() => setActiveTab('category')}
                            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold text-left transition-all border-none cursor-pointer ${
                                activeTab === 'category'
                                    ? 'bg-white dark:bg-slate-750 text-indigo-600 dark:text-indigo-400 shadow-xs'
                                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <span className="flex items-center gap-2">
                                <Tag size={15} /> Category
                            </span>
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                                {localCategories.length}
                            </span>
                        </button>

                        <button
                            onClick={() => setActiveTab('location')}
                            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold text-left transition-all border-none cursor-pointer ${
                                activeTab === 'location'
                                    ? 'bg-white dark:bg-slate-750 text-indigo-600 dark:text-indigo-400 shadow-xs'
                                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <span className="flex items-center gap-2">
                                <MapPin size={15} /> Location
                            </span>
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                                {localLocations.length}
                            </span>
                        </button>

                        {/* 4th Tab: Image Folder */}
                        <button
                            onClick={() => setActiveTab('imageFolder')}
                            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold text-left transition-all border-none cursor-pointer ${
                                activeTab === 'imageFolder'
                                    ? 'bg-white dark:bg-slate-750 text-indigo-600 dark:text-indigo-400 shadow-xs'
                                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <span className="flex items-center gap-2">
                                <Folder size={15} /> Image Folder
                            </span>
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600">
                                Active
                            </span>
                        </button>

                        {/* 5th Tab: API & Webhook */}
                        <button
                            onClick={() => setActiveTab('apiWebhook')}
                            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold text-left transition-all border-none cursor-pointer ${
                                activeTab === 'apiWebhook'
                                    ? 'bg-white dark:bg-slate-750 text-indigo-600 dark:text-indigo-400 shadow-xs'
                                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <span className="flex items-center gap-2">
                                <Webhook size={15} /> API & Webhook
                            </span>
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-violet-50 dark:bg-violet-950/40 text-violet-600 dark:text-violet-400">
                                v2
                            </span>
                        </button>
                    </div>

                    {/* RIGHT CONTENT AREA */}
                    <div className="flex-1 p-6 overflow-y-auto bg-white dark:bg-slate-800">
                        {/* TAB 1: MARKETPLACE PROFILE */}
                        {activeTab === 'profile' && (
                            <div className="space-y-6 max-w-2xl">
                                <div className="flex items-center justify-between">
                                    <div>
                                        <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                                            Marketplace Profiles & Last Descriptions
                                        </h3>
                                        <p className="text-xs text-slate-400 mt-0.5">
                                            Manage your profile accounts. The "Last Description" will automatically be appended at the end of each listing description.
                                        </p>
                                    </div>

                                    <button
                                        onClick={() => setShowAddProfileInput(true)}
                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 active:scale-95 shadow-sm transition-all border-none cursor-pointer"
                                    >
                                        <Plus size={14} /> Add Profile
                                    </button>
                                </div>

                                {/* Add New Profile Box */}
                                {showAddProfileInput && (
                                    <div className="p-4 rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/20 space-y-3 animate-in fade-in">
                                        <label className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
                                            Enter New Marketplace Profile Name
                                        </label>
                                        <div className="flex items-center gap-2">
                                            <input
                                                type="text"
                                                value={newProfileName}
                                                onChange={(e) => setNewProfileName(e.target.value)}
                                                placeholder="e.g. Bagmati 1, Profile 2..."
                                                className="flex-1 px-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-hidden focus:border-indigo-500"
                                                autoFocus
                                            />
                                            <button
                                                disabled={saving}
                                                onClick={handleAddProfile}
                                                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold border-none cursor-pointer disabled:opacity-50"
                                            >
                                                {saving ? 'Saving...' : 'Save Profile'}
                                            </button>
                                            <button
                                                onClick={() => {
                                                    setShowAddProfileInput(false);
                                                    setNewProfileName('');
                                                }}
                                                className="px-3 py-2 bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold border-none cursor-pointer"
                                            >
                                                Cancel
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {/* Warning when no real profile is configured yet */}
                                {localProfiles.filter(isRealMarketplaceProfile).length === 0 && (
                                    <div className="p-3.5 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                                        <AlertTriangle size={15} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                        <div>
                                            <strong>Real Profile Name Required:</strong> Profile name cannot be <code>Default</code>. Rename <code>Default</code> below (your existing listings will auto-migrate!) or click <strong>Add Profile</strong> to unlock <strong>Bulk Listing</strong>.
                                        </div>
                                    </div>
                                )}

                                {/* Profile Cards List */}
                                <div className="space-y-4">
                                    {localProfiles.length === 0 ? (
                                        <div className="p-6 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 text-center space-y-2">
                                            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                                                No Marketplace Profiles added yet.
                                            </p>
                                            <p className="text-[11px] text-slate-400">
                                                Click <strong>Add Profile</strong> above and enter your real Facebook Marketplace profile name to enable Bulk Listing.
                                            </p>
                                        </div>
                                    ) : (
                                        localProfiles.map((prof) => (
                                            <ProfileCardEditor
                                                key={prof.id}
                                                profile={prof}
                                                canDelete={true}
                                                onSave={(name, last_desc) => handleUpdateProfile(prof.id, name, last_desc)}
                                                onDelete={() => handleDeleteProfile(prof.id)}
                                            />
                                        ))
                                    )}
                                </div>
                            </div>
                        )}

                        {/* TAB 2: CATEGORY */}
                        {activeTab === 'category' && (
                            <div className="space-y-5 max-w-2xl">
                                <div>
                                    <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                                        Marketplace Categories
                                    </h3>
                                    <p className="text-xs text-slate-400 mt-0.5">
                                        Categories available in the product listing dropdown
                                    </p>
                                </div>

                                {/* Add Category */}
                                <div className="flex items-center gap-2">
                                    <input
                                        type="text"
                                        value={newCategoryName}
                                        onChange={(e) => setNewCategoryName(e.target.value)}
                                        placeholder="Add new category (e.g. Watches, Shoes, Cosmetics)..."
                                        className="flex-1 px-3.5 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-hidden focus:border-indigo-500"
                                    />
                                    <button
                                        disabled={saving}
                                        onClick={handleAddCategory}
                                        className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold border-none cursor-pointer shrink-0 disabled:opacity-50"
                                    >
                                        <Plus size={14} className="inline mr-1" /> Add Category
                                    </button>
                                </div>

                                {/* Category List */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                                    {localCategories.map(cat => (
                                        <div key={cat.id} className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40">
                                            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">
                                                {cat.name}
                                            </span>
                                            <button
                                                onClick={() => handleDeleteCategory(cat.id)}
                                                className="p-1 text-slate-400 hover:text-red-500 transition-colors border-none bg-transparent cursor-pointer"
                                                title="Delete category"
                                            >
                                                <Trash2 size={13} />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* TAB 3: LOCATION */}
                        {activeTab === 'location' && (
                            <div className="space-y-5 max-w-2xl">
                                <div>
                                    <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                                        Marketplace Locations
                                    </h3>
                                    <p className="text-xs text-slate-400 mt-0.5">
                                        Default initial location is <strong>Kathmandu</strong>. You can add other target cities/areas below.
                                    </p>
                                </div>

                                {/* Add Location */}
                                <div className="flex items-center gap-2">
                                    <input
                                        type="text"
                                        value={newLocationName}
                                        onChange={(e) => setNewLocationName(e.target.value)}
                                        placeholder="Add new location (e.g. Lalitpur, Butwal, Dharan)..."
                                        className="flex-1 px-3.5 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-hidden focus:border-indigo-500"
                                    />
                                    <button
                                        disabled={saving}
                                        onClick={handleAddLocation}
                                        className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold border-none cursor-pointer shrink-0 disabled:opacity-50"
                                    >
                                        <Plus size={14} className="inline mr-1" /> Add Location
                                    </button>
                                </div>

                                {/* Location List */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                                    {localLocations.map(loc => (
                                        <div key={loc.id} className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40">
                                            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                                                <MapPin size={12} className="text-red-500" /> {loc.name}
                                                {loc.name.toLowerCase() === 'kathmandu' && (
                                                    <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40">Default</span>
                                                )}
                                            </span>
                                            <button
                                                onClick={() => handleDeleteLocation(loc.id)}
                                                className="p-1 text-slate-400 hover:text-red-500 transition-colors border-none bg-transparent cursor-pointer"
                                                title="Delete location"
                                            >
                                                <Trash2 size={13} />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* TAB 4: IMAGE FOLDER (NEW!) */}
                        {activeTab === 'imageFolder' && (
                            <div className="space-y-6 max-w-2xl">
                                <div>
                                    <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                                        <Folder size={17} className="text-indigo-600" /> Image Download Folder Settings
                                    </h3>
                                    <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                                        When you launch listings from the webapp, images will be downloaded into this folder in <strong>100% full original quality</strong> before being uploaded to Facebook Marketplace.
                                    </p>
                                </div>

                                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40 space-y-4">
                                    {/* Folder Path Field */}
                                    <div className="space-y-1.5">
                                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                                            Local Computer Folder Path:
                                        </label>
                                        <div className="flex items-center gap-2">
                                            <input
                                                type="text"
                                                value={folderPath}
                                                onChange={(e) => setFolderPath(e.target.value)}
                                                placeholder="e.g. C:\Users\Bagmati Traders\Downloads\Marketplace_Images"
                                                className="flex-1 px-3.5 py-2 text-xs rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-mono focus:outline-hidden focus:border-indigo-500"
                                            />
                                        </div>
                                        <p className="text-[11px] text-slate-400">
                                            You can specify any local folder on your computer. If the folder does not exist, the helper will create it automatically.
                                        </p>
                                    </div>

                                    {/* Retention / Auto-Clean Options */}
                                    <div className="pt-3 border-t border-slate-200 dark:border-slate-700 space-y-2.5">
                                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200 block">
                                            Temporary File Clean-up Mode:
                                        </label>

                                        <label
                                            onClick={() => setAutoClean(true)}
                                            className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                                                autoClean
                                                    ? 'bg-indigo-50/60 dark:bg-indigo-950/40 border-indigo-500 text-indigo-700 dark:text-indigo-300'
                                                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                                            }`}
                                        >
                                            <input type="radio" checked={autoClean} onChange={() => setAutoClean(true)} className="mt-0.5" />
                                            <div>
                                                <strong className="block font-semibold">Auto-delete temporary images after upload (Recommended)</strong>
                                                <span className="text-[11px] text-slate-400">
                                                    Keeps your storage clean by automatically removing downloaded images once they are uploaded to Facebook.
                                                </span>
                                            </div>
                                        </label>

                                        <label
                                            onClick={() => setAutoClean(false)}
                                            className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                                                !autoClean
                                                    ? 'bg-indigo-50/60 dark:bg-indigo-950/40 border-indigo-500 text-indigo-700 dark:text-indigo-300'
                                                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                                            }`}
                                        >
                                            <input type="radio" checked={!autoClean} onChange={() => setAutoClean(false)} className="mt-0.5" />
                                            <div>
                                                <strong className="block font-semibold">Keep downloaded images in folder</strong>
                                                <span className="text-[11px] text-slate-400">
                                                    Retains all downloaded images in this directory so you have a local photo archive on your computer.
                                                </span>
                                            </div>
                                        </label>
                                    </div>
                                </div>

                                <div className="flex justify-end">
                                    <button
                                        disabled={saving}
                                        onClick={handleSaveImageFolder}
                                        className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md shadow-indigo-500/20 active:scale-95 transition-all border-none cursor-pointer disabled:opacity-50"
                                    >
                                        {saving ? 'Saving...' : 'Save Folder Settings'}
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* TAB 5: API & WEBHOOK (Master Products v2 Sync + Real-Time Webhook Receiver) */}
                        {activeTab === 'apiWebhook' && (
                            <div className="space-y-6 max-w-2xl">
                                <div className="flex items-start justify-between gap-3">
                                    <div>
                                        <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                                            <Webhook size={17} className="text-violet-600" /> Master Products API v2 & Real-Time Webhook
                                        </h3>
                                        <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                                            Automatically receive new products, price updates, purchase cost changes &amp; highlights in real time from Bagmati Traders ERP.
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={loadWebhookData}
                                        disabled={loadingWebhookTab}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200 hover:bg-slate-200 border-none cursor-pointer"
                                    >
                                        <RefreshCw size={12} className={loadingWebhookTab ? 'animate-spin' : ''} /> Refresh
                                    </button>
                                </div>

                                {/* Live Status Pills */}
                                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-bold border ${
                                        apiStatus?.apiConfigured
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                                            : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800'
                                    }`}>
                                        <KeyRound size={11} />
                                        {apiStatus?.apiConfigured ? 'ERP API Key Configured' : 'MP_API_KEY / MP_API_SECRET Missing'}
                                    </span>
                                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-bold border ${
                                        (webhookConfig.webhook_secret || apiStatus?.envWebhookSecretSet)
                                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800'
                                            : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                                    }`}>
                                        <ShieldCheck size={11} />
                                        {(webhookConfig.webhook_secret || apiStatus?.envWebhookSecretSet)
                                            ? 'HMAC Signature Protected'
                                            : 'Webhook Secret Not Set Yet'}
                                    </span>
                                </div>

                                {/* Webhook Endpoint URL Box */}
                                <div className="p-4 rounded-2xl border border-violet-200 dark:border-violet-800/70 bg-violet-50/40 dark:bg-violet-950/20 space-y-3">
                                    <div className="space-y-1">
                                        <label className="text-xs font-bold text-violet-800 dark:text-violet-300 flex items-center gap-1.5">
                                            <Link2 size={13} /> Your Webhook Receiver URL (Paste into ERP Master Products)
                                        </label>
                                        <div className="flex items-center gap-2">
                                            <input
                                                type="text"
                                                readOnly
                                                value={webhookFullUrl}
                                                className="flex-1 px-3 py-2 text-xs font-mono rounded-xl bg-white dark:bg-slate-900 border border-violet-200 dark:border-violet-800 text-slate-800 dark:text-slate-100 select-all"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    navigator.clipboard.writeText(webhookFullUrl);
                                                    setCopiedUrl(true);
                                                    setTimeout(() => setCopiedUrl(false), 2000);
                                                }}
                                                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-xs font-bold bg-violet-600 hover:bg-violet-700 text-white border-none cursor-pointer shrink-0"
                                            >
                                                {copiedUrl ? <Check size={13} /> : <Copy size={13} />}
                                                {copiedUrl ? 'Copied' : 'Copy URL'}
                                            </button>
                                        </div>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                            In your ERP (<code>daraz.sajhacart.com.np</code>), go to <strong>Daraz Analysis → Master Products → API &amp; Webhooks → Webhooks</strong>, paste this URL (use your live public domain, not localhost), copy the generated <code>whsec_...</code> secret, and paste it below.
                                        </p>
                                    </div>

                                    {/* Webhook Secret Input */}
                                    <div className="space-y-1.5 pt-2 border-t border-violet-200/60 dark:border-violet-800/60">
                                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                                            Webhook Signing Secret (<code>whsec_...</code>)
                                        </label>
                                        <input
                                            type="password"
                                            value={webhookConfig.webhook_secret}
                                            onChange={(e) => setWebhookConfig(prev => ({ ...prev, webhook_secret: e.target.value }))}
                                            placeholder="Paste whsec_... from ERP Master Products -> API & Webhooks"
                                            className="w-full px-3.5 py-2 text-xs font-mono rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-violet-500"
                                        />
                                        <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 pt-1 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={webhookConfig.auto_accept_new_products}
                                                onChange={(e) => setWebhookConfig(prev => ({ ...prev, auto_accept_new_products: e.target.checked }))}
                                                className="rounded cursor-pointer"
                                            />
                                            <span>Auto-insert new products from webhook at the <strong>TOP</strong> of the list</span>
                                        </label>
                                        <div className="flex justify-end pt-1">
                                            <button
                                                type="button"
                                                disabled={saving}
                                                onClick={handleSaveWebhookSettings}
                                                className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white border-none cursor-pointer disabled:opacity-50"
                                            >
                                                {saving ? 'Saving...' : 'Save Webhook Settings'}
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                {/* Recent Webhook Deliveries */}
                                <div className="space-y-2">
                                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                                        <Clock size={13} /> Recent Webhook Deliveries ({webhookLogs.length})
                                    </h4>
                                    {webhookLogs.length === 0 ? (
                                        <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-center text-xs text-slate-400">
                                            No webhooks received yet. Click <strong>Test</strong> in ERP Master Products → API &amp; Webhooks to verify!
                                        </div>
                                    ) : (
                                        <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-700/60">
                                            {webhookLogs.slice(0, 10).map((log) => (
                                                <div key={log.id} className="px-3 py-2 text-[11px] flex items-center justify-between gap-2 bg-slate-50/50 dark:bg-slate-900/30">
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className={`px-1.5 py-0.2 rounded font-bold text-[10px] ${
                                                                log.ok
                                                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                                                    : 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                                                            }`}>
                                                                {log.event}
                                                            </span>
                                                            <span className="text-slate-400 text-[10px]">
                                                                {new Date(log.received_at).toLocaleString()}
                                                            </span>
                                                        </div>
                                                        <p className="text-slate-600 dark:text-slate-300 truncate mt-0.5" title={log.message}>
                                                            {log.message}
                                                        </p>
                                                    </div>
                                                    <span className="text-[10px] font-mono text-slate-500 shrink-0">
                                                        +{log.added} / ~{log.updated}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                {/* Updated API v2 Documentation */}
                                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 space-y-3">
                                    <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                                        <BookOpen size={14} className="text-indigo-600" /> Master Products API v2 Reference
                                    </h4>
                                    <div className="space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                        <p>
                                            <strong>Endpoint:</strong>{' '}
                                            <code className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px]">
                                                GET {apiStatus?.apiUrl || 'https://www.daraz.sajhacart.com.np/api/public/marketplace/products'}
                                            </code>
                                        </p>
                                        <p>
                                            <strong>Auth Headers:</strong> <code>X-API-Key</code> &amp; <code>X-API-Secret</code> (stored server-side in <code>MP_API_KEY</code> / <code>MP_API_SECRET</code>).
                                        </p>
                                        <p>
                                            <strong>Query Params:</strong> <code>scope=complete|all|qc_pass</code>, <code>limit=100</code>, <code>offset=0</code>, <code>product_id</code>, <code>product_ids</code>, <code>updated_since</code>.
                                        </p>
                                        <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200">
                                            <strong>Important for Purchase Price &amp; Warnings:</strong> In ERP → <em>Daraz Analysis → Master Products → API &amp; Webhooks → API Keys</em>, turn <strong>ON</strong> <em>&ldquo;Include Purchase Price &amp; Cost History&rdquo;</em> for the key used here so the <strong>Purchase Price</strong> column and <strong>Red (Below Cost) / Light Yellow (&lt;10% Margin)</strong> price alerts stay populated.
                                        </div>
                                        <p>
                                            <strong>Subscribed Webhook Events:</strong> <code>product.created</code>, <code>product.updated</code>, <code>price.updated</code>, <code>purchase_price.changed</code>, <code>webhook.test</code> (verified via <code>X-Webhook-Signature: sha256=...</code>).
                                        </p>
                                    </div>
                                    <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 text-[10px] font-mono overflow-x-auto leading-relaxed">{`{
  "product_id": "16090",
  "inventory_uuid": "uuid...",
  "title": "Scalp Oil Applicator Comb...",
  "price": 400,
  "purchase_price": 260,
  "pricing": { "daraz_price": 450, "website_price": 420, "fmarket_price": 400, "purchase_price": 260 },
  "daraz": { "highlights_text": "Gentle bristles • Mess-free root applicator..." },
  "facebook_marketplace": { "ready": true, "title": "...", "description": "...", "category": "Household", "price": 400 },
  "last_purchase_price_change": { "old_price": 240, "new_price": 260, "diff_rs": 20, "diff_pct": 8.3 },
  "images": ["https://..."]
}`}</pre>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

function ProfileCardEditor({
    profile,
    canDelete,
    onSave,
    onDelete
}: {
    profile: MarketplaceProfile;
    canDelete: boolean;
    onSave: (name: string, lastDesc: string) => void;
    onDelete: () => void;
}) {
    const [name, setName] = useState(profile.name);
    const [lastDesc, setLastDesc] = useState(profile.last_description || '');
    const [isDirty, setIsDirty] = useState(false);

    useEffect(() => {
        setName(profile.name);
        setLastDesc(profile.last_description || '');
        setIsDirty(false);
    }, [profile]);

    const isDefaultInvalid = name.trim().toLowerCase() === 'default' || name.trim().length === 0;
    const isSavedAsDefault = !isRealMarketplaceProfile(profile);

    return (
        <div className={`p-4 rounded-2xl border space-y-3 ${
            isSavedAsDefault
                ? 'border-amber-300 dark:border-amber-700 bg-amber-50/40 dark:bg-amber-950/20'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40'
        }`}>
            {isSavedAsDefault && (
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                    <AlertTriangle size={13} className="text-amber-600 shrink-0" />
                    <span>&ldquo;Default&rdquo; cannot be used for Bulk Listing — rename this to your real profile name and click Save Changes (existing listings will migrate automatically).</span>
                </div>
            )}
            <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-1">
                    <label className="text-[11px] font-bold uppercase text-slate-400">Profile Name:</label>
                    <input
                        type="text"
                        value={name}
                        onChange={(e) => {
                            setName(e.target.value);
                            setIsDirty(true);
                        }}
                        placeholder="Enter real profile name (e.g. Bagmati Traders)"
                        className={`px-2.5 py-1 text-xs font-bold rounded-lg bg-white dark:bg-slate-800 border text-slate-800 dark:text-slate-100 max-w-xs focus:outline-hidden ${
                            isDefaultInvalid
                                ? 'border-amber-400 focus:border-amber-500'
                                : 'border-slate-200 dark:border-slate-700 focus:border-indigo-500'
                        }`}
                    />
                </div>

                <div className="flex items-center gap-1.5">
                    {canDelete && (
                        <button
                            onClick={onDelete}
                            className="p-1.5 text-slate-400 hover:text-red-500 rounded-lg transition-colors border-none bg-transparent cursor-pointer"
                            title="Delete profile"
                        >
                            <Trash2 size={14} />
                        </button>
                    )}
                </div>
            </div>

            {isDirty && isDefaultInvalid && (
                <p className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                    Profile name cannot be empty or &ldquo;Default&rdquo;.
                </p>
            )}

            {/* Field Name: "Last Description" */}
            <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    Last Description ({name || 'Profile'}):
                </label>
                <textarea
                    rows={2}
                    value={lastDesc}
                    onChange={(e) => {
                        setLastDesc(e.target.value);
                        setIsDirty(true);
                    }}
                    placeholder="Enter closing text for this marketplace profile (e.g. Contact: 9800000000 | Location: Bagmati Traders, Kathmandu | Free home delivery)..."
                    className="w-full p-2.5 text-xs rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500"
                />
            </div>

            <div className="flex justify-end">
                <button
                    disabled={!isDirty || isDefaultInvalid}
                    onClick={() => {
                        onSave(name, lastDesc);
                        setIsDirty(false);
                    }}
                    className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold transition-all border-none cursor-pointer shadow-xs"
                >
                    Save Changes
                </button>
            </div>
        </div>
    );
}

/* ─────────────────────────────────────────────────────────────────────────────
   ADD LIST / EDIT LIST MODAL (Directly saves to Supabase marketplace_products)
   ───────────────────────────────────────────────────────────────────────────── */
function AddListModal({
    product,
    profiles,
    categories,
    locations,
    existingProducts = [],
    onSave,
    onClose
}: {
    product: ProductItem | null;
    profiles: MarketplaceProfile[];
    categories: MarketplaceCategory[];
    locations: MarketplaceLocation[];
    existingProducts?: ProductItem[];
    onSave: (product: ProductItem) => Promise<void>;
    onClose: () => void;
}) {
    // Collect all already listed inventory IDs (excluding current product if editing)
    const alreadyListedIds = useMemo(() => {
        const set = new Set<string>();
        for (const p of existingProducts) {
            if (product && p.id === product.id) continue;
            if (p.inventory_id) set.add(String(p.inventory_id).trim());
        }
        return set;
    }, [existingProducts, product]);

    // Dynamic Product Name & Price per Profile
    const [profileRows, setProfileRows] = useState<Record<string, { title: string; price: string | number }>>(() => {
        const initial: Record<string, { title: string; price: string | number }> = {};
        for (const p of profiles) {
            const existing = product ? getProfileEntry(product, p.name) : null;
            initial[p.name] = {
                title: existing?.title || '',
                price: existing?.price ? existing.price : ''
            };
        }
        return initial;
    });

    // Image URLs (minimum 2)
    const [imageUrls, setImageUrls] = useState<string[]>(() => {
        if (product?.images && product.images.length >= 2) return product.images;
        if (product?.images && product.images.length === 1) return [product.images[0], ''];
        return ['', ''];
    });

    // Description, Highlights, Purchase Price, Category, Condition (New), Location (Kathmandu default)
    const [baseDescription, setBaseDescription] = useState(product?.description || '');
    const [highlights, setHighlights] = useState(product?.highlights || '');
    const [purchasePriceInput, setPurchasePriceInput] = useState<string>(
        product?.purchase_price != null && product.purchase_price > 0 ? String(product.purchase_price) : ''
    );
    const [category, setCategory] = useState(product?.category || categories[0]?.name || 'Electronics');
    const [condition] = useState('New'); // Always 'New'
    const [location, setLocation] = useState(product?.location || 'Kathmandu');

    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    // Inventory Link States
    const [inventoryId, setInventoryId] = useState<string | null>(product?.inventory_id || null);
    const [selectedInventoryProduct, setSelectedInventoryProduct] = useState<InventoryProductRef | null>(null);
    const [invSearchQuery, setInvSearchQuery] = useState('');
    const [invSearchResults, setInvSearchResults] = useState<InventoryProductRef[]>([]);
    const [isSearchingInv, setIsSearchingInv] = useState(false);
    const [showInvDropdown, setShowInvDropdown] = useState(false);

    useEffect(() => {
        if (!invSearchQuery.trim() || invSearchQuery.trim().length < 2) {
            setInvSearchResults([]);
            return;
        }
        const timer = setTimeout(async () => {
            setIsSearchingInv(true);
            const results = await searchInventoryProducts(invSearchQuery);
            setInvSearchResults(results);
            setIsSearchingInv(false);
        }, 300);
        return () => clearTimeout(timer);
    }, [invSearchQuery]);

    const handleSelectInventoryProduct = (invProd: InventoryProductRef) => {
        const refId = String(invProd.product_id || invProd.id).trim();
        if (alreadyListedIds.has(refId)) {
            setError(`Product #${refId} ("${invProd.product_name}") is already in Marketplace Listing. Duplicate products are not allowed.`);
            return;
        }

        setSelectedInventoryProduct(invProd);
        setInventoryId(refId);
        setShowInvDropdown(false);
        setInvSearchQuery('');
        setError('');

        // Pre-fill profile rows with product name and price
        setProfileRows(prev => {
            const next = { ...prev };
            for (const p of profiles) {
                next[p.name] = {
                    title: invProd.product_name || '',
                    price: invProd.special_price || invProd.regular_price || ''
                };
            }
            return next;
        });

        // Pre-fill category
        if (invProd.marketplace_category) {
            setCategory(invProd.marketplace_category);
        } else if (invProd.category_name) {
            const matched = categories.find(c => c.name.toLowerCase() === invProd.category_name?.toLowerCase());
            if (matched) setCategory(matched.name);
        }

        // Pre-fill images
        const imgs: string[] = [];
        if (invProd.image_url) imgs.push(invProd.image_url);
        if (Array.isArray(invProd.other_images)) {
            imgs.push(...invProd.other_images.filter(Boolean));
        }
        if (imgs.length >= 2) {
            setImageUrls(imgs);
        } else if (imgs.length === 1) {
            setImageUrls([imgs[0], '']);
        }

        // Pre-fill description
        if (invProd.description) {
            const cleanDesc = invProd.description.replace(/<[^>]*>?/gm, '').trim();
            if (cleanDesc) setBaseDescription(cleanDesc);
        }
    };

    // "Copy Above" logic: copy title & price from the profile above it
    const handleCopyAbove = (currentIndex: number) => {
        if (currentIndex === 0) return;
        const prevProfile = profiles[currentIndex - 1];
        const currentProfile = profiles[currentIndex];
        const prevData = profileRows[prevProfile.name];

        if (prevData) {
            setProfileRows(prev => ({
                ...prev,
                [currentProfile.name]: {
                    title: prevData.title,
                    price: prevData.price
                }
            }));
        }
    };

    const handleAddImageField = () => {
        setImageUrls(prev => [...prev, '']);
    };

    const handleRemoveImageField = (idx: number) => {
        if (imageUrls.length <= 2) {
            alert('A minimum of 2 images is required.');
            return;
        }
        setImageUrls(prev => prev.filter((_, i) => i !== idx));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');

        // Validate images (minimum 2 non-empty)
        const cleanImages = imageUrls.map(u => u.trim()).filter(Boolean);
        const isApiItem = (product?.profile_data as any)?._source === 'facebook-api';
        const minImages = isApiItem ? 1 : 2;
        if (cleanImages.length < minImages) {
            setError(`Please provide at least ${minImages} image URL${minImages > 1 ? 's' : ''}.`);
            return;
        }

        // Validate that at least first profile title is present
        const firstProfileName = profiles[0]?.name || 'Default';
        if (!profileRows[firstProfileName]?.title?.trim()) {
            setError(`Please enter a Product Name for ${firstProfileName}.`);
            return;
        }

        // Validate duplicate inventory ID
        if (inventoryId && alreadyListedIds.has(String(inventoryId).trim())) {
            setError(`Product #${inventoryId} is already added in Marketplace Listing. Duplicate items are not allowed.`);
            return;
        }

        setSaving(true);
        try {
            // Build profile_data with final_description (base + last_description)
            const profileData: Record<string, any> = {};
            const statusMap: Record<string, 'pending' | 'completed'> = product?.status_map || {};

            for (const p of profiles) {
                const row = profileRows[p.name] || { title: profileRows[firstProfileName].title, price: profileRows[firstProfileName].price };
                const lastDesc = (p.last_description || '').trim();
                const finalDesc = isApiItem
                    ? baseDescription.trim() // API description already contains the seller contact text
                    : [baseDescription.trim(), lastDesc].filter(Boolean).join('\n\n');

                profileData[p.name] = {
                    title: row.title.trim() || profileRows[firstProfileName].title.trim(),
                    price: Number(row.price) || 0,
                    final_description: finalDesc,
                };

                if (!statusMap[p.name]) {
                    statusMap[p.name] = 'pending';
                }
            }

            const parsedPurchase = purchasePriceInput.trim() ? Number(purchasePriceInput) : null;
            const payload: any = {
                id: product?.id,
                inventory_id: inventoryId,
                description: baseDescription.trim(),
                highlights: highlights.trim(),
                purchase_price: parsedPurchase && Number.isFinite(parsedPurchase) && parsedPurchase > 0 ? parsedPurchase : null,
                category,
                condition: 'New',
                location,
                images: cleanImages,
                profile_data: profileData,
                status_map: statusMap,
            };

            const savedItem = await saveMarketplaceProduct(payload);
            await onSave(savedItem);
        } catch (err: any) {
            setError(err.message || 'Failed to save');
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs animate-in fade-in duration-200">
            <div className="bg-white dark:bg-slate-800 rounded-3xl max-w-3xl w-full max-h-[90vh] shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden">
                {/* Header */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-700 flex-shrink-0">
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                            <Plus size={18} />
                        </div>
                        <div>
                            <h2 className="text-base font-bold text-slate-800 dark:text-slate-100">
                                {product ? 'Edit Marketplace List' : 'Add Marketplace List'}
                            </h2>
                            <p className="text-[11px] text-slate-400">
                                Fill product details for all active marketplace profiles
                            </p>
                        </div>
                    </div>

                    <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-700 transition-all border-none bg-transparent cursor-pointer">
                        <X size={18} />
                    </button>
                </div>

                {/* Form Body */}
                <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
                    {error && (
                        <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-600 dark:text-red-300 flex items-center gap-2">
                            <AlertCircle size={15} className="shrink-0" />
                            <span>{error}</span>
                        </div>
                    )}

                    {/* Section 0: Link to Inventory Product */}
                    <div className="p-4 rounded-2xl border border-indigo-100 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-2.5">
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                                <Package size={14} /> Link to Inventory Product (Optional)
                            </label>
                            {inventoryId && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setInventoryId(null);
                                        setSelectedInventoryProduct(null);
                                    }}
                                    className="text-[11px] font-bold text-slate-400 hover:text-red-500 flex items-center gap-1 border-none bg-transparent cursor-pointer transition-colors"
                                >
                                    <Unlink size={12} /> Unlink
                                </button>
                            )}
                        </div>

                        {inventoryId ? (
                            <div className="flex items-center justify-between p-3 rounded-xl bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800 shadow-xs">
                                <div className="flex items-center gap-2.5 overflow-hidden">
                                    <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-mono shrink-0">
                                        #{inventoryId}
                                    </span>
                                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                        {selectedInventoryProduct?.product_name || product?.profile_data?.[profiles[0]?.name]?.title || 'Linked Inventory Item'}
                                    </span>
                                </div>
                                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 shrink-0 ml-2">
                                    <CheckCircle2 size={13} /> Active Link
                                </span>
                            </div>
                        ) : (
                            <div className="relative">
                                <div className="relative">
                                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                    <input
                                        type="text"
                                        value={invSearchQuery}
                                        onFocus={() => setShowInvDropdown(true)}
                                        onChange={(e) => {
                                            setInvSearchQuery(e.target.value);
                                            setShowInvDropdown(true);
                                        }}
                                        placeholder="Search inventory products by name or #ID to auto-fill details..."
                                        className="w-full pl-9 pr-8 py-2 text-xs rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500"
                                    />
                                    {isSearchingInv && (
                                        <RefreshCw size={13} className="animate-spin text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                                    )}
                                </div>

                                {/* Dropdown results */}
                                {showInvDropdown && invSearchResults.length > 0 && (
                                    <div className="absolute top-full left-0 right-0 mt-1.5 max-h-56 overflow-y-auto bg-white dark:bg-slate-800 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 z-50 divide-y divide-slate-100 dark:divide-slate-700/60">
                                        {invSearchResults.map(item => {
                                            const itemRefId = String(item.product_id || item.id).trim();
                                            const isAlreadyAdded = alreadyListedIds.has(itemRefId);

                                            return (
                                                <div
                                                    key={item.id}
                                                    onClick={() => {
                                                        if (isAlreadyAdded) return;
                                                        handleSelectInventoryProduct(item);
                                                    }}
                                                    className={`p-2.5 flex items-center justify-between gap-3 transition-colors ${
                                                        isAlreadyAdded
                                                            ? 'opacity-50 cursor-not-allowed bg-slate-50/80 dark:bg-slate-900/40'
                                                            : 'hover:bg-indigo-50/60 dark:hover:bg-slate-700/60 cursor-pointer'
                                                    }`}
                                                >
                                                    <div className="flex items-center gap-2.5 overflow-hidden">
                                                        {item.image_url ? (
                                                            <img src={item.image_url} alt="" className="w-8 h-8 rounded-lg object-cover flex-shrink-0" />
                                                        ) : (
                                                            <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-700 flex items-center justify-center flex-shrink-0">
                                                                <Package size={14} className="text-slate-400" />
                                                            </div>
                                                        )}
                                                        <div className="truncate">
                                                            <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                                                {item.product_name}
                                                            </p>
                                                            <p className="text-[10px] text-slate-400 font-mono">
                                                                #{item.product_id} • {item.category_name || item.marketplace_category || 'General'}
                                                            </p>
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-2 shrink-0">
                                                        {isAlreadyAdded ? (
                                                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
                                                                Already in List
                                                            </span>
                                                        ) : (
                                                            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                                                                Rs. {item.special_price || item.regular_price || 0}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Section 1: Product Name & Price per Profile */}
                    <div className="space-y-3">
                        <label className="text-xs font-bold uppercase tracking-wider text-slate-400 block">
                            Product Name & Price (Marketplace Profiles)
                        </label>

                        <div className="space-y-3">
                            {profiles.map((prof, idx) => {
                                const row = profileRows[prof.name] || { title: '', price: '' };
                                return (
                                    <div 
                                        key={prof.id} 
                                        className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40 space-y-2.5"
                                    >
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                                                <Store size={13} /> {prof.name} Profile
                                            </span>

                                            {idx > 0 && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleCopyAbove(idx)}
                                                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline border-none bg-transparent cursor-pointer"
                                                    title={`Copy from ${profiles[idx - 1].name}`}
                                                >
                                                    <Copy size={12} /> Copy Above
                                                </button>
                                            )}
                                        </div>

                                        {/* Product Name & Price in Same Row */}
                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                            <div className="sm:col-span-2 space-y-1">
                                                <label className="text-[11px] font-medium text-slate-500">
                                                    Product Name ({prof.name}) <span className="text-red-500">*</span>
                                                </label>
                                                <input
                                                    type="text"
                                                    required={idx === 0}
                                                    value={row.title}
                                                    onChange={(e) => {
                                                        const val = e.target.value;
                                                        setProfileRows(prev => ({
                                                            ...prev,
                                                            [prof.name]: { ...row, title: val }
                                                        }));
                                                    }}
                                                    placeholder={`Product name for ${prof.name}...`}
                                                    className="w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500"
                                                />
                                            </div>

                                            <div className="space-y-1">
                                                <label className="text-[11px] font-medium text-slate-500">
                                                    Price (Rs.) <span className="text-red-500">*</span>
                                                </label>
                                                <input
                                                    type="number"
                                                    required={idx === 0}
                                                    value={row.price}
                                                    onChange={(e) => {
                                                        const val = e.target.value;
                                                        setProfileRows(prev => ({
                                                            ...prev,
                                                            [prof.name]: { ...row, price: val }
                                                        }));
                                                    }}
                                                    placeholder="e.g. 1200"
                                                    className="w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Section 2: Image URLs (Minimum 2 required) */}
                    <div className="space-y-3">
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-bold uppercase tracking-wider text-slate-400">
                                Product Images (Minimum 2 URLs Required)
                            </label>
                            <button
                                type="button"
                                onClick={handleAddImageField}
                                className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline border-none bg-transparent cursor-pointer"
                            >
                                <Plus size={13} /> Add More Image
                            </button>
                        </div>

                        <div className="space-y-2">
                            {imageUrls.map((url, idx) => (
                                <div key={idx} className="flex items-center gap-2">
                                    <span className="text-xs font-bold text-slate-400 w-16 shrink-0">
                                        Image {idx + 1} {idx < 2 && <span className="text-red-500">*</span>}:
                                    </span>
                                    <input
                                        type="url"
                                        required={idx < 2}
                                        value={url}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            setImageUrls(prev => {
                                                const copy = [...prev];
                                                copy[idx] = val;
                                                return copy;
                                            });
                                        }}
                                        placeholder={`Enter absolute image URL ${idx + 1}...`}
                                        className="flex-1 px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500"
                                    />
                                    {imageUrls.length > 2 && (
                                        <button
                                            type="button"
                                            onClick={() => handleRemoveImageField(idx)}
                                            className="p-2 text-slate-400 hover:text-red-500 transition-colors border-none bg-transparent cursor-pointer"
                                        >
                                            <X size={14} />
                                        </button>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Section 3: Description */}
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-bold uppercase tracking-wider text-slate-400">
                                Base Description
                            </label>
                            <span className="text-[11px] text-slate-400 italic">
                                * Profile Last Description will be appended automatically
                            </span>
                        </div>
                        <textarea
                            rows={4}
                            value={baseDescription}
                            onChange={(e) => setBaseDescription(e.target.value)}
                            placeholder="Enter main product description, features, warranty, package details..."
                            className="w-full p-3.5 text-xs rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500 leading-relaxed"
                        />
                    </div>

                    {/* Section 3b: Purchase Price & Product Highlights */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="space-y-1">
                            <label className="text-[11px] font-bold text-slate-500">Purchase Price (Rs.)</label>
                            <input
                                type="number"
                                step="any"
                                value={purchasePriceInput}
                                onChange={(e) => setPurchasePriceInput(e.target.value)}
                                placeholder="e.g. 260 (auto-synced from ERP)"
                                className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500"
                            />
                        </div>
                        <div className="sm:col-span-2 space-y-1">
                            <label className="text-[11px] font-bold text-slate-500">Product Highlights (shown below product name)</label>
                            <input
                                type="text"
                                value={highlights}
                                onChange={(e) => setHighlights(e.target.value)}
                                placeholder="Feature 1 • Feature 2 • Feature 3..."
                                className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-indigo-500"
                            />
                        </div>
                    </div>

                    {/* Section 4: Category, Condition, Location */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        {/* Category Dropdown */}
                        <div className="space-y-1">
                            <label className="text-[11px] font-bold text-slate-500">Category</label>
                            <select
                                value={category}
                                onChange={(e) => setCategory(e.target.value)}
                                className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-hidden"
                            >
                                {category && !categories.some(c => c.name === category) && (
                                    <option value={category}>{category}</option>
                                )}
                                {categories.map(c => (
                                    <option key={c.id} value={c.name}>{c.name}</option>
                                ))}
                            </select>
                        </div>

                        {/* Condition (Locked to New) */}
                        <div className="space-y-1">
                            <label className="text-[11px] font-bold text-slate-500">Condition</label>
                            <input
                                type="text"
                                disabled
                                value={condition}
                                className="w-full px-3 py-2 text-xs rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 cursor-not-allowed font-semibold"
                            />
                        </div>

                        {/* Location Dropdown (Default Kathmandu) */}
                        <div className="space-y-1">
                            <label className="text-[11px] font-bold text-slate-500">Location</label>
                            <select
                                value={location}
                                onChange={(e) => setLocation(e.target.value)}
                                className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-hidden"
                            >
                                {locations.map(l => (
                                    <option key={l.id} value={l.name}>{l.name}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {/* Footer Buttons */}
                    <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-700">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-5 py-2.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-all border-none bg-transparent cursor-pointer"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 active:scale-95 shadow-md shadow-indigo-500/20 transition-all border-none cursor-pointer disabled:opacity-50"
                        >
                            {saving ? <RefreshCw size={14} className="animate-spin" /> : <Check size={14} />}
                            {product ? 'Save Changes' : 'Save Marketplace Product'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}

/* ─────────────────────────────────────────────────────────────────────────────
   LAUNCH BULK LISTING MODAL (Direct Playwright execution)
   ───────────────────────────────────────────────────────────────────────────── */
function LaunchBulkListingModal({
    selectedProducts,
    profiles,
    imageFolderSetting,
    companionOnline,
    activeQueueJob,
    onOpenProfileSettings,
    onQueueStarted,
    onStartLegacyQueue,
    onClose
}: {
    selectedProducts: ProductItem[];
    profiles: MarketplaceProfile[];
    imageFolderSetting: ImageFolderSetting;
    companionOnline: boolean | null;
    activeQueueJob: BulkQueueJob | null;
    onOpenProfileSettings: () => void;
    onQueueStarted: (job: BulkQueueJob) => void;
    onStartLegacyQueue: (
        mappedListings: any[],
        batchSize: number,
        publishMode: 'manual' | 'auto',
        runBackground: boolean,
        profileName: string
    ) => void;
    onClose: () => void;
}) {
    const validProfiles = useMemo(() => profiles.filter(isRealMarketplaceProfile), [profiles]);
    const [targetProfile, setTargetProfile] = useState(validProfiles[0]?.name || '');
    const [batchSize, setBatchSize] = useState<number>(5);
    const [publishMode, setPublishMode] = useState<'manual' | 'auto'>('manual');
    const [runBackground, setRunBackground] = useState<boolean>(false);
    const [isLaunching, setIsLaunching] = useState(false);
    const [launchError, setLaunchError] = useState('');

    useEffect(() => {
        if (validProfiles.length > 0 && !validProfiles.some((p) => p.name === targetProfile)) {
            setTargetProfile(validProfiles[0].name);
        } else if (validProfiles.length === 0) {
            setTargetProfile('');
        }
    }, [validProfiles, targetProfile]);

    const queueAlreadyRunning = !!(activeQueueJob && ['running', 'waiting_manual', 'cooldown'].includes(activeQueueJob.status));
    const canLaunch = validProfiles.length > 0 && isRealMarketplaceProfile(targetProfile) && !queueAlreadyRunning;
    const totalBatches = Math.max(1, Math.ceil(selectedProducts.length / batchSize));

    const handleLaunch = async () => {
        if (!canLaunch) {
            setLaunchError(
                queueAlreadyRunning
                    ? 'A bulk listing queue is already running. Please wait for it to finish or click Stop Queue first.'
                    : 'A real Marketplace Profile name (not "Default") is required before launching Bulk Listing.'
            );
            return;
        }
        setIsLaunching(true);
        setLaunchError('');

        const chosenProfObj = validProfiles.find((p) => p.name === targetProfile);
        const profLastDesc = (chosenProfObj?.last_description || '').trim();

        // Prepare ALL selected listings mapped to the selected real profile's title, price, and description
        const mappedListings = selectedProducts.map((p, idx) => {
            const pData = getProfileEntry(p, targetProfile);
            const title = pData.title || p.description?.slice(0, 30) || 'Untitled Item';
            const price = pData.price || 0;
            const baseDesc = pData.final_description || p.description || '';
            const description =
                profLastDesc && !baseDesc.includes(profLastDesc)
                    ? [baseDesc, profLastDesc].filter(Boolean).join('\n\n')
                    : baseDesc;

            const cleanImages = (p.images || []).map(u => (typeof u === 'string' ? u.trim() : '')).filter(Boolean);

            return {
                id: idx + 1,
                productId: p.id,
                profileName: targetProfile,
                title,
                price,
                category: p.category || 'General',
                condition: p.condition || 'New',
                location: p.location || 'Kathmandu',
                description,
                images: cleanImages,
            };
        });

        try {
            // 1. Check whether the local helper supports server-side auto-batch queueing (prevents older server.js opening 50 tabs at once!)
            let supportsQueue = false;
            try {
                const statusRes = await fetch('http://localhost:3000/api/status', { method: 'GET' });
                if (!statusRes.ok) throw new Error('Helper not reachable');
                const statusData = await statusRes.json().catch(() => ({}));
                supportsQueue = !!statusData?.supportsQueue;
            } catch {
                throw new Error('Local Automation companion not running on port 3000. Run START_MARKETPLACE_HELPER.bat first.');
            }

            if (!supportsQueue) {
                // Safe client-chunked fallback for PCs running an older server.js
                onStartLegacyQueue(mappedListings, batchSize, publishMode, runBackground, targetProfile);
                return;
            }

            // 2. Send ALL selected listings + batchSize to the helper's Auto-Batch Queue engine
            const res = await fetch('http://localhost:3000/api/launch', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    listings: mappedListings,
                    batchSize,
                    publishMode,
                    runBackground,
                    imageFolder: imageFolderSetting.folder_path,
                    autoClean: imageFolderSetting.auto_clean
                })
            });

            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.error || 'Failed to start bulk listing queue on local companion.');
            }

            if (data.job) {
                onQueueStarted(data.job);
            } else {
                onClose();
            }
        } catch (err: any) {
            console.error('Launch bulk listing error:', err);
            setLaunchError(
                err.message ||
                'Local Automation companion not running on port 3000. Open a terminal in "marketplace automation" and run "node server.js".'
            );
            setIsLaunching(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs animate-in fade-in duration-200">
            <div className="bg-white dark:bg-slate-800 rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-700 space-y-5">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-md shadow-emerald-500/20">
                            <Play size={20} className="fill-white ml-0.5" />
                        </div>
                        <div>
                            <h3 className="text-base font-bold text-slate-800 dark:text-slate-100">
                                Launch Bulk Marketplace Listing
                            </h3>
                            <p className="text-xs text-slate-400">
                                {selectedProducts.length} product(s) selected for direct publishing
                            </p>
                        </div>
                    </div>

                    <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600 rounded-xl transition-all border-none bg-transparent cursor-pointer">
                        <X size={18} />
                    </button>
                </div>

                {launchError && (
                    <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                        <div className="font-bold flex items-center gap-1.5">
                            <AlertCircle size={14} className="text-amber-600 shrink-0" />
                            <span>Automation Companion Status</span>
                        </div>
                        <p className="text-[11px] leading-relaxed">
                            {launchError}
                        </p>
                    </div>
                )}

                <div className="space-y-4">
                    {/* Choose Marketplace Profile (real profiles only — never "Default") */}
                    <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-between">
                            <span>Marketplace Profile:</span>
                            <span className="text-[11px] text-slate-400 font-normal">Uses this profile&apos;s title, price &amp; last description</span>
                        </label>
                        {validProfiles.length === 0 ? (
                            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 space-y-2">
                                <div className="font-bold flex items-center gap-1.5">
                                    <AlertTriangle size={14} className="shrink-0" />
                                    <span>No Real Profile Added Yet</span>
                                </div>
                                <p className="text-[11px] leading-relaxed">
                                    You cannot launch Bulk Listing with &ldquo;Default&rdquo;. Add your real Facebook Marketplace profile name in Settings first.
                                </p>
                                <button
                                    type="button"
                                    onClick={onOpenProfileSettings}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-red-600 hover:bg-red-700 text-white border-none cursor-pointer"
                                >
                                    <SettingsIcon size={12} /> Open Marketplace Profile Settings
                                </button>
                            </div>
                        ) : (
                            <select
                                value={targetProfile}
                                onChange={(e) => setTargetProfile(e.target.value)}
                                className="w-full p-2.5 rounded-xl text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold focus:outline-hidden"
                            >
                                {validProfiles.map(p => (
                                    <option key={p.id} value={p.name}>{p.name}</option>
                                ))}
                            </select>
                        )}
                    </div>

                    {/* Batch Size (Tabs at a time — auto-queued across all selected products) */}
                    <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-between">
                            <span>Tabs at a Time (Auto-Queued):</span>
                            {totalBatches > 1 && (
                                <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                                    {totalBatches} batches × {batchSize} tabs = {selectedProducts.length} items
                                </span>
                            )}
                        </label>
                        <div className="grid grid-cols-4 gap-2">
                            {[1, 3, 5, 10].map(size => (
                                <button
                                    key={size}
                                    type="button"
                                    onClick={() => setBatchSize(size)}
                                    className={`py-2 rounded-xl text-xs font-bold transition-all border cursor-pointer ${
                                        batchSize === size
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-300'
                                            : 'bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-900 dark:text-slate-400 dark:border-slate-700'
                                    }`}
                                >
                                    {size === 1 ? '1 (Login/Test)' : `${size} Tabs`}
                                </button>
                            ))}
                        </div>
                        {totalBatches > 1 && (
                            <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/60 text-[11px] text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
                                <Layers size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                                <span>
                                    <strong>Auto-Queue Enabled:</strong> Opens <strong>{batchSize} tab(s)</strong> at a time and automatically continues to the next batch until all <strong>{selectedProducts.length} selected products</strong> finish!
                                </span>
                            </div>
                        )}
                    </div>

                    {/* Publishing Mode: Manual Review vs Auto Publish */}
                    <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                            Execution Mode:
                        </label>
                        <div className="grid grid-cols-2 gap-2.5">
                            <label
                                onClick={() => setPublishMode('manual')}
                                className={`p-3 rounded-2xl border text-xs cursor-pointer transition-all ${
                                    publishMode === 'manual'
                                        ? 'bg-indigo-50/60 border-indigo-500 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
                                        : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                                }`}
                            >
                                <div className="font-bold flex items-center gap-1.5">
                                    <Eye size={13} /> Manual Review
                                </div>
                                <p className="text-[10px] text-slate-400 mt-1 leading-snug">
                                    Fills all fields and leaves tabs open so you can review and click Publish.
                                </p>
                            </label>

                            <label
                                onClick={() => setPublishMode('auto')}
                                className={`p-3 rounded-2xl border text-xs cursor-pointer transition-all ${
                                    publishMode === 'auto'
                                        ? 'bg-indigo-50/60 border-indigo-500 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
                                        : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                                }`}
                            >
                                <div className="font-bold flex items-center gap-1.5">
                                    <Sparkles size={13} /> Auto Publish
                                </div>
                                <p className="text-[10px] text-slate-400 mt-1 leading-snug">
                                    Fills fields, clicks "Next" and clicks "Publish" automatically.
                                </p>
                            </label>
                        </div>
                    </div>

                    {/* Run in Background Checkbox */}
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700">
                        <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-200">
                            <input
                                type="checkbox"
                                checked={runBackground}
                                onChange={(e) => setRunBackground(e.target.checked)}
                                className="w-4 h-4 rounded text-indigo-600 cursor-pointer"
                            />
                            <span>Run in background (Headless Chrome mode)</span>
                        </label>
                    </div>

                    {/* Image Folder Summary note */}
                    <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                        <Folder size={13} className="text-indigo-500 shrink-0" />
                        <span className="truncate">Images will download to: <strong className="font-mono text-slate-600 dark:text-slate-300">{imageFolderSetting.folder_path}</strong></span>
                    </div>
                </div>

                {queueAlreadyRunning && (
                    <div className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs text-indigo-800 dark:text-indigo-200 flex items-center gap-2">
                        <RefreshCw size={14} className="animate-spin text-indigo-600 shrink-0" />
                        <span>
                            A bulk queue is already running (Batch {activeQueueJob?.currentBatch}/{activeQueueJob?.totalBatches}). Close this dialog to view live progress or stop it.
                        </span>
                    </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-700">
                    <button onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 border-none bg-transparent cursor-pointer">
                        Cancel
                    </button>
                    <button
                        disabled={isLaunching || !canLaunch}
                        onClick={handleLaunch}
                        className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 shadow-md shadow-emerald-500/20 active:scale-95 transition-all border-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {isLaunching ? <RefreshCw size={14} className="animate-spin" /> : <Play size={14} className="fill-white" />}
                        {isLaunching
                            ? 'Starting Queue...'
                            : totalBatches > 1
                            ? `Start Auto Queue (${selectedProducts.length} • ${batchSize}/batch)`
                            : `Launch Batch (${selectedProducts.length})`}
                    </button>
                </div>
            </div>
        </div>
    );
}

/* ─────────────────────────────────────────────────────────────────────────────
   VIEW DETAILS MODAL
   ───────────────────────────────────────────────────────────────────────────── */
function ViewProductModal({
    product,
    profiles,
    onClose
}: {
    product: ProductItem;
    profiles: MarketplaceProfile[];
    onClose: () => void;
}) {
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs animate-in fade-in duration-200">
            <div className="bg-white dark:bg-slate-800 rounded-3xl max-w-2xl w-full max-h-[85vh] shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden">
                <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-700 flex-shrink-0">
                    <h3 className="text-base font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                        <Eye size={17} className="text-indigo-600" /> Marketplace Product Details
                    </h3>
                    <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl transition-all border-none bg-transparent cursor-pointer">
                        <X size={18} />
                    </button>
                </div>

                <div className="p-6 overflow-y-auto space-y-5">
                    {/* Images preview gallery */}
                    <div>
                        <label className="text-xs font-bold uppercase text-slate-400 block mb-2">Images ({product.images?.length || 0})</label>
                        <div className="flex gap-2.5 overflow-x-auto pb-2">
                            {(product.images || []).map((img, i) => (
                                <img key={i} src={img} alt="" className="w-20 h-20 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0" />
                            ))}
                        </div>
                    </div>

                    {/* Metadata tags */}
                    <div className="flex items-center gap-3 flex-wrap text-xs">
                        <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-400 font-bold">
                            {product.category}
                        </span>
                        <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-semibold flex items-center gap-1">
                            <MapPin size={11} className="text-red-500" /> {product.location}
                        </span>
                        <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-semibold">
                            Condition: {product.condition || 'New'}
                        </span>
                        {product.purchase_price && product.purchase_price > 0 && (
                            <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white dark:bg-slate-700 font-bold">
                                Purchase Cost: Rs. {Number(product.purchase_price).toLocaleString()}
                            </span>
                        )}
                    </div>

                    {/* Product Highlights */}
                    {product.highlights && product.highlights.trim().length > 0 && (
                        <div className="p-3.5 rounded-2xl border border-amber-200/70 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/20 space-y-1.5">
                            <label className="text-[11px] font-bold uppercase text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                                <Sparkles size={12} /> Product Highlights
                            </label>
                            <ul className="list-disc pl-4 space-y-1 text-xs text-slate-700 dark:text-slate-200">
                                {product.highlights.split(' • ').filter(Boolean).map((item, idx) => (
                                    <li key={idx}>{item}</li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {/* Profiles details */}
                    <div className="space-y-3">
                        <label className="text-xs font-bold uppercase text-slate-400 block">Variations By Profile</label>
                        <div className="space-y-3">
                            {(profiles.length > 0 ? profiles : [{ id: '_fallback', name: 'Listing' }]).map(prof => {
                                const pData = getProfileEntry(product, prof.id === '_fallback' ? undefined : prof.name);
                                const isComplete = product.status_map?.[prof.name] === 'completed';
                                const margin = evaluatePriceMargin(pData.price, product.purchase_price);
                                return (
                                    <div key={prof.id} className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30 space-y-2">
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                                                {prof.name}
                                            </span>
                                            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                                                isComplete ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400' : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400'
                                            }`}>
                                                {isComplete ? '✓ Complete' : '● Pending'}
                                            </span>
                                        </div>

                                        <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                                            {pData.title || 'Untitled'}
                                        </p>
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className={`text-xs font-bold ${
                                                margin.level === 'loss'
                                                    ? 'text-red-600 dark:text-red-400'
                                                    : margin.level === 'low'
                                                    ? 'text-amber-700 dark:text-yellow-300'
                                                    : 'text-emerald-600 dark:text-emerald-400'
                                            }`}>
                                                Price: Rs. {pData.price || 0}
                                            </span>
                                            {margin.level === 'loss' && (
                                                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300">
                                                    <AlertTriangle size={10} /> Below Purchase Cost (-Rs. {Math.abs(margin.diffRs || 0)})
                                                </span>
                                            )}
                                            {margin.level === 'low' && (
                                                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-yellow-100 text-amber-800 dark:bg-yellow-900/40 dark:text-yellow-200">
                                                    Low Margin (+{margin.marginPct}%, &lt;10%)
                                                </span>
                                            )}
                                        </div>

                                        {pData.final_description && (
                                            <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                                                <label className="text-[10px] font-bold text-slate-400 uppercase">Final Description (With Last Description Appended):</label>
                                                <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap mt-0.5 leading-relaxed bg-white dark:bg-slate-800 p-2.5 rounded-xl border border-slate-100 dark:border-slate-700">
                                                    {pData.final_description}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>

                <div className="p-4 border-t border-slate-200 dark:border-slate-700 flex justify-end">
                    <button onClick={onClose} className="px-5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold border-none cursor-pointer">
                        Close
                    </button>
                </div>
            </div>
        </div>
    );
}

/* ─────────────────────────────────────────────────────────────────────────────
   MARKETPLACE ADD STATUS MODAL (Batch update status)
   ───────────────────────────────────────────────────────────────────────────── */
function MarketplaceAddModal({
    profiles,
    selectedCount,
    onConfirm,
    onClose
}: {
    profiles: MarketplaceProfile[];
    selectedCount: number;
    onConfirm: (profileName: string) => Promise<void>;
    onClose: () => void;
}) {
    const [chosenProfile, setChosenProfile] = useState('all');
    const [submitting, setSubmitting] = useState(false);

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white dark:bg-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-700 space-y-4">
                <div className="flex items-center gap-3 text-indigo-600 dark:text-indigo-400">
                    <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center">
                        <CheckCircle2 size={22} />
                    </div>
                    <div>
                        <h3 className="text-base font-bold text-slate-800 dark:text-slate-100">
                            Marketplace Add
                        </h3>
                        <p className="text-xs text-slate-400">
                            Mark {selectedCount} selected product(s) as Complete
                        </p>
                    </div>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Choose which Marketplace Profile should be marked as <strong>Complete (green tick)</strong> for the selected products:
                </p>

                <div className="space-y-2">
                    <label
                        onClick={() => setChosenProfile('all')}
                        className={`flex items-center justify-between p-3 rounded-xl border text-xs font-bold cursor-pointer transition-all ${
                            chosenProfile === 'all'
                                ? 'bg-indigo-50/70 border-indigo-500 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
                                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                    >
                        <span>All Profiles (Mark complete across all profiles)</span>
                        <input type="radio" checked={chosenProfile === 'all'} onChange={() => setChosenProfile('all')} />
                    </label>

                    {profiles.map(p => (
                        <label
                            key={p.id}
                            onClick={() => setChosenProfile(p.name)}
                            className={`flex items-center justify-between p-3 rounded-xl border text-xs font-bold cursor-pointer transition-all ${
                                chosenProfile === p.name
                                    ? 'bg-indigo-50/70 border-indigo-500 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
                                    : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                            }`}
                        >
                            <span>Only {p.name} Profile</span>
                            <input type="radio" checked={chosenProfile === p.name} onChange={() => setChosenProfile(p.name)} />
                        </label>
                    ))}
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                    <button onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 transition-all border-none bg-transparent cursor-pointer">
                        Cancel
                    </button>
                    <button
                        disabled={submitting}
                        onClick={async () => {
                            setSubmitting(true);
                            await onConfirm(chosenProfile);
                            setSubmitting(false);
                        }}
                        className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 shadow-md shadow-indigo-500/20 active:scale-95 transition-all border-none cursor-pointer disabled:opacity-50"
                    >
                        {submitting ? 'Updating...' : 'Confirm Status Update'}
                    </button>
                </div>
            </div>
        </div>
    );
}

/* ─────────────────────────────────────────────────────────────────────────────
   EXPORT MODAL (Client-side fast Excel generation using xlsx)
   ───────────────────────────────────────────────────────────────────────────── */
function ExportModal({
    profiles,
    products,
    onClose
}: {
    profiles: MarketplaceProfile[];
    products: ProductItem[];
    onClose: () => void;
}) {
    const [profile, setProfile] = useState('all');
    const [status, setStatus] = useState<'all' | 'completed' | 'pending'>('all');
    const [exporting, setExporting] = useState(false);

    const handleExport = () => {
        setExporting(true);
        try {
            const exportRows: Record<string, any>[] = [];

            for (const p of products) {
                const profilesToProcess = profile === 'all'
                    ? profiles
                    : profiles.filter(prof => prof.name === profile || prof.id === profile);

                for (const prof of profilesToProcess) {
                    const currentStatus = p.status_map?.[prof.name] || 'pending';
                    if (status !== 'all' && currentStatus !== status) {
                        continue;
                    }

                    const pData = p.profile_data?.[prof.name] || {};
                    const title = pData.title || p.description?.slice(0, 30) || 'Untitled Item';
                    const price = pData.price || 0;
                    const desc = pData.final_description || p.description || '';

                    exportRows.push({
                        'Marketplace Profile': prof.name,
                        'Title': title,
                        'Price': price,
                        'Category': p.category,
                        'Condition': p.condition || 'New',
                        'Location': p.location || 'Kathmandu',
                        'Description': desc,
                        'Status': currentStatus === 'completed' ? 'Completed' : 'Pending',
                        'Image 1': p.images?.[0] || '',
                        'Image 2': p.images?.[1] || '',
                        'Image 3': p.images?.[2] || '',
                        'Image 4': p.images?.[3] || '',
                    });
                }
            }

            const wb = xlsx.utils.book_new();
            const ws = xlsx.utils.json_to_sheet(exportRows);
            xlsx.utils.book_append_sheet(wb, ws, 'Marketplace Export');

            xlsx.writeFile(wb, `Marketplace_Export_${profile}_${status}_${Date.now()}.xlsx`);
            onClose();
        } catch (e) {
            console.error('Export error:', e);
            alert('Failed to export. Please try again.');
        } finally {
            setExporting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white dark:bg-slate-800 rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-700 space-y-4">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                        <Download size={20} />
                    </div>
                    <div>
                        <h3 className="text-base font-bold text-slate-800 dark:text-slate-100">
                            Export Marketplace Listings
                        </h3>
                        <p className="text-xs text-slate-400">
                            Download Excel spreadsheet ready for Marketplace Automation
                        </p>
                    </div>
                </div>

                <div className="space-y-3.5 pt-2">
                    <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                            Choose Marketplace Profile
                        </label>
                        <select
                            value={profile}
                            onChange={(e) => setProfile(e.target.value)}
                            className="w-full p-2.5 rounded-xl text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold focus:outline-hidden"
                        >
                            <option value="all">All Profiles</option>
                            {profiles.map(p => (
                                <option key={p.id} value={p.name}>{p.name}</option>
                            ))}
                        </select>
                    </div>

                    <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                            Choose Status
                        </label>
                        <select
                            value={status}
                            onChange={(e) => setStatus(e.target.value as any)}
                            className="w-full p-2.5 rounded-xl text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold focus:outline-hidden"
                        >
                            <option value="all">All Status</option>
                            <option value="pending">Pending Only (Red Dot)</option>
                            <option value="completed">Complete Only (Green Tick)</option>
                        </select>
                    </div>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-4">
                    <button onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 border-none bg-transparent cursor-pointer">
                        Cancel
                    </button>
                    <button
                        disabled={exporting}
                        onClick={handleExport}
                        className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 shadow-md shadow-indigo-500/20 active:scale-95 transition-all border-none cursor-pointer disabled:opacity-50"
                    >
                        {exporting ? 'Generating Excel...' : 'Export Excel'}
                    </button>
                </div>
            </div>
        </div>
    );
}

/* ─────────────────────────────────────────────────────────────────────────────
   IMPORT MODAL (Template download + Client-side Excel parser directly saving to Supabase)
   ───────────────────────────────────────────────────────────────────────────── */
function ImportModal({
    profiles,
    categories,
    locations,
    onSuccess,
    onClose
}: {
    profiles: MarketplaceProfile[];
    categories: MarketplaceCategory[];
    locations: MarketplaceLocation[];
    onSuccess: () => void;
    onClose: () => void;
}) {
    const [file, setFile] = useState<File | null>(null);
    const [uploading, setUploading] = useState(false);
    const [downloadingTemplate, setDownloadingTemplate] = useState(false);
    const [result, setResult] = useState<{ importedCount: number; errors: string[] } | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    // Dynamic 3-Sheet Template Generator (Pre-populated with pending inventory products)
    const handleDownloadTemplate = async () => {
        setDownloadingTemplate(true);
        try {
            const wb = xlsx.utils.book_new();

            // 1. Sheet 1: Listings Template
            const headers: string[] = ['Inventory ID', 'Product Name'];
            for (const prof of profiles) {
                headers.push(`Product Name (${prof.name})`);
                headers.push(`Price (${prof.name})`);
            }
            headers.push('Category', 'Condition', 'Location', 'Description', 'Image 1', 'Image 2', 'Image 3', 'Image 4');

            // Fetch pending inventory items from the inventory database!
            let dataRows: Record<string, any>[] = [];
            try {
                const pendingItems = await fetchPendingInventoryProducts();
                if (pendingItems && pendingItems.length > 0) {
                    dataRows = pendingItems.map(item => {
                        const row: Record<string, any> = {
                            'Inventory ID': item.product_id || item.id,
                            'Product Name': item.product_name,
                        };
                        for (const prof of profiles) {
                            row[`Product Name (${prof.name})`] = item.product_name;
                            row[`Price (${prof.name})`] = item.special_price || item.regular_price || 0;
                        }
                        row['Category'] = item.marketplace_category || item.category_name || categories[0]?.name || 'Electronics';
                        row['Condition'] = 'New';
                        row['Location'] = locations[0]?.name || 'Kathmandu';
                        row['Description'] = (item.description || '').replace(/<[^>]*>?/gm, '').trim();
                        row['Image 1'] = item.image_url || '';
                        row['Image 2'] = item.other_images?.[0] || '';
                        row['Image 3'] = item.other_images?.[1] || '';
                        row['Image 4'] = item.other_images?.[2] || '';
                        return row;
                    });
                }
            } catch (err) {
                console.warn('Could not fetch pending inventory products for template:', err);
            }

            if (dataRows.length === 0) {
                // Fallback sample row
                const sampleRow: Record<string, any> = {
                    'Inventory ID': 1001,
                    'Product Name': 'Sample Product Title',
                };
                for (const prof of profiles) {
                    sampleRow[`Product Name (${prof.name})`] = `Sample Item - ${prof.name}`;
                    sampleRow[`Price (${prof.name})`] = 1200;
                }
                sampleRow['Category'] = categories[0]?.name || 'Electronics';
                sampleRow['Condition'] = 'New';
                sampleRow['Location'] = locations[0]?.name || 'Kathmandu';
                sampleRow['Description'] = 'High quality brand new product with warranty.';
                sampleRow['Image 1'] = 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e';
                sampleRow['Image 2'] = 'https://images.unsplash.com/photo-1523275335684-37898b6baf30';
                sampleRow['Image 3'] = '';
                sampleRow['Image 4'] = '';
                dataRows = [sampleRow];
            }

            const wsListings = xlsx.utils.json_to_sheet(dataRows, { header: headers });
            xlsx.utils.book_append_sheet(wb, wsListings, 'Listings');

            // 2. Sheet 2: Categories
            const catRows = categories.map(c => ({ 'Category Name': c.name }));
            const wsCats = xlsx.utils.json_to_sheet(catRows);
            xlsx.utils.book_append_sheet(wb, wsCats, 'Categories');

            // 3. Sheet 3: Locations
            const locRows = locations.map(l => ({ 'Location Name': l.name }));
            const wsLocs = xlsx.utils.json_to_sheet(locRows);
            xlsx.utils.book_append_sheet(wb, wsLocs, 'Locations');

            xlsx.writeFile(wb, 'Marketplace_Listing_Template.xlsx');
        } catch (e) {
            console.error('Error generating template:', e);
        } finally {
            setDownloadingTemplate(false);
        }
    };

    const handleUpload = async () => {
        if (!file) return;
        setUploading(true);
        setResult(null);

        try {
            const dataBuffer = await file.arrayBuffer();
            const wb = xlsx.read(dataBuffer, { type: 'array' });
            const sheetName = wb.SheetNames[0]; // Read Sheet 1 (Listings)
            if (!sheetName) throw new Error('Empty Excel workbook');

            const sheet = wb.Sheets[sheetName];
            const rawRows = xlsx.utils.sheet_to_json<Record<string, any>>(sheet);

            if (!rawRows || rawRows.length === 0) {
                throw new Error('No product rows found in Sheet 1');
            }

            const findCol = (row: Record<string, any>, candidateKeys: string[]) => {
                for (const key of Object.keys(row)) {
                    const normKey = key.toLowerCase().trim();
                    for (const cand of candidateKeys) {
                        if (normKey === cand.toLowerCase().trim()) return row[key];
                    }
                }
                return '';
            };

            const errors: string[] = [];
            let importedCount = 0;
            const existingInvIds = await fetchListedInventoryIds();
            const currentSheetSeenIds = new Set<string>();

            for (let i = 0; i < rawRows.length; i++) {
                const row = rawRows[i];
                const rowNum = i + 2;

                const rawInvId = findCol(row, ['inventory id', 'inventory_id', 'inv id', 'product id', 'product_id', 'id']);
                const cleanInvId = rawInvId ? String(rawInvId).trim() : null;

                // Check duplicate inventory ID
                if (cleanInvId) {
                    if (existingInvIds.has(cleanInvId)) {
                        errors.push(`Row ${rowNum}: Product #${cleanInvId} is already in Marketplace Listing. Skipped duplicate.`);
                        continue;
                    }
                    if (currentSheetSeenIds.has(cleanInvId)) {
                        errors.push(`Row ${rowNum}: Product #${cleanInvId} is repeated in this spreadsheet. Skipped duplicate.`);
                        continue;
                    }
                    currentSheetSeenIds.add(cleanInvId);
                    existingInvIds.add(cleanInvId);
                }

                const category = findCol(row, ['category', 'category name', 'cat']) || categories[0]?.name || 'General';
                const condition = findCol(row, ['condition', 'item condition']) || 'New';
                const location = findCol(row, ['location', 'city', 'area']) || 'Kathmandu';
                const baseDescription = findCol(row, ['description', 'desc', 'details']) || '';

                // Extract Images (minimum 2)
                const images: string[] = [];
                for (let imgIdx = 1; imgIdx <= 10; imgIdx++) {
                    const val = findCol(row, [`image ${imgIdx}`, `image${imgIdx}`, `img ${imgIdx}`, `img${imgIdx}`, `photo ${imgIdx}`, `photo${imgIdx}`]);
                    if (val && typeof val === 'string' && val.trim() !== '') {
                        images.push(val.trim());
                    }
                }

                if (images.length < 2) {
                    errors.push(`Row ${rowNum}: At least 2 image URLs are required (Image 1 and Image 2).`);
                    continue;
                }

                // Extract Profile Titles & Prices
                const profileData: Record<string, any> = {};
                const statusMap: Record<string, 'pending' | 'completed'> = {};
                let hasValidTitle = false;

                for (const prof of profiles) {
                    const pTitle = findCol(row, [
                        `product name (${prof.name})`,
                        `product name ${prof.name}`,
                        `title (${prof.name})`,
                        `title ${prof.name}`,
                        'title',
                        'product name',
                        'name'
                    ]);

                    const pPrice = findCol(row, [
                        `price (${prof.name})`,
                        `price ${prof.name}`,
                        `rate (${prof.name})`,
                        `rate ${prof.name}`,
                        'price',
                        'rate'
                    ]);

                    if (pTitle && String(pTitle).trim() !== '') {
                        hasValidTitle = true;
                    }

                    const lastDesc = (prof.last_description || '').trim();
                    const finalDesc = [baseDescription, lastDesc].filter(Boolean).join('\n\n');

                    profileData[prof.name] = {
                        title: String(pTitle || '').trim(),
                        price: Number(pPrice) || 0,
                        final_description: finalDesc,
                    };
                    statusMap[prof.name] = 'pending';
                }

                if (!hasValidTitle) {
                    errors.push(`Row ${rowNum}: Product Name is missing.`);
                    continue;
                }

                try {
                    await saveMarketplaceProduct({
                        inventory_id: cleanInvId,
                        description: baseDescription,
                        category: String(category).trim(),
                        condition: String(condition).trim() || 'New',
                        location: String(location).trim() || 'Kathmandu',
                        images,
                        profile_data: profileData,
                        status_map: statusMap,
                    });
                    importedCount++;
                } catch (saveErr: any) {
                    errors.push(`Row ${rowNum}: ${saveErr.message || 'Failed to save row'}`);
                }
            }

            setResult({ importedCount, errors });
            if (importedCount > 0) {
                setTimeout(() => {
                    onSuccess();
                }, 1800);
            }
        } catch (e: any) {
            setResult({
                importedCount: 0,
                errors: [e.message || 'Failed to process Excel spreadsheet']
            });
        } finally {
            setUploading(false);
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white dark:bg-slate-800 rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-700 space-y-5">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                            <Upload size={20} />
                        </div>
                        <div>
                            <h3 className="text-base font-bold text-slate-800 dark:text-slate-100">
                                Import Marketplace Listings
                            </h3>
                            <p className="text-xs text-slate-400">
                                Upload Excel spreadsheet catalog into your listing database
                            </p>
                        </div>
                    </div>

                    <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-600 rounded-xl transition-all border-none bg-transparent cursor-pointer">
                        <X size={18} />
                    </button>
                </div>

                {/* Step 1: Download Template */}
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 flex items-center justify-between gap-3">
                    <div>
                        <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100">
                            Download Excel Sample Template
                        </h4>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                            Pre-populated with pending items from your Inventory (ID, Name, Price, Images)
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={handleDownloadTemplate}
                        disabled={downloadingTemplate}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-750 text-indigo-600 dark:text-indigo-400 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer shadow-2xs disabled:opacity-50"
                    >
                        {downloadingTemplate ? (
                            <RefreshCw size={13} className="animate-spin" />
                        ) : (
                            <Download size={13} />
                        )}
                        {downloadingTemplate ? 'Preparing...' : 'Template (.xlsx)'}
                    </button>
                </div>

                {/* Step 2: Upload Dropzone */}
                <div className="space-y-2">
                    <label className="text-xs font-bold uppercase text-slate-400">Upload Spreadsheet</label>
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept=".xlsx,.xls"
                        onChange={(e) => setFile(e.target.files?.[0] || null)}
                        className="hidden"
                    />
                    <div
                        onClick={() => fileInputRef.current?.click()}
                        className="border-2 border-dashed border-slate-200 dark:border-slate-700 hover:border-indigo-500 rounded-2xl p-6 text-center cursor-pointer transition-colors bg-slate-50/50 dark:bg-slate-900/20"
                    >
                        <FileSpreadsheet size={32} className="mx-auto text-indigo-500 mb-2" />
                        <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                            {file ? file.name : 'Click to browse or drop .xlsx file'}
                        </p>
                        <p className="text-[10px] text-slate-400 mt-1">
                            Only Sheet 1 will be imported with validation
                        </p>
                    </div>
                </div>

                {/* Import Results & Errors Feedback */}
                {result && (
                    <div className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                        result.importedCount > 0 ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-red-50 text-red-800 border-red-200'
                    }`}>
                        <div className="font-bold">
                            {result.importedCount > 0 ? `Successfully imported ${result.importedCount} product(s)!` : 'Import could not complete:'}
                        </div>
                        {result.errors && result.errors.length > 0 && (
                            <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                                {result.errors.map((err, i) => (
                                    <li key={i}>{err}</li>
                                ))}
                            </ul>
                        )}
                    </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-2">
                    <button onClick={onClose} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 border-none bg-transparent cursor-pointer">
                        Close
                    </button>
                    <button
                        disabled={!file || uploading}
                        onClick={handleUpload}
                        className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 shadow-md shadow-indigo-500/20 active:scale-95 transition-all border-none cursor-pointer disabled:opacity-50"
                    >
                        {uploading ? 'Processing File...' : 'Upload & Import'}
                    </button>
                </div>
            </div>
        </div>
    );
}
