import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ActivityIndicator,
    ScrollView,
    Alert,
    Linking,
    Clipboard
} from 'react-native';
import {
    Sparkles,
    ShoppingBag,
    AlertTriangle,
    HelpCircle,
    CheckCircle2,
    Check,
    RefreshCw,
    Phone,
    MapPin,
    Copy,
    Plus,
    Tag,
    Info,
    Calendar,
    DollarSign,
    CheckCheck
} from 'lucide-react-native';
import { Colors, Spacing, Radius } from '../theme/theme';
import { API_URL } from '../api/config';

export interface ImportantPoint {
    type: 'phone' | 'address' | 'order' | 'issue' | 'inquiry' | 'human_help' | 'general';
    label: string;
    value: string;
    urgency?: 'normal' | 'medium' | 'high';
}

export interface OrderAnalysisItem {
    name: string;
    quantity?: number;
    price?: number | string;
    notes?: string;
}

export interface OrderAnalysis {
    phone?: string;
    phones?: string[];
    address?: string;
    confirmed_products?: OrderAnalysisItem[];
    product_price?: number | string;
    ai_quoted_price?: number | string;
    delivery_charge?: string;
    total_amount?: number | string;
    order_notes?: string;
}

export interface ConversationTriageResult {
    status: 'order_confirmed' | 'urgent_issue' | 'item_inquiry' | 'resolved' | 'normal';
    urgency: 'low' | 'medium' | 'high';
    important_points: ImportantPoint[];
    order_analysis?: OrderAnalysis;
    ai_action_summary: string;
    customer_current_intent: string;
    suggested_action: string;
    analyzed_at: string;
}

interface ChatIntelligenceViewProps {
    conversationId: string;
    customerName: string;
    customerId?: string;
    pageName?: string;
    platform?: string;
    initialTriage?: ConversationTriageResult | null;
    token: string | null;
    onTriageChange?: (newTriage: ConversationTriageResult) => void;
    onCreateOrderPrefill?: (data: { phone?: string; address?: string }) => void;
}

export default function ChatIntelligenceView({
    conversationId,
    customerName,
    customerId,
    pageName,
    platform,
    initialTriage,
    token,
    onTriageChange,
    onCreateOrderPrefill
}: ChatIntelligenceViewProps) {
    const [triage, setTriage] = useState<ConversationTriageResult | null>(initialTriage || null);
    const [loading, setLoading] = useState<boolean>(!initialTriage);
    const [refreshing, setRefreshing] = useState<boolean>(false);
    const [resolving, setResolving] = useState<boolean>(false);
    const [copiedField, setCopiedField] = useState<string | null>(null);

    const copyToClipboard = (text: string, field: string) => {
        if (!text) return;
        try {
            Clipboard.setString(text);
            setCopiedField(field);
            setTimeout(() => setCopiedField(null), 2000);
        } catch (e) {
            Alert.alert('Copied', text);
        }
    };

    const getAuthHeaders = () => {
        return {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
        };
    };

    const fetchTriage = async () => {
        if (!conversationId) return;
        try {
            setLoading(true);
            const res = await fetch(`${API_URL}/api/conversations/${conversationId}/triage`, {
                headers: getAuthHeaders()
            });
            if (res.ok) {
                const data = await res.json();
                if (data?.success && data?.data) {
                    setTriage(data.data);
                    if (onTriageChange) onTriageChange(data.data);
                }
            }
        } catch (err) {
            console.error('Failed to fetch triage intelligence:', err);
        } finally {
            setLoading(false);
        }
    };

    const handleRefresh = async () => {
        if (!conversationId || refreshing) return;
        try {
            setRefreshing(true);
            const res = await fetch(`${API_URL}/api/conversations/${conversationId}/triage/summary`, {
                method: 'POST',
                headers: getAuthHeaders()
            });
            if (res.ok) {
                const data = await res.json();
                if (data?.success && data?.data) {
                    setTriage(data.data);
                    if (onTriageChange) onTriageChange(data.data);
                }
            }
        } catch (err) {
            console.error('Failed to refresh triage intelligence:', err);
            Alert.alert('Refresh Failed', 'Unable to refresh intelligence at this moment.');
        } finally {
            setRefreshing(false);
        }
    };

    const handleMarkDone = async () => {
        if (!conversationId || resolving) return;
        try {
            setResolving(true);
            const res = await fetch(`${API_URL}/api/conversations/${conversationId}/triage/resolve`, {
                method: 'POST',
                headers: getAuthHeaders()
            });
            if (res.ok) {
                const data = await res.json();
                if (data?.success && data?.data) {
                    setTriage(data.data);
                    if (onTriageChange) onTriageChange(data.data);
                }
            }
        } catch (err) {
            console.error('Failed to resolve triage:', err);
            Alert.alert('Action Failed', 'Could not update status to solved.');
        } finally {
            setResolving(false);
        }
    };

    useEffect(() => {
        if (initialTriage) {
            setTriage(initialTriage);
            setLoading(false);
        } else {
            fetchTriage();
        }
    }, [conversationId, initialTriage]);

    // Distinct extracted phones
    const getPhones = (): string[] => {
        const list: string[] = [];
        if (triage?.order_analysis) {
            if (Array.isArray(triage.order_analysis.phones)) {
                for (const p of triage.order_analysis.phones) {
                    const clean = String(p).trim();
                    if (clean && !list.includes(clean)) list.push(clean);
                }
            }
            if (triage.order_analysis.phone) {
                const parts = String(triage.order_analysis.phone).split(',').map(s => s.trim());
                for (const p of parts) {
                    if (p && !list.includes(p)) list.push(p);
                }
            }
        }
        if (Array.isArray(triage?.important_points)) {
            for (const pt of triage!.important_points) {
                if (pt.type === 'phone' && pt.value) {
                    const matches = pt.value.match(/(?:98\d{8}|97\d{8}|01\d{7})/g);
                    if (matches) {
                        for (const m of matches) {
                            if (!list.includes(m)) list.push(m);
                        }
                    }
                }
            }
        }
        return list;
    };

    const distinctPhones = getPhones();
    const extractedAddress = triage?.order_analysis?.address ||
        triage?.important_points?.find((p: any) => p.type === 'address')?.value || '';

    // Status visual badge
    const renderStatusBadge = () => {
        if (!triage) return null;
        switch (triage.status) {
            case 'order_confirmed':
                return (
                    <View style={[styles.statusBadge, { backgroundColor: '#ECFDF5', borderColor: '#A7F3D0' }]}>
                        <ShoppingBag size={13} color="#059669" />
                        <Text style={[styles.statusBadgeText, { color: '#047857' }]}>Order Confirmed</Text>
                    </View>
                );
            case 'urgent_issue':
                return (
                    <View style={[styles.statusBadge, { backgroundColor: '#FFF1F2', borderColor: '#FECDD3' }]}>
                        <AlertTriangle size={13} color="#E11D48" />
                        <Text style={[styles.statusBadgeText, { color: '#BE123C' }]}>Urgent Issue / Damage</Text>
                    </View>
                );
            case 'item_inquiry':
                return (
                    <View style={[styles.statusBadge, { backgroundColor: '#FFFBEB', borderColor: '#FDE68A' }]}>
                        <HelpCircle size={13} color="#D97706" />
                        <Text style={[styles.statusBadgeText, { color: '#B45309' }]}>Product Inquiry</Text>
                    </View>
                );
            case 'resolved':
                return (
                    <View style={[styles.statusBadge, { backgroundColor: '#F1F5F9', borderColor: '#E2E8F0' }]}>
                        <CheckCircle2 size={13} color="#64748B" />
                        <Text style={[styles.statusBadgeText, { color: '#475569' }]}>Solved / Handled</Text>
                    </View>
                );
            default:
                return (
                    <View style={[styles.statusBadge, { backgroundColor: '#EEF2FF', borderColor: '#C7D2FE' }]}>
                        <Sparkles size={13} color="#4F46E5" />
                        <Text style={[styles.statusBadgeText, { color: '#4338CA' }]}>Normal Chat</Text>
                    </View>
                );
        }
    };

    if (loading) {
        return (
            <View style={styles.centerBox}>
                <ActivityIndicator size="large" color={Colors.primary} />
                <Text style={styles.loadingText}>Analyzing chat with AI...</Text>
            </View>
        );
    }

    return (
        <ScrollView style={styles.container} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            {/* Header Control Bar */}
            <View style={styles.headerBar}>
                <View style={styles.headerLeft}>
                    <View style={styles.iconCircle}>
                        <Sparkles size={16} color={Colors.primary} />
                    </View>
                    <View>
                        <Text style={styles.headerTitle}>Chat Intelligence</Text>
                        <Text style={styles.headerSub}>AI Triage & Auto-Extraction</Text>
                    </View>
                </View>

                <View style={styles.headerActions}>
                    <TouchableOpacity
                        style={[styles.refreshButton, refreshing && { opacity: 0.6 }]}
                        onPress={handleRefresh}
                        disabled={refreshing}
                        activeOpacity={0.7}
                    >
                        <RefreshCw size={14} color={Colors.text} style={refreshing ? { transform: [{ rotate: '45deg' }] } : undefined} />
                    </TouchableOpacity>

                    {triage && triage.status !== 'resolved' ? (
                        <TouchableOpacity
                            style={[styles.doneButton, resolving && { opacity: 0.6 }]}
                            onPress={handleMarkDone}
                            disabled={resolving}
                            activeOpacity={0.8}
                        >
                            <Check size={13} color="#FFFFFF" />
                            <Text style={styles.doneButtonText}>{resolving ? 'Saving...' : 'Done'}</Text>
                        </TouchableOpacity>
                    ) : (
                        <View style={styles.solvedPill}>
                            <CheckCircle2 size={13} color="#059669" />
                            <Text style={styles.solvedPillText}>Solved</Text>
                        </View>
                    )}
                </View>
            </View>

            {/* Current Status Pill */}
            <View style={styles.statusRow}>
                <Text style={styles.sectionLabel}>DETECTED STATUS</Text>
                {renderStatusBadge()}
            </View>

            {/* Customer Intent & Suggested Action Card */}
            <View style={styles.card}>
                <View style={styles.cardHeader}>
                    <Tag size={15} color={Colors.primary} />
                    <Text style={styles.cardTitle}>Customer Intent & Action</Text>
                </View>

                <View style={styles.fieldBlock}>
                    <Text style={styles.fieldLabel}>CURRENT INTENT</Text>
                    <Text style={styles.intentText}>
                        {triage?.customer_current_intent || 'Engaged in conversation.'}
                    </Text>
                </View>

                {triage?.suggested_action ? (
                    <View style={styles.actionBox}>
                        <Text style={styles.actionLabel}>SUGGESTED NEXT STEP</Text>
                        <Text style={styles.actionText}>{triage.suggested_action}</Text>
                    </View>
                ) : null}

                {triage?.ai_action_summary ? (
                    <View style={[styles.fieldBlock, { marginTop: 10 }]}>
                        <Text style={styles.fieldLabel}>AI SUMMARY</Text>
                        <Text style={styles.summaryText}>{triage.ai_action_summary}</Text>
                    </View>
                ) : null}
            </View>

            {/* Extracted Customer Information Card */}
            <View style={styles.card}>
                <View style={styles.cardHeader}>
                    <Info size={15} color="#059669" />
                    <Text style={styles.cardTitle}>Extracted Customer Details</Text>
                </View>

                {/* Phone Numbers */}
                <View style={styles.fieldBlock}>
                    <Text style={styles.fieldLabel}>PHONE NUMBERS</Text>
                    {distinctPhones.length > 0 ? (
                        <View style={styles.chipRow}>
                            {distinctPhones.map((ph, idx) => (
                                <View key={idx} style={styles.infoChip}>
                                    <Phone size={13} color="#059669" />
                                    <Text style={styles.chipText}>{ph}</Text>
                                    <TouchableOpacity
                                        onPress={() => copyToClipboard(ph, `phone_${idx}`)}
                                        style={styles.copyBtn}
                                    >
                                        {copiedField === `phone_${idx}` ? (
                                            <CheckCheck size={13} color="#059669" />
                                        ) : (
                                            <Copy size={13} color="#6B7280" />
                                        )}
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        onPress={() => Linking.openURL(`tel:${ph}`)}
                                        style={styles.callBtn}
                                    >
                                        <Text style={styles.callBtnText}>Call</Text>
                                    </TouchableOpacity>
                                </View>
                            ))}
                        </View>
                    ) : (
                        <Text style={styles.emptyNote}>No phone number detected in chat</Text>
                    )}
                </View>

                {/* Address */}
                <View style={[styles.fieldBlock, { marginTop: 12 }]}>
                    <Text style={styles.fieldLabel}>DELIVERY ADDRESS</Text>
                    {extractedAddress ? (
                        <View style={styles.addressBox}>
                            <MapPin size={15} color="#2563EB" style={{ marginTop: 2 }} />
                            <Text style={styles.addressText} numberOfLines={2}>
                                {extractedAddress}
                            </Text>
                            <TouchableOpacity
                                onPress={() => copyToClipboard(extractedAddress, 'address')}
                                style={styles.copyBtn}
                            >
                                {copiedField === 'address' ? (
                                    <CheckCheck size={14} color="#059669" />
                                ) : (
                                    <Copy size={14} color="#6B7280" />
                                )}
                            </TouchableOpacity>
                        </View>
                    ) : (
                        <Text style={styles.emptyNote}>No delivery address specified yet</Text>
                    )}
                </View>

                {/* Create Order Shortcut Button */}
                {onCreateOrderPrefill && (distinctPhones.length > 0 || extractedAddress) && (
                    <TouchableOpacity
                        style={styles.createOrderBtn}
                        onPress={() => onCreateOrderPrefill({
                            phone: distinctPhones[0] || '',
                            address: extractedAddress
                        })}
                        activeOpacity={0.8}
                    >
                        <Plus size={16} color="#FFFFFF" />
                        <Text style={styles.createOrderBtnText}>Create Order with this Details</Text>
                    </TouchableOpacity>
                )}
            </View>

            {/* Order Analysis Products Card */}
            {triage?.order_analysis && (
                (triage.order_analysis.confirmed_products && triage.order_analysis.confirmed_products.length > 0) ||
                triage.order_analysis.total_amount ||
                triage.order_analysis.ai_quoted_price
            ) ? (
                <View style={styles.card}>
                    <View style={styles.cardHeader}>
                        <ShoppingBag size={15} color="#D97706" />
                        <Text style={styles.cardTitle}>Inquired / Confirmed Products</Text>
                    </View>

                    {triage.order_analysis.confirmed_products?.map((prod: any, idx: number) => (
                        <View key={idx} style={styles.productRow}>
                            <View style={{ flex: 1 }}>
                                <Text style={styles.productName}>{prod.name}</Text>
                                {prod.notes ? <Text style={styles.productNotes}>{prod.notes}</Text> : null}
                            </View>
                            <View style={{ alignItems: 'flex-end' }}>
                                <Text style={styles.productQty}>Qty: {prod.quantity || 1}</Text>
                                {prod.price ? <Text style={styles.productPrice}>Rs. {prod.price}</Text> : null}
                            </View>
                        </View>
                    ))}

                    <View style={styles.totalsRow}>
                        <Text style={styles.totalsLabel}>Quoted / Est. Total:</Text>
                        <Text style={styles.totalsValue}>
                            Rs. {triage.order_analysis.total_amount || triage.order_analysis.ai_quoted_price || '0'}
                        </Text>
                    </View>
                </View>
            ) : null}

            {/* Important Points List */}
            {Array.isArray(triage?.important_points) && triage.important_points.length > 0 ? (
                <View style={styles.card}>
                    <View style={styles.cardHeader}>
                        <Calendar size={15} color="#6366F1" />
                        <Text style={styles.cardTitle}>Key Points & Logged Mentions</Text>
                    </View>

                    {triage.important_points.map((pt: any, idx: number) => (
                        <View key={idx} style={styles.pointRow}>
                            <View style={[
                                styles.pointDot,
                                pt.urgency === 'high' ? { backgroundColor: '#EF4444' } :
                                pt.urgency === 'medium' ? { backgroundColor: '#F59E0B' } :
                                { backgroundColor: '#3B82F6' }
                            ]} />
                            <View style={{ flex: 1 }}>
                                <Text style={styles.pointLabel}>{pt.label || pt.type.toUpperCase()}</Text>
                                <Text style={styles.pointValue}>{pt.value}</Text>
                            </View>
                        </View>
                    ))}
                </View>
            ) : null}
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#F8FAFC',
    },
    scrollContent: {
        padding: 14,
        paddingBottom: 40,
    },
    centerBox: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 30,
        backgroundColor: '#F8FAFC',
    },
    loadingText: {
        marginTop: 12,
        fontSize: 13,
        fontWeight: '600',
        color: Colors.textSecondary,
    },
    headerBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: '#FFFFFF',
        borderRadius: 14,
        padding: 12,
        marginBottom: 10,
        borderWidth: 1,
        borderColor: '#E2E8F0',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.05,
        shadowRadius: 2,
        elevation: 1,
    },
    headerLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    iconCircle: {
        width: 32,
        height: 32,
        borderRadius: 16,
        backgroundColor: Colors.primaryLite,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: {
        fontSize: 14,
        fontWeight: '700',
        color: Colors.text,
    },
    headerSub: {
        fontSize: 11,
        color: Colors.textSecondary,
    },
    headerActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    refreshButton: {
        width: 32,
        height: 32,
        borderRadius: 8,
        backgroundColor: '#F1F5F9',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: '#E2E8F0',
    },
    doneButton: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: '#059669',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
    },
    doneButtonText: {
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: '700',
    },
    solvedPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 8,
        backgroundColor: '#ECFDF5',
    },
    solvedPillText: {
        color: '#059669',
        fontSize: 12,
        fontWeight: '700',
    },
    statusRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 4,
        marginBottom: 10,
    },
    sectionLabel: {
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 0.5,
        color: '#64748B',
    },
    statusBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 20,
        borderWidth: 1,
    },
    statusBadgeText: {
        fontSize: 12,
        fontWeight: '700',
    },
    card: {
        backgroundColor: '#FFFFFF',
        borderRadius: 14,
        padding: 14,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: '#E2E8F0',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.04,
        shadowRadius: 2,
        elevation: 1,
    },
    cardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingBottom: 8,
        marginBottom: 10,
        borderBottomWidth: 1,
        borderBottomColor: '#F1F5F9',
    },
    cardTitle: {
        fontSize: 13,
        fontWeight: '700',
        color: '#1E293B',
    },
    fieldBlock: {
        marginBottom: 6,
    },
    fieldLabel: {
        fontSize: 10,
        fontWeight: '700',
        color: '#64748B',
        letterSpacing: 0.5,
        marginBottom: 4,
    },
    intentText: {
        fontSize: 13,
        fontWeight: '600',
        color: '#0F172A',
        lineHeight: 18,
    },
    actionBox: {
        backgroundColor: '#EFF6FF',
        borderRadius: 8,
        padding: 10,
        marginTop: 8,
        borderLeftWidth: 3,
        borderLeftColor: '#2563EB',
    },
    actionLabel: {
        fontSize: 10,
        fontWeight: '800',
        color: '#1E40AF',
        letterSpacing: 0.5,
        marginBottom: 2,
    },
    actionText: {
        fontSize: 12,
        fontWeight: '600',
        color: '#1E3A8A',
        lineHeight: 16,
    },
    summaryText: {
        fontSize: 12,
        color: '#475569',
        lineHeight: 17,
    },
    chipRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginTop: 2,
    },
    infoChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: '#F0FDF4',
        borderWidth: 1,
        borderColor: '#BBF7D0',
        borderRadius: 8,
        paddingVertical: 5,
        paddingHorizontal: 8,
    },
    chipText: {
        fontSize: 12,
        fontWeight: '700',
        color: '#166534',
    },
    copyBtn: {
        padding: 4,
    },
    callBtn: {
        backgroundColor: '#059669',
        borderRadius: 5,
        paddingHorizontal: 6,
        paddingVertical: 2,
    },
    callBtnText: {
        color: '#FFFFFF',
        fontSize: 10,
        fontWeight: '800',
    },
    addressBox: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 6,
        backgroundColor: '#F8FAFC',
        borderWidth: 1,
        borderColor: '#E2E8F0',
        borderRadius: 8,
        padding: 8,
    },
    addressText: {
        flex: 1,
        fontSize: 12,
        fontWeight: '500',
        color: '#334155',
        lineHeight: 17,
    },
    emptyNote: {
        fontSize: 12,
        fontStyle: 'italic',
        color: '#94A3B8',
    },
    createOrderBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        backgroundColor: Colors.primary,
        borderRadius: 10,
        paddingVertical: 10,
        marginTop: 12,
    },
    createOrderBtnText: {
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: '700',
    },
    productRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 6,
        borderBottomWidth: 1,
        borderBottomColor: '#F1F5F9',
    },
    productName: {
        fontSize: 13,
        fontWeight: '600',
        color: '#1E293B',
    },
    productNotes: {
        fontSize: 11,
        color: '#64748B',
    },
    productQty: {
        fontSize: 11,
        fontWeight: '600',
        color: '#475569',
    },
    productPrice: {
        fontSize: 12,
        fontWeight: '700',
        color: '#D97706',
    },
    totalsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingTop: 8,
        marginTop: 4,
    },
    totalsLabel: {
        fontSize: 12,
        fontWeight: '700',
        color: '#475569',
    },
    totalsValue: {
        fontSize: 14,
        fontWeight: '800',
        color: Colors.primary,
    },
    pointRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
        paddingVertical: 6,
        borderBottomWidth: 1,
        borderBottomColor: '#F8FAFC',
    },
    pointDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        marginTop: 4,
    },
    pointLabel: {
        fontSize: 10,
        fontWeight: '800',
        color: '#64748B',
        textTransform: 'uppercase',
    },
    pointValue: {
        fontSize: 12,
        fontWeight: '500',
        color: '#1E293B',
        lineHeight: 16,
    },
});
