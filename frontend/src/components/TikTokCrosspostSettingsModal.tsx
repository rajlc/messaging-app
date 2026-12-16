"use client";

import { useState, useEffect, useMemo } from 'react';
import {
    X, Settings, Sparkles, Clock, Send, Edit3, Calendar, Check,
    Facebook, ArrowRight, RefreshCw, Loader2, AlertCircle, CheckCircle2,
    Cpu, Link2, Film, Play, History, ShieldCheck
} from 'lucide-react';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002';
const getToken = () => (typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '');

type PublishMode = 'draft' | 'publish' | 'schedule';

export interface ConnectedAccount {
    id: string;
    platform: 'facebook' | 'instagram' | 'tiktok' | string;
    page_name: string;
    page_id: string;
    username?: string;
    profile_picture_url?: string;
    is_active?: boolean;
}

export interface TikTokAccountMapping {
    tiktokPageId: string;
    tiktokPageName?: string;
    facebookPageIds: string[];
    enabled: boolean;
    baselineTimestamp?: number;
}

export interface TikTokCrosspostConfig {
    enabled: boolean;
    intervalMinutes: number;
    publishMode: PublishMode;
    aiInstructions: string;
    mappings: TikTokAccountMapping[];
    timezone?: string;
    lastSyncAt?: string | null;
    lastSyncStatus?: string | null;
}

interface ActiveAiConfig {
    provider: 'gemini' | 'openai';
    model: string;
    hasApiKey: boolean;
}

interface SyncLogDetail {
    tiktokAccount: string;
    tiktokVideoId: string;
    targetPages: string[];
    mode: PublishMode;
    status: string;
    postId?: string;
    scheduledAt?: string;
    scheduleReason?: string;
    error?: string;
}

interface SyncLogEntry {
    timestamp: string;
    trigger: 'cron' | 'manual' | 'test';
    checkedAccounts: number;
    foundNewVideos: number;
    createdPosts: number;
    skippedVideos: number;
    errors: string[];
    details: SyncLogDetail[];
}

function TikTokMiniIcon({ size = 14 }: { size?: number }) {
    return (
        <svg viewBox="0 0 24 24" fill="currentColor" width={size} height={size}>
            <path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.27 6.27 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.33-6.34V8.89a8.18 8.18 0 004.78 1.52V7a4.85 4.85 0 01-1.01-.31z" />
        </svg>
    );
}

const INSTRUCTION_PRESETS = [
    {
        label: 'Nepali + English E-Commerce',
        text: `Write a catchy, high-converting Facebook Reel title & caption in a friendly English + Roman Nepali mix for Nepal shoppers.\n- Create a fresh, scroll-stopping hook different from the TikTok title.\n- Keep the price and contact number if mentioned in the TikTok video.\n- Add a clear CTA: "Inbox/DM garnuhos or comment 'Price' to order! Cash on Delivery available all over Nepal."\n- Never mention TikTok or #fyp.\n- Add 8 relevant Facebook Reels hashtags.`,
    },
    {
        label: 'Short & Viral Reel',
        text: `Create a short, punchy 2-3 line Facebook Reel caption in clean English with emojis.\n- Write an attention-grabbing Reel title (under 60 chars).\n- Focus on curiosity and product benefits.\n- End with "Comment YES to get the link & price!"\n- Include 6 trending Facebook Reels hashtags.`,
    },
    {
        label: 'Nepali Devanagari Style',
        text: `नेपाली ग्राहकहरूको लागि आकर्षक फेसबुक रिल (Facebook Reel) शीर्षक र क्याप्सन लेख्नुहोस्।\n- TikTok को भन्दा फरक र आकर्षक शीर्षक राख्नुहोस्।\n- अर्डर गर्नको लागि "अर्डर गर्न DM गर्नुहोस् वा कमेन्टमा Price लेख्नुहोस् (नेपालभर Cash on Delivery उपलब्ध)" थप्नुहोस्।\n- ६-८ वटा सान्दर्भिक ह्यासट्यागहरू राख्नुहोस्।`,
    },
];

export default function TikTokCrosspostSettingsModal({
    isOpen,
    onClose,
    pages,
    onSaved,
    onSynced,
}: {
    isOpen: boolean;
    onClose: () => void;
    pages: ConnectedAccount[];
    onSaved?: (config: TikTokCrosspostConfig) => void;
    onSynced?: () => void;
}) {
    const [activeTab, setActiveTab] = useState<'accounts' | 'ai' | 'publish'>('accounts');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [syncingMode, setSyncingMode] = useState<'new' | 'latest_one' | null>(null);
    const [message, setMessage] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

    const [config, setConfig] = useState<TikTokCrosspostConfig>({
        enabled: false,
        intervalMinutes: 60,
        publishMode: 'draft',
        aiInstructions: '',
        mappings: [],
        timezone: 'Asia/Kathmandu',
        lastSyncAt: null,
        lastSyncStatus: null,
    });
    const [aiConfig, setAiConfig] = useState<ActiveAiConfig | null>(null);
    const [logs, setLogs] = useState<SyncLogEntry[]>([]);

    const tiktokAccounts = useMemo(
        () => pages.filter((p) => (p.platform || '').toLowerCase() === 'tiktok'),
        [pages]
    );
    const facebookPages = useMemo(
        () => pages.filter((p) => (p.platform || '').toLowerCase() === 'facebook'),
        [pages]
    );

    const loadSettings = async () => {
        setLoading(true);
        try {
            const res = await fetch(`${API_URL}/api/publish/tiktok-crosspost/settings`, {
                headers: { Authorization: `Bearer ${getToken()}` },
            });
            if (res.ok) {
                const data = await res.json();
                if (data.config) setConfig(data.config);
                if (data.aiConfig) setAiConfig(data.aiConfig);
                if (Array.isArray(data.logs)) setLogs(data.logs);
            }
        } catch (err) {
            console.error('Failed to load TikTok crosspost settings:', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (isOpen) {
            setMessage(null);
            loadSettings();
        }
    }, [isOpen]);

    if (!isOpen) return null;

    // Helpers to read/modify mapping for a given TikTok account
    const getMappingForTikTok = (ttAccount: ConnectedAccount): TikTokAccountMapping => {
        const found = (config.mappings || []).find((m) => m.tiktokPageId === ttAccount.id);
        return (
            found || {
                tiktokPageId: ttAccount.id,
                tiktokPageName: ttAccount.page_name,
                facebookPageIds: [],
                enabled: false,
            }
        );
    };

    const upsertMapping = (ttAccount: ConnectedAccount, updater: (prev: TikTokAccountMapping) => TikTokAccountMapping) => {
        setConfig((prev) => {
            const existing = prev.mappings.find((m) => m.tiktokPageId === ttAccount.id) || {
                tiktokPageId: ttAccount.id,
                tiktokPageName: ttAccount.page_name,
                facebookPageIds: [],
                enabled: false,
            };
            const updated = updater({ ...existing, tiktokPageName: ttAccount.page_name });
            const others = prev.mappings.filter((m) => m.tiktokPageId !== ttAccount.id);
            return { ...prev, mappings: [...others, updated] };
        });
    };

    const toggleFacebookTarget = (ttAccount: ConnectedAccount, fbPageId: string) => {
        upsertMapping(ttAccount, (m) => {
            const exists = m.facebookPageIds.includes(fbPageId);
            const nextIds = exists
                ? m.facebookPageIds.filter((id) => id !== fbPageId)
                : [...m.facebookPageIds, fbPageId];
            return {
                ...m,
                facebookPageIds: nextIds,
                enabled: nextIds.length > 0 ? (m.facebookPageIds.length === 0 ? true : m.enabled) : false,
            };
        });
    };

    const toggleMappingEnabled = (ttAccount: ConnectedAccount) => {
        upsertMapping(ttAccount, (m) => ({
            ...m,
            enabled: !m.enabled,
        }));
    };

    const handleSave = async (): Promise<boolean> => {
        setSaving(true);
        setMessage(null);
        try {
            const res = await fetch(`${API_URL}/api/publish/tiktok-crosspost/settings`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${getToken()}`,
                },
                body: JSON.stringify(config),
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                throw new Error(data.message || 'Failed to save settings');
            }
            setConfig(data.config);
            setMessage({ type: 'success', text: 'Auto-Sync & Cross-Account settings saved successfully!' });
            onSaved?.(data.config);
            return true;
        } catch (err: any) {
            setMessage({ type: 'error', text: err.message || 'Failed to save settings' });
            return false;
        } finally {
            setSaving(false);
        }
    };

    const handleSyncNow = async (mode: 'new' | 'latest_one') => {
        // Save current changes first so sync uses the latest mappings/instructions/mode
        const savedOk = await handleSave();
        if (!savedOk) return;

        setSyncingMode(mode);
        setMessage({
            type: 'info',
            text:
                mode === 'latest_one'
                    ? 'Fetching latest unsynced TikTok video, downloading MP4, generating AI Facebook Reel content…'
                    : 'Checking connected TikTok accounts for new videos & syncing to Facebook Reels…',
        });

        try {
            const res = await fetch(`${API_URL}/api/publish/tiktok-crosspost/sync-now`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${getToken()}`,
                },
                body: JSON.stringify({ mode }),
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                throw new Error(data.message || 'Sync request failed');
            }
            const r: SyncLogEntry = data.result;
            await loadSettings();
            onSynced?.();

            if (r.createdPosts > 0) {
                setMessage({
                    type: 'success',
                    text: `Done! Created ${r.createdPosts} Facebook Reel post(s) from ${r.foundNewVideos} TikTok video(s)${r.errors.length ? ` (${r.errors.length} warning)` : ''}.`,
                });
            } else if (r.errors.length > 0) {
                setMessage({ type: 'error', text: r.errors[0] });
            } else {
                setMessage({
                    type: 'info',
                    text:
                        mode === 'new'
                            ? `Checked ${r.checkedAccounts} TikTok account(s) — no new TikTok videos found since baseline. Use "Test with Latest Video" to test on your newest unsynced TikTok video.`
                            : 'All recent TikTok videos have already been cross-posted to Facebook Reels.',
                });
            }
        } catch (err: any) {
            setMessage({ type: 'error', text: err.message || 'Sync failed' });
        } finally {
            setSyncingMode(null);
        }
    };

    const activeMappingCount = (config.mappings || []).filter(
        (m) => m.enabled && (m.facebookPageIds || []).length > 0
    ).length;

    const fmtDateTime = (iso?: string | null) => {
        if (!iso) return 'Never';
        try {
            return new Date(iso).toLocaleString('en-US', {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
            });
        } catch {
            return iso;
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-sm animate-in fade-in duration-150">
            <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-4xl max-h-[90vh] shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden">
                {/* Header */}
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-indigo-50/70 via-white to-blue-50/60 dark:from-slate-900 dark:via-slate-900 dark:to-slate-800 flex-shrink-0">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white flex items-center justify-center shadow-md shadow-indigo-500/20">
                            <Settings size={20} />
                        </div>
                        <div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                                    TikTok → Facebook Reel Auto-Sync Settings
                                </h2>
                                <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                        config.enabled
                                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                            : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                    }`}
                                >
                                    <span
                                        className={`w-1.5 h-1.5 rounded-full ${
                                            config.enabled ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                                        }`}
                                    />
                                    {config.enabled ? `Auto Cron ON (${config.intervalMinutes}m)` : 'Auto Cron OFF'}
                                </span>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Automatically sync new TikTok videos & publish them as Facebook Reels with AI
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={onClose}
                        className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* 3 Compartment Tabs */}
                <div className="px-6 pt-3 pb-0 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex items-center gap-2 flex-shrink-0 overflow-x-auto">
                    <button
                        type="button"
                        onClick={() => setActiveTab('accounts')}
                        className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
                            activeTab === 'accounts'
                                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-white dark:bg-slate-900 rounded-t-xl'
                                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                    >
                        <Link2 size={14} />
                        <span>1. Cross-Account Mapping</span>
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                            {activeMappingCount}
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTab('ai')}
                        className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
                            activeTab === 'ai'
                                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-white dark:bg-slate-900 rounded-t-xl'
                                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                    >
                        <Sparkles size={14} />
                        <span>2. AI Instruction</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTab('publish')}
                        className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
                            activeTab === 'publish'
                                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-white dark:bg-slate-900 rounded-t-xl'
                                : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                    >
                        <Clock size={14} />
                        <span>3. Publish Mode & 1-Hr Cron</span>
                    </button>
                </div>

                {/* Feedback Banner */}
                {message && (
                    <div
                        className={`mx-6 mt-4 px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 border flex-shrink-0 ${
                            message.type === 'success'
                                ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : message.type === 'error'
                                ? 'bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800'
                                : 'bg-indigo-50 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                        }`}
                    >
                        {message.type === 'success' ? (
                            <CheckCircle2 size={15} className="flex-shrink-0" />
                        ) : message.type === 'error' ? (
                            <AlertCircle size={15} className="flex-shrink-0" />
                        ) : (
                            <Loader2 size={15} className="flex-shrink-0 animate-spin" />
                        )}
                        <span className="flex-1">{message.text}</span>
                        <button onClick={() => setMessage(null)} className="opacity-70 hover:opacity-100 cursor-pointer">
                            <X size={13} />
                        </button>
                    </div>
                )}

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-6 space-y-5">
                    {loading ? (
                        <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-400">
                            <Loader2 size={28} className="animate-spin text-indigo-500" />
                            <span className="text-xs font-medium">Loading Manage Post settings…</span>
                        </div>
                    ) : activeTab === 'accounts' ? (
                        /* ═══════ COMPARTMENT 1: CROSS-ACCOUNT MAPPING ═══════ */
                        <div className="space-y-4">
                            <div className="bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200/70 dark:border-blue-800/50 rounded-2xl p-4 flex items-start gap-3">
                                <Film size={18} className="text-blue-600 dark:text-blue-400 mt-0.5 flex-shrink-0" />
                                <div className="text-xs text-slate-700 dark:text-slate-300 space-y-1">
                                    <p className="font-bold text-slate-900 dark:text-white">
                                        Connect Each TikTok Account to Target Facebook Page(s) (Posted as Facebook Reels)
                                    </p>
                                    <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                                        Choose which Facebook Page(s) should receive videos from each TikTok account. For example: map TikTok <b>"Bagmati Traders"</b> to Facebook Pages <b>"Bagmati Traders" + "Online Shopping Nepal"</b>, and map TikTok <b>"Toys Store Bagmati"</b> to <b>"Bagmati Toys Shop"</b>.
                                    </p>
                                </div>
                            </div>

                            {/* Connected Account Summary Pills */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 p-3.5 bg-slate-50/60 dark:bg-slate-800/40">
                                    <div className="flex items-center justify-between mb-1.5">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                                            <TikTokMiniIcon size={13} /> Connected TikTok Accounts
                                        </span>
                                        <span className="text-xs font-extrabold text-slate-800 dark:text-white">
                                            {tiktokAccounts.length}
                                        </span>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {tiktokAccounts.length > 0 ? (
                                            tiktokAccounts.map((t) => (
                                                <span
                                                    key={t.id}
                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                                                >
                                                    <TikTokMiniIcon size={10} /> {t.page_name}
                                                </span>
                                            ))
                                        ) : (
                                            <span className="text-xs text-amber-600 dark:text-amber-400">
                                                None connected yet — add in Settings → Integrations
                                            </span>
                                        )}
                                    </div>
                                </div>

                                <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 p-3.5 bg-slate-50/60 dark:bg-slate-800/40">
                                    <div className="flex items-center justify-between mb-1.5">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                                            <Facebook size={13} className="text-blue-600" /> Connected Facebook Pages
                                        </span>
                                        <span className="text-xs font-extrabold text-slate-800 dark:text-white">
                                            {facebookPages.length}
                                        </span>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {facebookPages.length > 0 ? (
                                            facebookPages.map((f) => (
                                                <span
                                                    key={f.id}
                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 border border-blue-200/70 dark:border-blue-800/50 text-blue-700 dark:text-blue-300"
                                                >
                                                    <Facebook size={10} /> {f.page_name}
                                                </span>
                                            ))
                                        ) : (
                                            <span className="text-xs text-amber-600 dark:text-amber-400">
                                                None connected yet — add in Settings → Integrations
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Per-TikTok Account Mapping Cards */}
                            {tiktokAccounts.length === 0 ? (
                                <div className="py-12 text-center border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-2xl text-slate-500 space-y-1.5">
                                    <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                                        No TikTok accounts integrated yet
                                    </p>
                                    <p className="text-xs text-slate-400">
                                        Go to <b>Settings → Integrations</b> and connect your TikTok account(s) first.
                                    </p>
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    {tiktokAccounts.map((tt) => {
                                        const mapping = getMappingForTikTok(tt);
                                        const selectedCount = mapping.facebookPageIds.length;
                                        return (
                                            <div
                                                key={tt.id}
                                                className={`rounded-2xl border p-4 transition-all ${
                                                    mapping.enabled && selectedCount > 0
                                                        ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50/30 dark:bg-indigo-950/15 shadow-xs'
                                                        : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800/50'
                                                }`}
                                            >
                                                {/* Mapping Row Header */}
                                                <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-slate-700/60 flex-wrap">
                                                    <div className="flex items-center gap-3 min-w-0">
                                                        {tt.profile_picture_url ? (
                                                            <img
                                                                src={tt.profile_picture_url}
                                                                alt=""
                                                                className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                                                            />
                                                        ) : (
                                                            <div className="w-9 h-9 rounded-full bg-slate-900 text-white flex items-center justify-center">
                                                                <TikTokMiniIcon size={16} />
                                                            </div>
                                                        )}
                                                        <div className="min-w-0">
                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                                                    {tt.page_name}
                                                                </span>
                                                                <ArrowRight size={14} className="text-slate-400 flex-shrink-0" />
                                                                <span className="text-xs font-bold text-blue-600 dark:text-blue-400">
                                                                    {selectedCount > 0
                                                                        ? `${selectedCount} Facebook Page${selectedCount > 1 ? 's' : ''} (Reels)`
                                                                        : 'Select Facebook Page(s) below'}
                                                                </span>
                                                            </div>
                                                            {tt.username && (
                                                                <p className="text-[11px] text-slate-400">@{tt.username}</p>
                                                            )}
                                                        </div>
                                                    </div>

                                                    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                                                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                                                            {mapping.enabled && selectedCount > 0 ? 'Active' : 'Paused'}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            disabled={selectedCount === 0}
                                                            onClick={() => toggleMappingEnabled(tt)}
                                                            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer disabled:opacity-40 ${
                                                                mapping.enabled && selectedCount > 0
                                                                    ? 'bg-indigo-600'
                                                                    : 'bg-slate-300 dark:bg-slate-600'
                                                            }`}
                                                        >
                                                            <span
                                                                className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transform transition-transform ${
                                                                    mapping.enabled && selectedCount > 0
                                                                        ? 'translate-x-4'
                                                                        : 'translate-x-0.5'
                                                                }`}
                                                            />
                                                        </button>
                                                    </label>
                                                </div>

                                                {/* Target Facebook Pages Multi-Select */}
                                                <div className="pt-3">
                                                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                                                        Auto-post videos as Facebook Reel to:
                                                    </p>
                                                    {facebookPages.length === 0 ? (
                                                        <p className="text-xs text-amber-600 dark:text-amber-400">
                                                            Connect at least one Facebook Page in Settings → Integrations first.
                                                        </p>
                                                    ) : (
                                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                                            {facebookPages.map((fb) => {
                                                                const isChecked = mapping.facebookPageIds.includes(fb.id);
                                                                return (
                                                                    <button
                                                                        key={fb.id}
                                                                        type="button"
                                                                        onClick={() => toggleFacebookTarget(tt, fb.id)}
                                                                        className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                                                                            isChecked
                                                                                ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-blue-100 ring-1 ring-blue-500/20'
                                                                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                                                                        }`}
                                                                    >
                                                                        <div
                                                                            className={`w-4 h-4 rounded-md border flex items-center justify-center flex-shrink-0 ${
                                                                                isChecked
                                                                                    ? 'bg-blue-600 border-blue-600 text-white'
                                                                                    : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                                                                            }`}
                                                                        >
                                                                            {isChecked && <Check size={11} strokeWidth={3} />}
                                                                        </div>
                                                                        <Facebook
                                                                            size={14}
                                                                            className="text-blue-600 flex-shrink-0"
                                                                        />
                                                                        <span className="text-xs font-semibold truncate flex-1">
                                                                            {fb.page_name}
                                                                        </span>
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    ) : activeTab === 'ai' ? (
                        /* ═══════ COMPARTMENT 2: AI INSTRUCTION ═══════ */
                        <div className="space-y-4">
                            {/* Active AI Provider & Model pulled from Settings -> AI & Messages -> AI Agent */}
                            <div className="rounded-2xl border border-indigo-200/80 dark:border-indigo-800/50 bg-gradient-to-r from-indigo-50/80 to-purple-50/50 dark:from-indigo-950/30 dark:to-purple-950/20 p-4 flex items-center justify-between gap-4 flex-wrap">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shadow-xs">
                                        <Cpu size={18} />
                                    </div>
                                    <div>
                                        <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                                            Active AI Provider (Settings → AI & Messages → AI Agent)
                                        </p>
                                        <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                                            {aiConfig
                                                ? `${aiConfig.provider === 'gemini' ? 'Google Gemini' : 'OpenAI'} — ${aiConfig.model}`
                                                : 'Loading AI Provider…'}
                                        </p>
                                    </div>
                                </div>
                                {aiConfig && (
                                    <span
                                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                                            aiConfig.hasApiKey
                                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                                : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                        }`}
                                    >
                                        {aiConfig.hasApiKey ? (
                                            <>
                                                <ShieldCheck size={13} /> API Key Ready
                                            </>
                                        ) : (
                                            <>
                                                <AlertCircle size={13} /> Add API Key in Settings → AI Agent
                                            </>
                                        )}
                                    </span>
                                )}
                            </div>

                            {/* Quick Presets */}
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                                    Quick Instruction Presets
                                </label>
                                <div className="flex flex-wrap gap-2">
                                    {INSTRUCTION_PRESETS.map((preset) => (
                                        <button
                                            key={preset.label}
                                            type="button"
                                            onClick={() => setConfig((prev) => ({ ...prev, aiInstructions: preset.text }))}
                                            className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-indigo-100 hover:text-indigo-700 dark:hover:bg-indigo-900/40 dark:hover:text-indigo-300 border border-slate-200 dark:border-slate-700 transition-all cursor-pointer"
                                        >
                                            ✨ {preset.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Custom AI Instruction Textarea */}
                            <div>
                                <div className="flex items-center justify-between mb-1.5">
                                    <label className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                                        AI Instruction for Facebook Reels
                                    </label>
                                    <span className="text-[11px] text-slate-400">
                                        AI generates a unique Reel Title, Caption & Hashtags
                                    </span>
                                </div>
                                <textarea
                                    value={config.aiInstructions}
                                    onChange={(e) =>
                                        setConfig((prev) => ({ ...prev, aiInstructions: e.target.value }))
                                    }
                                    rows={7}
                                    placeholder="Example: Write in friendly Nepali + English mix. Always create a catchy Facebook Reel title different from TikTok. Include price if shown, Cash on Delivery info, and phone number 98XXXXXXXX..."
                                    className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 outline-none resize-y leading-relaxed"
                                />
                                <p className="text-[11px] text-slate-400 mt-1.5">
                                    Tip: AI also inspects the TikTok video thumbnail + original TikTok caption, removes TikTok-only tags like <code>#fyp</code>, and creates fresh Facebook Reel text tailored to your target Facebook Page.
                                </p>
                            </div>
                        </div>
                    ) : (
                        /* ═══════ COMPARTMENT 3: PUBLISH MODE & 1-HR CRON ═══════ */
                        <div className="space-y-5">
                            {/* Master Cron Toggle & Interval */}
                            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-4 bg-slate-50/70 dark:bg-slate-800/40 space-y-4">
                                <div className="flex items-center justify-between gap-4 flex-wrap">
                                    <div>
                                        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                            <RefreshCw size={15} className="text-indigo-600" />
                                            Automatic TikTok Sync (Cronjob)
                                        </h3>
                                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                            Automatically checks your mapped TikTok accounts for newly uploaded videos on schedule
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setConfig((prev) => ({ ...prev, enabled: !prev.enabled }))}
                                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                                            config.enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                                        }`}
                                    >
                                        <span
                                            className={`inline-block h-4.5 w-4.5 rounded-full bg-white shadow-sm transform transition-transform ${
                                                config.enabled ? 'translate-x-5.5' : 'translate-x-0.5'
                                            }`}
                                        />
                                    </button>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-700/60">
                                    <div>
                                        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                                            Auto-Sync Interval
                                        </label>
                                        <select
                                            value={config.intervalMinutes}
                                            onChange={(e) =>
                                                setConfig((prev) => ({
                                                    ...prev,
                                                    intervalMinutes: Number(e.target.value) || 60,
                                                }))
                                            }
                                            className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:border-indigo-500"
                                        >
                                            <option value={30}>Every 30 Minutes</option>
                                            <option value={60}>Every 1 Hour (Recommended)</option>
                                            <option value={120}>Every 2 Hours</option>
                                            <option value={180}>Every 3 Hours</option>
                                            <option value={360}>Every 6 Hours</option>
                                        </select>
                                    </div>
                                    <div className="flex flex-col justify-center text-xs text-slate-500 dark:text-slate-400">
                                        <span>
                                            <b>Last Auto/Manual Sync:</b> {fmtDateTime(config.lastSyncAt)}
                                        </span>
                                        {config.lastSyncStatus && (
                                            <span className="text-[11px] text-slate-500 truncate mt-0.5" title={config.lastSyncStatus}>
                                                {config.lastSyncStatus}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* 3 Publishing Modes */}
                            <div>
                                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-2.5">
                                    When a New TikTok Video Is Found, What Should Happen?
                                </label>
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                    {/* Option 1: Save as Draft */}
                                    <button
                                        type="button"
                                        onClick={() => setConfig((prev) => ({ ...prev, publishMode: 'draft' }))}
                                        className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex flex-col gap-2 ${
                                            config.publishMode === 'draft'
                                                ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/35 ring-2 ring-indigo-500/20'
                                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 hover:border-slate-300'
                                        }`}
                                    >
                                        <div className="flex items-center justify-between">
                                            <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center">
                                                <Edit3 size={15} />
                                            </div>
                                            {config.publishMode === 'draft' && (
                                                <span className="w-5 h-5 rounded-full bg-indigo-600 text-white flex items-center justify-center">
                                                    <Check size={12} strokeWidth={3} />
                                                </span>
                                            )}
                                        </div>
                                        <div>
                                            <p className="text-sm font-bold text-slate-900 dark:text-white">Save as Draft</p>
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                                                AI prepares the Facebook Reel video, title & caption and saves it in <b>Draft</b> so a human can review, edit, and verify before publishing.
                                            </p>
                                        </div>
                                    </button>

                                    {/* Option 2: Publish Direct */}
                                    <button
                                        type="button"
                                        onClick={() => setConfig((prev) => ({ ...prev, publishMode: 'publish' }))}
                                        className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex flex-col gap-2 ${
                                            config.publishMode === 'publish'
                                                ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/35 ring-2 ring-emerald-500/20'
                                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 hover:border-slate-300'
                                        }`}
                                    >
                                        <div className="flex items-center justify-between">
                                            <div className="w-8 h-8 rounded-xl bg-emerald-100 dark:bg-emerald-900/50 text-emerald-600 dark:text-emerald-300 flex items-center justify-center">
                                                <Send size={15} />
                                            </div>
                                            {config.publishMode === 'publish' && (
                                                <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center">
                                                    <Check size={12} strokeWidth={3} />
                                                </span>
                                            )}
                                        </div>
                                        <div>
                                            <p className="text-sm font-bold text-slate-900 dark:text-white">Publish Direct</p>
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                                                100% automatic! AI generates the Facebook Reel title & caption and publishes it directly as a <b>Facebook Reel</b> on your mapped Page(s).
                                            </p>
                                        </div>
                                    </button>

                                    {/* Option 3: AI Smart Schedule */}
                                    <button
                                        type="button"
                                        onClick={() => setConfig((prev) => ({ ...prev, publishMode: 'schedule' }))}
                                        className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex flex-col gap-2 ${
                                            config.publishMode === 'schedule'
                                                ? 'border-violet-500 bg-violet-50/70 dark:bg-violet-950/35 ring-2 ring-violet-500/20'
                                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 hover:border-slate-300'
                                        }`}
                                    >
                                        <div className="flex items-center justify-between">
                                            <div className="w-8 h-8 rounded-xl bg-violet-100 dark:bg-violet-900/50 text-violet-600 dark:text-violet-300 flex items-center justify-center">
                                                <Calendar size={15} />
                                            </div>
                                            {config.publishMode === 'schedule' && (
                                                <span className="w-5 h-5 rounded-full bg-violet-600 text-white flex items-center justify-center">
                                                    <Check size={12} strokeWidth={3} />
                                                </span>
                                            )}
                                        </div>
                                        <div>
                                            <p className="text-sm font-bold text-slate-900 dark:text-white">AI Smart Schedule</p>
                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                                                AI analyzes previous Facebook post <b>times, views, reach & engagement</b> to pick the best Reel schedule time. Humans can change the schedule anytime.
                                            </p>
                                        </div>
                                    </button>
                                </div>
                            </div>

                            {/* Manual Sync & Test Controls */}
                            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-4 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-800/50">
                                <div className="text-xs text-slate-600 dark:text-slate-300">
                                    <p className="font-bold text-slate-900 dark:text-white">Run / Test Pipeline Manually</p>
                                    <p className="text-[11px] text-slate-400">
                                        Auto-sync ignores older TikTok videos posted before you enabled a mapping. Use <b>Test Latest Video</b> to test immediately on your newest unsynced TikTok video.
                                    </p>
                                </div>
                                <div className="flex items-center gap-2 flex-wrap">
                                    <button
                                        type="button"
                                        disabled={!!syncingMode || saving}
                                        onClick={() => handleSyncNow('new')}
                                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-indigo-50 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 border border-indigo-200 dark:border-indigo-800 transition-all cursor-pointer disabled:opacity-50"
                                    >
                                        {syncingMode === 'new' ? (
                                            <Loader2 size={13} className="animate-spin" />
                                        ) : (
                                            <RefreshCw size={13} />
                                        )}
                                        Sync New Videos
                                    </button>
                                    <button
                                        type="button"
                                        disabled={!!syncingMode || saving}
                                        onClick={() => handleSyncNow('latest_one')}
                                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-violet-600 hover:bg-violet-700 text-white shadow-sm transition-all cursor-pointer disabled:opacity-50"
                                    >
                                        {syncingMode === 'latest_one' ? (
                                            <Loader2 size={13} className="animate-spin" />
                                        ) : (
                                            <Play size={12} className="fill-white" />
                                        )}
                                        Test Latest Video
                                    </button>
                                </div>
                            </div>

                            {/* Recent Sync Activity Logs */}
                            {logs.length > 0 && (
                                <div className="space-y-2">
                                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                                        <History size={12} /> Recent Auto-Sync Runs
                                    </p>
                                    <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                                        {logs.slice(0, 6).map((log, i) => (
                                            <div
                                                key={i}
                                                className="text-xs p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-800/40 space-y-1"
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="font-bold text-slate-700 dark:text-slate-200">
                                                        {fmtDateTime(log.timestamp)}{' '}
                                                        <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 ml-1">
                                                            {log.trigger}
                                                        </span>
                                                    </span>
                                                    <span className="text-[11px] text-slate-500">
                                                        {log.checkedAccounts} acct · {log.foundNewVideos} new ·{' '}
                                                        <b className="text-emerald-600">{log.createdPosts} created</b>
                                                    </span>
                                                </div>
                                                {log.details?.map((d, di) => (
                                                    <div key={di} className="text-[11px] text-slate-500 pl-2 border-l-2 border-indigo-300 dark:border-indigo-700">
                                                        <b>{d.tiktokAccount}</b> → {d.targetPages.join(', ')} ({d.status}
                                                        {d.scheduledAt ? `, ${fmtDateTime(d.scheduledAt)}` : ''})
                                                        {d.scheduleReason && (
                                                            <div className="text-[10px] text-violet-600 dark:text-violet-400">
                                                                ✨ {d.scheduleReason}
                                                            </div>
                                                        )}
                                                        {d.error && (
                                                            <div className="text-[10px] text-amber-600 dark:text-amber-400">
                                                                ⚠️ {d.error}
                                                            </div>
                                                        )}
                                                    </div>
                                                ))}
                                                {log.errors?.length > 0 && log.details?.length === 0 && (
                                                    <p className="text-[11px] text-red-500">{log.errors[0]}</p>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-center justify-between gap-3 flex-shrink-0">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <Film size={13} className="text-blue-500" />
                        <span>All synced TikTok videos publish as <b>Facebook Reels</b></span>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                            Close
                        </button>
                        <button
                            type="button"
                            onClick={handleSave}
                            disabled={saving || loading}
                            className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-500/20 disabled:opacity-50 cursor-pointer transition-all active:scale-95"
                        >
                            {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                            {saving ? 'Saving…' : 'Save Settings'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
