"use client";

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';
import {
    ShieldCheck, Store, CheckCircle2, XCircle, Ban, PlayCircle,
    Search, RefreshCw, LogOut, Clock, Lock, Loader2, AlertCircle
} from 'lucide-react';

interface VendorRecord {
    store_id: string;
    store_code: string;
    store_name: string;
    store_status: 'pending' | 'active' | 'rejected' | 'suspended';
    plan: string;
    created_at: string;
    updated_at: string;
    admin: {
        id: string;
        full_name: string;
        email: string;
        phone: string;
        status: 'pending' | 'active' | 'deactive';
        created_at: string;
    } | null;
}

export default function SuperadminDashboard() {
    const { user, logout } = useAuth();
    const [vendors, setVendors] = useState<VendorRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'active' | 'suspended' | 'rejected'>('all');
    const [busyStoreId, setBusyStoreId] = useState<string | null>(null);

    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002';

    const fetchVendors = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const res = await fetch(`${apiUrl}/api/superadmin/vendors`, {
                headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
            });
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.message || 'Failed to load vendors');
            }
            setVendors(Array.isArray(data) ? data : []);
        } catch (err: any) {
            setError(err.message || 'Error loading vendors');
        } finally {
            setLoading(false);
        }
    }, [apiUrl]);

    useEffect(() => {
        fetchVendors();
    }, [fetchVendors]);

    const handleApprove = async (storeId: string) => {
        setBusyStoreId(storeId);
        try {
            const res = await fetch(`${apiUrl}/api/superadmin/vendors/${storeId}/approve`, {
                method: 'PATCH',
                headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || 'Failed to approve vendor');
            }
            await fetchVendors();
        } catch (err: any) {
            setError(err.message);
        } finally {
            setBusyStoreId(null);
        }
    };

    const handleReject = async (storeId: string) => {
        setBusyStoreId(storeId);
        try {
            const res = await fetch(`${apiUrl}/api/superadmin/vendors/${storeId}/reject`, {
                method: 'PATCH',
                headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || 'Failed to reject vendor');
            }
            await fetchVendors();
        } catch (err: any) {
            setError(err.message);
        } finally {
            setBusyStoreId(null);
        }
    };

    const handleToggleStatus = async (storeId: string, nextStatus: 'active' | 'suspended') => {
        setBusyStoreId(storeId);
        try {
            const res = await fetch(`${apiUrl}/api/superadmin/vendors/${storeId}/status`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${localStorage.getItem('token')}`,
                },
                body: JSON.stringify({ status: nextStatus }),
            });
            if (!res.ok) {
                const err = await res.json();
                throw new Error(err.message || 'Failed to update vendor status');
            }
            await fetchVendors();
        } catch (err: any) {
            setError(err.message);
        } finally {
            setBusyStoreId(null);
        }
    };

    const counts = {
        all: vendors.length,
        pending: vendors.filter(v => v.store_status === 'pending').length,
        active: vendors.filter(v => v.store_status === 'active').length,
        suspended: vendors.filter(v => v.store_status === 'suspended').length,
        rejected: vendors.filter(v => v.store_status === 'rejected').length,
    };

    const filteredVendors = vendors.filter(v => {
        if (statusFilter !== 'all' && v.store_status !== statusFilter) return false;
        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
            v.store_name?.toLowerCase().includes(q) ||
            v.store_code?.toLowerCase().includes(q) ||
            v.admin?.email?.toLowerCase().includes(q) ||
            v.admin?.full_name?.toLowerCase().includes(q) ||
            v.admin?.phone?.toLowerCase().includes(q)
        );
    });

    const statusBadge = (status: string) => {
        switch (status) {
            case 'active':
                return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
            case 'pending':
                return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
            case 'suspended':
                return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
            case 'rejected':
                return 'bg-slate-600/30 text-slate-300 border-slate-500/40';
            default:
                return 'bg-slate-700 text-slate-300 border-slate-600';
        }
    };

    return (
        <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
            {/* Top Header */}
            <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur-md sticky top-0 z-20">
                <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center shadow-lg shadow-indigo-500/25">
                            <ShieldCheck className="w-5 h-5 text-white" />
                        </div>
                        <div>
                            <h1 className="text-lg font-bold text-white leading-tight">Superadmin Control Panel</h1>
                            <p className="text-xs text-slate-400">Vendor Registration & Admin Status Control</p>
                        </div>
                    </div>

                    <div className="flex items-center gap-3">
                        <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800/80 border border-slate-700 text-xs text-slate-300">
                            <Lock className="w-3.5 h-3.5 text-indigo-400" />
                            <span>Vendor Data Private</span>
                        </div>
                        <div className="text-right hidden md:block">
                            <div className="text-xs font-medium text-white">{user?.full_name || 'Super Admin'}</div>
                            <div className="text-[11px] text-slate-400">{user?.email}</div>
                        </div>
                        <button
                            onClick={logout}
                            className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-rose-600/20 hover:text-rose-400 hover:border-rose-500/40 border border-slate-700 text-slate-300 text-xs font-medium flex items-center gap-2 transition"
                        >
                            <LogOut className="w-4 h-4" />
                            Logout
                        </button>
                    </div>
                </div>
            </header>

            <main className="max-w-7xl w-full mx-auto px-6 py-8 space-y-6 flex-1">
                {/* Privacy Boundary Notice */}
                <div className="bg-indigo-950/40 border border-indigo-500/25 rounded-xl px-4 py-3 flex items-center gap-3 text-xs text-indigo-200">
                    <Lock className="w-4 h-4 text-indigo-400 flex-shrink-0" />
                    <span>
                        <strong>Privacy Isolation Active:</strong> Superadmin controls vendor approval and account status only. Vendor messages, comments, marketplace listings, posts, orders, finance, and staff data are strictly private to each store admin.
                    </span>
                </div>

                {/* Summary Cards */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                        <div className="flex items-center justify-between text-slate-400 text-xs font-medium mb-1">
                            <span>Total Vendors</span>
                            <Store className="w-4 h-4 text-indigo-400" />
                        </div>
                        <div className="text-2xl font-bold text-white">{counts.all}</div>
                    </div>
                    <div className="bg-slate-900 border border-amber-500/20 rounded-xl p-4">
                        <div className="flex items-center justify-between text-amber-400 text-xs font-medium mb-1">
                            <span>Pending Approval</span>
                            <Clock className="w-4 h-4" />
                        </div>
                        <div className="text-2xl font-bold text-amber-400">{counts.pending}</div>
                    </div>
                    <div className="bg-slate-900 border border-emerald-500/20 rounded-xl p-4">
                        <div className="flex items-center justify-between text-emerald-400 text-xs font-medium mb-1">
                            <span>Active Vendors</span>
                            <CheckCircle2 className="w-4 h-4" />
                        </div>
                        <div className="text-2xl font-bold text-emerald-400">{counts.active}</div>
                    </div>
                    <div className="bg-slate-900 border border-rose-500/20 rounded-xl p-4">
                        <div className="flex items-center justify-between text-rose-400 text-xs font-medium mb-1">
                            <span>Disabled / Rejected</span>
                            <Ban className="w-4 h-4" />
                        </div>
                        <div className="text-2xl font-bold text-rose-400">{counts.suspended + counts.rejected}</div>
                    </div>
                </div>

                {/* Filter & Search Bar */}
                <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                    <div className="flex flex-wrap gap-1.5">
                        {(['all', 'pending', 'active', 'suspended', 'rejected'] as const).map(tab => (
                            <button
                                key={tab}
                                onClick={() => setStatusFilter(tab)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition border ${
                                    statusFilter === tab
                                        ? 'bg-indigo-600 text-white border-indigo-500'
                                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white hover:border-slate-700'
                                }`}
                            >
                                {tab} ({counts[tab]})
                            </button>
                        ))}
                    </div>

                    <div className="flex items-center gap-2">
                        <div className="relative flex-1 sm:w-64">
                            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                            <input
                                type="text"
                                value={search}
                                onChange={e => setSearch(e.target.value)}
                                placeholder="Search store, ID, admin email..."
                                className="w-full pl-9 pr-3 py-2 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                            />
                        </div>
                        <button
                            onClick={fetchVendors}
                            disabled={loading}
                            className="p-2 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white transition"
                            title="Refresh"
                        >
                            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                        </button>
                    </div>
                </div>

                {error && (
                    <div className="bg-rose-950/50 border border-rose-500/30 text-rose-300 px-4 py-3 rounded-xl text-sm flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 flex-shrink-0" />
                        {error}
                    </div>
                )}

                {/* Vendors Table */}
                <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-xl">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-slate-950/60 border-b border-slate-800 text-xs uppercase text-slate-400">
                                <tr>
                                    <th className="px-5 py-3.5 font-semibold">Store</th>
                                    <th className="px-5 py-3.5 font-semibold">Store ID</th>
                                    <th className="px-5 py-3.5 font-semibold">Admin Account</th>
                                    <th className="px-5 py-3.5 font-semibold">Status</th>
                                    <th className="px-5 py-3.5 font-semibold">Registered</th>
                                    <th className="px-5 py-3.5 font-semibold text-right">Controls</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800">
                                {loading ? (
                                    <tr>
                                        <td colSpan={6} className="px-5 py-12 text-center text-slate-400">
                                            <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-400" />
                                            Loading vendors...
                                        </td>
                                    </tr>
                                ) : filteredVendors.length === 0 ? (
                                    <tr>
                                        <td colSpan={6} className="px-5 py-12 text-center text-slate-500">
                                            No vendors match your filter.
                                        </td>
                                    </tr>
                                ) : (
                                    filteredVendors.map(v => {
                                        const isBusy = busyStoreId === v.store_id;
                                        return (
                                            <tr key={v.store_id} className="hover:bg-slate-800/40 transition-colors">
                                                <td className="px-5 py-4">
                                                    <div className="font-semibold text-white">{v.store_name}</div>
                                                    <div className="text-xs text-slate-500 capitalize">Plan: {v.plan}</div>
                                                </td>
                                                <td className="px-5 py-4">
                                                    <span className="font-mono text-xs px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-indigo-300">
                                                        {v.store_code}
                                                    </span>
                                                </td>
                                                <td className="px-5 py-4">
                                                    {v.admin ? (
                                                        <div>
                                                            <div className="font-medium text-slate-200">{v.admin.full_name}</div>
                                                            <div className="text-xs text-slate-400">{v.admin.email}</div>
                                                            {v.admin.phone && (
                                                                <div className="text-xs text-slate-500">{v.admin.phone}</div>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <span className="text-xs text-slate-500 italic">No admin linked</span>
                                                    )}
                                                </td>
                                                <td className="px-5 py-4">
                                                    <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold uppercase border ${statusBadge(v.store_status)}`}>
                                                        {v.store_status}
                                                    </span>
                                                </td>
                                                <td className="px-5 py-4 text-xs text-slate-400 whitespace-nowrap">
                                                    {v.created_at ? new Date(v.created_at).toLocaleDateString() : '-'}
                                                </td>
                                                <td className="px-5 py-4 text-right">
                                                    <div className="inline-flex items-center gap-2">
                                                        {v.store_status === 'pending' && (
                                                            <>
                                                                <button
                                                                    onClick={() => handleApprove(v.store_id)}
                                                                    disabled={isBusy}
                                                                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 transition"
                                                                >
                                                                    {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                                                                    Approve
                                                                </button>
                                                                <button
                                                                    onClick={() => handleReject(v.store_id)}
                                                                    disabled={isBusy}
                                                                    className="px-3 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 transition"
                                                                >
                                                                    <XCircle className="w-3.5 h-3.5" />
                                                                    Reject
                                                                </button>
                                                            </>
                                                        )}

                                                        {v.store_status === 'active' && (
                                                            <button
                                                                onClick={() => handleToggleStatus(v.store_id, 'suspended')}
                                                                disabled={isBusy}
                                                                className="px-3 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 transition"
                                                            >
                                                                {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Ban className="w-3.5 h-3.5" />}
                                                                Disable
                                                            </button>
                                                        )}

                                                        {(v.store_status === 'suspended' || v.store_status === 'rejected') && (
                                                            <button
                                                                onClick={() => handleApprove(v.store_id)}
                                                                disabled={isBusy}
                                                                className="px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/30 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 transition"
                                                            >
                                                                {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlayCircle className="w-3.5 h-3.5" />}
                                                                Enable
                                                            </button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </main>
        </div>
    );
}
