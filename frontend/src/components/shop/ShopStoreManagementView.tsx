"use client";

import { useState, useEffect, useCallback } from 'react';
import { UserCheck, Plus, Edit2, Trash2, Phone, Store, Loader2, X, Shield } from 'lucide-react';

interface Props {
    locations: any[];
    isAdminOrEditor: boolean;
}

export default function ShopStoreManagementView({ locations, isAdminOrEditor }: Props) {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002';
    const [staff, setStaff] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    const [showModal, setShowModal] = useState(false);
    const [editing, setEditing] = useState<any | null>(null);
    const [form, setForm] = useState({
        name: '',
        phone: '',
        role: 'staff' as 'owner' | 'manager' | 'cashier' | 'staff',
        locationId: '',
        is_active: true,
    });
    const [saving, setSaving] = useState(false);

    const authHeaders = () => ({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${localStorage.getItem('token')}`,
    });

    const loadStaff = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const res = await fetch(`${apiUrl}/api/shop/staff`, { headers: authHeaders() });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to load store staff');
            setStaff(Array.isArray(data) ? data : []);
        } catch (err: any) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }, [apiUrl]);

    useEffect(() => {
        loadStaff();
    }, [loadStaff]);

    const openAdd = () => {
        setEditing(null);
        setForm({ name: '', phone: '', role: 'staff', locationId: locations[0]?.id || '', is_active: true });
        setShowModal(true);
    };

    const openEdit = (s: any) => {
        setEditing(s);
        setForm({
            name: s.name || '',
            phone: s.phone || '',
            role: s.role || 'staff',
            locationId: s.location_id || '',
            is_active: s.is_active !== false,
        });
        setShowModal(true);
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        setError('');
        try {
            const url = editing ? `${apiUrl}/api/shop/staff/${editing.id}` : `${apiUrl}/api/shop/staff`;
            const method = editing ? 'PATCH' : 'POST';
            const res = await fetch(url, {
                method,
                headers: authHeaders(),
                body: JSON.stringify(form),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.message || 'Failed to save staff');
            setShowModal(false);
            await loadStaff();
        } catch (err: any) {
            setError(err.message);
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id: string) => {
        if (!confirm('Remove this staff / owner from Store Management?')) return;
        try {
            const res = await fetch(`${apiUrl}/api/shop/staff/${id}`, {
                method: 'DELETE',
                headers: authHeaders(),
            });
            if (!res.ok) throw new Error('Failed to remove staff');
            await loadStaff();
        } catch (err: any) {
            setError(err.message);
        }
    };

    const roleBadge = (role: string) => {
        switch (role) {
            case 'owner': return 'bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/30';
            case 'manager': return 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30';
            case 'cashier': return 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30';
            default: return 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30';
        }
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <UserCheck size={17} className="text-indigo-500" />
                        Store Management (Owners &amp; Staff)
                    </h2>
                    <p className="text-xs text-slate-400">
                        Add your Store Owners and Counter Staff. Selected staff appears at the top of POS Billing and is recorded in Stock History on every sale.
                    </p>
                </div>
                {isAdminOrEditor && (
                    <button
                        onClick={openAdd}
                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5"
                    >
                        <Plus size={14} /> Add Staff / Owner
                    </button>
                )}
            </div>

            {error && <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-300 px-4 py-2.5 rounded-xl text-xs">{error}</div>}

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
                            <tr>
                                <th className="px-4 py-3">Name</th>
                                <th className="px-4 py-3">Role</th>
                                <th className="px-4 py-3">Phone</th>
                                <th className="px-4 py-3">Assigned Branch</th>
                                <th className="px-4 py-3">Status</th>
                                <th className="px-4 py-3 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {loading ? (
                                <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin mx-auto" /></td></tr>
                            ) : staff.length === 0 ? (
                                <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-400">No store staff or owners added yet. Click <strong>Add Staff / Owner</strong> above.</td></tr>
                            ) : (
                                staff.map(s => (
                                    <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                                            <Shield size={13} className="text-indigo-400" />
                                            {s.name}
                                        </td>
                                        <td className="px-4 py-3">
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${roleBadge(s.role)}`}>
                                                {s.role}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                                            {s.phone ? <span className="inline-flex items-center gap-1"><Phone size={11} />{s.phone}</span> : '-'}
                                        </td>
                                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                                            {s.location?.name ? <span className="inline-flex items-center gap-1"><Store size={11} />{s.location.name}</span> : 'All Branches'}
                                        </td>
                                        <td className="px-4 py-3">
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${s.is_active ? 'bg-emerald-500/15 text-emerald-600' : 'bg-rose-500/15 text-rose-600'}`}>
                                                {s.is_active ? 'ACTIVE' : 'INACTIVE'}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-right whitespace-nowrap">
                                            {isAdminOrEditor && (
                                                <div className="inline-flex items-center gap-1.5">
                                                    <button onClick={() => openEdit(s)} className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/15">
                                                        <Edit2 size={14} />
                                                    </button>
                                                    <button onClick={() => handleDelete(s.id)} className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15">
                                                        <Trash2 size={14} />
                                                    </button>
                                                </div>
                                            )}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {showModal && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
                    <form onSubmit={handleSave} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
                        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                            <h3 className="font-bold text-base">{editing ? 'Edit Staff / Owner' : 'Add Store Staff / Owner'}</h3>
                            <button type="button" onClick={() => setShowModal(false)}><X size={18} /></button>
                        </div>
                        <div className="p-6 space-y-3">
                            <div className="space-y-1">
                                <label className="text-[11px] font-semibold uppercase text-slate-500">Full Name *</label>
                                <input type="text" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="e.g. Ram Sharma" className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                            </div>
                            <div className="space-y-1">
                                <label className="text-[11px] font-semibold uppercase text-slate-500">Phone Number</label>
                                <input type="text" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="98XXXXXXXX" className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm" />
                            </div>
                            <div className="space-y-1">
                                <label className="text-[11px] font-semibold uppercase text-slate-500">Role</label>
                                <select value={form.role} onChange={e => setForm({ ...form, role: e.target.value as any })} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm">
                                    <option value="owner">Owner</option>
                                    <option value="manager">Manager</option>
                                    <option value="cashier">Cashier</option>
                                    <option value="staff">Staff</option>
                                </select>
                            </div>
                            <div className="space-y-1">
                                <label className="text-[11px] font-semibold uppercase text-slate-500">Assigned Branch</label>
                                <select value={form.locationId} onChange={e => setForm({ ...form, locationId: e.target.value })} className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-sm">
                                    <option value="">All Branches</option>
                                    {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                                </select>
                            </div>
                            {editing && (
                                <label className="flex items-center gap-2 text-xs font-medium pt-1">
                                    <input type="checkbox" checked={form.is_active} onChange={e => setForm({ ...form, is_active: e.target.checked })} />
                                    Active (available for POS billing)
                                </label>
                            )}
                        </div>
                        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
                            <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-xl border text-xs font-semibold">Cancel</button>
                            <button type="submit" disabled={saving} className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5">
                                {saving && <Loader2 size={13} className="animate-spin" />}
                                Save
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
