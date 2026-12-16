"use client";

import { useState, useEffect, useCallback } from 'react';
import { Users, Wallet, Plus, Trash2, Loader2, X, CheckCircle2, Receipt, Phone } from 'lucide-react';

interface Props {
    locations: any[];
    isAdminOrEditor: boolean;
}

const EXPENSE_CATEGORIES = ['Rent', 'Electricity', 'Staff Salary', 'Tea / Snacks', 'Transport', 'Packaging', 'Maintenance', 'Other'];

export default function ShopKhataExpensesView({ locations, isAdminOrEditor }: Props) {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002';
    const [customers, setCustomers] = useState<any[]>([]);
    const [expenses, setExpenses] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    // Receive Khata Payment Modal
    const [payCustomer, setPayCustomer] = useState<any | null>(null);
    const [payAmount, setPayAmount] = useState('');
    const [payMethod, setPayMethod] = useState('cash');
    const [payNotes, setPayNotes] = useState('');
    const [savingPay, setSavingPay] = useState(false);

    // Add Customer Modal
    const [showCustModal, setShowCustModal] = useState(false);
    const [custForm, setCustForm] = useState({ name: '', phone: '', address: '' });

    // Add Expense Form
    const [expForm, setExpForm] = useState({
        locationId: '',
        category: 'Tea / Snacks',
        amount: '',
        paymentMethod: 'cash',
        notes: '',
    });
    const [savingExp, setSavingExp] = useState(false);

    const authHeaders = () => ({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${localStorage.getItem('token')}`,
    });

    const loadAll = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const [kRes, eRes] = await Promise.all([
                fetch(`${apiUrl}/api/shop/khata`, { headers: authHeaders() }),
                fetch(`${apiUrl}/api/shop/expenses`, { headers: authHeaders() }),
            ]);
            if (kRes.ok) {
                const kData = await kRes.json();
                setCustomers(kData.customers || []);
            }
            if (eRes.ok) setExpenses(await eRes.json());
        } catch (err: any) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }, [apiUrl]);

    useEffect(() => {
        loadAll();
    }, [loadAll]);

    const handleReceivePayment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!payCustomer) return;
        setSavingPay(true);
        setError('');
        try {
            const res = await fetch(`${apiUrl}/api/shop/khata/${payCustomer.id}/payment`, {
                method: 'POST',
                headers: authHeaders(),
                body: JSON.stringify({
                    amount: Number(payAmount),
                    paymentMethod: payMethod,
                    notes: payNotes,
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to record payment');
            setPayCustomer(null);
            setPayAmount('');
            setPayNotes('');
            await loadAll();
        } catch (err: any) {
            setError(err.message);
        } finally {
            setSavingPay(false);
        }
    };

    const handleAddCustomer = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            const res = await fetch(`${apiUrl}/api/shop/customers`, {
                method: 'POST',
                headers: authHeaders(),
                body: JSON.stringify(custForm),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to add customer');
            setShowCustModal(false);
            setCustForm({ name: '', phone: '', address: '' });
            await loadAll();
        } catch (err: any) {
            setError(err.message);
        }
    };

    const handleAddExpense = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!expForm.amount || Number(expForm.amount) <= 0) return;
        setSavingExp(true);
        setError('');
        try {
            const res = await fetch(`${apiUrl}/api/shop/expenses`, {
                method: 'POST',
                headers: authHeaders(),
                body: JSON.stringify({
                    locationId: expForm.locationId || undefined,
                    category: expForm.category,
                    amount: Number(expForm.amount),
                    paymentMethod: expForm.paymentMethod,
                    notes: expForm.notes,
                }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to add expense');
            setExpForm(prev => ({ ...prev, amount: '', notes: '' }));
            await loadAll();
        } catch (err: any) {
            setError(err.message);
        } finally {
            setSavingExp(false);
        }
    };

    const handleDeleteExpense = async (id: string) => {
        if (!confirm('Delete this expense entry?')) return;
        try {
            const res = await fetch(`${apiUrl}/api/shop/expenses/${id}`, {
                method: 'DELETE',
                headers: authHeaders(),
            });
            if (!res.ok) throw new Error('Failed to delete expense');
            await loadAll();
        } catch (err: any) {
            setError(err.message);
        }
    };

    const totalUdharo = customers.reduce((s, c) => s + Number(c.credit_balance || 0), 0);
    const totalExpenses = expenses.reduce((s, e) => s + Number(e.amount || 0), 0);

    return (
        <div className="space-y-6">
            {error && <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-300 px-4 py-2.5 rounded-xl text-xs">{error}</div>}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* LEFT: CUSTOMER KHATA (UDHARO) */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
                    <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                        <div>
                            <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                                <Users size={16} className="text-amber-500" />
                                Customer Khata (Udharo Book)
                            </h3>
                            <p className="text-[11px] text-slate-400">
                                Total Receivable: <strong className="text-amber-600 dark:text-amber-400">Rs. {Math.round(totalUdharo).toLocaleString()}</strong>
                            </p>
                        </div>
                        <button
                            onClick={() => setShowCustModal(true)}
                            className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                        >
                            <Plus size={13} /> Add Customer
                        </button>
                    </div>

                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[460px] overflow-y-auto">
                        {loading ? (
                            <div className="py-10 text-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin mx-auto" /></div>
                        ) : customers.length === 0 ? (
                            <div className="py-10 text-center text-xs text-slate-400">No Khata customers yet.</div>
                        ) : (
                            customers.map(c => (
                                <div key={c.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                    <div className="min-w-0">
                                        <div className="font-semibold text-xs text-slate-900 dark:text-white truncate">{c.name}</div>
                                        <div className="text-[11px] text-slate-400 flex items-center gap-2">
                                            {c.phone && <span className="inline-flex items-center gap-1"><Phone size={10} />{c.phone}</span>}
                                            {c.address && <span>• {c.address}</span>}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        <span className={`text-xs font-bold px-2 py-0.5 rounded-md ${
                                            Number(c.credit_balance) > 0
                                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                                : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                        }`}>
                                            Rs. {Math.round(Number(c.credit_balance || 0)).toLocaleString()}
                                        </span>
                                        {Number(c.credit_balance) > 0 && (
                                            <button
                                                onClick={() => {
                                                    setPayCustomer(c);
                                                    setPayAmount(String(c.credit_balance));
                                                }}
                                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                                            >
                                                Receive
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>

                {/* RIGHT: DAILY SHOP EXPENSES */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
                    <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800">
                        <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                            <Receipt size={16} className="text-rose-500" />
                            Daily Shop Expenses
                        </h3>
                        <p className="text-[11px] text-slate-400">
                            Recorded Total: <strong className="text-rose-600 dark:text-rose-400">Rs. {Math.round(totalExpenses).toLocaleString()}</strong> (auto-deducted for Net Profit & Cash Closing)
                        </p>
                    </div>

                    {/* Quick Add Expense Form */}
                    <form onSubmit={handleAddExpense} className="p-4 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-6 gap-2">
                        <select
                            value={expForm.category}
                            onChange={e => setExpForm({ ...expForm, category: e.target.value })}
                            className="col-span-2 px-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                        >
                            {EXPENSE_CATEGORIES.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                        </select>
                        <select
                            value={expForm.locationId}
                            onChange={e => setExpForm({ ...expForm, locationId: e.target.value })}
                            className="col-span-2 px-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                        >
                            <option value="">General (All)</option>
                            {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                        </select>
                        <input
                            type="number"
                            step="0.01"
                            required
                            placeholder="Amount Rs."
                            value={expForm.amount}
                            onChange={e => setExpForm({ ...expForm, amount: e.target.value })}
                            className="col-span-2 px-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                        />
                        <select
                            value={expForm.paymentMethod}
                            onChange={e => setExpForm({ ...expForm, paymentMethod: e.target.value })}
                            className="col-span-2 px-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                        >
                            <option value="cash">Paid by Cash</option>
                            <option value="qr">Paid by QR/Bank</option>
                        </select>
                        <input
                            type="text"
                            placeholder="Note (e.g. Milk & tea)"
                            value={expForm.notes}
                            onChange={e => setExpForm({ ...expForm, notes: e.target.value })}
                            className="col-span-2 sm:col-span-3 px-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                        />
                        <button
                            type="submit"
                            disabled={savingExp}
                            className="col-span-2 sm:col-span-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center justify-center"
                        >
                            {savingExp ? <Loader2 size={13} className="animate-spin" /> : 'Add'}
                        </button>
                    </form>

                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[340px] overflow-y-auto">
                        {expenses.length === 0 ? (
                            <div className="py-10 text-center text-xs text-slate-400">No expenses logged yet.</div>
                        ) : (
                            expenses.map(exp => (
                                <div key={exp.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                                    <div>
                                        <div className="font-semibold text-slate-900 dark:text-white">
                                            {exp.category}
                                            {exp.location?.name && <span className="text-[11px] font-normal text-slate-400 ml-1.5">• {exp.location.name}</span>}
                                        </div>
                                        <div className="text-[11px] text-slate-400">
                                            {exp.expense_date} • {exp.payment_method?.toUpperCase()} {exp.notes ? `• ${exp.notes}` : ''}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        <span className="font-bold text-rose-600 dark:text-rose-400">Rs. {Number(exp.amount).toLocaleString()}</span>
                                        {isAdminOrEditor && (
                                            <button onClick={() => handleDeleteExpense(exp.id)} className="text-slate-400 hover:text-rose-500">
                                                <Trash2 size={13} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </div>

            {/* RECEIVE KHATA PAYMENT MODAL */}
            {payCustomer && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleReceivePayment} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
                        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                            <div>
                                <h3 className="font-bold text-base">Receive Khata Payment</h3>
                                <p className="text-xs text-slate-400">{payCustomer.name} • Current Due: Rs.{payCustomer.credit_balance}</p>
                            </div>
                            <button type="button" onClick={() => setPayCustomer(null)}><X size={18} /></button>
                        </div>
                        <div className="p-6 space-y-3">
                            <input type="number" step="0.01" required placeholder="Received Amount (Rs.)" value={payAmount} onChange={e => setPayAmount(e.target.value)} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                            <select value={payMethod} onChange={e => setPayMethod(e.target.value)} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm">
                                <option value="cash">Cash</option>
                                <option value="qr">QR / Bank Transfer</option>
                            </select>
                            <input type="text" placeholder="Notes (optional)" value={payNotes} onChange={e => setPayNotes(e.target.value)} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                        </div>
                        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                            <button type="button" onClick={() => setPayCustomer(null)} className="px-4 py-2 rounded-xl border text-xs font-semibold">Cancel</button>
                            <button type="submit" disabled={savingPay} className="px-5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1.5">
                                {savingPay ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
                                Record Payment
                            </button>
                        </div>
                    </form>
                </div>
            )}

            {/* ADD CUSTOMER MODAL */}
            {showCustModal && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleAddCustomer} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
                        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                            <h3 className="font-bold text-base">Add Khata Customer</h3>
                            <button type="button" onClick={() => setShowCustModal(false)}><X size={18} /></button>
                        </div>
                        <div className="p-6 space-y-3">
                            <input type="text" required placeholder="Customer Name *" value={custForm.name} onChange={e => setCustForm({ ...custForm, name: e.target.value })} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                            <input type="text" placeholder="Phone Number" value={custForm.phone} onChange={e => setCustForm({ ...custForm, phone: e.target.value })} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                            <input type="text" placeholder="Address" value={custForm.address} onChange={e => setCustForm({ ...custForm, address: e.target.value })} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                        </div>
                        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                            <button type="button" onClick={() => setShowCustModal(false)} className="px-4 py-2 rounded-xl border text-xs font-semibold">Cancel</button>
                            <button type="submit" className="px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold">Save Customer</button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
