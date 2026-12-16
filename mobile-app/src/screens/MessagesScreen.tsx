import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
    StyleSheet,
    View,
    Text,
    SectionList,
    Image,
    TouchableOpacity,
    StatusBar,
    ActivityIndicator,
    RefreshControl,
    Alert,
    Modal,
    ScrollView,
    Animated,
    PanResponder,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Colors, Spacing, Radius } from '../theme/theme';
import { Edit2, MessageCircle, Filter, ChevronDown, ChevronUp, X, ShoppingBag, AlertTriangle, HelpCircle, CheckCircle2, Check } from 'lucide-react-native';
import { supabase } from '../api/supabase';
import { format } from 'date-fns';
import { API_URL } from '../api/config';
import { useAuth } from '../context/AuthContext';

interface Conversation {
    id: string;
    customer_name: string;
    customer_profile_pic?: string;
    last_message: string;
    last_message_at: string;
    platform: string;
    page_name: string;
    page_id?: string;
    customer_id?: string;
    has_phone_number?: boolean;
    unread_count?: number;
    orders?: {
        order_number: string;
        order_status: string;
        created_at: string;
    }[];
    aiTriage?: any;
    aiTriageStatus?: 'order_confirmed' | 'urgent_issue' | 'item_inquiry' | 'resolved' | 'normal' | null;
}

const hasPhoneNumber = (text: string) => {
    if (!text) return false;
    const phoneRegex = /(?:\b9[78]\d{8}\b)|(?:\b\d{10}\b)/;
    return phoneRegex.test(text);
};

const ConversationItem = ({
    item,
    navigation,
    onMarkAsRead,
}: {
    item: Conversation;
    navigation: any;
    onMarkAsRead: (conv: Conversation) => void;
}) => {
    const isUnread = (item.unread_count || 0) > 0;
    const translateX = useRef(new Animated.Value(0)).current;

    const panResponder = useRef(
        PanResponder.create({
            onMoveShouldSetPanResponder: (_, gesture) =>
                gesture.dx > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.6,
            onPanResponderMove: (_, gesture) => {
                if (gesture.dx > 0) {
                    translateX.setValue(Math.min(gesture.dx, 140));
                }
            },
            onPanResponderRelease: (_, gesture) => {
                if (gesture.dx > 85) {
                    Animated.timing(translateX, {
                        toValue: 130,
                        duration: 140,
                        useNativeDriver: true,
                    }).start(() => {
                        onMarkAsRead(item);
                        Animated.spring(translateX, {
                            toValue: 0,
                            useNativeDriver: true,
                            bounciness: 6,
                        }).start();
                    });
                } else {
                    Animated.spring(translateX, {
                        toValue: 0,
                        useNativeDriver: true,
                        bounciness: 6,
                    }).start();
                }
            },
            onPanResponderTerminate: () => {
                Animated.spring(translateX, {
                    toValue: 0,
                    useNativeDriver: true,
                }).start();
            },
        })
    ).current;

    const formattedTime = item.last_message_at
        ? format(new Date(item.last_message_at), 'p')
        : '';

    // Use Facebook customer profile pic if available, fallback to UI avatars
    const avatarUrl = item.customer_profile_pic || `https://ui-avatars.com/api/?name=${encodeURIComponent(item.customer_name)}&background=random`;

    const containsPhone = item.has_phone_number || hasPhoneNumber(item.last_message) || hasPhoneNumber(item.customer_name);

    // Helper to clean page name
    const cleanPageName = (name?: string) => {
        if (!name) return '';
        let cleaned = name;
        const match = name.match(/Marketplace Profile \(([^)]+)\)/i);
        if (match && match[1]) {
            cleaned = match[1];
        } else {
            cleaned = cleaned.replace(/Marketplace Profile/gi, '').trim();
        }
        cleaned = cleaned.replace(/[()]/g, '').trim();
        return (cleaned || name).toUpperCase();
    };

    return (
        <View style={styles.swipeContainer}>
            {/* Left-to-right swipe action background */}
            <View style={styles.swipeRightAction}>
                <CheckCircle2 size={18} color="#FFFFFF" />
                <Text style={styles.swipeActionText}>Mark as Read</Text>
            </View>

            <Animated.View
                style={{ transform: [{ translateX }] }}
                {...panResponder.panHandlers}
            >
                <TouchableOpacity
                    activeOpacity={0.85}
                    style={[
                        styles.messageItem,
                        isUnread ? styles.unreadItemHighlight : styles.doneItemHighlight,
                    ]}
                    onPress={() => {
                        // @ts-ignore
                        navigation.navigate('ChatDetail', {
                            conversationId: item.id,
                            customerId: item.customer_id,
                            customerName: item.customer_name,
                            customerProfilePic: item.customer_profile_pic,
                            platform: item.platform,
                            pageName: item.page_name,
                            initialTriage: item.aiTriage,
                            aiTriageStatus: item.aiTriageStatus
                        });
                    }}
                >
                    <View style={styles.avatarContainer}>
                        <Image source={{ uri: avatarUrl }} style={styles.avatar} />
                        <View style={[
                            styles.platformBadge,
                            {
                                backgroundColor:
                                    item.platform === 'facebook_marketplace' ? '#00A400' :
                                    item.platform === 'facebook' ? '#1877F2' : '#E4405F'
                            }
                        ]}>
                            <Text style={styles.platformText}>
                                {item.platform === 'facebook_marketplace' ? 'M' : item.platform[0].toUpperCase()}
                            </Text>
                        </View>
                    </View>
                    <View style={styles.messageContent}>
                        <View style={styles.messageHeader}>
                            <View style={styles.nameAndBadge}>
                                <Text style={[styles.userName, isUnread && styles.unreadUserName]} numberOfLines={1}>{item.customer_name}</Text>
                                {containsPhone && (
                                    <View style={styles.phoneBadge}>
                                        <Text style={styles.phoneBadgeText}>N</Text>
                                    </View>
                                )}
                                {/* AI Chat Intelligence Badges */}
                                {item.aiTriageStatus === 'urgent_issue' && (
                                    <View style={[styles.aiTriageBadge, { backgroundColor: '#E11D48' }]}>
                                        <AlertTriangle size={9} color="#FFFFFF" />
                                    </View>
                                )}
                                {item.aiTriageStatus === 'order_confirmed' && (
                                    <View style={[styles.aiTriageBadge, { backgroundColor: '#059669' }]}>
                                        <ShoppingBag size={9} color="#FFFFFF" />
                                    </View>
                                )}
                                {item.aiTriageStatus === 'item_inquiry' && (
                                    <View style={[styles.aiTriageBadge, { backgroundColor: '#D97706' }]}>
                                        <HelpCircle size={9} color="#FFFFFF" />
                                    </View>
                                )}
                                {item.aiTriageStatus === 'resolved' && (
                                    <View style={[styles.aiTriageBadge, { backgroundColor: '#64748B' }]}>
                                        <CheckCircle2 size={9} color="#FFFFFF" />
                                    </View>
                                )}
                            </View>
                            <Text style={[styles.timeText, isUnread && styles.unreadTimeText]}>{formattedTime}</Text>
                        </View>

                        {/* Line 2: Page Name Pill Badge + Order Badge */}
                        <View style={styles.badgesRow}>
                            {item.page_name ? (
                                <View style={styles.pageBadge}>
                                    <Text style={styles.pageBadgeText} numberOfLines={1}>
                                        {cleanPageName(item.page_name)}
                                    </Text>
                                </View>
                            ) : null}
                            {item.orders && item.orders.length > 0 && (
                                <View style={[
                                    styles.statusBadge,
                                    {
                                        backgroundColor:
                                            item.orders[0].order_status === 'New Order' ? '#FEF9C3' :
                                                item.orders[0].order_status === 'Shipped' ? '#DBEAFE' :
                                                    item.orders[0].order_status === 'Delivered' ? '#DCFCE7' :
                                                        item.orders[0].order_status === 'Returned' ? '#FEE2E2' : '#F3F4F6'
                                    }
                                ]}>
                                    <Text style={[
                                        styles.statusBadgeText,
                                        {
                                            color:
                                                item.orders[0].order_status === 'New Order' ? '#854D0E' :
                                                    item.orders[0].order_status === 'Shipped' ? '#1E40AF' :
                                                        item.orders[0].order_status === 'Delivered' ? '#166534' :
                                                            item.orders[0].order_status === 'Returned' ? '#991B1B' : '#374151'
                                        }
                                    ]}>
                                        #{item.orders[0].order_number}{item.orders.length > 1 ? ` +${item.orders.length - 1}` : ''}
                                    </Text>
                                </View>
                            )}
                        </View>

                        {/* Line 3: Last Message Preview + Group indicator dot */}
                        <View style={styles.messageSubHeader}>
                            <Text style={[styles.lastMessage, isUnread && styles.unreadLastMessage]} numberOfLines={1}>
                                {item.last_message || 'No messages yet'}
                            </Text>
                            <View style={isUnread ? styles.unreadDot : styles.doneDot} />
                        </View>
                    </View>
                </TouchableOpacity>
            </Animated.View>
        </View>
    );
};

export default function MessagesScreen({ navigation }: any) {
    const { token } = useAuth();
    const [activeTab, setActiveTab] = useState('Messages');
    const [conversations, setConversations] = useState<Conversation[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const insets = useSafeAreaInsets();

    // Filtering State
    const [showFilters, setShowFilters] = useState(false);
    const [statusFilter, setStatusFilter] = useState<string | null>(null);
    const [platformFilter, setPlatformFilter] = useState<string | null>(null);
    const [availablePlatforms, setAvailablePlatforms] = useState<string[]>([]);
    const [availablePageNames, setAvailablePageNames] = useState<string[]>([]);
    const [activeSelector, setActiveSelector] = useState<'status' | 'platform' | null>(null);

    const orderStatuses = [
        'New Order',
        'Confirmed Order',
        'Ready to Ship',
        'Shipped',
        'Delivery Process',
        'Delivered',
        'Delivery Failed',
        'Hold',
        'Return Process',
        'Return Delivered',
        'Cancelled'
    ];

    const fetchConversations = async (isRefreshing = false) => {
        if (!isRefreshing) setLoading(true);
        try {
            // Build pages mapping (page_id -> page_name)
            const pagesMap: Record<string, string> = {};
            try {
                const { data: dbPages } = await supabase.from('facebook_pages').select('page_id, page_name');
                if (dbPages) {
                    dbPages.forEach((p: any) => {
                        if (p.page_id && p.page_name) {
                            pagesMap[p.page_id] = p.page_name;
                        }
                    });
                }
            } catch (e) {
                console.log('Error fetching facebook_pages:', e);
            }

            try {
                if (token) {
                    const res = await fetch(`${API_URL}/api/pages`, {
                        headers: { 'Authorization': `Bearer ${token}` }
                    });
                    if (res.ok) {
                        const apiPages = await res.json();
                        if (Array.isArray(apiPages)) {
                            apiPages.forEach((p: any) => {
                                if (p.page_id && p.page_name) {
                                    pagesMap[p.page_id] = p.page_name;
                                }
                            });
                        }
                    }
                }
            } catch (e) {
                console.log('Error fetching API pages:', e);
            }

            const { data, error } = await supabase
                .from('conversations')
                .select('*')
                .order('last_message_at', { ascending: false });

            if (error) throw error;

            if (data && data.length > 0) {
                const conversationIds = data.map(c => c.id);
                const customerIds = data.map(c => c.customer_id).filter(Boolean);

                // Fetch active AI triage states from settings table
                const triageMap = new Map<string, any>();
                try {
                    const { data: triageSettings } = await supabase
                        .from('settings')
                        .select('key, value')
                        .like('key', 'conv_triage_%');
                    if (triageSettings) {
                        for (const item of triageSettings) {
                            const convId = item.key.replace('conv_triage_', '');
                            try {
                                triageMap.set(convId, JSON.parse(item.value));
                            } catch (e) {}
                        }
                    }
                } catch (e) {
                    console.log('Error fetching triage settings:', e);
                }

                const { data: ordersData, error: ordersError } = await supabase
                    .from('orders')
                    .select('conversation_id, customer_id, order_number, order_status, created_at')
                    .or(`conversation_id.in.(${conversationIds.map(id => `"${id}"`).join(',')}),customer_id.in.(${customerIds.map(id => `"${id}"`).join(',')})`)
                    .order('created_at', { ascending: false });

                const processed = data.map(conv => {
                    const convOrders = (!ordersError && ordersData) ? ordersData.filter(o =>
                        o.conversation_id === conv.id ||
                        (o.customer_id && o.customer_id === conv.customer_id)
                    ) : [];

                    const resolvedPageName = conv.page_name || pagesMap[conv.page_id] || (conv.platform === 'facebook_marketplace' ? 'Marketplace Profile' : 'Facebook Page');
                    const triage = triageMap.get(conv.id) || null;

                    return {
                        ...conv,
                        page_name: resolvedPageName,
                        orders: convOrders,
                        aiTriage: triage,
                        aiTriageStatus: triage?.status || null
                    };
                });

                setConversations(processed);

                const platforms = Array.from(new Set(processed.map(c => c.platform))).filter(Boolean);
                const allPagesSet = new Set<string>();
                Object.values(pagesMap).forEach(name => { if (name) allPagesSet.add(name); });
                processed.forEach(c => { if (c.page_name) allPagesSet.add(c.page_name); });
                allPagesSet.add('Facebook Marketplace');

                setAvailablePlatforms(platforms);
                setAvailablePageNames(Array.from(allPagesSet).sort());
            } else {
                setConversations([]);
            }
        } catch (error) {
            console.error('Error fetching conversations:', error);
            Alert.alert('Error', 'Failed to load conversations. Please check your connection.');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    };

    useEffect(() => {
        fetchConversations();

        // Subscribe to conversation changes
        const convSubscription = supabase
            .channel('conversations_changes')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, () => {
                fetchConversations(true);
            })
            .subscribe();

        // Subscribe to order changes to refresh list (for badges)
        const orderSubscription = supabase
            .channel('orders_changes')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
                fetchConversations(true);
            })
            .subscribe();

        return () => {
            supabase.removeChannel(convSubscription);
            supabase.removeChannel(orderSubscription);
        };
    }, []);

    // Reset filters on screen focus
    useFocusEffect(
        useCallback(() => {
            return () => {
                setStatusFilter(null);
                setPlatformFilter(null);
                setShowFilters(false);
            };
        }, [])
    );

    const onRefresh = useCallback(() => {
        setRefreshing(true);
        setStatusFilter(null);
        setPlatformFilter(null);
        fetchConversations(true);
    }, []);

    const handleMarkAsRead = useCallback(async (conv: Conversation) => {
        if (!conv.id) return;
        setConversations(prev =>
            prev.map(c => (c.id === conv.id ? { ...c, unread_count: 0 } : c))
        );
        try {
            await supabase
                .from('conversations')
                .update({ unread_count: 0 })
                .eq('id', conv.id);

            if (token) {
                fetch(`${API_URL}/api/conversations/${conv.id}/read`, {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${token}` }
                }).catch(() => {});
            }
        } catch (err) {
            console.error('Failed to mark conversation as read:', err);
        }
    }, [token]);

    const messagesCount = conversations.filter(c => c.platform !== 'facebook_marketplace' && (c.unread_count || 0) > 0).length;
    const marketplaceCount = conversations.filter(c => c.platform === 'facebook_marketplace' && (c.unread_count || 0) > 0).length;

    const filteredConversations = conversations.filter(conv => {
        if (activeTab === 'Messages') {
            if (conv.platform === 'facebook_marketplace') return false;
        } else if (activeTab === 'Marketplace') {
            if (conv.platform !== 'facebook_marketplace') return false;
        } else if (activeTab === 'Comments') {
            return true;
        }

        const latestOrder = conv.orders && conv.orders[0];
        const matchesStatus = !statusFilter || latestOrder?.order_status === statusFilter;
        const matchesPlatform = !platformFilter || conv.page_name === platformFilter || conv.platform === platformFilter;

        return matchesStatus && matchesPlatform;
    });

    const unreadConversations = filteredConversations.filter(c => (c.unread_count || 0) > 0);
    const doneConversations = filteredConversations.filter(c => (c.unread_count || 0) === 0);

    const sections = [
        {
            key: 'unread',
            title: 'Unread',
            count: unreadConversations.length,
            data: unreadConversations,
        },
        {
            key: 'done',
            title: 'Done',
            count: undefined,
            data: doneConversations,
        },
    ];

    const FilterModal = ({
        visible,
        onClose,
        title,
        options,
        selectedValue,
        onSelect
    }: {
        visible: boolean;
        onClose: () => void;
        title: string;
        options: string[];
        selectedValue: string | null;
        onSelect: (val: string | null) => void;
    }) => (
        <Modal
            visible={visible}
            transparent
            animationType="fade"
            onRequestClose={onClose}
        >
            <TouchableOpacity
                style={styles.modalOverlay}
                activeOpacity={1}
                onPress={onClose}
            >
                <View style={styles.modalContent}>
                    <View style={styles.modalHeader}>
                        <Text style={styles.modalTitle}>{title}</Text>
                        <TouchableOpacity onPress={onClose}>
                            <X size={24} color={Colors.text} />
                        </TouchableOpacity>
                    </View>
                    <ScrollView style={styles.modalOptions}>
                        <TouchableOpacity
                            style={[styles.optionItem, !selectedValue && styles.activeOptionItem]}
                            onPress={() => { onSelect(null); onClose(); }}
                        >
                            <Text style={[styles.optionText, !selectedValue && styles.activeOptionText]}>All {title.split(' ')[1] || title}</Text>
                        </TouchableOpacity>
                        {options.map((option) => (
                            <TouchableOpacity
                                key={option}
                                style={[styles.optionItem, selectedValue === option && styles.activeOptionItem]}
                                onPress={() => { onSelect(option); onClose(); }}
                            >
                                <Text style={[styles.optionText, selectedValue === option && styles.activeOptionText]}>{option}</Text>
                            </TouchableOpacity>
                        ))}
                    </ScrollView>
                </View>
            </TouchableOpacity>
        </Modal>
    );

    return (
        <View style={[styles.container, { paddingTop: insets.top }]}>
            <StatusBar barStyle="dark-content" />

            {/* Header */}
            <View style={styles.header}>
                <View style={[styles.headerTop, { justifyContent: 'center' }]}>
                    <Text style={styles.headerTitle}>Chats</Text>
                </View>

                {/* Tab Switcher Row */}
                <View style={styles.tabRow}>
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        style={styles.tabContainer}
                        contentContainerStyle={{ flexDirection: 'row', alignItems: 'center' }}
                    >
                        <TouchableOpacity
                            style={[styles.tab, activeTab === 'Messages' && styles.activeTab]}
                            onPress={() => setActiveTab('Messages')}
                        >
                            <Text style={[styles.tabText, activeTab === 'Messages' && styles.activeTabText]}>
                                Messages {messagesCount > 0 ? `(${messagesCount})` : ''}
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.tab, activeTab === 'Marketplace' && styles.activeTab]}
                            onPress={() => setActiveTab('Marketplace')}
                        >
                            <Text style={[styles.tabText, activeTab === 'Marketplace' && styles.activeTabText]}>
                                Marketplace {marketplaceCount > 0 ? `(${marketplaceCount})` : ''}
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.tab, activeTab === 'Comments' && styles.activeTab]}
                            onPress={() => setActiveTab('Comments')}
                        >
                            <Text style={[styles.tabText, activeTab === 'Comments' && styles.activeTabText]}>Comments</Text>
                        </TouchableOpacity>
                    </ScrollView>

                    {(activeTab === 'Messages' || activeTab === 'Marketplace') && (
                        <TouchableOpacity
                            style={[styles.filterButton, showFilters && styles.activeFilterButton]}
                            onPress={() => setShowFilters(!showFilters)}
                        >
                            <Filter size={18} color={showFilters ? Colors.secondary : Colors.textSecondary} />
                        </TouchableOpacity>
                    )}
                </View>

                {/* Compact Filter Panel */}
                {showFilters && (activeTab === 'Messages' || activeTab === 'Marketplace') && (
                    <View style={styles.filterRowCompact}>
                        <TouchableOpacity
                            style={[styles.dropdownButton, statusFilter && styles.activeDropdownButton]}
                            onPress={() => setActiveSelector('status')}
                        >
                            <Text style={[styles.dropdownButtonText, statusFilter && styles.activeDropdownButtonText]} numberOfLines={1}>
                                {statusFilter || 'Order Status'}
                            </Text>
                            <ChevronDown size={16} color={statusFilter ? Colors.secondary : Colors.textSecondary} />
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={[styles.dropdownButton, platformFilter && styles.activeDropdownButton]}
                            onPress={() => setActiveSelector('platform')}
                        >
                            <Text style={[styles.dropdownButtonText, platformFilter && styles.activeDropdownButtonText]} numberOfLines={1}>
                                {platformFilter || 'Pages & Accounts'}
                            </Text>
                            <ChevronDown size={16} color={platformFilter ? Colors.secondary : Colors.textSecondary} />
                        </TouchableOpacity>
                    </View>
                )}
            </View>

            {/* Selection Modals */}
            <FilterModal
                visible={activeSelector === 'status'}
                onClose={() => setActiveSelector(null)}
                title="Filter Status"
                options={orderStatuses}
                selectedValue={statusFilter}
                onSelect={setStatusFilter}
            />
            <FilterModal
                visible={activeSelector === 'platform'}
                onClose={() => setActiveSelector(null)}
                title="Filter Pages & Accounts"
                options={availablePageNames}
                selectedValue={platformFilter}
                onSelect={setPlatformFilter}
            />

            {/* Message List */}
            {loading && !refreshing ? (
                <View style={styles.centerContainer}>
                    <ActivityIndicator size="large" color={Colors.primary} />
                </View>
            ) : (
                <SectionList
                    sections={sections}
                    keyExtractor={(item) => item.id}
                    stickySectionHeadersEnabled={true}
                    renderItem={({ item }) => (
                        <ConversationItem
                            item={item}
                            navigation={navigation}
                            onMarkAsRead={handleMarkAsRead}
                        />
                    )}
                    renderSectionHeader={({ section }) => {
                        const isUnreadSection = section.key === 'unread';
                        return (
                            <View>
                                <View
                                    style={[
                                        styles.sectionHeader,
                                        isUnreadSection ? styles.unreadSectionHeader : styles.doneSectionHeader,
                                    ]}
                                >
                                    <View style={styles.sectionHeaderLeft}>
                                        <View
                                            style={[
                                                styles.sectionDot,
                                                isUnreadSection ? styles.unreadSectionDot : styles.doneSectionDot,
                                            ]}
                                        />
                                        <Text
                                            style={[
                                                styles.sectionHeaderText,
                                                isUnreadSection ? styles.unreadSectionText : styles.doneSectionText,
                                            ]}
                                        >
                                            {section.title}
                                        </Text>
                                    </View>
                                    {isUnreadSection && (
                                        <View style={styles.unreadCountBadge}>
                                            <Text style={styles.unreadCountBadgeText}>{section.count ?? 0}</Text>
                                        </View>
                                    )}
                                </View>
                                {isUnreadSection && section.data.length === 0 && (
                                    <View style={styles.emptySectionRow}>
                                        <Text style={styles.emptySectionText}>All caught up — no unread messages</Text>
                                    </View>
                                )}
                            </View>
                        );
                    }}
                    contentContainerStyle={styles.listContent}
                    showsVerticalScrollIndicator={false}
                    refreshControl={
                        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} />
                    }
                    ListEmptyComponent={
                        <View style={styles.emptyContainer}>
                            <MessageCircle size={64} color={Colors.border} />
                            <Text style={styles.emptyText}>No conversations found</Text>
                        </View>
                    }
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: Colors.white,
    },
    centerContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    header: {
        paddingHorizontal: Spacing.m,
        paddingTop: Spacing.s,
        backgroundColor: Colors.white,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
    },
    headerTop: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: Spacing.s,
    },
    headerTitle: {
        fontSize: 22,
        fontWeight: 'bold',
        color: Colors.text,
        textAlign: 'center',
    },
    tabRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: Spacing.s,
    },
    tabContainer: {
        flexDirection: 'row',
        flex: 1,
    },
    tab: {
        paddingVertical: Spacing.xs,
        paddingHorizontal: Spacing.m,
        marginRight: Spacing.s,
        borderRadius: Radius.m,
    },
    activeTab: {
        backgroundColor: '#E3F2FD',
    },
    tabText: {
        fontWeight: '600',
        color: Colors.textSecondary,
        fontSize: 15,
    },
    activeTabText: {
        color: Colors.secondary,
    },
    filterButton: {
        width: 36,
        height: 36,
        borderRadius: Radius.m,
        backgroundColor: Colors.background,
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: Spacing.s,
    },
    activeFilterButton: {
        backgroundColor: '#E3F2FD',
    },
    filterRowCompact: {
        flexDirection: 'row',
        paddingVertical: Spacing.s,
        borderTopWidth: 1,
        borderTopColor: Colors.border,
        gap: Spacing.s,
    },
    dropdownButton: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: Spacing.m,
        paddingVertical: 8,
        borderRadius: Radius.m,
        backgroundColor: Colors.background,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    activeDropdownButton: {
        borderColor: Colors.secondary,
        backgroundColor: '#F0F7FF',
    },
    dropdownButtonText: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '500',
        flex: 1,
        marginRight: 4,
    },
    activeDropdownButtonText: {
        color: Colors.secondary,
        fontWeight: '600',
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'flex-end',
    },
    modalContent: {
        backgroundColor: Colors.white,
        borderTopLeftRadius: Radius.l,
        borderTopRightRadius: Radius.l,
        maxHeight: '70%',
        paddingBottom: Spacing.xl,
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: Spacing.m,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: 'bold',
        color: Colors.text,
    },
    modalOptions: {
        padding: Spacing.s,
    },
    optionItem: {
        paddingVertical: Spacing.m,
        paddingHorizontal: Spacing.m,
        borderRadius: Radius.m,
        marginVertical: 2,
    },
    activeOptionItem: {
        backgroundColor: '#E3F2FD',
    },
    optionText: {
        fontSize: 16,
        color: Colors.text,
    },
    activeOptionText: {
        color: Colors.secondary,
        fontWeight: '600',
    },
    listContent: {
        paddingBottom: Spacing.xl,
        flexGrow: 1,
        backgroundColor: Colors.background,
    },
    messageItem: {
        flexDirection: 'row',
        padding: Spacing.m,
        alignItems: 'center',
        backgroundColor: Colors.white,
        borderBottomWidth: 0.5,
        borderBottomColor: Colors.border,
    },
    avatarContainer: {
        position: 'relative',
    },
    avatar: {
        width: 55,
        height: 55,
        borderRadius: Radius.full,
        backgroundColor: Colors.border,
    },
    platformBadge: {
        position: 'absolute',
        right: -2,
        bottom: -2,
        width: 20,
        height: 20,
        borderRadius: 10,
        borderWidth: 2,
        borderColor: Colors.white,
        alignItems: 'center',
        justifyContent: 'center',
    },
    platformText: {
        color: Colors.white,
        fontSize: 10,
        fontWeight: 'bold',
    },
    messageContent: {
        flex: 1,
        marginLeft: Spacing.m,
    },
    messageHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 2,
    },
    messageSubHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    userName: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.text,
        maxWidth: '70%',
    },
    nameAndBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    statusBadge: {
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        marginRight: 6,
        borderWidth: 0.5,
        borderColor: 'rgba(0,0,0,0.05)',
    },
    statusBadgeText: {
        fontSize: 10,
        fontWeight: 'bold',
    },
    timeText: {
        fontSize: 12,
        color: Colors.textSecondary,
    },
    lastMessage: {
        fontSize: 14,
        color: Colors.textSecondary,
        flex: 1,
        marginRight: Spacing.s,
    },
    badgesRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 2,
        marginBottom: 3,
        flexWrap: 'wrap',
    },
    pageBadge: {
        backgroundColor: '#EFF6FF',
        borderWidth: 1,
        borderColor: '#DBEAFE',
        borderRadius: 4,
        paddingHorizontal: 6,
        paddingVertical: 1.5,
        marginRight: 6,
    },
    pageBadgeText: {
        fontSize: 10,
        fontWeight: '800',
        color: '#2563EB',
        letterSpacing: 0.2,
    },
    pageName: {
        fontSize: 11,
        color: Colors.primary,
        fontWeight: '500',
        backgroundColor: '#E8F5E9',
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        textTransform: 'lowercase',
    },
    emptyContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingTop: 100,
    },
    emptyText: {
        marginTop: Spacing.m,
        fontSize: 16,
        color: Colors.textSecondary,
    },
    phoneBadge: {
        width: 16,
        height: 16,
        borderRadius: 8,
        backgroundColor: '#10B981',
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: 6,
    },
    phoneBadgeText: {
        color: Colors.white,
        fontSize: 9,
        fontWeight: '900',
        lineHeight: 11,
    },
    aiTriageBadge: {
        width: 17,
        height: 17,
        borderRadius: 8.5,
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: 5,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.1,
        shadowRadius: 1,
        elevation: 1,
    },
    swipeContainer: {
        position: 'relative',
        backgroundColor: '#059669',
        overflow: 'hidden',
    },
    swipeRightAction: {
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        width: 150,
        backgroundColor: '#059669',
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: Spacing.m,
        gap: 6,
    },
    swipeActionText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '700',
    },
    unreadItemHighlight: {
        backgroundColor: '#F5F9FF',
        borderLeftWidth: 4,
        borderLeftColor: '#2563EB',
    },
    doneItemHighlight: {
        backgroundColor: '#F7FDF9',
        borderLeftWidth: 4,
        borderLeftColor: '#10B981',
    },
    unreadUserName: {
        fontWeight: '800',
        color: '#0F172A',
    },
    unreadTimeText: {
        color: '#2563EB',
        fontWeight: '700',
    },
    unreadLastMessage: {
        color: '#0F172A',
        fontWeight: '700',
    },
    unreadDot: {
        width: 9,
        height: 9,
        borderRadius: 4.5,
        backgroundColor: '#2563EB',
    },
    doneDot: {
        width: 7,
        height: 7,
        borderRadius: 3.5,
        backgroundColor: '#10B981',
        opacity: 0.7,
    },
    sectionHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: Spacing.m,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderTopWidth: 1,
    },
    unreadSectionHeader: {
        backgroundColor: '#EFF6FF',
        borderColor: '#BFDBFE',
    },
    doneSectionHeader: {
        backgroundColor: '#ECFDF5',
        borderColor: '#A7F3D0',
    },
    sectionHeaderLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    sectionDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
    },
    unreadSectionDot: {
        backgroundColor: '#2563EB',
    },
    doneSectionDot: {
        backgroundColor: '#10B981',
    },
    sectionHeaderText: {
        fontSize: 11,
        fontWeight: '800',
        textTransform: 'uppercase',
        letterSpacing: 0.8,
    },
    unreadSectionText: {
        color: '#1D4ED8',
    },
    doneSectionText: {
        color: '#047857',
    },
    unreadCountBadge: {
        backgroundColor: '#2563EB',
        borderRadius: 999,
        minWidth: 22,
        height: 20,
        paddingHorizontal: 6,
        alignItems: 'center',
        justifyContent: 'center',
    },
    unreadCountBadgeText: {
        color: '#FFFFFF',
        fontSize: 11,
        fontWeight: '800',
    },
    emptySectionRow: {
        paddingHorizontal: Spacing.m,
        paddingVertical: 10,
        backgroundColor: Colors.white,
        borderBottomWidth: 0.5,
        borderBottomColor: Colors.border,
    },
    emptySectionText: {
        fontSize: 12,
        fontStyle: 'italic',
        color: Colors.textSecondary,
    },
});
