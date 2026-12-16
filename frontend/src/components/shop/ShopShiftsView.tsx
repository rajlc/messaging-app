"use client";

import { useState, useEffect, useCallback } from 'react';
import { Calculator, PlayCircle, StopCircle, Loader2, CheckCircle2, AlertTriangle, X } from 'lucide-react';

interface Props {
    locations: any[];
}

export default function ShopShiftsView({ locations }: Props) {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002';
    const [shifts, setShifts] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    // Open Shift Modal
    const [showOpenModal, setShowOpenModal] = useState(false);
    const [locationId, setLocationId] = useState('');
    const [openingCash, setOpeningCash] = useState('0');
    const [openNotes, setOpenNotes] = useState('');
    const [busy, setBusy] = useState(false);

    // Close Shift Modal
    const [closingShift, setClosingShift] = useState<any | null>(null);
    const [actualCash, setActualCash] = useState('');
    const [closeNotes, setCloseNotes] = useState('');

    const authHeaders = () => ({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${localStorage.getItem('token')}`,
    });

    const loadShifts = useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetch(`${apiUrl}/api/shop/shifts`, { headers: authHeaders() });
            if (res.ok) setShifts(await res.json());
        } catch (err: any) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }, [apiUrl]);

    useEffect(() => {
        loadShifts();
    }, [loadShifts]);

    const handleOpenShift = async (e: React.FormEvent) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            const res = await fetch(`${apiUrl}/api/shop/shifts/open`, {
                method: 'POST',
                headers: authHeaders(),
                body: JSON.stringify({
                    locationId: locationId || locations[0]?.id,
                    openingCash: Number(openingCash || 0),
                    notes: openNotes,
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to open shift');
            setShowOpenModal(false);
            setOpeningCash('0');
            setOpenNotes('');
            await loadShifts();
        } catch (err: any) {
            setError(err.message);
        } finally {
            setBusy(false);
        }
    };

    const handleCloseShift = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!closingShift) return;
        setBusy(true);
        setError('');
        try {
            const res = await fetch(`${apiUrl}/api/shop/shifts/${closingShift.id}/close`, {
                method: 'POST',
                headers: authHeaders(),
                body: JSON.stringify({
                    actualCash: Number(actualCash || 0),
                    notes: closeNotes,
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to close shift');
            setClosingShift(null);
            setActualCash('');
            setCloseNotes('');
            await loadShifts();
        } catch (err: any) {
            setError(err.message);
        } finally {
            setBusy(false);
        }
    };

    const openShifts = shifts.filter(s => s.status === 'open');

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <Calculator size={16} className="text-indigo-500" />
                        Cashier Shift & Day Closing (Cash Drawer Audit)
                    </h2>
                    <p className="text-xs text-slate-400">
                        Compare Opening Cash + Cash Sales − Cash Expenses against actual counted cash in the drawer
                    </p>
                </div>
                <button
                    onClick={() => {
                        const firstBranch = locations.find(l => l.type === 'branch') || locations[0];
                        setLocationId(firstBranch?.id || '');
                        setShowOpenModal(true);
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                    <PlayCircle size={15} /> Open New Shift
                </button>
            </div>

            {error && <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-300 px-4 py-2.5 rounded-xl text-xs">{error}</div>}

            {/* Active Open Shifts */}
            {openShifts.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {openShifts.map(s => (
                        <div key={s.id} className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/30 rounded-2xl p-4 flex items-center justify-between gap-4">
                            <div>
                                <div className="flex items-center gap-2">
                                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                    <span className="font-bold text-sm text-slate-900 dark:text-white">{s.location?.name} — Active Shift</span>
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                    Cashier: <strong>{s.cashier_name}</strong> • Opened: {new Date(s.opened_at).toLocaleString()}
                                </div>
                                <div className="text-xs text-emerald-700 dark:text-emerald-300 font-semibold mt-0.5">
                                    Opening Cash: Rs. {Number(s.opening_cash || 0).toLocaleString()}
                                </div>
                            </div>
                            <button
                                onClick={() => { setClosingShift(s); setActualCash(''); setCloseNotes(''); }}
                                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                            >
                                <StopCircle size={14} /> Close Shift
                            </button>
                        </div>
                    ))}
                </div>
            )}

            {/* Shift History Table */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-950/60 text-[11px] uppercase text-slate-500">
                            <tr>
                                <th className="px-4 py-3">Branch</th>
                                <th className="px-4 py-3">Cashier</th>
                                <th className="px-4 py-3">Opened / Closed</th>
                                <th className="px-4 py-3">Opening</th>
                                <th className="px-4 py-3">Expected</th>
                                <th className="px-4 py-3">Actual</th>
                                <th className="px-4 py-3">Difference</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {loading ? (
                                <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin mx-auto" /></td></tr>
                            ) : shifts.length === 0 ? (
                                <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-400">No shifts recorded yet. Click <strong>Open New Shift</strong> when starting your counter.</td></tr>
                            ) : (
                                shifts.map(s => {
                                    const diff = Number(s.cash_difference || 0);
                                    return (
                                        <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                            <td className="px-4 py-3 font-semibold">{s.location?.name || '-'}</td>
                                            <td className="px-4 py-3">{s.cashier_name}</td>
                                            <td className="px-4 py-3 text-slate-500">
                                                <div>In: {new Date(s.opened_at).toLocaleString()}</div>
                                                {s.closed_at && <div>Out: {new Date(s.closed_at).toLocaleString()}</div>}
                                            </td>
                                            <td className="px-4 py-3">Rs. {Number(s.opening_cash || 0).toLocaleString()}</td>
                                            <td className="px-4 py-3">{s.status === 'closed' ? `Rs. ${Number(s.expected_cash || 0).toLocaleString()}` : '-'}</td>
                                            <td className="px-4 py-3 font-semibold">{s.status === 'closed' ? `Rs. ${Number(s.actual_cash || 0).toLocaleString()}` : '-'}</td>
                                            <td className="px-4 py-3">
                                                {s.status === 'open' ? (
                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600">OPEN</span>
                                                ) : diff === 0 ? (
                                                    <span className="inline-flex items-center gap-1 text-emerald-600 font-bold"><CheckCircle2 size={12} /> Matched</span>
                                                ) : (
                                                    <span className={`inline-flex items-center gap-1 font-bold ${diff < 0 ? 'text-rose-600' : 'text-amber-600'}`}>
                                                        <AlertTriangle size={12} /> {diff > 0 ? `+Rs.${diff.toLocaleString()} Excess` : `-Rs.${Math.abs(diff).toLocaleString()} Short`}
                                                    </span>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* OPEN SHIFT MODAL */}
            {showOpenModal && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleOpenShift} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
                        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                            <h3 className="font-bold text-base">Open Cashier Shift</h3>
                            <button type="button" onClick={() => setShowOpenModal(false)}><X size={18} /></button>
                        </div>
                        <div className="p-6 space-y-3">
                            <select value={locationId} onChange={e => setLocationId(e.target.value)} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm">
                                {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                            </select>
                            <input type="number" step="0.01" required placeholder="Opening Cash in Drawer (Rs.)" value={openingCash} onChange={e => setOpeningCash(e.target.value)} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                            <input type="text" placeholder="Notes (optional)" value={openNotes} onChange={e => setOpenNotes(e.target.value)} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                        </div>
                        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                            <button type="button" onClick={() => setShowOpenModal(false)} className="px-4 py-2 rounded-xl border text-xs font-semibold">Cancel</button>
                            <button type="submit" disabled={busy} className="px-5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold">Start Shift</button>
                        </div>
                    </form>
                </div>
            )}

            {/* CLOSE SHIFT MODAL */}
            {closingShift && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleCloseShift} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
                        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                            <div>
                                <h3 className="font-bold text-base">Close Shift & Audit Cash</h3>
                                <p className="text-xs text-slate-400">{closingShift.location?.name} • Opened with Rs.{closingShift.opening_cash}</p>
                            </div>
                            <button type="button" onClick={() => setClosingShift(null)}><X size={18} /></button>
                        </div>
                        <div className="p-6 space-y-3">
                            <label className="text-xs font-semibold text-slate-500 uppercase block">Counted Physical Cash in Drawer (Rs.) *</label>
                            <input type="number" step="0.01" required placeholder="Enter counted cash..." value={actualCash} onChange={e => setActualCash(e.target.value)} className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold" />
                            <input type="text" placeholder="Closing remarks (optional)" value={closeNotes} onChange={e => setCloseNotes(e.target.value)} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                        </div>
                        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                            <button type="button" onClick={() => setClosingShift(null)} className="px-4 py-2 rounded-xl border text-xs font-semibold">Cancel</button>
                            <button type="submit" disabled={busy} className="px-5 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold">Close & Calculate Audit</button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
