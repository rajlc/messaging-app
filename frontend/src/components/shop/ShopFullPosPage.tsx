"use client";

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';
import { ShoppingCart, Maximize2, Minimize2, RefreshCw, Store, Loader2, Lock, Unlock, UserCheck } from 'lucide-react';
import ShopPosView from './ShopPosView';

export default function ShopFullPosPage() {
    const { user } = useAuth();
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002';

    const [locations, setLocations] = useState<any[]>([]);
    const [selectedBranchId, setSelectedBranchId] = useState<string>('');
    const [products, setProducts] = useState<any[]>([]);
    const [staffList, setStaffList] = useState<any[]>([]);
    const [activeStaffName, setActiveStaffName] = useState<string>('');
    const [loading, setLoading] = useState(true);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [isLocked, setIsLocked] = useState(false);

    const authHeaders = () => ({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${localStorage.getItem('token')}`,
    });

    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            const [lRes, pRes, sRes] = await Promise.all([
                fetch(`${apiUrl}/api/shop/locations`, { headers: authHeaders() }),
                fetch(`${apiUrl}/api/shop/products`, { headers: authHeaders() }),
                fetch(`${apiUrl}/api/shop/staff`, { headers: authHeaders() }),
            ]);
            if (lRes.ok) {
                const locs = await lRes.json();
                setLocations(locs);
                if (!selectedBranchId && locs.length > 0) {
                    const firstBranch = locs.find((l: any) => l.type === 'branch') || locs[0];
                    setSelectedBranchId(firstBranch.id);
                }
            }
            if (pRes.ok) setProducts(await pRes.json());
            if (sRes.ok) {
                const staffData = await sRes.json();
                const active = (Array.isArray(staffData) ? staffData : []).filter((s: any) => s.is_active !== false);
                setStaffList(active);
            }
        } finally {
            setLoading(false);
        }
    }, [apiUrl, selectedBranchId]);

    // Filter staff strictly by selected branch (staff assigned to another branch cannot be chosen)
    const eligibleStaff = staffList.filter(s => !s.location_id || s.location_id === selectedBranchId);

    // Keep activeStaffName valid whenever branch or eligibleStaff changes
    useEffect(() => {
        if (eligibleStaff.length === 0) {
            setActiveStaffName('');
            return;
        }
        const saved = localStorage.getItem(`shop_pos_staff_${selectedBranchId}`);
        if (saved && eligibleStaff.some(s => s.name === saved)) {
            setActiveStaffName(saved);
        } else if (!eligibleStaff.some(s => s.name === activeStaffName)) {
            setActiveStaffName(eligibleStaff[0].name);
        }
    }, [selectedBranchId, staffList]);

    useEffect(() => {
        loadData();
    }, [loadData]);

    // Lock Screen protection: block F5, Ctrl+R, Ctrl+Shift+R, Alt+Left, and warn on browser refresh/close
    useEffect(() => {
        if (!isLocked) return;

        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = 'POS Screen is locked. Unlock before refreshing or leaving.';
            return e.returnValue;
        };

        const handleKeyDown = (e: KeyboardEvent) => {
            if (
                e.key === 'F5' ||
                ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') ||
                ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w') ||
                (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))
            ) {
                e.preventDefault();
                e.stopPropagation();
            }
        };

        const handleFullscreenChange = () => {
            setIsFullscreen(!!document.fullscreenElement);
        };

        window.addEventListener('beforeunload', handleBeforeUnload);
        window.addEventListener('keydown', handleKeyDown, { capture: true });
        document.addEventListener('fullscreenchange', handleFullscreenChange);

        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
            window.removeEventListener('keydown', handleKeyDown, { capture: true });
            document.removeEventListener('fullscreenchange', handleFullscreenChange);
        };
    }, [isLocked]);

    const handleStaffChange = (name: string) => {
        setActiveStaffName(name);
        if (selectedBranchId) {
            localStorage.setItem(`shop_pos_staff_${selectedBranchId}`, name);
        }
    };

    const toggleFullscreen = () => {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
        } else {
            document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
        }
    };

    const toggleLockScreen = () => {
        if (!isLocked) {
            if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
            }
            setIsLocked(true);
        } else {
            if (confirm('Unlock POS Screen?')) {
                setIsLocked(false);
            }
        }
    };

    return (
        <div className={`flex-1 h-screen flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden ${isLocked ? 'fixed inset-0 z-50' : ''}`}>
            {/* Clean Full-Screen POS Top Bar */}
            <div className="px-5 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs">
                        <ShoppingCart size={18} />
                    </div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                        <h1 className="text-base font-semibold text-slate-900 dark:text-white tracking-tight">
                            POS Billing
                        </h1>
                        {user?.store_name && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-medium border border-emerald-200/70 dark:border-emerald-500/25">
                                <Store size={13} /> {user.store_name}
                            </span>
                        )}
                        {isLocked && (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 text-xs font-medium border border-rose-200 dark:border-rose-500/30">
                                <Lock size={12} /> Screen Locked
                            </span>
                        )}
                    </div>
                </div>

                {/* Active Staff Selector + Clean Controls */}
                <div className="flex items-center gap-2.5 flex-wrap">
                    <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2">
                        <UserCheck size={15} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Staff:</span>
                        {eligibleStaff.length > 0 ? (
                            <select
                                value={activeStaffName}
                                onChange={e => handleStaffChange(e.target.value)}
                                className="bg-transparent text-sm font-medium text-slate-800 dark:text-white focus:outline-none cursor-pointer"
                            >
                                {eligibleStaff.map(s => (
                                    <option key={s.id} value={s.name} className="bg-white dark:bg-slate-900">
                                        {s.name} ({s.role})
                                    </option>
                                ))}
                            </select>
                        ) : (
                            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                                {staffList.length > 0 ? 'No staff for this branch' : (user?.full_name || user?.email)}
                            </span>
                        )}
                    </div>

                    {!isLocked && (
                        <button
                            onClick={loadData}
                            disabled={loading}
                            className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition"
                        >
                            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                            Sync
                        </button>
                    )}

                    <button
                        onClick={toggleLockScreen}
                        className={`px-3.5 py-2 rounded-xl text-sm font-medium flex items-center gap-1.5 border transition ${
                            isLocked
                                ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-600'
                                : 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-500/30'
                        }`}
                    >
                        {isLocked ? <Unlock size={14} /> : <Lock size={14} />}
                        {isLocked ? 'Unlock Screen' : 'Lock Screen'}
                    </button>

                    {!isLocked && (
                        <button
                            onClick={toggleFullscreen}
                            className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium flex items-center gap-1.5 transition"
                        >
                            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                            {isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
                        </button>
                    )}
                </div>
            </div>

            {/* Full-Screen POS Content */}
            <div className="flex-1 overflow-y-auto p-4 lg:p-5">
                {loading && products.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-slate-400">
                        <Loader2 className="w-7 h-7 animate-spin text-emerald-500" />
                    </div>
                ) : (
                    <ShopPosView
                        locations={locations}
                        products={products}
                        onDataChanged={loadData}
                        storeName={user?.store_name}
                        activeStaffName={activeStaffName || user?.full_name || user?.email || ''}
                        branchId={selectedBranchId}
                        onBranchChange={setSelectedBranchId}
                    />
                )}
            </div>
        </div>
    );
}
