"use client";

import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '@/context/AuthContext';
import {
    Warehouse, Store, Package, History, Plus, Search, RefreshCw,
    AlertTriangle, Edit2, Trash2, ArrowUpDown, Barcode, X, Loader2,
    CheckCircle2, SlidersHorizontal, ShieldAlert, ArrowRightLeft, PackagePlus,
    BarChart3, Users, Calculator, Sparkles, Camera, Printer, Upload, UserCheck
} from 'lucide-react';
import ShopPurchasesView from './ShopPurchasesView';
import ShopTransfersView from './ShopTransfersView';
import ShopDashboardView from './ShopDashboardView';
import ShopKhataExpensesView from './ShopKhataExpensesView';
import ShopShiftsView from './ShopShiftsView';
import ShopAiAssistantView from './ShopAiAssistantView';
import ShopStoreManagementView from './ShopStoreManagementView';
import PrintBarcodeModal from './PrintBarcodeModal';
import BulkAiSnapModal from './BulkAiSnapModal';
import { compressImageToBase64 } from './shopImageAndBarcode';

interface ShopLocation {
    id: string;
    name: string;
    type: 'warehouse' | 'branch';
    address?: string;
    phone?: string;
    is_default: boolean;
    is_active: boolean;
    total_units: number;
    total_skus: number;
    stock_value_retail: number;
    stock_value_cost?: number;
}

interface StockBreakdown {
    location_id: string;
    location_name: string;
    location_type: string;
    quantity: number;
}

interface ShopProduct {
    id: string;
    product_code?: string;
    name: string;
    sku: string;
    barcode: string;
    category: string;
    brand: string;
    unit: string;
    cost_price?: number;
    selling_price: number;
    wholesale_price?: number;
    tax_rate: number;
    min_stock_alert: number;
    expiry_date?: string | null;
    image_url?: string;
    total_stock: number;
    location_stock: number;
    is_low_stock: boolean;
    stock_by_location: StockBreakdown[];
}

interface LedgerEntry {
    id: string;
    movement_type: string;
    quantity_change: number;
    qty_before: number;
    qty_after: number;
    reference_code?: string;
    notes?: string;
    created_by_name?: string;
    created_at: string;
    product?: { id: string; name: string; sku: string; unit: string };
    location?: { id: string; name: string; type: string };
}

export default function ShopInventoryView() {
    const { user } = useAuth();
    const isAdminOrEditor = user?.role === 'admin' || user?.role === 'editor';
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002';

    const [activeTab, setActiveTab] = useState<'dashboard' | 'products' | 'transfers' | 'purchases' | 'khata' | 'shifts' | 'locations' | 'store-mgmt' | 'ledger' | 'ai'>('products');
    const [refreshKey, setRefreshKey] = useState(0);
    const [showBulkAiModal, setShowBulkAiModal] = useState(false);
    const [printProduct, setPrintProduct] = useState<ShopProduct | null>(null);
    const [uploadingPhoto, setUploadingPhoto] = useState(false);
    const [scanNote, setScanNote] = useState('');
    const photoUploadRef = useRef<HTMLInputElement>(null);
    const [locations, setLocations] = useState<ShopLocation[]>([]);
    const [products, setProducts] = useState<ShopProduct[]>([]);
    const [ledger, setLedger] = useState<LedgerEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    // Filters
    const [search, setSearch] = useState('');
    const [selectedLocationId, setSelectedLocationId] = useState<string>('');
    const [lowStockOnly, setLowStockOnly] = useState(false);
    const [ledgerTypeFilter, setLedgerTypeFilter] = useState('');

    // Add/Edit Product Modal
    const [showProductModal, setShowProductModal] = useState(false);
    const [editingProduct, setEditingProduct] = useState<ShopProduct | null>(null);
    const [productForm, setProductForm] = useState({
        product_code: '',
        name: '',
        barcode: '',
        sku: '',
        category: 'General',
        brand: '',
        unit: 'pcs',
        cost_price: '',
        selling_price: '',
        min_stock_alert: '5',
        expiry_date: '',
        opening_stock: '',
        location_id: '',
        image_url: '',
    });
    const [savingProduct, setSavingProduct] = useState(false);

    // Adjust Stock Modal
    const [adjustProduct, setAdjustProduct] = useState<ShopProduct | null>(null);
    const [adjustForm, setAdjustForm] = useState({
        locationId: '',
        direction: 'add' as 'add' | 'subtract' | 'damage',
        quantity: '',
        notes: '',
    });
    const [savingAdjust, setSavingAdjust] = useState(false);

    // Add/Edit Location Modal
    const [showLocationModal, setShowLocationModal] = useState(false);
    const [editingLocation, setEditingLocation] = useState<ShopLocation | null>(null);
    const [locationForm, setLocationForm] = useState({
        name: '',
        type: 'branch' as 'warehouse' | 'branch',
        address: '',
        phone: '',
    });
    const [savingLocation, setSavingLocation] = useState(false);

    const authHeaders = () => ({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${localStorage.getItem('token')}`,
    });

    const fetchLocations = useCallback(async () => {
        const res = await fetch(`${apiUrl}/api/shop/locations`, { headers: authHeaders() });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Failed to load locations');
        setLocations(Array.isArray(data) ? data : []);
        return Array.isArray(data) ? data : [];
    }, [apiUrl]);

    const fetchProducts = useCallback(async () => {
        const params = new URLSearchParams();
        if (search.trim()) params.set('search', search.trim());
        if (selectedLocationId) params.set('locationId', selectedLocationId);
        if (lowStockOnly) params.set('lowStockOnly', 'true');
        const res = await fetch(`${apiUrl}/api/shop/products?${params.toString()}`, { headers: authHeaders() });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Failed to load products');
        setProducts(Array.isArray(data) ? data : []);
    }, [apiUrl, search, selectedLocationId, lowStockOnly]);

    const fetchLedger = useCallback(async () => {
        const params = new URLSearchParams();
        if (selectedLocationId) params.set('locationId', selectedLocationId);
        if (ledgerTypeFilter) params.set('movementType', ledgerTypeFilter);
        const res = await fetch(`${apiUrl}/api/shop/ledger?${params.toString()}`, { headers: authHeaders() });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Failed to load stock history');
        setLedger(Array.isArray(data) ? data : []);
    }, [apiUrl, selectedLocationId, ledgerTypeFilter]);

    const loadAll = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            await Promise.all([fetchLocations(), fetchProducts(), fetchLedger()]);
        } catch (err: any) {
            setError(err.message || 'Failed to load shop inventory');
        } finally {
            setLoading(false);
        }
    }, [fetchLocations, fetchProducts, fetchLedger]);

    useEffect(() => {
        loadAll();
    }, [loadAll]);

    const openAddProduct = async () => {
        setEditingProduct(null);
        setScanNote('');
        let nextCode = '';
        try {
            const res = await fetch(`${apiUrl}/api/shop/products/next-code`, { headers: authHeaders() });
            if (res.ok) {
                const d = await res.json();
                nextCode = d.product_code || '';
            }
        } catch { }
        setProductForm({
            product_code: nextCode,
            name: '',
            barcode: '',
            sku: '',
            category: 'General',
            brand: '',
            unit: 'pcs',
            cost_price: '',
            selling_price: '',
            min_stock_alert: '5',
            expiry_date: '',
            opening_stock: '',
            location_id: locations[0]?.id || '',
            image_url: '',
        });
        setShowProductModal(true);
    };

    const handleProductPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        e.target.value = '';
        setUploadingPhoto(true);
        setError('');
        try {
            const { dataUrl, mimeType } = await compressImageToBase64(file, 600, 0.72);
            const res = await fetch(`${apiUrl}/api/shop/products/upload-image`, {
                method: 'POST',
                headers: authHeaders(),
                body: JSON.stringify({ imageBase64: dataUrl, mimeType }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Image upload failed');
            setProductForm(prev => ({ ...prev, image_url: data.image_url || '' }));
        } catch (err: any) {
            setError(err.message || 'Failed to upload product photo');
        } finally {
            setUploadingPhoto(false);
        }
    };

    const openEditProduct = (p: ShopProduct) => {
        setEditingProduct(p);
        setScanNote('');
        setProductForm({
            product_code: p.product_code || '',
            name: p.name,
            barcode: p.barcode || '',
            sku: p.sku || '',
            category: p.category || 'General',
            brand: p.brand || '',
            unit: p.unit || 'pcs',
            cost_price: p.cost_price !== undefined ? String(p.cost_price) : '',
            selling_price: String(p.selling_price || 0),
            min_stock_alert: String(p.min_stock_alert ?? 5),
            expiry_date: p.expiry_date || '',
            opening_stock: '',
            location_id: locations[0]?.id || '',
            image_url: p.image_url || '',
        });
        setShowProductModal(true);
    };

    const handleSaveProduct = async (e: React.FormEvent) => {
        e.preventDefault();
        setSavingProduct(true);
        setError('');
        try {
            const url = editingProduct
                ? `${apiUrl}/api/shop/products/${editingProduct.id}`
                : `${apiUrl}/api/shop/products`;
            const method = editingProduct ? 'PATCH' : 'POST';
            const res = await fetch(url, {
                method,
                headers: authHeaders(),
                body: JSON.stringify(productForm),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to save product');
            setShowProductModal(false);
            await loadAll();
        } catch (err: any) {
            setError(err.message);
        } finally {
            setSavingProduct(false);
        }
    };

    const handleDeleteProduct = async (id: string) => {
        if (!confirm('Remove this product from active catalog? Past history will stay preserved.')) return;
        try {
            const res = await fetch(`${apiUrl}/api/shop/products/${id}`, {
                method: 'DELETE',
                headers: authHeaders(),
            });
            if (!res.ok) throw new Error('Failed to delete product');
            await loadAll();
        } catch (err: any) {
            setError(err.message);
        }
    };

    const openAdjustStock = (p: ShopProduct) => {
        setAdjustProduct(p);
        setAdjustForm({
            locationId: selectedLocationId || locations[0]?.id || '',
            direction: 'add',
            quantity: '',
            notes: '',
        });
    };

    const handleAdjustStock = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!adjustProduct) return;
        const qty = Math.abs(Number(adjustForm.quantity || 0));
        if (!qty || !adjustForm.locationId) return;

        setSavingAdjust(true);
        setError('');
        try {
            const movementType = adjustForm.direction === 'damage' ? 'DAMAGE' : 'ADJUSTMENT';
            const quantityChange = adjustForm.direction === 'add' ? qty : -qty;

            const res = await fetch(`${apiUrl}/api/shop/stock/adjust`, {
                method: 'POST',
                headers: authHeaders(),
                body: JSON.stringify({
                    productId: adjustProduct.id,
                    locationId: adjustForm.locationId,
                    movementType,
                    quantityChange,
                    notes: adjustForm.notes,
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to adjust stock');
            setAdjustProduct(null);
            await loadAll();
        } catch (err: any) {
            setError(err.message);
        } finally {
            setSavingAdjust(false);
        }
    };

    const handleSaveLocation = async (e: React.FormEvent) => {
        e.preventDefault();
        setSavingLocation(true);
        setError('');
        try {
            const url = editingLocation
                ? `${apiUrl}/api/shop/locations/${editingLocation.id}`
                : `${apiUrl}/api/shop/locations`;
            const method = editingLocation ? 'PATCH' : 'POST';
            const res = await fetch(url, {
                method,
                headers: authHeaders(),
                body: JSON.stringify(locationForm),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to save location');
            setShowLocationModal(false);
            await loadAll();
        } catch (err: any) {
            setError(err.message);
        } finally {
            setSavingLocation(false);
        }
    };

    const handleDeleteLocation = async (loc: ShopLocation) => {
        if (loc.is_default) return;
        if (!confirm(`Delete branch "${loc.name}"?`)) return;
        try {
            const res = await fetch(`${apiUrl}/api/shop/locations/${loc.id}`, {
                method: 'DELETE',
                headers: authHeaders(),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to delete location');
            await loadAll();
        } catch (err: any) {
            setError(err.message);
        }
    };

    const totalUnits = locations.reduce((sum, l) => sum + Number(l.total_units || 0), 0);
    const totalStockValue = locations.reduce((sum, l) => sum + Number(l.stock_value_cost ?? l.stock_value_retail ?? 0), 0);
    const lowStockCount = products.filter(p => p.is_low_stock).length;

    const movementBadge = (type: string) => {
        switch (type) {
            case 'PURCHASE':
            case 'OPENING_STOCK':
            case 'TRANSFER_IN':
            case 'SALE_RETURN':
                return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
            case 'POS_SALE':
            case 'ONLINE_ORDER':
            case 'TRANSFER_OUT':
                return 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30';
            case 'DAMAGE':
                return 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30';
            default:
                return 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30';
        }
    };

    const handleRefreshAll = async () => {
        setRefreshKey(k => k + 1);
        await loadAll();
    };

    return (
        <div className="flex-1 h-full overflow-y-auto bg-gray-50 dark:bg-slate-950 p-4">
            <div className="w-full space-y-3">
                {/* Compact Header (Narrow gap, Refresh reloads ALL subpages) */}
                <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-2.5 flex-wrap">
                        <h1 className="text-xl font-bold text-slate-900 dark:text-white leading-tight">
                            Shop Inventory
                        </h1>
                        {user?.store_name && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 text-indigo-700 dark:text-indigo-300 text-xs font-semibold">
                                <Store size={12} />
                                {user.store_name} {user.store_code ? `• ${user.store_code}` : ''}
                            </span>
                        )}
                    </div>

                    <button
                        onClick={handleRefreshAll}
                        disabled={loading}
                        className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 transition"
                    >
                        <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                        Refresh
                    </button>
                </div>

                {/* Error Banner */}
                {error && (
                    <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 px-4 py-2.5 rounded-xl text-xs flex items-center gap-2">
                        <ShieldAlert size={15} className="shrink-0" />
                        <span>{error}</span>
                    </div>
                )}

                {/* Navigation Tabs (POS Billing removed from here — has its own full-screen Sidebar page) */}
                <div className="flex items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2 overflow-x-auto">
                    {isAdminOrEditor && (
                        <button
                            onClick={() => setActiveTab('dashboard')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                                activeTab === 'dashboard'
                                    ? 'bg-indigo-600 text-white shadow-sm'
                                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <BarChart3 size={14} />
                            Dashboard
                        </button>
                    )}
                    <button
                        onClick={() => setActiveTab('products')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                            activeTab === 'products'
                                ? 'bg-indigo-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                    >
                        <Package size={14} />
                        Products ({products.length})
                    </button>
                    <button
                        onClick={() => setActiveTab('transfers')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                            activeTab === 'transfers'
                                ? 'bg-indigo-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                    >
                        <ArrowRightLeft size={14} />
                        Transfers
                    </button>
                    {isAdminOrEditor && (
                        <button
                            onClick={() => setActiveTab('purchases')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                                activeTab === 'purchases'
                                    ? 'bg-indigo-600 text-white shadow-sm'
                                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <PackagePlus size={14} />
                            Purchases
                        </button>
                    )}
                    <button
                        onClick={() => setActiveTab('khata')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                            activeTab === 'khata'
                                ? 'bg-indigo-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                    >
                        <Users size={14} />
                        Khata &amp; Expenses
                    </button>
                    <button
                        onClick={() => setActiveTab('shifts')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                            activeTab === 'shifts'
                                ? 'bg-indigo-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                    >
                        <Calculator size={14} />
                        Shift Closing
                    </button>
                    <button
                        onClick={() => setActiveTab('locations')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                            activeTab === 'locations'
                                ? 'bg-indigo-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                    >
                        <Warehouse size={14} />
                        Branches ({locations.length})
                    </button>
                    <button
                        onClick={() => setActiveTab('store-mgmt')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                            activeTab === 'store-mgmt'
                                ? 'bg-indigo-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                    >
                        <UserCheck size={14} />
                        Store Management
                    </button>
                    <button
                        onClick={() => setActiveTab('ledger')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                            activeTab === 'ledger'
                                ? 'bg-indigo-600 text-white shadow-sm'
                                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                    >
                        <History size={14} />
                        History
                    </button>
                    {isAdminOrEditor && (
                        <button
                            onClick={() => setActiveTab('ai')}
                            className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition whitespace-nowrap ${
                                activeTab === 'ai'
                                    ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-sm'
                                    : 'text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-500/15'
                            }`}
                        >
                            <Sparkles size={14} />
                            AI Assistant
                        </button>
                    )}
                </div>

                {/* TAB: AI ASSISTANT */}
                {activeTab === 'ai' && isAdminOrEditor && (
                    <ShopAiAssistantView key={`ai-${refreshKey}`} />
                )}

                {/* TAB: DASHBOARD */}
                {activeTab === 'dashboard' && isAdminOrEditor && (
                    <ShopDashboardView key={`dash-${refreshKey}`} locations={locations} />
                )}

                {/* TAB: KHATA & EXPENSES */}
                {activeTab === 'khata' && (
                    <ShopKhataExpensesView key={`khata-${refreshKey}`} locations={locations} isAdminOrEditor={isAdminOrEditor} />
                )}

                {/* TAB: SHIFTS */}
                {activeTab === 'shifts' && (
                    <ShopShiftsView key={`shifts-${refreshKey}`} locations={locations} />
                )}

                {/* TAB: STORE MANAGEMENT (Owners & Staff) */}
                {activeTab === 'store-mgmt' && (
                    <ShopStoreManagementView key={`staff-${refreshKey}`} locations={locations} isAdminOrEditor={isAdminOrEditor} />
                )}

                {/* TAB: TRANSFERS */}
                {activeTab === 'transfers' && (
                    <ShopTransfersView
                        key={`trf-${refreshKey}`}
                        locations={locations}
                        products={products}
                        onDataChanged={loadAll}
                        isAdminOrEditor={isAdminOrEditor}
                    />
                )}

                {/* TAB: PURCHASES */}
                {activeTab === 'purchases' && isAdminOrEditor && (
                    <ShopPurchasesView
                        key={`pur-${refreshKey}`}
                        locations={locations}
                        products={products}
                        onDataChanged={loadAll}
                    />
                )}

                {/* TAB 1: PRODUCTS & MULTI-LOCATION STOCK (Summary Cards + AI Snap + Add Product inside here!) */}
                {activeTab === 'products' && (
                    <div className="space-y-3">
                        {/* Product Summary Cards */}
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
                                <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                    <span>Total Products</span>
                                    <Package size={14} className="text-indigo-500" />
                                </div>
                                <div className="text-xl font-bold text-slate-900 dark:text-white mt-1">{products.length}</div>
                            </div>
                            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
                                <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                    <span>Total Stock Units</span>
                                    <Warehouse size={14} className="text-emerald-500" />
                                </div>
                                <div className="text-xl font-bold text-slate-900 dark:text-white mt-1">{totalUnits.toLocaleString()}</div>
                            </div>
                            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
                                <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                    <span>{isAdminOrEditor ? 'Stock Value (Cost)' : 'Stock Value (Retail)'}</span>
                                    <CheckCircle2 size={14} className="text-purple-500" />
                                </div>
                                <div className="text-xl font-bold text-slate-900 dark:text-white mt-1">
                                    Rs. {Math.round(totalStockValue).toLocaleString()}
                                </div>
                            </div>
                            <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-500/25 rounded-xl p-3">
                                <div className="flex items-center justify-between text-[11px] font-medium text-amber-600 dark:text-amber-400">
                                    <span>Low Stock Alerts</span>
                                    <AlertTriangle size={14} />
                                </div>
                                <div className="text-xl font-bold text-amber-600 dark:text-amber-400 mt-1">{lowStockCount}</div>
                            </div>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
                            <div className="relative flex-1 max-w-md">
                                <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input
                                    type="text"
                                    value={search}
                                    onChange={e => setSearch(e.target.value)}
                                    placeholder="Search by product name, Product ID, barcode, SKU..."
                                    className="w-full pl-9 pr-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-indigo-500"
                                />
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                                <select
                                    value={selectedLocationId}
                                    onChange={e => setSelectedLocationId(e.target.value)}
                                    className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
                                >
                                    <option value="">All Locations (Total)</option>
                                    {locations.map(loc => (
                                        <option key={loc.id} value={loc.id}>
                                            {loc.type === 'warehouse' ? '🏭 ' : '🏪 '}{loc.name}
                                        </option>
                                    ))}
                                </select>

                                <button
                                    onClick={() => setLowStockOnly(v => !v)}
                                    className={`px-3 py-2 rounded-xl text-xs font-medium border flex items-center gap-1.5 transition ${
                                        lowStockOnly
                                            ? 'bg-amber-500/15 border-amber-500/40 text-amber-600 dark:text-amber-400'
                                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                                    }`}
                                >
                                    <AlertTriangle size={14} />
                                    Low Stock
                                </button>

                                {isAdminOrEditor && (
                                    <>
                                        <button
                                            onClick={() => setShowBulkAiModal(true)}
                                            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white text-xs font-semibold shadow-sm flex items-center gap-1.5 transition"
                                        >
                                            <Camera size={14} />
                                            AI Snap Products
                                        </button>
                                        <button
                                            onClick={openAddProduct}
                                            className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm flex items-center gap-1.5 transition"
                                        >
                                            <Plus size={14} />
                                            Add Product
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>

                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-sm">
                                    <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500 dark:text-slate-400">
                                        <tr>
                                            <th className="px-4 py-3 font-semibold">Product</th>
                                            <th className="px-4 py-3 font-semibold">Barcode / SKU</th>
                                            {isAdminOrEditor && <th className="px-4 py-3 font-semibold">Cost</th>}
                                            <th className="px-4 py-3 font-semibold">Selling Price</th>
                                            <th className="px-4 py-3 font-semibold">Stock Breakdown (Warehouse & Branches)</th>
                                            <th className="px-4 py-3 font-semibold text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {loading ? (
                                            <tr>
                                                <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                                                    <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-500" />
                                                    Loading inventory...
                                                </td>
                                            </tr>
                                        ) : products.length === 0 ? (
                                            <tr>
                                                <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                                                    No products yet. Click <strong>Add Product</strong> to add your first item!
                                                </td>
                                            </tr>
                                        ) : (
                                            products.map(p => (
                                                <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                                                    <td className="px-4 py-3.5">
                                                        <div className="flex items-center gap-2.5">
                                                            {p.image_url ? (
                                                                <img
                                                                    src={p.image_url}
                                                                    alt={p.name}
                                                                    className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 bg-white shrink-0"
                                                                />
                                                            ) : (
                                                                <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                                                                    <Package size={16} />
                                                                </div>
                                                            )}
                                                            <div>
                                                                <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                                                                    <span>{p.name}</span>
                                                                    {p.is_low_stock && (
                                                                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 font-bold">
                                                                            LOW
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <div className="text-xs text-slate-400">
                                                                    {p.category}{p.brand ? ` • ${p.brand}` : ''} • Unit: {p.unit}
                                                                    {p.expiry_date ? ` • Exp: ${p.expiry_date}` : ''}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-3.5">
                                                        <div className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
                                                            {p.product_code || p.sku || '-'}
                                                        </div>
                                                        <div className="font-mono text-[11px] text-slate-400 flex items-center gap-1">
                                                            <Barcode size={12} />
                                                            {p.barcode || '-'}
                                                        </div>
                                                    </td>
                                                    {isAdminOrEditor && (
                                                        <td className="px-4 py-3.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                                                            Rs. {Number(p.cost_price || 0).toLocaleString()}
                                                        </td>
                                                    )}
                                                    <td className="px-4 py-3.5 font-semibold text-slate-900 dark:text-white text-xs">
                                                        Rs. {Number(p.selling_price || 0).toLocaleString()}
                                                    </td>
                                                    <td className="px-4 py-3.5">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30">
                                                                Total: {p.total_stock} {p.unit}
                                                            </span>
                                                            {p.stock_by_location.map(loc => (
                                                                <span
                                                                    key={loc.location_id}
                                                                    className="text-[11px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                                                                >
                                                                    {loc.location_name}: <strong>{loc.quantity}</strong>
                                                                </span>
                                                            ))}
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                                                        <div className="inline-flex items-center gap-1.5">
                                                            <button
                                                                onClick={() => setPrintProduct(p)}
                                                                className="px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-xs font-medium inline-flex items-center gap-1 transition"
                                                                title="Print Barcode Labels"
                                                            >
                                                                <Printer size={13} />
                                                                Print
                                                            </button>
                                                            {isAdminOrEditor && (
                                                                <>
                                                                    <button
                                                                        onClick={() => openAdjustStock(p)}
                                                                        className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs font-medium inline-flex items-center gap-1 transition"
                                                                        title="Adjust Stock"
                                                                    >
                                                                        <ArrowUpDown size={13} />
                                                                        Stock
                                                                    </button>
                                                                    <button
                                                                        onClick={() => openEditProduct(p)}
                                                                        className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 transition"
                                                                        title="Edit"
                                                                    >
                                                                        <Edit2 size={14} />
                                                                    </button>
                                                                    <button
                                                                        onClick={() => handleDeleteProduct(p.id)}
                                                                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition"
                                                                        title="Delete"
                                                                    >
                                                                        <Trash2 size={14} />
                                                                    </button>
                                                                </>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                )}

                {/* TAB 2: WAREHOUSE & BRANCHES (with Add Branch button inside!) */}
                {activeTab === 'locations' && (
                    <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                            <div>
                                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Main Warehouse &amp; Shop Branches</h2>
                                <p className="text-xs text-slate-400">Manage all physical locations under your store</p>
                            </div>
                            {isAdminOrEditor && (
                                <button
                                    onClick={() => {
                                        setEditingLocation(null);
                                        setLocationForm({ name: '', type: 'branch', address: '', phone: '' });
                                        setShowLocationModal(true);
                                    }}
                                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 transition"
                                >
                                    <Plus size={14} />
                                    Add Branch
                                </button>
                            )}
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {locations.map(loc => (
                            <div
                                key={loc.id}
                                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-xs"
                            >
                                <div>
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="flex items-center gap-2.5">
                                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                                                loc.type === 'warehouse'
                                                    ? 'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400'
                                                    : 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                            }`}>
                                                {loc.type === 'warehouse' ? <Warehouse size={20} /> : <Store size={20} />}
                                            </div>
                                            <div>
                                                <h3 className="font-bold text-slate-900 dark:text-white text-sm flex items-center gap-1.5">
                                                    {loc.name}
                                                    {loc.is_default && (
                                                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-semibold">
                                                            MAIN
                                                        </span>
                                                    )}
                                                </h3>
                                                <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                                                    {loc.type === 'warehouse' ? 'Main Warehouse' : 'Shop Branch'}
                                                </span>
                                            </div>
                                        </div>

                                        {isAdminOrEditor && (
                                            <div className="flex items-center gap-1">
                                                <button
                                                    onClick={() => {
                                                        setEditingLocation(loc);
                                                        setLocationForm({
                                                            name: loc.name,
                                                            type: loc.type,
                                                            address: loc.address || '',
                                                            phone: loc.phone || '',
                                                        });
                                                        setShowLocationModal(true);
                                                    }}
                                                    className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                                                >
                                                    <Edit2 size={14} />
                                                </button>
                                                {!loc.is_default && (
                                                    <button
                                                        onClick={() => handleDeleteLocation(loc)}
                                                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                                                    >
                                                        <Trash2 size={14} />
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>

                                    {(loc.address || loc.phone) && (
                                        <div className="mt-3 text-xs text-slate-500 dark:text-slate-400 space-y-0.5">
                                            {loc.address && <div>{loc.address}</div>}
                                            {loc.phone && <div>{loc.phone}</div>}
                                        </div>
                                    )}
                                </div>

                                <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 dark:border-slate-800 text-center">
                                    <div className="bg-slate-50 dark:bg-slate-950/60 rounded-xl p-2">
                                        <div className="text-[10px] text-slate-400 uppercase">Items</div>
                                        <div className="text-sm font-bold text-slate-900 dark:text-white">{loc.total_skus}</div>
                                    </div>
                                    <div className="bg-slate-50 dark:bg-slate-950/60 rounded-xl p-2">
                                        <div className="text-[10px] text-slate-400 uppercase">Units</div>
                                        <div className="text-sm font-bold text-slate-900 dark:text-white">{loc.total_units}</div>
                                    </div>
                                    <div className="bg-slate-50 dark:bg-slate-950/60 rounded-xl p-2">
                                        <div className="text-[10px] text-slate-400 uppercase">Value</div>
                                        <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                                            Rs.{Math.round(loc.stock_value_cost ?? loc.stock_value_retail ?? 0).toLocaleString()}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ))}
                        </div>
                    </div>
                )}

                {/* TAB 3: IMMUTABLE STOCK LEDGER */}
                {activeTab === 'ledger' && (
                    <div className="space-y-4">
                        <div className="flex flex-wrap items-center gap-2">
                            <SlidersHorizontal size={14} className="text-slate-400" />
                            <select
                                value={selectedLocationId}
                                onChange={e => setSelectedLocationId(e.target.value)}
                                className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-700 dark:text-slate-200"
                            >
                                <option value="">All Locations</option>
                                {locations.map(loc => (
                                    <option key={loc.id} value={loc.id}>{loc.name}</option>
                                ))}
                            </select>
                            <select
                                value={ledgerTypeFilter}
                                onChange={e => setLedgerTypeFilter(e.target.value)}
                                className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-700 dark:text-slate-200"
                            >
                                <option value="">All Movement Types</option>
                                <option value="OPENING_STOCK">Opening Stock</option>
                                <option value="PURCHASE">Purchase (Stock-In)</option>
                                <option value="POS_SALE">POS Sale</option>
                                <option value="TRANSFER_OUT">Transfer Out</option>
                                <option value="TRANSFER_IN">Transfer In</option>
                                <option value="ADJUSTMENT">Manual Adjustment</option>
                                <option value="DAMAGE">Damage / Write-off</option>
                            </select>
                        </div>

                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                    <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
                                        <tr>
                                            <th className="px-4 py-3 font-semibold">Date & Time</th>
                                            <th className="px-4 py-3 font-semibold">Product</th>
                                            <th className="px-4 py-3 font-semibold">Location</th>
                                            <th className="px-4 py-3 font-semibold">Type</th>
                                            <th className="px-4 py-3 font-semibold">Change</th>
                                            <th className="px-4 py-3 font-semibold">Before → After</th>
                                            <th className="px-4 py-3 font-semibold">By / Notes</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                        {ledger.length === 0 ? (
                                            <tr>
                                                <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                                                    No stock movements recorded yet.
                                                </td>
                                            </tr>
                                        ) : (
                                            ledger.map(entry => (
                                                <tr key={entry.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                                    <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                                                        {new Date(entry.created_at).toLocaleString()}
                                                    </td>
                                                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                                                        {entry.product?.name || '-'}
                                                    </td>
                                                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                                                        {entry.location?.name || '-'}
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${movementBadge(entry.movement_type)}`}>
                                                            {entry.movement_type.replace('_', ' ')}
                                                        </span>
                                                    </td>
                                                    <td className={`px-4 py-3 font-bold ${Number(entry.quantity_change) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                                                        {Number(entry.quantity_change) >= 0 ? `+${entry.quantity_change}` : entry.quantity_change}
                                                    </td>
                                                    <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300">
                                                        {entry.qty_before} → <strong>{entry.qty_after}</strong>
                                                    </td>
                                                    <td className="px-4 py-3 text-slate-500">
                                                        <div className="font-medium text-slate-700 dark:text-slate-300">{entry.created_by_name}</div>
                                                        {entry.notes && <div className="text-[11px] text-slate-400">{entry.notes}</div>}
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* ADD / EDIT PRODUCT MODAL */}
            {showProductModal && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleSaveProduct} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
                        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                                {editingProduct ? 'Edit Product' : 'Add New Product'}
                            </h3>
                            <button type="button" onClick={() => setShowProductModal(false)} className="text-slate-400 hover:text-slate-600">
                                <X size={20} />
                            </button>
                        </div>

                        <div className="p-6 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-4">
                            {scanNote && (
                                <div className="sm:col-span-2 bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-500/30 text-purple-700 dark:text-purple-300 px-3.5 py-2 rounded-xl text-xs flex items-center gap-2">
                                    <Sparkles size={14} className="shrink-0" />
                                    <span>{scanNote}</span>
                                </div>
                            )}
                            {/* Product Photo Upload (Auto-Compressed <60 KB) */}
                            <div className="sm:col-span-2 flex items-center gap-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                                {productForm.image_url ? (
                                    <img
                                        src={productForm.image_url}
                                        alt="Product"
                                        className="w-16 h-16 rounded-xl object-cover border border-slate-200 dark:border-slate-700 bg-white shrink-0"
                                    />
                                ) : (
                                    <div className="w-16 h-16 rounded-xl bg-slate-200/70 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                                        <Camera size={22} />
                                    </div>
                                )}
                                <div className="flex-1 space-y-1">
                                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                                        Product Photo (Shown on POS Billing)
                                    </div>
                                    <div className="text-[11px] text-slate-400">
                                        Automatically compressed to ~40 KB for fast POS loading
                                    </div>
                                    <input ref={photoUploadRef} type="file" accept="image/*" onChange={handleProductPhotoUpload} className="hidden" />
                                    <button
                                        type="button"
                                        onClick={() => photoUploadRef.current?.click()}
                                        disabled={uploadingPhoto}
                                        className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1.5"
                                    >
                                        {uploadingPhoto ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                                        {uploadingPhoto ? 'Compressing & Uploading...' : productForm.image_url ? 'Change Photo' : 'Upload Photo'}
                                    </button>
                                </div>
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Product ID (Unique, Scannable)</label>
                                <input
                                    type="text"
                                    value={productForm.product_code}
                                    onChange={e => setProductForm({ ...productForm, product_code: e.target.value.toUpperCase() })}
                                    placeholder="Auto PRD-1001"
                                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-indigo-600 dark:text-indigo-400 font-mono font-bold"
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Product Name *</label>
                                <input
                                    type="text"
                                    required
                                    value={productForm.name}
                                    onChange={e => setProductForm({ ...productForm, name: e.target.value })}
                                    placeholder="e.g. Wai Wai Chicken Noodles 75g"
                                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Barcode (Auto if empty)</label>
                                <input
                                    type="text"
                                    value={productForm.barcode}
                                    onChange={e => setProductForm({ ...productForm, barcode: e.target.value })}
                                    placeholder="Scan or leave blank to auto-generate"
                                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white font-mono"
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Category</label>
                                <input
                                    type="text"
                                    value={productForm.category}
                                    onChange={e => setProductForm({ ...productForm, category: e.target.value })}
                                    placeholder="Grocery, Drinks, Cosmetics..."
                                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Cost Price (Rs.)</label>
                                <input
                                    type="number"
                                    step="0.01"
                                    value={productForm.cost_price}
                                    onChange={e => setProductForm({ ...productForm, cost_price: e.target.value })}
                                    placeholder="0"
                                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Selling Price / MRP (Rs.) *</label>
                                <input
                                    type="number"
                                    step="0.01"
                                    required
                                    value={productForm.selling_price}
                                    onChange={e => setProductForm({ ...productForm, selling_price: e.target.value })}
                                    placeholder="0"
                                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Unit</label>
                                <select
                                    value={productForm.unit}
                                    onChange={e => setProductForm({ ...productForm, unit: e.target.value })}
                                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                                >
                                    <option value="pcs">Pieces (pcs)</option>
                                    <option value="kg">Kilogram (kg)</option>
                                    <option value="ltr">Liter (ltr)</option>
                                    <option value="pack">Pack</option>
                                    <option value="box">Box / Carton</option>
                                    <option value="dozen">Dozen</option>
                                </select>
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Low Stock Alert Level</label>
                                <input
                                    type="number"
                                    value={productForm.min_stock_alert}
                                    onChange={e => setProductForm({ ...productForm, min_stock_alert: e.target.value })}
                                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Expiry Date (Optional)</label>
                                <input
                                    type="date"
                                    value={productForm.expiry_date}
                                    onChange={e => setProductForm({ ...productForm, expiry_date: e.target.value })}
                                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                                />
                            </div>

                            {!editingProduct && (
                                <>
                                    <div className="space-y-1">
                                        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Opening Stock Qty</label>
                                        <input
                                            type="number"
                                            step="0.01"
                                            value={productForm.opening_stock}
                                            onChange={e => setProductForm({ ...productForm, opening_stock: e.target.value })}
                                            placeholder="0"
                                            className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                                        />
                                    </div>
                                    <div className="sm:col-span-2 space-y-1">
                                        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Add Opening Stock To</label>
                                        <select
                                            value={productForm.location_id}
                                            onChange={e => setProductForm({ ...productForm, location_id: e.target.value })}
                                            className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                                        >
                                            {locations.map(loc => (
                                                <option key={loc.id} value={loc.id}>
                                                    {loc.name} ({loc.type === 'warehouse' ? 'Warehouse' : 'Branch'})
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                </>
                            )}
                        </div>

                        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setShowProductModal(false)}
                                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={savingProduct}
                                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-50"
                            >
                                {savingProduct && <Loader2 size={14} className="animate-spin" />}
                                {editingProduct ? 'Save Changes' : 'Create Product'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* ADJUST STOCK MODAL */}
            {adjustProduct && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleAdjustStock} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
                        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                            <div>
                                <h3 className="text-base font-bold text-slate-900 dark:text-white">Adjust Stock</h3>
                                <p className="text-xs text-slate-400">{adjustProduct.name}</p>
                            </div>
                            <button type="button" onClick={() => setAdjustProduct(null)} className="text-slate-400 hover:text-slate-600">
                                <X size={20} />
                            </button>
                        </div>

                        <div className="p-6 space-y-4">
                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Location</label>
                                <select
                                    required
                                    value={adjustForm.locationId}
                                    onChange={e => setAdjustForm({ ...adjustForm, locationId: e.target.value })}
                                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                                >
                                    {locations.map(loc => (
                                        <option key={loc.id} value={loc.id}>{loc.name}</option>
                                    ))}
                                </select>
                            </div>

                            <div className="grid grid-cols-3 gap-2">
                                {([
                                    { id: 'add', label: '+ Add Stock' },
                                    { id: 'subtract', label: '- Subtract' },
                                    { id: 'damage', label: 'Damage' },
                                ] as const).map(opt => (
                                    <button
                                        type="button"
                                        key={opt.id}
                                        onClick={() => setAdjustForm({ ...adjustForm, direction: opt.id })}
                                        className={`py-2 rounded-xl text-xs font-semibold border transition ${
                                            adjustForm.direction === opt.id
                                                ? 'bg-indigo-600 text-white border-indigo-600'
                                                : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                        }`}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Quantity ({adjustProduct.unit})</label>
                                <input
                                    type="number"
                                    step="0.01"
                                    min="0.01"
                                    required
                                    value={adjustForm.quantity}
                                    onChange={e => setAdjustForm({ ...adjustForm, quantity: e.target.value })}
                                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                                />
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Reason / Notes</label>
                                <input
                                    type="text"
                                    value={adjustForm.notes}
                                    onChange={e => setAdjustForm({ ...adjustForm, notes: e.target.value })}
                                    placeholder="e.g. Physical count correction / expired packet"
                                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                                />
                            </div>
                        </div>

                        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                            <button type="button" onClick={() => setAdjustProduct(null)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300">
                                Cancel
                            </button>
                            <button type="submit" disabled={savingAdjust} className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-50">
                                {savingAdjust && <Loader2 size={14} className="animate-spin" />}
                                Save Adjustment
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* ADD / EDIT LOCATION MODAL */}
            {showLocationModal && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleSaveLocation} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
                        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                            <h3 className="text-base font-bold text-slate-900 dark:text-white">
                                {editingLocation ? 'Edit Location' : 'Add Shop Branch / Warehouse'}
                            </h3>
                            <button type="button" onClick={() => setShowLocationModal(false)} className="text-slate-400 hover:text-slate-600">
                                <X size={20} />
                            </button>
                        </div>

                        <div className="p-6 space-y-4">
                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Location Name *</label>
                                <input
                                    type="text"
                                    required
                                    value={locationForm.name}
                                    onChange={e => setLocationForm({ ...locationForm, name: e.target.value })}
                                    placeholder="e.g. New Road Branch / Main Warehouse"
                                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                                />
                            </div>
                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Type</label>
                                <select
                                    value={locationForm.type}
                                    onChange={e => setLocationForm({ ...locationForm, type: e.target.value as any })}
                                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                                >
                                    <option value="branch">Shop Branch (Outlet)</option>
                                    <option value="warehouse">Warehouse (Godown)</option>
                                </select>
                            </div>
                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Address</label>
                                <input
                                    type="text"
                                    value={locationForm.address}
                                    onChange={e => setLocationForm({ ...locationForm, address: e.target.value })}
                                    placeholder="Location address"
                                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                                />
                            </div>
                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">Phone</label>
                                <input
                                    type="text"
                                    value={locationForm.phone}
                                    onChange={e => setLocationForm({ ...locationForm, phone: e.target.value })}
                                    placeholder="98XXXXXXXX"
                                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white"
                                />
                            </div>
                        </div>

                        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                            <button type="button" onClick={() => setShowLocationModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300">
                                Cancel
                            </button>
                            <button type="submit" disabled={savingLocation} className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-50">
                                {savingLocation && <Loader2 size={14} className="animate-spin" />}
                                Save Location
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* PRINT PRODUCT BARCODE STICKERS MODAL */}
            {printProduct && (
                <PrintBarcodeModal
                    product={printProduct}
                    storeName={user?.store_name}
                    onClose={() => setPrintProduct(null)}
                />
            )}

            {/* MULTI-PHOTO BULK AI SNAP MODAL */}
            {showBulkAiModal && (
                <BulkAiSnapModal
                    locations={locations}
                    onSaved={loadAll}
                    onClose={() => setShowBulkAiModal(false)}
                />
            )}
        </div>
    );
}
