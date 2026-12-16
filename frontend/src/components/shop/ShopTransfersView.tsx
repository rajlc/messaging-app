"use client";

import { useState, useEffect, useCallback } from 'react';
import { ArrowRightLeft, Plus, Trash2, CheckCircle2, XCircle, Loader2, X, ArrowRight } from 'lucide-react';

interface Props {
    locations: any[];
    products: any[];
    onDataChanged: () => void;
    isAdminOrEditor: boolean;
}

export default function ShopTransfersView({ locations, products, onDataChanged, isAdminOrEditor }: Props) {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002';
    const [transfers, setTransfers] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [busyId, setBusyId] = useState<string | null>(null);

    // Create Transfer Modal
    const [showModal, setShowModal] = useState(false);
    const [fromLocationId, setFromLocationId] = useState('');
    const [toLocationId, setToLocationId] = useState('');
    const [notes, setNotes] = useState('');
    const [items, setItems] = useState<Array<{ productId: string; quantity: string }>>([]);
    const [saving, setSaving] = useState(false);

    const authHeaders = () => ({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${localStorage.getItem('token')}`,
    });

    const loadTransfers = useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetch(`${apiUrl}/api/shop/transfers`, { headers: authHeaders() });
            if (res.ok) setTransfers(await res.json());
        } catch (err: any) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }, [apiUrl]);

    useEffect(() => {
        loadTransfers();
    }, [loadTransfers]);

    const openNewTransfer = () => {
        const wh = locations.find(l => l.type === 'warehouse') || locations[0];
        const branch = locations.find(l => l.id !== wh?.id) || locations[0];
        setFromLocationId(wh?.id || '');
        setToLocationId(branch?.id || '');
        setNotes('');
        setItems([{ productId: products[0]?.id || '', quantity: '1' }]);
        setShowModal(true);
    };

    const handleCreateTransfer = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        setError('');
        try {
            const res = await fetch(`${apiUrl}/api/shop/transfers`, {
                method: 'POST',
                headers: authHeaders(),
                body: JSON.stringify({
                    fromLocationId,
                    toLocationId,
                    notes,
                    items: items.filter(i => i.productId && Number(i.quantity) > 0).map(i => ({
                        productId: i.productId,
                        quantity: Number(i.quantity),
                    })),
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Transfer failed');
            setShowModal(false);
            await loadTransfers();
            onDataChanged();
        } catch (err: any) {
            setError(err.message);
        } finally {
            setSaving(false);
        }
    };

    const handleAction = async (id: string, action: 'receive' | 'cancel') => {
        setBusyId(id);
        setError('');
        try {
            const res = await fetch(`${apiUrl}/api/shop/transfers/${id}/${action}`, {
                method: 'PATCH',
                headers: authHeaders(),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || `Failed to ${action} transfer`);
            await loadTransfers();
            onDataChanged();
        } catch (err: any) {
            setError(err.message);
        } finally {
            setBusyId(null);
        }
    };

    const getSourceStock = (productId: string) => {
        const p = products.find(pr => pr.id === productId);
        const s = (p?.stock_by_location || []).find((l: any) => l.location_id === fromLocationId);
        return s ? Number(s.quantity) : 0;
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">Warehouse ↔ Branch Stock Transfers</h2>
                    <p className="text-xs text-slate-400">Dispatch stock from Main Warehouse to Shop Branches and confirm receipt</p>
                </div>
                <button
                    onClick={openNewTransfer}
                    disabled={locations.length < 2}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                    <ArrowRightLeft size={14} />
                    New Stock Transfer
                </button>
            </div>

            {locations.length < 2 && (
                <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-500/30 text-amber-700 dark:text-amber-300 px-4 py-2.5 rounded-xl text-xs">
                    Add at least one Shop Branch (in the <strong>Warehouse & Branches</strong> tab) to transfer stock between locations.
                </div>
            )}

            {error && <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-300 px-4 py-2.5 rounded-xl text-xs">{error}</div>}

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-950/60 text-[11px] uppercase text-slate-500">
                            <tr>
                                <th className="px-4 py-3">Transfer #</th>
                                <th className="px-4 py-3">Date</th>
                                <th className="px-4 py-3">Route</th>
                                <th className="px-4 py-3">Items</th>
                                <th className="px-4 py-3">Status</th>
                                <th className="px-4 py-3 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {loading ? (
                                <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin mx-auto" /></td></tr>
                            ) : transfers.length === 0 ? (
                                <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-400">No stock transfers yet.</td></tr>
                            ) : (
                                transfers.map(t => (
                                    <tr key={t.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                        <td className="px-4 py-3 font-mono font-semibold text-indigo-600 dark:text-indigo-400">{t.transfer_code}</td>
                                        <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{new Date(t.created_at).toLocaleString()}</td>
                                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                                            <span className="inline-flex items-center gap-1.5">
                                                {t.from_location?.name} <ArrowRight size={12} className="text-indigo-500" /> {t.to_location?.name}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3">
                                            {(t.items || []).map((it: any) => `${it.product_name} (×${it.quantity})`).join(', ')}
                                        </td>
                                        <td className="px-4 py-3">
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                                                t.status === 'received'
                                                    ? 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30'
                                                    : t.status === 'in_transit'
                                                        ? 'bg-amber-500/15 text-amber-600 border-amber-500/30'
                                                        : 'bg-slate-500/15 text-slate-500 border-slate-500/30'
                                            }`}>
                                                {t.status.replace('_', ' ')}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                                            {t.status === 'in_transit' && (
                                                <>
                                                    <button
                                                        onClick={() => handleAction(t.id, 'receive')}
                                                        disabled={busyId === t.id}
                                                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                                                    >
                                                        <CheckCircle2 size={12} /> Confirm Received
                                                    </button>
                                                    {isAdminOrEditor && (
                                                        <button
                                                            onClick={() => handleAction(t.id, 'cancel')}
                                                            disabled={busyId === t.id}
                                                            className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-600 text-rose-600 hover:text-white text-[11px] font-semibold inline-flex items-center gap-1"
                                                        >
                                                            <XCircle size={12} /> Cancel
                                                        </button>
                                                    )}
                                                </>
                                            )}
                                            {t.status === 'received' && (
                                                <span className="text-[11px] text-slate-400">By {t.received_by_name}</span>
                                            )}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* NEW TRANSFER MODAL */}
            {showModal && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleCreateTransfer} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
                        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                            <h3 className="text-base font-bold">Dispatch Stock Transfer</h3>
                            <button type="button" onClick={() => setShowModal(false)}><X size={18} /></button>
                        </div>

                        <div className="p-6 overflow-y-auto space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <label className="text-[11px] font-semibold uppercase text-slate-500">From Location *</label>
                                    <select required value={fromLocationId} onChange={e => setFromLocationId(e.target.value)} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs">
                                        {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                                    </select>
                                </div>
                                <div className="space-y-1">
                                    <label className="text-[11px] font-semibold uppercase text-slate-500">To Location *</label>
                                    <select required value={toLocationId} onChange={e => setToLocationId(e.target.value)} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs">
                                        {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                                    </select>
                                </div>
                            </div>

                            <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                    <label className="text-xs font-bold">Items to Transfer</label>
                                    <button type="button" onClick={() => setItems(prev => [...prev, { productId: products[0]?.id || '', quantity: '1' }])} className="text-xs text-indigo-600 font-semibold inline-flex items-center gap-1">
                                        <Plus size={13} /> Add Item
                                    </button>
                                </div>
                                {items.map((row, idx) => (
                                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                                        <select
                                            value={row.productId}
                                            onChange={e => setItems(prev => prev.map((r, i) => i === idx ? { ...r, productId: e.target.value } : r))}
                                            className="col-span-8 px-2.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-xs"
                                        >
                                            {products.map(p => (
                                                <option key={p.id} value={p.id}>
                                                    {p.name} (Avail: {getSourceStock(p.id)} {p.unit})
                                                </option>
                                            ))}
                                        </select>
                                        <input type="number" step="0.01" min="0.01" placeholder="Qty" value={row.quantity} onChange={e => setItems(prev => prev.map((r, i) => i === idx ? { ...r, quantity: e.target.value } : r))} className="col-span-3 px-2.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-xs" />
                                        <button type="button" onClick={() => setItems(prev => prev.filter((_, i) => i !== idx))} className="col-span-1 text-rose-500 flex justify-center"><Trash2 size={14} /></button>
                                    </div>
                                ))}
                            </div>

                            <input type="text" placeholder="Transfer notes (optional)" value={notes} onChange={e => setNotes(e.target.value)} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs" />
                        </div>

                        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                            <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-xl border text-xs font-semibold">Cancel</button>
                            <button type="submit" disabled={saving} className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50">
                                {saving && <Loader2 size={13} className="animate-spin" />}
                                Dispatch Transfer
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
