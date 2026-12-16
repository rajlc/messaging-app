"use client";

import { useState, useRef } from 'react';
import { Camera, Upload, Sparkles, Trash2, Loader2, CheckCircle2, X, AlertCircle } from 'lucide-react';
import { compressImageToBase64 } from './shopImageAndBarcode';

interface Props {
    locations: any[];
    onSaved: () => void;
    onClose: () => void;
}

interface ScannedRow {
    id: string;
    previewUrl: string;
    image_url: string;
    sizeKb: number;
    product_code: string;
    name: string;
    brand: string;
    category: string;
    unit: string;
    barcode: string;
    cost_price: string;
    selling_price: string;
    opening_stock: string;
    location_id: string;
    expiry_date: string;
    note: string;
}

export default function BulkAiSnapModal({ locations, onSaved, onClose }: Props) {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002';
    const galleryInputRef = useRef<HTMLInputElement>(null);
    const cameraInputRef = useRef<HTMLInputElement>(null);

    const [rows, setRows] = useState<ScannedRow[]>([]);
    const [scanningProgress, setScanningProgress] = useState<{ current: number; total: number } | null>(null);
    const [savingAll, setSavingAll] = useState(false);
    const [error, setError] = useState('');

    const authHeaders = () => ({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${localStorage.getItem('token')}`,
    });

    const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const fileList = e.target.files;
        if (!fileList || fileList.length === 0) return;
        const files = Array.from(fileList);
        e.target.value = '';

        setError('');
        setScanningProgress({ current: 0, total: files.length });

        const defaultLocId = locations[0]?.id || '';

        for (let i = 0; i < files.length; i++) {
            setScanningProgress({ current: i + 1, total: files.length });
            try {
                // Compress photo client-side (<60 KB) for low MB storage & fast AI scan
                const { dataUrl, mimeType, sizeKb } = await compressImageToBase64(files[i], 600, 0.72);

                const res = await fetch(`${apiUrl}/api/shop/ai/scan-product`, {
                    method: 'POST',
                    headers: authHeaders(),
                    body: JSON.stringify({ imageBase64: dataUrl, mimeType }),
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.message || 'Scan failed');

                const p = data.product || {};
                setRows(prev => [
                    ...prev,
                    {
                        id: `${Date.now()}-${Math.random()}`,
                        previewUrl: p.image_url || dataUrl,
                        image_url: p.image_url || '',
                        sizeKb,
                        product_code: '', // Auto-generated unique PRD-XXXX on save if left blank
                        name: p.name || '',
                        brand: p.brand || '',
                        category: p.category || 'General',
                        unit: p.unit || 'pcs',
                        barcode: p.barcode || '',
                        cost_price: '',
                        selling_price: p.selling_price ? String(p.selling_price) : '',
                        opening_stock: '1',
                        location_id: defaultLocId,
                        expiry_date: p.expiry_date || '',
                        note: data.confidence_note || '',
                    },
                ]);
            } catch (err: any) {
                setError(`Photo ${i + 1}: ${err.message}`);
            }
        }

        setScanningProgress(null);
    };

    const updateRow = (id: string, field: keyof ScannedRow, value: string) => {
        setRows(prev => prev.map(r => (r.id === id ? { ...r, [field]: value } : r)));
    };

    const removeRow = (id: string) => {
        setRows(prev => prev.filter(r => r.id !== id));
    };

    const handleSaveAll = async () => {
        const validRows = rows.filter(r => r.name.trim());
        if (validRows.length === 0) {
            setError('Please enter a Product Name for at least one item.');
            return;
        }
        setSavingAll(true);
        setError('');
        try {
            for (const row of validRows) {
                const res = await fetch(`${apiUrl}/api/shop/products`, {
                    method: 'POST',
                    headers: authHeaders(),
                    body: JSON.stringify({
                        product_code: row.product_code.trim() || undefined,
                        name: row.name.trim(),
                        brand: row.brand.trim(),
                        category: row.category.trim() || 'General',
                        unit: row.unit || 'pcs',
                        barcode: row.barcode.trim(),
                        cost_price: Number(row.cost_price || 0),
                        selling_price: Number(row.selling_price || 0),
                        opening_stock: Number(row.opening_stock || 0),
                        location_id: row.location_id || locations[0]?.id,
                        expiry_date: row.expiry_date || undefined,
                        image_url: row.image_url || '',
                    }),
                });
                const data = await res.json();
                if (!res.ok) throw new Error(`"${row.name}": ${data.message || 'Save failed'}`);
            }
            onSaved();
            onClose();
        } catch (err: any) {
            setError(err.message);
        } finally {
            setSavingAll(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-5xl max-h-[92vh] overflow-hidden flex flex-col">
                {/* Header */}
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-purple-600/10 to-indigo-600/10">
                    <div>
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <Sparkles size={18} className="text-purple-500" />
                            AI Snap Products (Multi-Photo Bulk Scanner)
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                            Capture or upload multiple store product photos at once — auto-compressed (&lt;60 KB), scanned one-by-one, and saved with photos for POS!
                        </p>
                    </div>
                    <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X size={20} /></button>
                </div>

                {/* Upload / Camera Bar */}
                <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3 bg-slate-50/70 dark:bg-slate-950/50">
                    <input ref={galleryInputRef} type="file" accept="image/*" multiple onChange={handleFilesSelected} className="hidden" />
                    <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" onChange={handleFilesSelected} className="hidden" />

                    <button
                        type="button"
                        onClick={() => galleryInputRef.current?.click()}
                        disabled={!!scanningProgress}
                        className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-60"
                    >
                        <Upload size={15} />
                        Upload Multiple Photos
                    </button>

                    <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        disabled={!!scanningProgress}
                        className="px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-purple-400 text-xs font-semibold flex items-center gap-2 disabled:opacity-60"
                    >
                        <Camera size={15} className="text-purple-500" />
                        Take Camera Photo
                    </button>

                    {scanningProgress && (
                        <div className="flex items-center gap-2 text-xs font-semibold text-purple-600 dark:text-purple-400">
                            <Loader2 size={15} className="animate-spin" />
                            AI Scanning photo {scanningProgress.current} of {scanningProgress.total}...
                        </div>
                    )}
                </div>

                {error && (
                    <div className="mx-6 mt-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-300 px-4 py-2.5 rounded-xl text-xs flex items-center gap-2">
                        <AlertCircle size={15} className="shrink-0" />
                        <span>{error}</span>
                    </div>
                )}

                {/* Scanned Products Editable List */}
                <div className="flex-1 overflow-y-auto p-6 space-y-4">
                    {rows.length === 0 && !scanningProgress ? (
                        <div className="py-16 text-center text-slate-400 space-y-2">
                            <Camera size={36} className="mx-auto text-purple-400 opacity-70" />
                            <div className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                                Ready to scan your store products!
                            </div>
                            <p className="text-xs max-w-md mx-auto">
                                Select 1 or 20 product photos at once. AI will detect every product one by one, save a compressed photo for POS Billing, and auto-generate a unique Product ID for each item.
                            </p>
                        </div>
                    ) : (
                        rows.map((row, idx) => (
                            <div key={row.id} className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row gap-4">
                                {/* Compressed Photo Preview */}
                                <div className="w-full md:w-28 shrink-0 flex flex-col items-center gap-1.5">
                                    <img
                                        src={row.previewUrl}
                                        alt={row.name || 'Product'}
                                        className="w-24 h-24 object-cover rounded-xl border border-slate-200 dark:border-slate-700 bg-white"
                                    />
                                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                                        #{idx + 1} • {row.sizeKb} KB
                                    </span>
                                </div>

                                {/* All Editable Fields */}
                                <div className="flex-1 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                    <div className="col-span-2">
                                        <label className="text-[10px] font-semibold uppercase text-slate-400">Product Name *</label>
                                        <input type="text" value={row.name} onChange={e => updateRow(row.id, 'name', e.target.value)} className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs" />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-semibold uppercase text-slate-400">Product ID (Auto)</label>
                                        <input type="text" placeholder="Auto PRD-XXXX" value={row.product_code} onChange={e => updateRow(row.id, 'product_code', e.target.value)} className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-mono" />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-semibold uppercase text-slate-400">Brand</label>
                                        <input type="text" value={row.brand} onChange={e => updateRow(row.id, 'brand', e.target.value)} className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs" />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-semibold uppercase text-slate-400">Category</label>
                                        <input type="text" value={row.category} onChange={e => updateRow(row.id, 'category', e.target.value)} className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs" />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-semibold uppercase text-slate-400">Unit</label>
                                        <select value={row.unit} onChange={e => updateRow(row.id, 'unit', e.target.value)} className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs">
                                            <option value="pcs">pcs</option>
                                            <option value="kg">kg</option>
                                            <option value="ltr">ltr</option>
                                            <option value="pack">pack</option>
                                            <option value="box">box</option>
                                            <option value="dozen">dozen</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-semibold uppercase text-slate-400">Cost Price (Rs.)</label>
                                        <input type="number" step="0.01" value={row.cost_price} onChange={e => updateRow(row.id, 'cost_price', e.target.value)} placeholder="0" className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs" />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-semibold uppercase text-slate-400">Selling Price (Rs.)</label>
                                        <input type="number" step="0.01" value={row.selling_price} onChange={e => updateRow(row.id, 'selling_price', e.target.value)} placeholder="0" className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold" />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-semibold uppercase text-slate-400">Opening Qty</label>
                                        <input type="number" step="0.01" value={row.opening_stock} onChange={e => updateRow(row.id, 'opening_stock', e.target.value)} className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs" />
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-semibold uppercase text-slate-400">Location</label>
                                        <select value={row.location_id} onChange={e => updateRow(row.id, 'location_id', e.target.value)} className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs">
                                            {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                                        </select>
                                    </div>
                                    <div>
                                        <label className="text-[10px] font-semibold uppercase text-slate-400">Expiry Date</label>
                                        <input type="date" value={row.expiry_date} onChange={e => updateRow(row.id, 'expiry_date', e.target.value)} className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-[11px]" />
                                    </div>
                                    <div className="flex items-end justify-end">
                                        <button
                                            type="button"
                                            onClick={() => removeRow(row.id)}
                                            className="px-2.5 py-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-xs font-semibold inline-flex items-center gap-1"
                                        >
                                            <Trash2 size={13} /> Remove
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ))
                    )}
                </div>

                {/* Footer */}
                <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-xs text-slate-500">
                        {rows.length} product{rows.length === 1 ? '' : 's'} ready to save
                    </span>
                    <div className="flex gap-2">
                        <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold">
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={handleSaveAll}
                            disabled={savingAll || rows.length === 0 || !!scanningProgress}
                            className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                        >
                            {savingAll ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                            Save All Products ({rows.length})
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
