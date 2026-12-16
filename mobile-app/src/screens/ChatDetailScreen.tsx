import React, { useState, useEffect, useRef } from 'react';
import {
    StyleSheet,
    View,
    Text,
    FlatList,
    TextInput,
    TouchableOpacity,
    KeyboardAvoidingView,
    Platform,
    ActivityIndicator,
    Image,
    Keyboard,
    BackHandler,
    Alert,
    Clipboard,
    Modal,
    ScrollView,
    Dimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, Spacing, Radius } from '../theme/theme';
import { ChevronLeft, Send, Plus, Camera, Mic, MessageCircle, X, Sparkles, Zap } from 'lucide-react-native';
import ChatIntelligenceView from '../components/ChatIntelligenceView';
import { supabase } from '../api/supabase';
import { format } from 'date-fns';
import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';
import { decode } from 'base64-arraybuffer';

interface Message {
    id: string;
    conversation_id: string;
    text: string;
    sender: 'customer' | 'agent';
    created_at: string;
    platform?: string;
    image_url?: string;
    file_type?: string;
}

interface Order {
    id: string;
    order_number: string;
    order_status: string;
}

import { API_URL } from '../api/config';
import { useAuth } from '../context/AuthContext';

export default function ChatDetailScreen({ route, navigation }: any) {
    const { token } = useAuth();
    const { conversationId, customerId, customerName, platform } = route.params;
    const [messages, setMessages] = useState<Message[]>([]);
    const [inputText, setInputText] = useState('');
    const [recipientId, setRecipientId] = useState<string | null>(customerId || null);
    const [pageId, setPageId] = useState<string | null>(null);
    const [pageName, setPageName] = useState<string | null>(route.params?.pageName || null);
    const [platformName, setPlatformName] = useState<string | null>(platform || null);
    const [customerProfilePic, setCustomerProfilePic] = useState<string | null>(route.params?.customerProfilePic || null);
    const [productName, setProductName] = useState<string | null>(route.params?.productName || null);
    const [productPrice, setProductPrice] = useState<string | null>(route.params?.productPrice || null);
    const [isPageOnline, setIsPageOnline] = useState<boolean>(true);
    const isMarketplace = platform === 'facebook_marketplace' || platformName === 'facebook_marketplace';
    const [showQuickReplies, setShowQuickReplies] = useState(false);
    const [quickReplies, setQuickReplies] = useState<{ title: string, message: string }[]>([]);
    const [loading, setLoading] = useState(true);
    const [sending, setSending] = useState(false);
    const [orders, setOrders] = useState<Order[]>([]);
    const [latestOrder, setLatestOrder] = useState<Order | null>(null);
    const [ordersModalVisible, setOrdersModalVisible] = useState(false);
    const flatListRef = useRef<FlatList>(null);
    const horizontalScrollRef = useRef<ScrollView>(null);
    const { width: SCREEN_WIDTH } = Dimensions.get('window');
    const [currentPage, setCurrentPage] = useState<number>(0);
    const [currentTriage, setCurrentTriage] = useState<any>(route.params?.initialTriage || null);
    const insets = useSafeAreaInsets();

    const checkPageOnlineStatus = async (targetPageId: string | null) => {
        try {
            const res = await fetch(`${API_URL}/api/pages`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (res.ok) {
                const pages = await res.json();
                if (Array.isArray(pages)) {
                    const match = pages.find((p: any) => p.page_id === targetPageId || p.page_name === pageName);
                    if (match && typeof match.isOnline === 'boolean') {
                        setIsPageOnline(match.isOnline);
                    }
                }
            }
        } catch (e) {
            console.error('Failed to check page online status:', e);
        }
    };

    const pickImage = async () => {
        // No permissions request is necessary for launching the image library
        let result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'], // Use array or ImagePicker.MediaType.Images
            allowsEditing: false,
            quality: 1,
        });

        if (!result.canceled && result.assets && result.assets.length > 0) {
            const imageAsset = result.assets[0];
            uploadImage(imageAsset.uri);
        }
    };

    const uploadImage = async (uri: string) => {
        setSending(true);
        try {
            const fileName = `chat/${Date.now()}_${Math.random().toString(36).substring(7)}.jpg`;

            // USE MODERN Expo 54 File API
            // Read as base64 and decode to ArrayBuffer
            const file = new File(uri);
            const base64 = await file.base64();
            const arrayBuffer = decode(base64);

            const { data, error } = await supabase.storage
                .from('chat-attachments')
                .upload(fileName, arrayBuffer, {
                    contentType: 'image/jpeg',
                    upsert: false
                });

            if (error) {
                console.error('Storage upload error:', error);
                throw error;
            }

            // Get Public URL
            const { data: publicUrlData } = supabase.storage
                .from('chat-attachments')
                .getPublicUrl(data.path);

            const imageUrl = publicUrlData.publicUrl;

            // Send message with image
            await handleSend('[Image]', imageUrl, 'image');

        } catch (error: any) {
            console.error('Error uploading image:', error);
            alert('Failed to upload image: ' + error.message);
        } finally {
            setSending(false);
        }
    };

    const fetchQuickReplies = async () => {
        try {
            const { data, error } = await supabase
                .from('quick_reply_templates')
                .select('title, message')
                .order('title', { ascending: true });

            if (error) throw error;
            setQuickReplies(data || []);
        } catch (error) {
            console.error('Error fetching quick replies:', error);
            // Fallback
            setQuickReplies([
                { title: 'Hi', message: "Hi, how can I help you?" },
                { title: 'Available?', message: "Is this item still available?" },
            ]);
        }
    };

    const fetchConversationDetails = async () => {
        try {
            const { data, error } = await supabase
                .from('conversations')
                .select('customer_id, page_id, page_name, platform, customer_profile_pic, product_name, product_price')
                .eq('id', conversationId)
                .single();

            if (data && !error) {
                console.log('✅ Fetched conversation details:', data);
                if (data.customer_id) setRecipientId(data.customer_id);
                if (data.page_id) setPageId(data.page_id);
                if (data.page_name) setPageName(data.page_name);
                if (data.platform) setPlatformName(data.platform);
                if (data.customer_profile_pic) setCustomerProfilePic(data.customer_profile_pic);
                if (data.product_name) setProductName(data.product_name);
                if (data.product_price) setProductPrice(data.product_price);

                if (data.platform === 'facebook_marketplace' || platform === 'facebook_marketplace') {
                    checkPageOnlineStatus(data.page_id || pageId);
                }
            } else {
                console.error('⚠️ Could not fetch conversation details or data empty:', error);
            }
        } catch (err) {
            console.error('Error fetching conversation details:', err);
        }
    };

    const fetchLatestOrder = async () => {
        try {
            const { data, error } = await supabase
                .from('orders')
                .select('id, order_number, order_status')
                .or(`conversation_id.eq.${conversationId},customer_id.eq.${customerId}`)
                .order('created_at', { ascending: false });

            if (data && !error) {
                setOrders(data);
                setLatestOrder(data[0] || null);
            }
        } catch (err) {
            console.error('Error fetching orders:', err);
        }
    };

    const fetchMessages = async () => {
        try {
            const { data, error } = await supabase
                .from('messages')
                .select('*')
                .eq('conversation_id', conversationId)
                .order('created_at', { ascending: false });

            if (error) throw error;
            if (data) {
                setMessages(data.map(msg => ({
                    id: msg.id,
                    conversation_id: msg.conversation_id,
                    text: msg.text,
                    sender: msg.sender,
                    created_at: msg.created_at,
                    platform: msg.platform,
                    image_url: msg.image_url,
                    file_type: msg.file_type
                })));
            }
        } catch (error) {
            console.error('Error fetching messages:', error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchMessages();
        fetchConversationDetails();
        fetchQuickReplies();
        fetchLatestOrder();

        // Subscribe to real-time messages
        const channel = supabase
            .channel(`public:messages:conversation_id=eq.${conversationId}`)
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'messages',
                    filter: `conversation_id=eq.${conversationId}`,
                },
                (payload) => {
                    const newMessage = payload.new as any;
                    setMessages((prev: Message[]) => {
                        // 1. If exact message ID already exists, ignore
                        if (prev.some((m: Message) => m.id === newMessage.id)) return prev;

                        // 2. If an optimistic message or duplicate exists for agent with same text within 15s, replace it
                        const duplicateIndex = prev.findIndex((m: Message) =>
                            m.sender === newMessage.sender &&
                            (m.text === newMessage.text || (newMessage.file_type === 'image' && m.file_type === 'image')) &&
                            Math.abs(new Date(m.created_at).getTime() - new Date(newMessage.created_at).getTime()) < 15000
                        );

                        if (duplicateIndex !== -1) {
                            const updated = [...prev];
                            updated[duplicateIndex] = {
                                id: newMessage.id,
                                conversation_id: newMessage.conversation_id,
                                text: newMessage.text,
                                sender: newMessage.sender,
                                created_at: newMessage.created_at,
                                platform: newMessage.platform,
                                image_url: newMessage.image_url,
                                file_type: newMessage.file_type
                            };
                            return updated;
                        }

                        // 3. Otherwise append new message
                        return [{
                            id: newMessage.id,
                            conversation_id: newMessage.conversation_id,
                            text: newMessage.text,
                            sender: newMessage.sender,
                            created_at: newMessage.created_at,
                            platform: newMessage.platform,
                            image_url: newMessage.image_url,
                            file_type: newMessage.file_type
                        }, ...prev];
                    });
                }
            )
            .subscribe();

        // Subscribe to order changes to update badge
        const orderChannel = supabase
            .channel(`public:orders:conversation_id=eq.${conversationId}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'orders',
                    filter: `conversation_id=eq.${conversationId}`,
                },
                () => {
                    fetchLatestOrder();
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
            supabase.removeChannel(orderChannel);
        };
    }, [conversationId]);

    useEffect(() => {
        // No auto-scroll logic needed for inverted list
    }, []);

    useEffect(() => {
        const backAction = () => {
            if (showQuickReplies) {
                setShowQuickReplies(false);
                return true;
            }
            if (currentPage === 1) {
                horizontalScrollRef.current?.scrollTo({ x: 0, animated: true });
                setCurrentPage(0);
                return true;
            }
            return false;
        };

        const backHandler = BackHandler.addEventListener(
            'hardwareBackPress',
            backAction
        );

        return () => backHandler.remove();
    }, [showQuickReplies, currentPage]);

    const extractPhoneNumber = () => {
        const phoneRegex = /(\b9\d{9}\b)/;
        for (const m of messages) {
            if (m.sender === 'customer') {
                const match = m.text.match(phoneRegex);
                if (match) return match[0];
            }
        }
        return '';
    };

    const extractAddress = () => {
        const addressKeywords = ['kathmandu', 'lalitpur', 'bhaktapur', 'pokhara', 'street', 'marg', 'tol', 'chowk', 'kathmndu', 'pkr', 'ktm'];
        for (const m of messages) {
            if (m.sender === 'customer') {
                const lowerText = m.text.toLowerCase();
                if (addressKeywords.some(kw => lowerText.includes(kw))) {
                    return m.text;
                }
            }
        }
        return '';
    };

    const handleCreateOrder = () => {
        const phone = extractPhoneNumber();
        const address = extractAddress();

        navigation.navigate('CreateOrder', {
            conversationId,
            customerId: recipientId || customerId,
            customerName: route.params.customerName,
            platform: platformName || platform || route.params.platform,
            pageName: pageName || route.params.pageName,
            pageId: pageId,
            phone,
            address
        });
    };

    const handleSend = async (text: string = inputText, imageUrl?: string, fileType?: string) => {
        console.log('🔵 handleSend triggered:', { text: text.substring(0, 20), hasImage: !!imageUrl, recipientId, conversationId });

        if (isMarketplace && !isPageOnline) {
            Alert.alert(
                'Marketplace Profile Offline',
                'Marketplace Profile is offline. Please make sure your Facebook Marketplace browser session / Chrome extension is logged in and Online.'
            );
            return;
        }

        if ((!text.trim() && !imageUrl) || !conversationId || !recipientId) {
            if (!recipientId) {
                console.error('❌ Cannot send: recipientId is NULL');
                alert('Recipient details not loaded. Please wait a second.');
            }
            return;
        }

        const textToSend = text.trim();
        if (!imageUrl) setInputText('');

        // Optimistic Update
        const optimisticId = Date.now().toString();
        const optimisticMsg: Message = {
            id: optimisticId,
            conversation_id: conversationId,
            text: textToSend || (imageUrl ? '[Image]' : ''),
            sender: 'agent',
            created_at: new Date().toISOString(),
            platform: platform || 'facebook',
            image_url: imageUrl,
            file_type: fileType || (imageUrl ? 'image' : 'text')
        };

        setMessages((prev: Message[]) => [optimisticMsg, ...prev]);

        try {
            console.log('📤 Sending to API:', `${API_URL}/api/messages/send`);
            const response = await fetch(`${API_URL}/api/messages/send`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`,
                },
                body: JSON.stringify({
                    recipientId: recipientId,
                    text: textToSend,
                    platform: platformName || platform || 'facebook',
                    pageId: pageId,
                    page_name: pageName,
                    imageUrl: imageUrl,
                    fileType: fileType
                }),
            });

            console.log('📥 API Response status:', response.status);

            if (!response.ok) {
                const data = await response.json();
                console.error('❌ API Error data:', data);
                throw new Error(data.message || 'Failed to send message');
            }

            const resData = await response.json();
            if (resData && resData.data && resData.data.id) {
                const savedMsg = resData.data;
                setMessages((prev: Message[]) => prev.map((m: Message) => (m.id === optimisticId ? {
                    id: savedMsg.id,
                    conversation_id: savedMsg.conversation_id || conversationId,
                    text: savedMsg.text || textToSend,
                    sender: savedMsg.sender || 'agent',
                    created_at: savedMsg.created_at || new Date().toISOString(),
                    platform: savedMsg.platform || platform,
                    image_url: savedMsg.image_url || imageUrl,
                    file_type: savedMsg.file_type || fileType || 'text'
                } : m)));
            }

            console.log('✅ Message sent successfully via API');
            // Also ensure unread_count is reset to 0 so conversation moves to Done group
            supabase.from('conversations').update({ unread_count: 0 }).eq('id', conversationId).then(() => {});
        } catch (error: any) {
            console.error('❌ Error sending message:', error);
            // Remove optimistic message on failure
            setMessages((prev: Message[]) => prev.filter((m: Message) => m.id !== optimisticId));
            alert('Error sending message: ' + (error.message || 'Unknown error'));
        }
    };

    const copyToClipboard = (text: string) => {
        Clipboard.setString(text);
        Alert.alert('Copied', 'Message copied to clipboard');
    };

    const renderMessage = ({ item, index }: { item: Message; index: number }) => {
        const isAgent = item.sender === 'agent';
        // For inverted list, messages[index + 1] is the PREVIOUS message in time
        const showTime = index === messages.length - 1 ||
            new Date(item.created_at).getTime() - new Date(messages[index + 1].created_at).getTime() > 1800000; // 30 mins

        // Check if message has an image (either via image_url column or checking text content just in case)
        const hasImage = item.file_type === 'image' || (item.image_url && item.image_url.length > 0);

        return (
            <View>
                {showTime && (
                    <Text style={styles.timestamp}>
                        {format(new Date(item.created_at), 'MMM d, h:mm a')}
                    </Text>
                )}
                <TouchableOpacity
                    activeOpacity={0.8}
                    onLongPress={() => copyToClipboard(item.text)}
                    style={[
                        styles.messageBubble,
                        isAgent ? styles.agentBubble : styles.customerBubble
                    ]}
                >
                    {hasImage && item.image_url ? (
                        <TouchableOpacity onPress={() => {/* Maybe open full screen */ }}>
                            <Image
                                source={{ uri: item.image_url }}
                                style={{ width: 200, height: 150, borderRadius: 10, marginBottom: 4 }}
                                resizeMode="cover"
                            />
                        </TouchableOpacity>
                    ) : null}

                    {item.text && item.text !== '[Image]' && (
                        <Text style={[
                            styles.messageText,
                            isAgent ? styles.agentMessageText : styles.customerMessageText
                        ]}>
                            {item.text}
                        </Text>
                    )}
                </TouchableOpacity>
            </View>
        );
    };

    const avatarUrl = customerProfilePic || route.params?.customerProfilePic || `https://ui-avatars.com/api/?name=${encodeURIComponent(customerName)}&background=random`;

    return (
        <View style={styles.container}>
            {/* Horizontal Swiping Container: Page 0 = Customer Messages, Page 1 = Chat Intelligence */}
            <ScrollView
                ref={horizontalScrollRef}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                style={{ flex: 1 }}
                onMomentumScrollEnd={(e) => {
                    const page = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
                    setCurrentPage(page);
                }}
            >
                {/* PAGE 0: Standard Chat Messages View */}
                <View style={{ width: SCREEN_WIDTH, flex: 1, backgroundColor: Colors.white }}>
                    {/* Customer Chat Header */}
                    <View style={[styles.header, { paddingTop: insets.top }]}>
                        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
                            <ChevronLeft size={24} color={Colors.primary} />
                        </TouchableOpacity>
                        <Image source={{ uri: avatarUrl }} style={styles.headerAvatar} />
                        <View style={styles.headerInfo}>
                            <Text style={styles.headerName} numberOfLines={1}>{customerName}</Text>
                            <Text style={styles.headerStatus}>Active now</Text>
                        </View>

                        {/* Top Header Right Actions: Intelligence & '+' Create Order */}
                        <View style={styles.headerRightActions}>
                            {/* Intelligence Button */}
                            <TouchableOpacity
                                onPress={() => {
                                    horizontalScrollRef.current?.scrollTo({ x: SCREEN_WIDTH, animated: true });
                                    setCurrentPage(1);
                                }}
                                style={styles.headerIntelligenceButton}
                                activeOpacity={0.7}
                            >
                                <Sparkles size={14} color="#4F46E5" />
                                <Text style={styles.headerIntelligenceText}>Intelligence</Text>
                                {currentTriage && (
                                    <View style={[
                                        styles.tabDot,
                                        currentTriage.status === 'urgent_issue' ? { backgroundColor: '#E11D48' } :
                                        currentTriage.status === 'order_confirmed' ? { backgroundColor: '#059669' } :
                                        currentTriage.status === 'item_inquiry' ? { backgroundColor: '#D97706' } :
                                        { backgroundColor: '#4F46E5' }
                                    ]} />
                                )}
                            </TouchableOpacity>

                            {/* '+' Button (Create Order) */}
                            <TouchableOpacity
                                onPress={handleCreateOrder}
                                style={styles.headerPlusButton}
                                activeOpacity={0.7}
                            >
                                <Plus size={20} color={Colors.primary} />
                            </TouchableOpacity>

                            {/* Order Badge (if exists) */}
                            {latestOrder && (
                                <TouchableOpacity
                                    style={[
                                        styles.orderBadge,
                                        {
                                            backgroundColor:
                                                orders.length > 1 ? Colors.primary :
                                                    latestOrder.order_status === 'New Order' ? '#FEF9C3' :
                                                        latestOrder.order_status === 'Shipped' ? '#DBEAFE' :
                                                            latestOrder.order_status === 'Delivered' ? '#DCFCE7' :
                                                                latestOrder.order_status === 'Returned' ? '#FEE2E2' : '#F3F4F6'
                                        }
                                    ]}
                                    onPress={() => {
                                        if (orders.length > 1) {
                                            setOrdersModalVisible(true);
                                        } else {
                                            navigation.navigate('OrderDetails', { orderId: latestOrder.id });
                                        }
                                    }}
                                >
                                    <Text style={[
                                        styles.orderBadgeText,
                                        {
                                            color:
                                                orders.length > 1 ? Colors.white :
                                                    latestOrder.order_status === 'New Order' ? '#854D0E' :
                                                        latestOrder.order_status === 'Shipped' ? '#1E40AF' :
                                                            latestOrder.order_status === 'Delivered' ? '#166534' :
                                                                latestOrder.order_status === 'Returned' ? '#991B1B' : '#374151'
                                        }
                                    ]}>
                                        {orders.length > 1 ? '#Orders' : `#${latestOrder.order_number}`}
                                    </Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    </View>

                    {/* Offline Marketplace Warning Banner */}
                    {isMarketplace && !isPageOnline && (
                        <View style={styles.offlineBanner}>
                            <Text style={styles.offlineBannerTitle}>Marketplace Profile is Offline</Text>
                            <Text style={styles.offlineBannerText}>
                                Please open Facebook Marketplace on your browser and verify that the Chrome Extension / backend runner is logged in and Online.
                            </Text>
                        </View>
                    )}

                    {/* Marketplace Listing Card */}
                    {(productName || productPrice) && (
                        <View style={styles.listingCard}>
                            <Text style={styles.listingCardTag}>MARKETPLACE LISTING</Text>
                            {productName ? <Text style={styles.listingCardTitle}>{productName}</Text> : null}
                            {productPrice ? <Text style={styles.listingCardPrice}>{productPrice}</Text> : null}
                        </View>
                    )}

                    <KeyboardAvoidingView
                        style={{ flex: 1 }}
                        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                        keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
                    >
                        <View style={{ flex: 1 }}>
                            {loading ? (
                                <View style={styles.centerContainer}>
                                    <ActivityIndicator size="large" color={Colors.primary} />
                                </View>
                            ) : (
                                <FlatList
                                    ref={flatListRef}
                                    data={messages}
                                    inverted={true}
                                    keyExtractor={(item) => item.id}
                                    renderItem={renderMessage}
                                    contentContainerStyle={styles.messageList}
                                />
                            )}

                            {/* Beautiful Quick Replies Drawer */}
                            {showQuickReplies && (
                                <View style={styles.quickRepliesDrawer}>
                                    <View style={styles.quickRepliesDrawerHeader}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                            <Zap size={14} color="#6366F1" style={{ marginRight: 4 }} />
                                            <Text style={styles.quickRepliesDrawerTitle}>Quick Replies</Text>
                                        </View>
                                        <TouchableOpacity
                                            onPress={() => setShowQuickReplies(false)}
                                            style={styles.quickRepliesCloseButton}
                                        >
                                            <X size={16} color="#64748B" />
                                        </TouchableOpacity>
                                    </View>
                                    <ScrollView
                                        horizontal
                                        showsHorizontalScrollIndicator={false}
                                        contentContainerStyle={styles.quickRepliesScroll}
                                    >
                                        {quickReplies.map((reply: any, index: number) => (
                                            <TouchableOpacity
                                                key={index}
                                                style={styles.quickReplyChip}
                                                onPress={() => {
                                                    setInputText(reply.message);
                                                    setShowQuickReplies(false);
                                                }}
                                                activeOpacity={0.7}
                                            >
                                                <Text style={styles.quickReplyChipText}>{reply.title}</Text>
                                            </TouchableOpacity>
                                        ))}
                                        {quickReplies.length === 0 && (
                                            <Text style={styles.noQuickRepliesText}>No quick replies found</Text>
                                        )}
                                    </ScrollView>
                                </View>
                            )}

                            {/* Beautiful Bottom Input Bar */}
                            <View style={[
                                styles.inputBar,
                                { paddingBottom: Math.max(insets.bottom, 8) }
                            ]}>
                                {/* Left Action Buttons: Camera & '+' */}
                                <View style={styles.inputLeftActions}>
                                    <TouchableOpacity
                                        style={styles.actionCircleButton}
                                        onPress={pickImage}
                                        activeOpacity={0.7}
                                    >
                                        <Camera size={19} color="#475569" />
                                    </TouchableOpacity>

                                    <TouchableOpacity
                                        style={[styles.actionCircleButton, styles.plusActionButton]}
                                        onPress={handleCreateOrder}
                                        activeOpacity={0.7}
                                    >
                                        <Plus size={19} color={Colors.primary} />
                                    </TouchableOpacity>
                                </View>

                                {/* Message Type Input Box */}
                                <View style={styles.inputContainer}>
                                    <TextInput
                                        style={styles.input}
                                        placeholder="Type a message..."
                                        placeholderTextColor="#94A3B8"
                                        value={inputText}
                                        onChangeText={setInputText}
                                        multiline
                                    />
                                    <TouchableOpacity
                                        style={[
                                            styles.quickRepliesToggleButton,
                                            showQuickReplies && styles.quickRepliesToggleButtonActive
                                        ]}
                                        onPress={() => setShowQuickReplies(!showQuickReplies)}
                                        activeOpacity={0.7}
                                    >
                                        <Zap size={18} color={showQuickReplies ? Colors.primary : "#6366F1"} />
                                    </TouchableOpacity>
                                </View>

                                {/* Send Button */}
                                {inputText.trim().length > 0 ? (
                                    <TouchableOpacity
                                        onPress={() => handleSend()}
                                        disabled={sending}
                                        style={styles.sendButton}
                                        activeOpacity={0.7}
                                    >
                                        {sending ? (
                                            <ActivityIndicator size="small" color="#FFFFFF" />
                                        ) : (
                                            <Send size={16} color="#FFFFFF" />
                                        )}
                                    </TouchableOpacity>
                                ) : null}
                            </View>
                        </View>
                    </KeyboardAvoidingView>
                </View>

                {/* PAGE 1: Chat Intelligence View (Revealed when sliding right to left) */}
                <View style={{ width: SCREEN_WIDTH, flex: 1, backgroundColor: '#F8FAFC' }}>
                    {/* Chat Intelligence Header with Back button to Messages */}
                    <View style={[styles.intelligenceHeader, { paddingTop: insets.top }]}>
                        <TouchableOpacity
                            onPress={() => {
                                horizontalScrollRef.current?.scrollTo({ x: 0, animated: true });
                                setCurrentPage(0);
                            }}
                            style={styles.intelligenceBackButton}
                            activeOpacity={0.7}
                        >
                            <ChevronLeft size={24} color={Colors.text} />
                        </TouchableOpacity>
                        <View style={styles.intelligenceHeaderTitleRow}>
                            <Sparkles size={18} color="#4F46E5" style={{ marginRight: 6 }} />
                            <Text style={styles.intelligenceHeaderTitle}>Chat Intelligence</Text>
                        </View>
                        <TouchableOpacity
                            onPress={handleCreateOrder}
                            style={styles.intelligenceHeaderPlusButton}
                            activeOpacity={0.7}
                        >
                            <Plus size={18} color={Colors.primary} />
                        </TouchableOpacity>
                    </View>

                    <ChatIntelligenceView
                        conversationId={conversationId}
                        customerName={customerName}
                        customerId={customerId}
                        pageName={pageName || ''}
                        platform={platformName || ''}
                        initialTriage={currentTriage}
                        token={token}
                        onTriageChange={(newTriage) => setCurrentTriage(newTriage)}
                        onCreateOrderPrefill={(prefill) => {
                            navigation.navigate('CreateOrder', {
                                conversationId,
                                customerId,
                                customerName,
                                platform: platformName,
                                pageName,
                                pageId,
                                phone: prefill.phone,
                                address: prefill.address
                            });
                        }}
                    />
                </View>
            </ScrollView>

            {/* Multiple Orders Modal */}
            <Modal
                visible={ordersModalVisible}
                animationType="fade"
                transparent={true}
                onRequestClose={() => setOrdersModalVisible(false)}
            >
                <TouchableOpacity
                    style={styles.modalOverlay}
                    activeOpacity={1}
                    onPress={() => setOrdersModalVisible(false)}
                >
                    <View style={styles.modalContent}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>All Orders</Text>
                            <TouchableOpacity onPress={() => setOrdersModalVisible(false)}>
                                <X size={24} color={Colors.text} />
                            </TouchableOpacity>
                        </View>
                        <FlatList
                            data={orders}
                            keyExtractor={(item) => item.id}
                            renderItem={({ item }) => (
                                <TouchableOpacity
                                    style={styles.orderListItem}
                                    onPress={() => {
                                        setOrdersModalVisible(false);
                                        navigation.navigate('OrderDetails', { orderId: item.id });
                                    }}
                                >
                                    <View>
                                        <Text style={styles.orderListNumber}>#{item.order_number}</Text>
                                        <Text style={styles.orderListStatus}>{item.order_status}</Text>
                                    </View>
                                    <View style={[
                                        styles.statusDot,
                                        {
                                            backgroundColor:
                                                item.order_status === 'New Order' ? '#EAB308' :
                                                    item.order_status === 'Shipped' ? '#3B82F6' :
                                                        item.order_status === 'Delivered' ? '#22C55E' :
                                                            item.order_status === 'Returned' ? '#EF4444' : '#94A3B8'
                                        }
                                    ]} />
                                </TouchableOpacity>
                            )}
                        />
                    </View>
                </TouchableOpacity>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: Colors.white,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: Spacing.s,
        paddingBottom: Spacing.s,
        borderBottomWidth: 0.5,
        borderBottomColor: Colors.border,
        backgroundColor: Colors.white,
        elevation: 2,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.1,
        shadowRadius: 1,
    },
    backButton: {
        padding: Spacing.s,
    },
    headerPlusButton: {
        padding: Spacing.s,
        marginRight: Spacing.xs,
    },
    headerAvatar: {
        width: 36,
        height: 36,
        borderRadius: Radius.full,
        marginHorizontal: Spacing.s,
    },
    headerInfo: {
        flex: 1,
    },
    headerName: {
        fontSize: 16,
        fontWeight: '700',
        color: Colors.text,
    },
    headerStatus: {
        fontSize: 12,
        color: Colors.textSecondary,
    },
    orderBadge: {
        paddingHorizontal: Spacing.s,
        paddingVertical: 4,
        borderRadius: Radius.s,
        marginLeft: Spacing.s,
        borderWidth: 1,
        borderColor: 'rgba(0,0,0,0.05)',
    },
    orderBadgeText: {
        fontSize: 12,
        fontWeight: '700',
    },
    centerContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    messageList: {
        padding: Spacing.m,
        paddingBottom: Spacing.xl,
    },
    timestamp: {
        alignSelf: 'center',
        fontSize: 12,
        color: Colors.textSecondary,
        marginVertical: Spacing.m,
    },
    messageBubble: {
        maxWidth: '75%',
        paddingHorizontal: Spacing.m,
        paddingVertical: Spacing.s,
        borderRadius: 20,
        marginVertical: 2,
    },
    agentBubble: {
        alignSelf: 'flex-end',
        backgroundColor: '#0084FF', // Messenger Blue
        borderBottomRightRadius: 4,
    },
    customerBubble: {
        alignSelf: 'flex-start',
        backgroundColor: '#F0F0F0',
        borderBottomLeftRadius: 4,
    },
    messageText: {
        fontSize: 16,
        lineHeight: 20,
    },
    agentMessageText: {
        color: Colors.white,
    },
    customerMessageText: {
        color: Colors.text,
    },
    // Modal Styles
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    modalContent: {
        backgroundColor: Colors.white,
        borderRadius: Radius.l,
        width: '80%',
        maxHeight: '60%',
        padding: Spacing.m,
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: Spacing.m,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
        paddingBottom: Spacing.s,
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: 'bold',
        color: Colors.text,
    },
    orderListItem: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: Spacing.m,
        borderBottomWidth: 1,
        borderBottomColor: '#F3F4F6',
    },
    orderListNumber: {
        fontSize: 15,
        fontWeight: '700',
        color: Colors.text,
    },
    orderListStatus: {
        fontSize: 13,
        color: Colors.textSecondary,
        marginTop: 2,
    },
    statusDot: {
        width: 10,
        height: 10,
        borderRadius: 5,
    },
    offlineBanner: {
        backgroundColor: '#FEF2F2',
        borderBottomWidth: 1,
        borderBottomColor: '#FCA5A5',
        paddingHorizontal: Spacing.m,
        paddingVertical: Spacing.s,
    },
    offlineBannerTitle: {
        fontSize: 13,
        fontWeight: 'bold',
        color: '#DC2626',
    },
    offlineBannerText: {
        fontSize: 11,
        color: '#991B1B',
        marginTop: 2,
    },
    listingCard: {
        backgroundColor: '#EEF2FF',
        borderBottomWidth: 1,
        borderBottomColor: '#E0E7FF',
        paddingHorizontal: Spacing.m,
        paddingVertical: 10,
    },
    listingCardTag: {
        fontSize: 10,
        fontWeight: '800',
        color: Colors.primary,
        letterSpacing: 0.5,
    },
    listingCardTitle: {
        fontSize: 14,
        fontWeight: 'bold',
        color: Colors.text,
        marginTop: 2,
    },
    listingCardPrice: {
        fontSize: 13,
        fontWeight: '700',
        color: '#10B981',
        marginTop: 2,
    },
    headerRightActions: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    headerIntelligenceButton: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#EEF2FF',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: '#E0E7FF',
        marginRight: 4,
    },
    headerIntelligenceText: {
        fontSize: 12,
        fontWeight: '700',
        color: '#4F46E5',
        marginLeft: 4,
    },
    intelligenceHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: Spacing.s,
        paddingBottom: Spacing.s,
        borderBottomWidth: 1,
        borderBottomColor: '#E2E8F0',
        backgroundColor: Colors.white,
        elevation: 2,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.08,
        shadowRadius: 2,
    },
    intelligenceBackButton: {
        padding: Spacing.s,
        marginRight: 4,
    },
    intelligenceHeaderTitleRow: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
    },
    intelligenceHeaderTitle: {
        fontSize: 17,
        fontWeight: '800',
        color: Colors.text,
    },
    intelligenceHeaderPlusButton: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: '#EEF2FF',
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: '#E0E7FF',
        marginRight: Spacing.xs,
    },
    inputBar: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingTop: 8,
        borderTopWidth: 1,
        borderTopColor: '#F1F5F9',
        backgroundColor: Colors.white,
    },
    inputLeftActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginRight: 6,
    },
    actionCircleButton: {
        width: 38,
        height: 38,
        borderRadius: 19,
        backgroundColor: '#F1F5F9',
        justifyContent: 'center',
        alignItems: 'center',
    },
    plusActionButton: {
        backgroundColor: '#EEF2FF',
        borderWidth: 1,
        borderColor: '#E0E7FF',
    },
    inputContainer: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#F8FAFC',
        borderWidth: 1.5,
        borderColor: '#E2E8F0',
        borderRadius: 22,
        paddingLeft: 12,
        paddingRight: 6,
        minHeight: 40,
        maxHeight: 100,
    },
    input: {
        flex: 1,
        fontSize: 15,
        maxHeight: 90,
        paddingVertical: 8,
        color: Colors.text,
    },
    quickRepliesToggleButton: {
        width: 32,
        height: 32,
        borderRadius: 16,
        justifyContent: 'center',
        alignItems: 'center',
    },
    quickRepliesToggleButtonActive: {
        backgroundColor: '#EEF2FF',
    },
    sendButton: {
        width: 38,
        height: 38,
        borderRadius: 19,
        backgroundColor: Colors.primary,
        justifyContent: 'center',
        alignItems: 'center',
        marginLeft: 6,
    },
    quickRepliesDrawer: {
        backgroundColor: Colors.white,
        borderTopWidth: 1,
        borderTopColor: '#E2E8F0',
        paddingHorizontal: 12,
        paddingVertical: 8,
    },
    quickRepliesDrawerHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 6,
    },
    quickRepliesDrawerTitle: {
        fontSize: 11,
        fontWeight: '700',
        color: '#475569',
        textTransform: 'uppercase',
        letterSpacing: 0.4,
    },
    quickRepliesCloseButton: {
        padding: 2,
    },
    quickRepliesScroll: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 2,
    },
    quickReplyChip: {
        backgroundColor: '#F8FAFC',
        borderWidth: 1,
        borderColor: '#CBD5E1',
        borderRadius: 16,
        paddingHorizontal: 12,
        paddingVertical: 6,
        marginRight: 6,
    },
    quickReplyChipText: {
        fontSize: 12,
        fontWeight: '600',
        color: '#334155',
    },
    noQuickRepliesText: {
        fontSize: 12,
        color: '#94A3B8',
        fontStyle: 'italic',
        paddingVertical: 4,
    },
    tabDot: {
        width: 7,
        height: 7,
        borderRadius: 3.5,
        marginLeft: 2,
    },
});
