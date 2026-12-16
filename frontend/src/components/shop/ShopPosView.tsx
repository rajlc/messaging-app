"use client";

import { useState, useEffect, useRef, useCallback } from 'react';
import {
    ShoppingCart, Search, Barcode, Plus, Minus, Trash2, Printer,
    RotateCcw, CheckCircle2, Loader2, CreditCard, Banknote, QrCode, UserPlus, X,
    PauseCircle, PlayCircle, ChevronDown, ChevronLeft, ChevronRight
} from 'lucide-react';

interface Props {
    locations: any[];
    products: any[];
    onDataChanged: () => void;
    storeName?: string | null;
    activeStaffName?: string;
    branchId?: string;
    onBranchChange?: (id: string) => void;
}

interface HeldBill {
    id: string;
    label: string;
    branchId: string;
    cart: CartItem[];
    discount: string;
    selectedCustomerId: string;
    customerName: string;
    customerPhone: string;
    heldAt: string;
}

interface CartItem {
    productId: string;
    name: string;
    unit: string;
    unitPrice: number;
    quantity: number;
    availableStock: number;
}

export default function ShopPosView({ locations, products, onDataChanged, storeName, activeStaffName, branchId: controlledBranchId, onBranchChange }: Props) {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002';
    const searchInputRef = useRef<HTMLInputElement>(null);

    const [internalBranchId, setInternalBranchId] = useState<string>('');
    const branchId = controlledBranchId !== undefined ? controlledBranchId : internalBranchId;
    const setBranchId = (id: string) => {
        if (onBranchChange) onBranchChange(id);
        else setInternalBranchId(id);
    };
    const [query, setQuery] = useState('');
    const [cart, setCart] = useState<CartItem[]>([]);
    const [discount, setDiscount] = useState('0');
    const [paymentMode, setPaymentMode] = useState<'cash' | 'qr' | 'credit' | 'split'>('cash');
    const [showExtraPayments, setShowExtraPayments] = useState(false);
    const [cashPaid, setCashPaid] = useState('');
    const [qrPaid, setQrPaid] = useState('');
    const [creditAmount, setCreditAmount] = useState('');

    // Hold Bills state (persisted in localStorage)
    const [heldBills, setHeldBills] = useState<HeldBill[]>([]);
    useEffect(() => {
        try {
            const raw = localStorage.getItem('shop_pos_held_bills');
            if (raw) setHeldBills(JSON.parse(raw));
        } catch { }
    }, []);
    const persistHeld = (next: HeldBill[]) => {
        setHeldBills(next);
        try { localStorage.setItem('shop_pos_held_bills', JSON.stringify(next)); } catch { }
    };

    // Customers for Khata/Credit
    const [customers, setCustomers] = useState<any[]>([]);
    const [selectedCustomerId, setSelectedCustomerId] = useState('');
    const [customerName, setCustomerName] = useState('');
    const [customerPhone, setCustomerPhone] = useState('');

    // Recent Sales (Today only, show 5 initially + View More 10)
    const [sales, setSales] = useState<any[]>([]);
    const [visibleSalesCount, setVisibleSalesCount] = useState<number>(5);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');
    const [receiptSale, setReceiptSale] = useState<any | null>(null);

    const authHeaders = () => ({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${localStorage.getItem('token')}`,
    });

    useEffect(() => {
        if (!branchId && locations.length > 0) {
            const firstBranch = locations.find(l => l.type === 'branch') || locations[0];
            setBranchId(firstBranch.id);
        }
    }, [locations, branchId]);

    const fetchPosData = useCallback(async () => {
        try {
            const [salesRes, custRes] = await Promise.all([
                fetch(`${apiUrl}/api/shop/sales?todayOnly=true&limit=200`, { headers: authHeaders() }),
                fetch(`${apiUrl}/api/shop/customers`, { headers: authHeaders() }),
            ]);
            if (salesRes.ok) setSales(await salesRes.json());
            if (custRes.ok) setCustomers(await custRes.json());
        } catch { }
    }, [apiUrl]);

    useEffect(() => {
        fetchPosData();
    }, [fetchPosData]);

    const getBranchStock = (p: any): number => {
        const entry = (p.stock_by_location || []).find((s: any) => s.location_id === branchId);
        return entry ? Number(entry.quantity || 0) : 0;
    };

    const addToCart = (p: any) => {
        const avail = getBranchStock(p);
        setCart(prev => {
            const existing = prev.find(i => i.productId === p.id);
            if (existing) {
                return prev.map(i => i.productId === p.id ? { ...i, quantity: i.quantity + 1 } : i);
            }
            return [...prev, {
                productId: p.id,
                name: p.name,
                unit: p.unit || 'pcs',
                unitPrice: Number(p.selling_price || 0),
                quantity: 1,
                availableStock: avail,
            }];
        });
    };

    const handleBarcodeKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter' && query.trim()) {
            e.preventDefault();
            const q = query.trim().toLowerCase();
            const exact = products.find(p =>
                (p.product_code && p.product_code.toLowerCase() === q) ||
                (p.barcode && p.barcode.toLowerCase() === q) ||
                (p.sku && p.sku.toLowerCase() === q)
            );
            const match = exact || filteredProducts[0];
            if (match) {
                addToCart(match);
                setQuery('');
            }
        }
    };

    const updateQty = (productId: string, nextQty: number) => {
        if (nextQty <= 0) {
            setCart(prev => prev.filter(i => i.productId !== productId));
        } else {
            setCart(prev => prev.map(i => i.productId === productId ? { ...i, quantity: nextQty } : i));
        }
    };

    const updateUnitPrice = (productId: string, nextPrice: number) => {
        const safePrice = isNaN(nextPrice) || nextPrice < 0 ? 0 : nextPrice;
        setCart(prev => prev.map(i => i.productId === productId ? { ...i, unitPrice: safePrice } : i));
    };

    const subtotal = cart.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
    const discountNum = Math.max(0, Number(discount || 0));
    const grandTotal = Math.max(0, subtotal - discountNum);

    const handleHoldCurrentBill = () => {
        if (cart.length === 0) return;
        const selectedCust = customers.find(c => c.id === selectedCustomerId);
        const label = selectedCust?.name || customerName.trim() || `Customer #${heldBills.length + 1}`;
        const newHold: HeldBill = {
            id: `${Date.now()}`,
            label,
            branchId,
            cart,
            discount,
            selectedCustomerId,
            customerName,
            customerPhone,
            heldAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };
        persistHeld([newHold, ...heldBills]);
        setCart([]);
        setDiscount('0');
        setSelectedCustomerId('');
        setCustomerName('');
        setCustomerPhone('');
        searchInputRef.current?.focus();
    };

    const handleResumeHeldBill = (held: HeldBill) => {
        // If current cart has items, auto-hold it first so nothing is lost
        if (cart.length > 0) {
            const selectedCust = customers.find(c => c.id === selectedCustomerId);
            const currHold: HeldBill = {
                id: `${Date.now()}-swap`,
                label: selectedCust?.name || customerName.trim() || `Customer #${heldBills.length + 1}`,
                branchId,
                cart,
                discount,
                selectedCustomerId,
                customerName,
                customerPhone,
                heldAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            };
            persistHeld([currHold, ...heldBills.filter(h => h.id !== held.id)]);
        } else {
            persistHeld(heldBills.filter(h => h.id !== held.id));
        }

        if (held.branchId) setBranchId(held.branchId);
        setCart(held.cart);
        setDiscount(held.discount || '0');
        setSelectedCustomerId(held.selectedCustomerId || '');
        setCustomerName(held.customerName || '');
        setCustomerPhone(held.customerPhone || '');
        searchInputRef.current?.focus();
    };

    const handleDiscardHeldBill = (id: string) => {
        persistHeld(heldBills.filter(h => h.id !== id));
    };

    const handleCheckout = async () => {
        if (!branchId) { setError('Please select a shop branch'); return; }
        if (cart.length === 0) { setError('Cart is empty'); return; }

        let finalCash = 0, finalQr = 0, finalCredit = 0;
        if (paymentMode === 'cash') finalCash = grandTotal;
        else if (paymentMode === 'qr') finalQr = grandTotal;
        else if (paymentMode === 'credit') finalCredit = grandTotal;
        else {
            finalCash = Number(cashPaid || 0);
            finalQr = Number(qrPaid || 0);
            finalCredit = Number(creditAmount || 0);
        }

        if (finalCredit > 0 && !selectedCustomerId && !customerName.trim()) {
            setError('Please select or enter a customer name for Due billing.');
            return;
        }

        setSubmitting(true);
        setError('');
        try {
            const res = await fetch(`${apiUrl}/api/shop/sales`, {
                method: 'POST',
                headers: authHeaders(),
                body: JSON.stringify({
                    locationId: branchId,
                    customerId: selectedCustomerId || undefined,
                    customerName: customerName.trim() || undefined,
                    customerPhone: customerPhone.trim() || undefined,
                    discount: discountNum,
                    cashPaid: finalCash,
                    qrPaid: finalQr,
                    creditAmount: finalCredit,
                    paymentMethod: paymentMode,
                    staffName: activeStaffName || undefined,
                    items: cart.map(i => ({
                        productId: i.productId,
                        quantity: i.quantity,
                        unitPrice: i.unitPrice,
                    })),
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Checkout failed');

            setReceiptSale(data);
            setCart([]);
            setDiscount('0');
            setCashPaid('');
            setQrPaid('');
            setCreditAmount('');
            setSelectedCustomerId('');
            setCustomerName('');
            setCustomerPhone('');
            await fetchPosData();
            onDataChanged();
            searchInputRef.current?.focus();
        } catch (err: any) {
            setError(err.message);
        } finally {
            setSubmitting(false);
        }
    };

    const handleReturnSale = async (saleId: string, invoiceNo: string) => {
        if (!confirm(`Return invoice ${invoiceNo}? Stock will be restored to the branch.`)) return;
        try {
            const res = await fetch(`${apiUrl}/api/shop/sales/${saleId}/return`, {
                method: 'POST',
                headers: authHeaders(),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Return failed');
            await fetchPosData();
            onDataChanged();
        } catch (err: any) {
            setError(err.message);
        }
    };

    const filteredProducts = products.filter(p => {
        if (!query.trim()) return true;
        const q = query.toLowerCase();
        return (
            p.name?.toLowerCase().includes(q) ||
            p.product_code?.toLowerCase().includes(q) ||
            p.barcode?.toLowerCase().includes(q) ||
            p.sku?.toLowerCase().includes(q) ||
            p.category?.toLowerCase().includes(q)
        );
    });

    return (
        <div className="space-y-5">
            {error && (
                <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 px-4 py-3 rounded-xl text-sm font-medium">
                    {error}
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* LEFT: Barcode Scanner + Clean Product Grid */}
                <div className="lg:col-span-7 space-y-4">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-2xs">
                        <div className="flex flex-col sm:flex-row gap-3">
                            <div className="relative flex-1">
                                <Barcode size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-indigo-500" />
                                <input
                                    ref={searchInputRef}
                                    type="text"
                                    value={query}
                                    onChange={e => setQuery(e.target.value)}
                                    onKeyDown={handleBarcodeKeyDown}
                                    placeholder="Scan barcode, Product ID, or type product name & press Enter..."
                                    className="w-full pl-11 pr-4 py-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-[15px] text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition"
                                    autoFocus
                                />
                            </div>
                            <select
                                value={branchId}
                                onChange={e => setBranchId(e.target.value)}
                                className="px-4 py-3 bg-indigo-50/70 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 rounded-xl text-sm font-medium text-indigo-800 dark:text-indigo-200 focus:outline-none focus:border-indigo-500"
                            >
                                {locations.map(loc => (
                                    <option key={loc.id} value={loc.id}>
                                        {loc.type === 'warehouse' ? '🏭 ' : '🏪 '}{loc.name}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 max-h-[470px] overflow-y-auto pr-1">
                            {filteredProducts.map(p => {
                                const branchStock = getBranchStock(p);
                                return (
                                    <button
                                        key={p.id}
                                        type="button"
                                        onClick={() => addToCart(p)}
                                        className="text-left p-3.5 rounded-xl bg-white dark:bg-slate-950/70 hover:bg-indigo-50/50 dark:hover:bg-indigo-500/10 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 shadow-2xs transition flex flex-col justify-between gap-3"
                                    >
                                        <div className="flex items-start gap-3">
                                            {p.image_url && (
                                                <img
                                                    src={p.image_url}
                                                    alt={p.name}
                                                    className="w-14 h-14 rounded-xl object-cover border border-slate-200 dark:border-slate-700 bg-white shrink-0"
                                                />
                                            )}
                                            <div className="min-w-0 flex-1">
                                                <div className="text-sm font-medium text-slate-900 dark:text-white leading-snug line-clamp-2">
                                                    {p.name}
                                                </div>
                                                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono truncate">
                                                    {p.product_code || p.barcode || p.sku}
                                                </div>
                                            </div>
                                        </div>
                                        <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                                            <span className="text-[15px] font-semibold text-slate-900 dark:text-white">
                                                Rs. {Number(p.selling_price || 0).toLocaleString()}
                                            </span>
                                            <span className={`text-xs font-medium px-2 py-0.5 rounded-md ${
                                                branchStock > 0
                                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                                    : 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300'
                                            }`}>
                                                {branchStock} {p.unit}
                                            </span>
                                        </div>
                                    </button>
                                );
                            })}
                            {filteredProducts.length === 0 && (
                                <div className="col-span-full py-12 text-center text-sm text-slate-500">
                                    No matching products found.
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* RIGHT: Clean Live Cart & Checkout */}
                <div className="lg:col-span-5">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col gap-4 shadow-2xs">
                        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                            <div className="flex items-center gap-2 font-semibold text-base text-slate-900 dark:text-white">
                                <ShoppingCart size={18} className="text-indigo-600" />
                                Current Bill
                                <span className="text-sm font-normal text-slate-500">
                                    ({cart.reduce((s, i) => s + i.quantity, 0)} items)
                                </span>
                            </div>
                            {cart.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setCart([])}
                                    className="text-sm font-medium text-rose-600 hover:underline"
                                >
                                    Clear
                                </button>
                            )}
                        </div>

                        {/* Cart Items */}
                        <div className="space-y-2.5 max-h-60 overflow-y-auto">
                            {cart.length === 0 ? (
                                <div className="py-10 text-center text-sm text-slate-500">
                                    Scan a barcode or tap products on the left to build a bill.
                                </div>
                            ) : (
                                cart.map(item => (
                                    <div key={item.productId} className="flex items-center justify-between gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
                                        <div className="min-w-0 flex-1">
                                            <div className="text-sm font-medium text-slate-900 dark:text-white truncate">{item.name}</div>
                                            <div className="flex items-center gap-1 mt-1 text-xs text-slate-500">
                                                <span>Rs.</span>
                                                <input
                                                    type="number"
                                                    step="0.01"
                                                    min="0"
                                                    value={item.unitPrice}
                                                    onChange={e => updateUnitPrice(item.productId, Number(e.target.value))}
                                                    className="w-20 px-1.5 py-0.5 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                                                    title="Edit unit selling price"
                                                />
                                                <span>/ {item.unit}</span>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <button type="button" onClick={() => updateQty(item.productId, item.quantity - 1)} className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100">
                                                <Minus size={14} />
                                            </button>
                                            <input
                                                type="number"
                                                step="0.1"
                                                value={item.quantity}
                                                onChange={e => updateQty(item.productId, Number(e.target.value))}
                                                className="w-14 text-center text-sm font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg py-1 text-slate-900 dark:text-white"
                                            />
                                            <button type="button" onClick={() => updateQty(item.productId, item.quantity + 1)} className="w-7 h-7 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100">
                                                <Plus size={14} />
                                            </button>
                                        </div>
                                        <div className="text-sm font-semibold text-slate-900 dark:text-white w-20 text-right">
                                            Rs. {(item.unitPrice * item.quantity).toLocaleString()}
                                        </div>
                                        <button type="button" onClick={() => updateQty(item.productId, 0)} className="text-slate-400 hover:text-rose-600 p-1">
                                            <Trash2 size={15} />
                                        </button>
                                    </div>
                                ))
                            )}
                        </div>

                        {/* Totals & Discount */}
                        <div className="space-y-2.5 border-t border-slate-100 dark:border-slate-800 pt-3.5 text-sm">
                            <div className="flex justify-between text-slate-600 dark:text-slate-400">
                                <span>Subtotal</span>
                                <span className="font-medium text-slate-800 dark:text-slate-200">Rs. {subtotal.toLocaleString()}</span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-600 dark:text-slate-400">Discount (Rs.)</span>
                                <input
                                    type="number"
                                    min="0"
                                    value={discount}
                                    onChange={e => setDiscount(e.target.value)}
                                    className="w-28 text-right px-3 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-sm text-slate-900 dark:text-white"
                                />
                            </div>
                            <div className="flex justify-between items-center pt-2 border-t border-slate-100 dark:border-slate-800">
                                <span className="text-base font-semibold text-slate-900 dark:text-white">Grand Total</span>
                                <span className="text-xl font-semibold text-emerald-600 dark:text-emerald-400">Rs. {grandTotal.toLocaleString()}</span>
                            </div>
                        </div>

                        {/* Payment Method (Cash & QR/Bank initially + "<" toggle for Due & Split) */}
                        <div className="space-y-3 border-t border-slate-100 dark:border-slate-800 pt-3.5">
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setPaymentMode('cash')}
                                    className={`flex-1 py-2.5 px-3 rounded-xl text-sm font-medium border flex items-center justify-center gap-1.5 transition ${
                                        paymentMode === 'cash'
                                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                            : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    <Banknote size={15} />
                                    Cash
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setPaymentMode('qr')}
                                    className={`flex-1 py-2.5 px-3 rounded-xl text-sm font-medium border flex items-center justify-center gap-1.5 transition ${
                                        paymentMode === 'qr'
                                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                            : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    <QrCode size={15} />
                                    QR / Bank
                                </button>
                                {showExtraPayments && (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => setPaymentMode('credit')}
                                            className={`flex-1 py-2.5 px-3 rounded-xl text-sm font-medium border flex items-center justify-center gap-1.5 transition ${
                                                paymentMode === 'credit'
                                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                                            }`}
                                        >
                                            <UserPlus size={15} />
                                            Due
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setPaymentMode('split')}
                                            className={`flex-1 py-2.5 px-3 rounded-xl text-sm font-medium border flex items-center justify-center gap-1.5 transition ${
                                                paymentMode === 'split'
                                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                                            }`}
                                        >
                                            <CreditCard size={15} />
                                            Split
                                        </button>
                                    </>
                                )}
                                <button
                                    type="button"
                                    onClick={() => setShowExtraPayments(v => !v)}
                                    className="px-2.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shrink-0 transition"
                                    title={showExtraPayments ? 'Hide Due & Split options' : 'Show Due & Split options'}
                                >
                                    {showExtraPayments ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
                                </button>
                            </div>

                            {paymentMode === 'split' && (
                                <div className="grid grid-cols-3 gap-2">
                                    <input type="number" placeholder="Cash Rs." value={cashPaid} onChange={e => setCashPaid(e.target.value)} className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl" />
                                    <input type="number" placeholder="QR Rs." value={qrPaid} onChange={e => setQrPaid(e.target.value)} className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl" />
                                    <input type="number" placeholder="Due Rs." value={creditAmount} onChange={e => setCreditAmount(e.target.value)} className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl" />
                                </div>
                            )}

                            {/* Customer Picker + Hold Button (Same Row) */}
                            <div className="space-y-2">
                                <div className="flex items-center gap-2">
                                    <select
                                        value={selectedCustomerId}
                                        onChange={e => setSelectedCustomerId(e.target.value)}
                                        className="flex-1 min-w-0 px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-800 dark:text-slate-200"
                                    >
                                        <option value="">Walk-in Customer (or enter new below)</option>
                                        {customers.map(c => (
                                            <option key={c.id} value={c.id}>
                                                {c.name} {c.phone ? `(${c.phone})` : ''} {Number(c.credit_balance) > 0 ? `• Due Rs.${c.credit_balance}` : ''}
                                            </option>
                                        ))}
                                    </select>
                                    <button
                                        type="button"
                                        onClick={handleHoldCurrentBill}
                                        disabled={cart.length === 0}
                                        className="px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-40 shrink-0 transition"
                                        title="Hold this customer's bill and bill another customer"
                                    >
                                        <PauseCircle size={15} />
                                        Hold
                                    </button>
                                </div>
                                {!selectedCustomerId && (paymentMode === 'credit' || paymentMode === 'split') && (
                                    <div className="grid grid-cols-2 gap-2">
                                        <input type="text" placeholder="Customer Name *" value={customerName} onChange={e => setCustomerName(e.target.value)} className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl" />
                                        <input type="text" placeholder="Phone" value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl" />
                                    </div>
                                )}
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={handleCheckout}
                            disabled={submitting || cart.length === 0}
                            className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[15px] shadow-sm flex items-center justify-center gap-2 disabled:opacity-50 transition"
                        >
                            {submitting ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />}
                            Complete Sale • Rs. {grandTotal.toLocaleString()}
                        </button>
                    </div>

                    {/* HELD CUSTOMERS PANEL (Right Side) */}
                    {heldBills.length > 0 && (
                        <div className="mt-4 bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-500/30 rounded-2xl p-4 space-y-3">
                            <div className="flex items-center justify-between text-sm font-medium text-amber-800 dark:text-amber-300">
                                <span className="inline-flex items-center gap-1.5">
                                    <PauseCircle size={16} />
                                    Held Customers ({heldBills.length})
                                </span>
                                <span className="text-xs text-amber-700/80 dark:text-amber-400">Tap Resume to continue</span>
                            </div>
                            <div className="space-y-2 max-h-52 overflow-y-auto">
                                {heldBills.map(hb => {
                                    const hbTotal = Math.max(0, hb.cart.reduce((s, i) => s + i.unitPrice * i.quantity, 0) - Number(hb.discount || 0));
                                    return (
                                        <div key={hb.id} className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-amber-500/20 flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="text-sm font-medium text-slate-900 dark:text-white truncate">{hb.label}</div>
                                                <div className="text-xs text-slate-500 mt-0.5">
                                                    {hb.cart.reduce((s, i) => s + i.quantity, 0)} items • Rs. {hbTotal.toLocaleString()} • {hb.heldAt}
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={() => handleResumeHeldBill(hb)}
                                                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium inline-flex items-center gap-1"
                                                >
                                                    <PlayCircle size={13} /> Resume
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDiscardHeldBill(hb.id)}
                                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600"
                                                    title="Remove held bill"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Recent POS Invoices (Today's Sales ONLY: Latest 5 + View More 10) */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-2xs">
                <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <span className="font-semibold text-[15px] text-slate-900 dark:text-white">
                        Recent POS Bills <span className="text-sm font-normal text-slate-500">(Today — {sales.length})</span>
                    </span>
                    <span className="text-xs text-slate-500">
                        Showing {Math.min(visibleSalesCount, sales.length)} of {sales.length}
                    </span>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                        <thead className="bg-slate-50 dark:bg-slate-950/60 text-xs font-medium text-slate-500 border-b border-slate-100 dark:border-slate-800">
                            <tr>
                                <th className="px-5 py-3 font-medium">Invoice #</th>
                                <th className="px-4 py-3 font-medium">Time</th>
                                <th className="px-4 py-3 font-medium">Branch</th>
                                <th className="px-4 py-3 font-medium">Customer</th>
                                <th className="px-4 py-3 font-medium">Staff</th>
                                <th className="px-4 py-3 font-medium">Payment</th>
                                <th className="px-4 py-3 font-medium">Total</th>
                                <th className="px-5 py-3 font-medium text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {sales.length === 0 ? (
                                <tr><td colSpan={8} className="px-5 py-10 text-center text-sm text-slate-500">No POS sales today yet.</td></tr>
                            ) : (
                                sales.slice(0, visibleSalesCount).map(s => (
                                    <tr key={s.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                                        <td className="px-5 py-3.5 font-mono text-[13px] font-medium text-indigo-600 dark:text-indigo-400">{s.invoice_number}</td>
                                        <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">{new Date(s.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
                                        <td className="px-4 py-3.5 text-slate-700 dark:text-slate-200">{s.location?.name || '-'}</td>
                                        <td className="px-4 py-3.5 text-slate-700 dark:text-slate-200">{s.customer_name}</td>
                                        <td className="px-4 py-3.5 text-slate-700 dark:text-slate-200">{s.cashier_name || '-'}</td>
                                        <td className="px-4 py-3.5">
                                            <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium uppercase text-slate-700 dark:text-slate-300">
                                                {s.payment_method}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3.5 font-semibold text-slate-900 dark:text-white">
                                            Rs. {Number(s.total_amount).toLocaleString()}
                                            {s.status === 'returned' && <span className="ml-2 text-xs px-2 py-0.5 rounded-md bg-rose-50 text-rose-600 font-medium">Returned</span>}
                                        </td>
                                        <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-3">
                                            <button onClick={() => setReceiptSale(s)} className="text-[13px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1">
                                                <Printer size={14} /> Receipt
                                            </button>
                                            {s.status !== 'returned' && (
                                                <button onClick={() => handleReturnSale(s.id, s.invoice_number)} className="text-[13px] font-medium text-rose-600 dark:text-rose-400 hover:underline inline-flex items-center gap-1">
                                                    <RotateCcw size={14} /> Return
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
                {sales.length > visibleSalesCount && (
                    <div className="p-3.5 border-t border-slate-100 dark:border-slate-800 text-center">
                        <button
                            type="button"
                            onClick={() => setVisibleSalesCount(c => c + 10)}
                            className="px-5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 transition"
                        >
                            <ChevronDown size={15} />
                            View More (+10)
                        </button>
                    </div>
                )}
            </div>

            {/* 80mm Thermal Receipt Modal */}
            {receiptSale && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <div className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
                        <div className="px-4 py-3 border-b flex items-center justify-between print:hidden">
                            <span className="font-bold text-sm">Receipt Preview</span>
                            <button onClick={() => setReceiptSale(null)} className="text-slate-400 hover:text-slate-700"><X size={18} /></button>
                        </div>
                        <div className="p-5 font-mono text-xs space-y-2">
                            <div className="text-center border-b border-dashed border-slate-300 pb-2">
                                <div className="text-sm font-bold uppercase">{storeName || 'Shop Receipt'}</div>
                                <div>{receiptSale.location?.name || ''}</div>
                                <div className="text-[11px] text-slate-500">{receiptSale.invoice_number}</div>
                                <div className="text-[11px] text-slate-500">{new Date(receiptSale.created_at).toLocaleString()}</div>
                            </div>
                            <div className="text-[11px]">Customer: {receiptSale.customer_name}</div>
                            <div className="border-t border-b border-dashed border-slate-300 py-2 space-y-1">
                                {(receiptSale.items || []).map((it: any, idx: number) => (
                                    <div key={idx} className="flex justify-between">
                                        <span>{it.product_name} × {it.quantity}</span>
                                        <span>Rs.{Number(it.line_total).toLocaleString()}</span>
                                    </div>
                                ))}
                            </div>
                            <div className="space-y-0.5">
                                <div className="flex justify-between"><span>Subtotal</span><span>Rs.{Number(receiptSale.subtotal).toLocaleString()}</span></div>
                                {Number(receiptSale.discount) > 0 && <div className="flex justify-between"><span>Discount</span><span>-Rs.{Number(receiptSale.discount).toLocaleString()}</span></div>}
                                <div className="flex justify-between font-bold text-sm pt-1"><span>TOTAL</span><span>Rs.{Number(receiptSale.total_amount).toLocaleString()}</span></div>
                            </div>
                            <div className="text-center text-[11px] text-slate-500 pt-2 border-t border-dashed border-slate-300">
                                Thank you for shopping with us!
                            </div>
                        </div>
                        <div className="px-4 py-3 border-t flex justify-end gap-2 print:hidden">
                            <button onClick={() => setReceiptSale(null)} className="px-3 py-1.5 rounded-lg border text-xs font-semibold">Close</button>
                            <button onClick={() => window.print()} className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold inline-flex items-center gap-1.5">
                                <Printer size={13} /> Print Receipt
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
