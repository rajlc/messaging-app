"use client";

import { useState } from 'react';
import { Sparkles, Send, Loader2, Clock, AlertTriangle, ArrowRightLeft, RefreshCw, Bot } from 'lucide-react';

const QUICK_PROMPTS = [
    'Aaja kati sales ra net profit bhayo?',
    'Which products are low in stock right now?',
    'Compare my branches sales and profit',
    'Who owes me the most Khata (Udharo)?',
    'What are my top 5 selling products?',
];

export default function ShopAiAssistantView() {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002';

    // Chat state
    const [messages, setMessages] = useState<Array<{ role: 'user' | 'ai'; text: string }>>([
        {
            role: 'ai',
            text: 'Namaste! Ask me anything about your shop — today’s sales, profit, low stock, branch comparison, or Khata dues (in English or Nepali).',
        },
    ]);
    const [question, setQuestion] = useState('');
    const [asking, setAsking] = useState(false);

    // Rescue Insights state
    const [rescue, setRescue] = useState<any>(null);
    const [loadingRescue, setLoadingRescue] = useState(false);
    const [error, setError] = useState('');

    const authHeaders = () => ({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${localStorage.getItem('token')}`,
    });

    const sendQuestion = async (qText?: string) => {
        const finalQ = (qText ?? question).trim();
        if (!finalQ || asking) return;

        setError('');
        setQuestion('');
        setMessages(prev => [...prev, { role: 'user', text: finalQ }]);
        setAsking(true);

        try {
            const res = await fetch(`${apiUrl}/api/shop/ai/ask`, {
                method: 'POST',
                headers: authHeaders(),
                body: JSON.stringify({ question: finalQ }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'AI request failed');
            setMessages(prev => [...prev, { role: 'ai', text: data.answer || 'No response.' }]);
        } catch (err: any) {
            setMessages(prev => [...prev, { role: 'ai', text: `⚠️ ${err.message}` }]);
        } finally {
            setAsking(false);
        }
    };

    const loadRescueInsights = async () => {
        setLoadingRescue(true);
        setError('');
        try {
            const res = await fetch(`${apiUrl}/api/shop/ai/rescue-insights`, { headers: authHeaders() });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to generate rescue plan');
            setRescue(data);
        } catch (err: any) {
            setError(err.message);
        } finally {
            setLoadingRescue(false);
        }
    };

    return (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* LEFT: AI "ASK YOUR SHOP" CHAT */}
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col overflow-hidden h-[580px]">
                <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2.5 bg-gradient-to-r from-indigo-600/10 to-purple-600/10">
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-600 to-purple-600 text-white flex items-center justify-center">
                        <Bot size={16} />
                    </div>
                    <div>
                        <h3 className="font-bold text-sm text-slate-900 dark:text-white">AI &ldquo;Ask Your Shop&rdquo; Assistant</h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Private to your store only • Speaks English &amp; Nepali</p>
                    </div>
                </div>

                {/* Quick Chips */}
                <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap gap-1.5">
                    {QUICK_PROMPTS.map(p => (
                        <button
                            key={p}
                            onClick={() => sendQuestion(p)}
                            disabled={asking}
                            className="text-[11px] px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-500/15 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30 transition"
                        >
                            {p}
                        </button>
                    ))}
                </div>

                {/* Messages */}
                <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {messages.map((m, idx) => (
                        <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                            <div
                                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs whitespace-pre-wrap leading-relaxed ${
                                    m.role === 'user'
                                        ? 'bg-indigo-600 text-white'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                                }`}
                            >
                                {m.text}
                            </div>
                        </div>
                    ))}
                    {asking && (
                        <div className="flex justify-start">
                            <div className="bg-slate-100 dark:bg-slate-800 rounded-2xl px-3.5 py-2.5 text-xs text-slate-500 flex items-center gap-2">
                                <Loader2 size={13} className="animate-spin text-indigo-500" />
                                Checking your live store numbers...
                            </div>
                        </div>
                    )}
                </div>

                {/* Input */}
                <form
                    onSubmit={e => { e.preventDefault(); sendQuestion(); }}
                    className="p-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2"
                >
                    <input
                        type="text"
                        value={question}
                        onChange={e => setQuestion(e.target.value)}
                        placeholder="Ask anything (e.g. Aaja kati faida bhayo?)..."
                        className="flex-1 px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                    />
                    <button
                        type="submit"
                        disabled={asking || !question.trim()}
                        className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                    >
                        <Send size={13} /> Ask
                    </button>
                </form>
            </div>

            {/* RIGHT: AI EXPIRY, DEAD-STOCK & WAREHOUSE RESCUE */}
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col gap-4 h-[580px] overflow-y-auto">
                <div className="flex items-center justify-between gap-2">
                    <div>
                        <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                            <Sparkles size={15} className="text-amber-500" />
                            AI Expiry &amp; Dead-Stock Rescue
                        </h3>
                        <p className="text-[11px] text-slate-400">Smart clearance offers &amp; warehouse-to-branch transfers</p>
                    </div>
                    <button
                        onClick={loadRescueInsights}
                        disabled={loadingRescue}
                        className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                    >
                        {loadingRescue ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                        {rescue ? 'Refresh' : 'Analyze Store'}
                    </button>
                </div>

                {error && <div className="bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 text-xs px-3 py-2 rounded-xl">{error}</div>}

                {!rescue && !loadingRescue && (
                    <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-slate-400 space-y-2">
                        <Sparkles size={28} className="text-indigo-400 opacity-70" />
                        <p className="text-xs max-w-xs">
                            Click <strong>Analyze Store</strong> to get AI-powered bundle discount ideas for expiring or dead stock, plus branch restock transfer alerts.
                        </p>
                    </div>
                )}

                {rescue && (
                    <div className="space-y-4">
                        {/* AI Action Plan */}
                        <div className="bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-500/30 rounded-xl p-3.5">
                            <div className="text-xs font-bold text-indigo-700 dark:text-indigo-300 mb-1.5">AI Recommended Action Plan</div>
                            <div className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                                {rescue.ai_plan}
                            </div>
                        </div>

                        {/* Warehouse -> Branch Transfer Alerts */}
                        {(rescue.transfer_opportunities || []).length > 0 && (
                            <div className="space-y-1.5">
                                <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                                    <ArrowRightLeft size={13} /> Smart Branch Transfer Alerts
                                </div>
                                {rescue.transfer_opportunities.map((t: any, i: number) => (
                                    <div key={i} className="text-xs p-2.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-500/20">
                                        <strong>{t.product_name}</strong>: {t.branch_name} has only <strong>{t.branch_qty}</strong> left — {t.warehouse_name} has <strong>{t.warehouse_qty}</strong>.
                                    </div>
                                ))}
                            </div>
                        )}

                        {/* Expiring Soon */}
                        {(rescue.expiring_soon || []).length > 0 && (
                            <div className="space-y-1.5">
                                <div className="text-xs font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                                    <Clock size={13} /> Expiring Within 30 Days ({rescue.expiring_soon.length})
                                </div>
                                {rescue.expiring_soon.map((it: any) => (
                                    <div key={it.id} className="flex justify-between text-xs p-2 rounded-lg bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-500/20">
                                        <span className="font-medium">{it.name} ({it.stock} {it.unit})</span>
                                        <span className="font-mono font-bold text-amber-600">{it.expiry_date}</span>
                                    </div>
                                ))}
                            </div>
                        )}

                        {/* Dead Stock */}
                        {(rescue.dead_stock || []).length > 0 && (
                            <div className="space-y-1.5">
                                <div className="text-xs font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                                    <AlertTriangle size={13} /> Dead Stock — 0 Sales in 30 Days ({rescue.dead_stock.length})
                                </div>
                                {rescue.dead_stock.map((it: any) => (
                                    <div key={it.id} className="flex justify-between text-xs p-2 rounded-lg bg-slate-50 dark:bg-slate-950/60">
                                        <span className="font-medium">{it.name} ({it.stock} {it.unit})</span>
                                        <span className="text-slate-500">Rs.{Math.round(it.stock_value).toLocaleString()}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
