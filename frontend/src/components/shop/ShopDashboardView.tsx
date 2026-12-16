"use client";

import { useState, useEffect, useCallback } from 'react';
import {
    TrendingUp, Wallet, Receipt, Banknote, QrCode, Users,
    AlertTriangle, Clock, Store, Loader2, RefreshCw
} from 'lucide-react';

interface Props {
    locations: any[];
}

export default function ShopDashboardView({ locations }: Props) {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002';
    const [days, setDays] = useState(30);
    const [locationId, setLocationId] = useState('');
    const [data, setData] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const loadDashboard = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const params = new URLSearchParams({ days: String(days) });
            if (locationId) params.set('locationId', locationId);
            const res = await fetch(`${apiUrl}/api/shop/dashboard?${params.toString()}`, {
                headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json.message || 'Failed to load dashboard');
            setData(json);
        } catch (err: any) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }, [apiUrl, days, locationId]);

    useEffect(() => {
        loadDashboard();
    }, [loadDashboard]);

    if (loading && !data) {
        return <div className="py-16 text-center text-slate-400"><Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-500" />Loading shop analytics...</div>;
    }

    if (error) {
        return <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-300 px-4 py-3 rounded-xl text-xs">{error}</div>;
    }

    if (!data) return null;

    return (
        <div className="space-y-6">
            {/* Filter Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">Shop Sales & Profit Overview</h2>
                    <p className="text-xs text-slate-400">Live sales, true net profit (after expenses), and branch performance</p>
                </div>
                <div className="flex items-center gap-2">
                    <select
                        value={locationId}
                        onChange={e => setLocationId(e.target.value)}
                        className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs"
                    >
                        <option value="">All Branches</option>
                        {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </select>
                    <select
                        value={days}
                        onChange={e => setDays(Number(e.target.value))}
                        className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs"
                    >
                        <option value={7}>Last 7 Days</option>
                        <option value={30}>Last 30 Days</option>
                        <option value={90}>Last 90 Days</option>
                    </select>
                    <button onClick={loadDashboard} className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-indigo-500">
                        <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                    </button>
                </div>
            </div>

            {/* TODAY'S BIG CARDS */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                        <span>Today&apos;s Sales</span>
                        <TrendingUp size={15} className="text-indigo-500" />
                    </div>
                    <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                        Rs. {Math.round(data.today.sales).toLocaleString()}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{data.today.orders} bills today</div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-500/25 rounded-2xl p-4">
                    <div className="flex items-center justify-between text-xs text-emerald-600 dark:text-emerald-400">
                        <span>Today&apos;s Net Profit</span>
                        <Wallet size={15} />
                    </div>
                    <div className={`text-2xl font-bold mt-1 ${data.today.net_profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                        Rs. {Math.round(data.today.net_profit).toLocaleString()}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                        Gross: Rs.{Math.round(data.today.gross_profit).toLocaleString()} − Exp: Rs.{Math.round(data.today.expenses).toLocaleString()}
                    </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                        <span>{days}-Day Net Profit</span>
                        <Receipt size={15} className="text-purple-500" />
                    </div>
                    <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                        Rs. {Math.round(data.period.net_profit).toLocaleString()}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                        Sales: Rs.{Math.round(data.period.sales).toLocaleString()} ({data.period.orders} bills)
                    </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-500/25 rounded-2xl p-4">
                    <div className="flex items-center justify-between text-xs text-amber-600 dark:text-amber-400">
                        <span>Customer Khata Due</span>
                        <Users size={15} />
                    </div>
                    <div className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1">
                        Rs. {Math.round(data.receivables.khata_total).toLocaleString()}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                        Supplier Payable: Rs.{Math.round(data.receivables.supplier_due_total).toLocaleString()}
                    </div>
                </div>
            </div>

            {/* TODAY'S PAYMENT SPLIT */}
            <div className="grid grid-cols-3 gap-3">
                <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/20 rounded-xl p-3 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                        <Banknote size={16} /> Cash Today
                    </div>
                    <span className="font-bold text-sm text-emerald-700 dark:text-emerald-300">Rs. {Math.round(data.today.cash).toLocaleString()}</span>
                </div>
                <div className="bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-500/20 rounded-xl p-3 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                        <QrCode size={16} /> QR / Bank Today
                    </div>
                    <span className="font-bold text-sm text-indigo-700 dark:text-indigo-300">Rs. {Math.round(data.today.qr).toLocaleString()}</span>
                </div>
                <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-500/20 rounded-xl p-3 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
                        <Users size={16} /> Credit (Khata)
                    </div>
                    <span className="font-bold text-sm text-amber-700 dark:text-amber-300">Rs. {Math.round(data.today.credit).toLocaleString()}</span>
                </div>
            </div>

            {/* BRANCH COMPARISON */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 font-bold text-sm flex items-center gap-2">
                    <Store size={15} className="text-indigo-500" />
                    Branch-by-Branch Performance ({days} Days)
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-950/60 text-[11px] uppercase text-slate-500">
                            <tr>
                                <th className="px-4 py-2.5">Location</th>
                                <th className="px-4 py-2.5">Today Sales</th>
                                <th className="px-4 py-2.5">{days}d Sales</th>
                                <th className="px-4 py-2.5">Bills</th>
                                <th className="px-4 py-2.5">Gross Profit</th>
                                <th className="px-4 py-2.5">Expenses</th>
                                <th className="px-4 py-2.5">Net Profit</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {(data.branches || []).map((b: any) => (
                                <tr key={b.location_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">{b.name}</td>
                                    <td className="px-4 py-2.5">Rs. {Math.round(b.today_sales).toLocaleString()}</td>
                                    <td className="px-4 py-2.5 font-semibold">Rs. {Math.round(b.period_sales).toLocaleString()}</td>
                                    <td className="px-4 py-2.5">{b.orders_count}</td>
                                    <td className="px-4 py-2.5 text-emerald-600 dark:text-emerald-400">Rs. {Math.round(b.gross_profit).toLocaleString()}</td>
                                    <td className="px-4 py-2.5 text-rose-500">Rs. {Math.round(b.expenses).toLocaleString()}</td>
                                    <td className={`px-4 py-2.5 font-bold ${b.net_profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                                        Rs. {Math.round(b.net_profit).toLocaleString()}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* TOP PRODUCTS + EXPIRY / DEAD STOCK */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
                    <h3 className="font-bold text-sm text-slate-900 dark:text-white">Top Selling Products ({days}d)</h3>
                    {(data.top_products || []).length === 0 ? (
                        <div className="text-xs text-slate-400 py-4 text-center">No sales yet in this period.</div>
                    ) : (
                        <div className="space-y-2">
                            {data.top_products.map((p: any, idx: number) => (
                                <div key={p.product_id} className="flex items-center justify-between text-xs p-2 rounded-xl bg-slate-50 dark:bg-slate-950/60">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <span className="w-5 h-5 rounded-md bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 font-bold flex items-center justify-center text-[10px]">{idx + 1}</span>
                                        <span className="font-semibold truncate">{p.name}</span>
                                    </div>
                                    <div className="text-right whitespace-nowrap ml-2">
                                        <span className="font-bold text-slate-900 dark:text-white">Rs.{Math.round(p.revenue).toLocaleString()}</span>
                                        <span className="text-slate-400 ml-2">({p.qty} sold)</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-4">
                    <div>
                        <h3 className="font-bold text-sm text-amber-600 dark:text-amber-400 flex items-center gap-1.5 mb-2">
                            <Clock size={15} /> Expiring Soon (Next 30 Days)
                        </h3>
                        {(data.expiring_soon || []).length === 0 ? (
                            <div className="text-xs text-slate-400">No items expiring within 30 days.</div>
                        ) : (
                            <div className="space-y-1.5">
                                {data.expiring_soon.map((item: any) => (
                                    <div key={item.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-500/20">
                                        <span className="font-semibold">{item.name} ({item.stock} {item.unit})</span>
                                        <span className={`font-mono font-bold ${item.is_expired ? 'text-rose-600' : 'text-amber-600'}`}>
                                            {item.is_expired ? 'EXPIRED ' : ''}{item.expiry_date}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                        <h3 className="font-bold text-sm text-rose-600 dark:text-rose-400 flex items-center gap-1.5 mb-2">
                            <AlertTriangle size={15} /> Dead Stock (0 Sales in {days}d)
                        </h3>
                        {(data.dead_stock || []).length === 0 ? (
                            <div className="text-xs text-slate-400">Great! No dead stock detected.</div>
                        ) : (
                            <div className="space-y-1.5 max-h-40 overflow-y-auto">
                                {data.dead_stock.map((item: any) => (
                                    <div key={item.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-slate-50 dark:bg-slate-950/60">
                                        <span className="font-medium truncate">{item.name} ({item.stock} {item.unit})</span>
                                        <span className="text-slate-500 whitespace-nowrap ml-2">Cost: Rs.{Math.round(item.stock_value).toLocaleString()}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
