"use client";

import { useState } from 'react';
import { Printer, X } from 'lucide-react';
import { generateCode128Svg } from './shopImageAndBarcode';

interface Props {
    product: {
        name: string;
        product_code?: string;
        barcode?: string;
        sku?: string;
        selling_price: number;
    };
    storeName?: string | null;
    onClose: () => void;
}

export default function PrintBarcodeModal({ product, storeName, onClose }: Props) {
    const [qty, setQty] = useState<number>(10);
    const codeValue = product.product_code || product.barcode || product.sku || 'PRD-1001';
    const barcodeSvg = generateCode128Svg(codeValue, 46);

    const handlePrint = () => {
        const count = Math.max(1, Math.min(500, Number(qty) || 1));
        const labelHtml = `
            <div class="label">
                <div class="store">${(storeName || 'Shop').replace(/</g, '&lt;')}</div>
                <div class="name">${product.name.replace(/</g, '&lt;')}</div>
                <div class="barcode">${barcodeSvg}</div>
                <div class="code">${codeValue.replace(/</g, '&lt;')}</div>
                <div class="price">Rs. ${Number(product.selling_price || 0).toLocaleString()}</div>
            </div>
        `;

        const win = window.open('', '_blank', 'width=850,height=700');
        if (!win) return;

        win.document.write(`
            <!DOCTYPE html>
            <html>
            <head>
                <title>Print Labels - ${codeValue}</title>
                <style>
                    * { box-sizing: border-box; margin: 0; padding: 0; }
                    body { font-family: Arial, sans-serif; padding: 10px; background: #fff; color: #000; }
                    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(175px, 1fr)); gap: 8px; }
                    .label {
                        border: 1px dashed #cbd5e1;
                        border-radius: 6px;
                        padding: 8px 10px;
                        text-align: center;
                        page-break-inside: avoid;
                        break-inside: avoid;
                    }
                    .store { font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #475569; margin-bottom: 2px; }
                    .name { font-size: 11px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-bottom: 5px; }
                    .barcode { width: 100%; height: 42px; margin: 0 auto 3px; }
                    .barcode svg { width: 100%; height: 42px; display: block; }
                    .code { font-family: monospace; font-size: 11px; font-weight: 700; letter-spacing: 1px; margin-bottom: 2px; }
                    .price { font-size: 12px; font-weight: 800; color: #000; }
                    @media print {
                        body { padding: 0; }
                        .label { border: 1px solid #e2e8f0; }
                    }
                </style>
            </head>
            <body>
                <div class="grid">${Array.from({ length: count }).map(() => labelHtml).join('')}</div>
                <script>window.onload = function() { window.print(); };</script>
            </body>
            </html>
        `);
        win.document.close();
    };

    return (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <div>
                        <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <Printer size={16} className="text-indigo-500" />
                            Print Product Barcode Stickers
                        </h3>
                        <p className="text-xs text-slate-400">Attach to products &amp; scan directly in POS Billing</p>
                    </div>
                    <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X size={18} /></button>
                </div>

                <div className="p-6 space-y-5">
                    {/* Sticker Preview */}
                    <div className="bg-white text-slate-900 border-2 border-dashed border-slate-300 rounded-xl p-4 text-center max-w-[240px] mx-auto shadow-xs">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                            {storeName || 'Shop'}
                        </div>
                        <div className="text-xs font-bold truncate my-1">{product.name}</div>
                        <div className="my-1" dangerouslySetInnerHTML={{ __html: barcodeSvg }} />
                        <div className="font-mono text-xs font-bold tracking-wider text-slate-800">{codeValue}</div>
                        <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                            Rs. {Number(product.selling_price || 0).toLocaleString()}
                        </div>
                    </div>

                    {/* Quantity Selector */}
                    <div className="space-y-2">
                        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase block">
                            Choose Quantity to Print
                        </label>
                        <div className="flex items-center gap-2">
                            {[1, 10, 24, 50].map(preset => (
                                <button
                                    key={preset}
                                    type="button"
                                    onClick={() => setQty(preset)}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                                        qty === preset
                                            ? 'bg-indigo-600 text-white border-indigo-600'
                                            : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                    }`}
                                >
                                    {preset}
                                </button>
                            ))}
                            <input
                                type="number"
                                min={1}
                                max={500}
                                value={qty}
                                onChange={e => setQty(Math.max(1, parseInt(e.target.value || '1', 10)))}
                                className="w-20 px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-bold text-center text-slate-900 dark:text-white"
                            />
                        </div>
                    </div>
                </div>

                <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                    <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={handlePrint}
                        className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                        <Printer size={14} />
                        Print {qty} Label{qty === 1 ? '' : 's'}
                    </button>
                </div>
            </div>
        </div>
    );
}
