"use client";

import { useState, useEffect, useCallback } from 'react';
import { PackagePlus, Plus, Trash2, Loader2, X, Building2 } from 'lucide-react';

interface Props {
    locations: any[];
    products: any[];
    onDataChanged: () => void;
}

export default function ShopPurchasesView({ locations, products, onDataChanged }: Props) {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002';
    const [purchases, setPurchases] = useState<any[]>([]);
    const [suppliers, setSuppliers] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    // New Purchase Modal
    const [showPurchaseModal, setShowPurchaseModal] = useState(false);
    const [locationId, setLocationId] = useState('');
    const [supplierId, setSupplierId] = useState('');
    const [billNumber, setBillNumber] = useState('');
    const [paidAmount, setPaidAmount] = useState('');
    const [notes, setNotes] = useState('');
    const [items, setItems] = useState<Array<{ productId: string; quantity: string; unitCost: string; expiryDate: string }>>([]);
    const [saving, setSaving] = useState(false);

    // New Supplier Modal
    const [showSupplierModal, setShowSupplierModal] = useState(false);
    const [supForm, setSupForm] = useState({ name: '', phone: '', address: '', pan_vat: '' });

    const authHeaders = () => ({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${localStorage.getItem('token')}`,
    });

    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            const [pRes, sRes] = await Promise.all([
                fetch(`${apiUrl}/api/shop/purchases`, { headers: authHeaders() }),
                fetch(`${apiUrl}/api/shop/suppliers`, { headers: authHeaders() }),
            ]);
            if (pRes.ok) setPurchases(await pRes.json());
            if (sRes.ok) setSuppliers(await sRes.json());
        } catch (err: any) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }, [apiUrl]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const openNewPurchase = () => {
        const wh = locations.find(l => l.type === 'warehouse') || locations[0];
        setLocationId(wh?.id || '');
        setSupplierId('');
        setBillNumber('');
        setPaidAmount('');
        setNotes('');
        setItems([{ productId: products[0]?.id || '', quantity: '1', unitCost: String(products[0]?.cost_price || 0), expiryDate: '' }]);
        setShowPurchaseModal(true);
    };

    const totalAmount = items.reduce((s, i) => s + Number(i.quantity || 0) * Number(i.unitCost || 0), 0);

    const handleSavePurchase = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        setError('');
        try {
            const res = await fetch(`${apiUrl}/api/shop/purchases`, {
                method: 'POST',
                headers: authHeaders(),
                body: JSON.stringify({
                    locationId,
                    supplierId: supplierId || undefined,
                    billNumber: billNumber || undefined,
                    paidAmount: paidAmount === '' ? totalAmount : Number(paidAmount),
                    notes,
                    items: items.filter(i => i.productId && Number(i.quantity) > 0).map(i => ({
                        productId: i.productId,
                        quantity: Number(i.quantity),
                        unitCost: Number(i.unitCost || 0),
                        expiryDate: i.expiryDate || undefined,
                    })),
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to save purchase');
            setShowPurchaseModal(false);
            await loadData();
            onDataChanged();
        } catch (err: any) {
            setError(err.message);
        } finally {
            setSaving(false);
        }
    };

    const handleAddSupplier = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            const res = await fetch(`${apiUrl}/api/shop/suppliers`, {
                method: 'POST',
                headers: authHeaders(),
                body: JSON.stringify(supForm),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to add supplier');
            setShowSupplierModal(false);
            setSupForm({ name: '', phone: '', address: '', pan_vat: '' });
            await loadData();
        } catch (err: any) {
            setError(err.message);
        }
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">Purchases (Stock-In) & Suppliers</h2>
                    <p className="text-xs text-slate-400">Record supplier bills to auto-add stock into Main Warehouse or any Branch</p>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        onClick={() => setShowSupplierModal(true)}
                        className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                    >
                        <Building2 size={14} className="text-indigo-500" />
                        Add Supplier ({suppliers.length})
                    </button>
                    <button
                        onClick={openNewPurchase}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5"
                    >
                        <PackagePlus size={14} />
                        New Purchase (Stock-In)
                    </button>
                </div>
            </div>

            {error && <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-300 px-4 py-2.5 rounded-xl text-xs">{error}</div>}

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-950/60 text-[11px] uppercase text-slate-500">
                            <tr>
                                <th className="px-4 py-3">Bill #</th>
                                <th className="px-4 py-3">Date</th>
                                <th className="px-4 py-3">Supplier</th>
                                <th className="px-4 py-3">Added To</th>
                                <th className="px-4 py-3">Items</th>
                                <th className="px-4 py-3">Total / Paid / Due</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {loading ? (
                                <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin mx-auto" /></td></tr>
                            ) : purchases.length === 0 ? (
                                <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-400">No purchases recorded yet.</td></tr>
                            ) : (
                                purchases.map(p => (
                                    <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                        <td className="px-4 py-3 font-mono font-semibold text-indigo-600 dark:text-indigo-400">{p.bill_number}</td>
                                        <td className="px-4 py-3 text-slate-500">{new Date(p.created_at).toLocaleString()}</td>
                                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{p.supplier_name}</td>
                                        <td className="px-4 py-3">{p.location?.name || '-'}</td>
                                        <td className="px-4 py-3">
                                            {(p.items || []).map((it: any) => `${it.product_name} (×${it.quantity})`).join(', ')}
                                        </td>
                                        <td className="px-4 py-3 whitespace-nowrap">
                                            <span className="font-bold">Rs.{Number(p.total_amount).toLocaleString()}</span>
                                            <span className="text-emerald-600 ml-2">Paid: {Number(p.paid_amount).toLocaleString()}</span>
                                            {Number(p.due_amount) > 0 && <span className="text-rose-500 ml-2">Due: {Number(p.due_amount).toLocaleString()}</span>}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* NEW PURCHASE MODAL */}
            {showPurchaseModal && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleSavePurchase} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col">
                        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                            <h3 className="text-base font-bold text-slate-900 dark:text-white">Record Purchase (Stock-In)</h3>
                            <button type="button" onClick={() => setShowPurchaseModal(false)}><X size={18} /></button>
                        </div>

                        <div className="p-6 overflow-y-auto space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div className="space-y-1">
                                    <label className="text-[11px] font-semibold uppercase text-slate-500">Add Stock To *</label>
                                    <select required value={locationId} onChange={e => setLocationId(e.target.value)} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs">
                                        {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                                    </select>
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[11px] font-semibold uppercase text-slate-500">Supplier</label>
                                    <select value={supplierId} onChange={e => setSupplierId(e.target.value)} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs">
                                        <option value="">Walk-in / General Supplier</option>
                                        {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                                    </select>
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[11px] font-semibold uppercase text-slate-500">Supplier Bill #</label>
                                    <input type="text" value={billNumber} onChange={e => setBillNumber(e.target.value)} placeholder="Auto if blank" className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs" />
                                </div>
                            </div>

                            <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">Purchased Items</label>
                                    <button
                                        type="button"
                                        onClick={() => setItems(prev => [...prev, { productId: products[0]?.id || '', quantity: '1', unitCost: String(products[0]?.cost_price || 0), expiryDate: '' }])}
                                        className="text-xs text-indigo-600 dark:text-indigo-400 font-semibold inline-flex items-center gap-1"
                                    >
                                        <Plus size={13} /> Add Row
                                    </button>
                                </div>
                                {items.map((row, idx) => (
                                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                                        <select
                                            value={row.productId}
                                            onChange={e => {
                                                const prod = products.find(p => p.id === e.target.value);
                                                setItems(prev => prev.map((r, i) => i === idx ? { ...r, productId: e.target.value, unitCost: String(prod?.cost_price || 0) } : r));
                                            }}
                                            className="col-span-5 px-2.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-xs"
                                        >
                                            {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                                        </select>
                                        <input type="number" step="0.01" placeholder="Qty" value={row.quantity} onChange={e => setItems(prev => prev.map((r, i) => i === idx ? { ...r, quantity: e.target.value } : r))} className="col-span-2 px-2 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-xs" />
                                        <input type="number" step="0.01" placeholder="Cost Rs." value={row.unitCost} onChange={e => setItems(prev => prev.map((r, i) => i === idx ? { ...r, unitCost: e.target.value } : r))} className="col-span-2 px-2 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-xs" />
                                        <input type="date" value={row.expiryDate} onChange={e => setItems(prev => prev.map((r, i) => i === idx ? { ...r, expiryDate: e.target.value } : r))} className="col-span-2 px-2 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-[11px]" />
                                        <button type="button" onClick={() => setItems(prev => prev.filter((_, i) => i !== idx))} className="col-span-1 text-rose-500 flex justify-center"><Trash2 size={14} /></button>
                                    </div>
                                ))}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                                <div className="space-y-1">
                                    <label className="text-[11px] font-semibold uppercase text-slate-500">Paid Amount (Rs.) — Total: Rs.{totalAmount.toLocaleString()}</label>
                                    <input type="number" step="0.01" value={paidAmount} onChange={e => setPaidAmount(e.target.value)} placeholder={`Full (${totalAmount})`} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs" />
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[11px] font-semibold uppercase text-slate-500">Notes</label>
                                    <input type="text" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional remarks" className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs" />
                                </div>
                            </div>
                        </div>

                        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                            <button type="button" onClick={() => setShowPurchaseModal(false)} className="px-4 py-2 rounded-xl border text-xs font-semibold">Cancel</button>
                            <button type="submit" disabled={saving} className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50">
                                {saving && <Loader2 size={13} className="animate-spin" />}
                                Save Purchase & Add Stock
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* ADD SUPPLIER MODAL */}
            {showSupplierModal && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleAddSupplier} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
                        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                            <h3 className="text-base font-bold">Add Supplier / Wholesaler</h3>
                            <button type="button" onClick={() => setShowSupplierModal(false)}><X size={18} /></button>
                        </div>
                        <div className="p-6 space-y-3">
                            <input type="text" required placeholder="Supplier Name *" value={supForm.name} onChange={e => setSupForm({ ...supForm, name: e.target.value })} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs" />
                            <input type="text" placeholder="Phone" value={supForm.phone} onChange={e => setSupForm({ ...supForm, phone: e.target.value })} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs" />
                            <input type="text" placeholder="Address" value={supForm.address} onChange={e => setSupForm({ ...supForm, address: e.target.value })} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs" />
                            <input type="text" placeholder="PAN / VAT No." value={supForm.pan_vat} onChange={e => setSupForm({ ...supForm, pan_vat: e.target.value })} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs" />
                        </div>
                        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                            <button type="button" onClick={() => setShowSupplierModal(false)} className="px-4 py-2 rounded-xl border text-xs font-semibold">Cancel</button>
                            <button type="submit" className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold">Save Supplier</button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
