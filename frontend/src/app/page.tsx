"use client";

import { useEffect, useState, useRef, Suspense, useCallback, Fragment } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import { io, Socket } from 'socket.io-client';
import { Send, Instagram, Facebook, MessageCircle, ShoppingCart, ShoppingBag, Settings, Eye, Zap, Truck, Package, User, Image as ImageIcon, Paperclip, X, Camera, Reply, Edit2, Calendar, MapPin, Phone, Info, ClipboardList, Tag, AlertTriangle, HelpCircle, Check, CheckCircle2 } from 'lucide-react';
import OrderModal from '@/components/OrderModal';
import ViewOrderModal from '@/components/ViewOrderModal';
import QuickReplyModal from '@/components/QuickReplyModal';
import CommentMessage from '@/components/CommentMessage';
import CommentReplyModal from '@/components/CommentReplyModal';
import InventorySettings from '@/components/settings/InventorySettings';
import QuickReplyTemplates from '@/components/settings/QuickReplyTemplates';
import LogisticIntegration from '@/components/settings/LogisticIntegration';
import AiChatIntelligence from '@/components/AiChatIntelligence';
import Sidebar from '@/components/Sidebar';

import OrdersView from '@/components/OrdersView';
import SettingsView from '@/components/SettingsView';
import ProfileView from '@/components/ProfileView';
import ReportView from '@/components/ReportView';
import DailyReportView from '@/components/DailyReportView';
import InventoryReportView from '@/components/InventoryReportView';
import FinanceView from '@/components/FinanceView';
import DeliveryView from '@/components/DeliveryView';
import HomeView from '@/components/HomeView';
import InventoryView from '@/components/inv-merge/InventoryView';
import SalesView from '@/components/sales/SalesView';
import CommentsView from '@/components/CommentsView';
import ManagePostView from '@/components/ManagePostView';
import MarketplaceListingView from '@/components/MarketplaceListingView';
import SuperadminDashboard from '@/components/SuperadminDashboard';
import ShopInventoryView from '@/components/shop/ShopInventoryView';
import ShopFullPosPage from '@/components/shop/ShopFullPosPage';
import { useAuth } from '@/context/AuthContext';

type PostComment = {
  id: string;
  comment_id: string;
  post_id: string;
  post_message?: string;
  customer_id: string;
  customer_name: string;
  comment_text: string;
  platform: string;
  page_id?: string;
  is_hidden: boolean;
  is_replied: boolean;
  customer_profile_pic?: string;
  created_at: string;
};

type Message = {
  id: string;
  text: string;
  sender: 'customer' | 'agent';
  platform: 'facebook' | 'instagram' | 'tiktok';
  pageId?: string;
  senderId?: string;
  recipientId?: string; // Added to fix agent message filtering
  timestamp: Date;
  type?: 'message' | 'comment';
  comment?: PostComment;
  fileType?: string;
  imageUrl?: string;
  conversationId?: string;
  isOptimistic?: boolean;
  messageId?: string;
  tempId?: string;
  replyToMid?: string;
  replyToText?: string;
  replyToSender?: string;
  metadata?: any;
};

type Conversation = {
  id?: string;
  customerId: string;
  customerName: string;
  lastMessage: string;
  timestamp: Date;
  unreadCount: number;
  messages: Message[];
  hasOrders?: boolean;
  orderStatus?: string;
  pageName?: string;
  pageId?: string;
  platform?: string; // e.g. 'facebook' | 'instagram'
  orderNumber?: string;
  orderCount?: number;
  hasPhoneNumber?: boolean;
  customerProfilePic?: string;
  productName?: string;
  productPrice?: string;
  referralSource?: string;    // 'POST', 'ADS', 'PAGE', 'SHORTLINK', etc.
  referralPostId?: string;    // Facebook Post ID or Ad ID
  aiCutoffUntil?: string;
  aiReplyCount?: number;
  aiTriageStatus?: 'order_confirmed' | 'urgent_issue' | 'item_inquiry' | 'resolved' | 'normal' | null;
  aiTriage?: any;
};

// Define PageInfo type based on its usage
type PageInfo = { connected: boolean; pageName?: string; pageId?: string };

const getPlatformIcon = (platform: string) => {
  switch (platform?.toLowerCase()) {
    case 'facebook':
      return <Facebook size={14} className="text-blue-600" />;
    case 'instagram':
      return <Instagram size={14} className="text-pink-600" />;
    case 'tiktok':
      return <MessageCircle size={14} className="text-black dark:text-white" />;
    default:
      return <MessageCircle size={14} className="text-slate-400" />;
  }
};

// --- Sub-component to fix typing lag ---
const MessageInput = ({
  onSend,
  isUploading,
  onFileClick,
  selectedFiles,
  onFileRemove,
  chatInputRef
}: {
  onSend: (text: string) => void;
  isUploading: boolean;
  onFileClick: () => void;
  selectedFiles: File[];
  onFileRemove: (index: number) => void;
  chatInputRef: React.RefObject<HTMLInputElement | null>;
}) => {
  const [text, setText] = useState('');

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && (text.trim() || selectedFiles.length > 0)) {
      e.preventDefault();
      onSend(text);
      setText('');
    }
  };

  const handleButtonClick = () => {
    if (text.trim() || selectedFiles.length > 0) {
      onSend(text);
      setText('');
    }
  };

  return (
    <div className="p-4 bg-white dark:bg-slate-800 border-t border-gray-200 dark:border-slate-700 flex-shrink-0">
      <div className="flex flex-col flex-1 gap-2">
        {selectedFiles.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2 p-2 bg-gray-50 dark:bg-slate-900/50 rounded-lg border border-dashed border-gray-200 dark:border-slate-700">
            {selectedFiles.map((file, i) => (
              <div key={i} className="relative group">
                <img
                  src={URL.createObjectURL(file)}
                  alt="preview"
                  className="w-16 h-16 object-cover rounded-md border border-gray-200 dark:border-slate-700"
                />
                <button
                  onClick={() => onFileRemove(i)}
                  className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-0.5 shadow-md opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="flex gap-2 items-center">
          <button
            onClick={onFileClick}
            className="p-3 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-xl transition-all"
          >
            <Camera size={22} />
          </button>
          <div className="flex-1 relative flex items-center">
            <input
              type="text"
              ref={chatInputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Type your message..."
              className="w-full bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 rounded-2xl px-5 py-3 text-[15px] text-slate-900 dark:text-white outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/5 transition-all"
              disabled={isUploading}
            />
          </div>
          <button
            onClick={handleButtonClick}
            disabled={isUploading || (!text.trim() && selectedFiles.length === 0)}
            className={`bg-indigo-600 hover:bg-indigo-700 text-white p-3.5 rounded-2xl shadow-lg shadow-indigo-500/20 transition-all active:scale-95 ${isUploading ? 'opacity-50 cursor-not-allowed' : ''}`}
          >
            {isUploading ? <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <Send size={20} />}
          </button>
        </div>
      </div>
    </div>
  );
};

function UnifiedInboxContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const { user } = useAuth();

  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
  const [isViewOrderModalOpen, setIsViewOrderModalOpen] = useState(false);
  const [isQuickReplyModalOpen, setIsQuickReplyModalOpen] = useState(false);
  const [isCommentReplyModalOpen, setIsCommentReplyModalOpen] = useState(false);
  const [selectedComment, setSelectedComment] = useState<PostComment | null>(null);

  // Filter state
  const [showFilterDropdown, setShowFilterDropdown] = useState(false);
  const [filterPlatform, setFilterPlatform] = useState<string>('');
  const [filterOrderStatus, setFilterOrderStatus] = useState<string>('');
  const [connectedPages, setConnectedPages] = useState<{ id: string; platform: string; page_name: string; page_id: string; is_active: boolean; isOnline?: boolean }[]>([]);
  const filterDropdownRef = useRef<HTMLDivElement>(null);

  // Bulk message state
  const [comments, setComments] = useState<PostComment[]>([]);
  const [pageInfo, setPageInfo] = useState<PageInfo | null>(null);
  const [currentCustomerId, setCurrentCustomerId] = useState<string>('');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string>(''); // This will now store the UUID or CustomerID depending on migration. Ideally UUID.
  const [conversationType, setConversationType] = useState<'messages' | 'comments' | 'marketplace'>('messages');

  // Image upload state
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);

  // Sidebar Resizing Logic
  const [isResizing, setIsResizing] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);

  const startResizing = useCallback(() => {
    setIsResizing(true);
  }, []);

  const stopResizing = useCallback(() => {
    setIsResizing(false);
  }, []);

  const resize = useCallback(
    (mouseMoveEvent: MouseEvent) => {
      // Limit sidebar width between 250px and 500px for usability
      if (isResizing && sidebarRef.current) {
        const newWidth = mouseMoveEvent.clientX - sidebarRef.current.getBoundingClientRect().left;
        if (newWidth > 300 && newWidth < 600) {
          setSidebarWidth(newWidth);
        }
      }
    },
    [isResizing]
  );

  useEffect(() => {
    window.addEventListener("mousemove", resize);
    window.addEventListener("mouseup", stopResizing);
    return () => {
      window.removeEventListener("mousemove", resize);
      window.removeEventListener("mouseup", stopResizing);
    };
  }, [resize, stopResizing]);

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    startResizing();
  };

  // Consolidated Order Detail Sidebar State
  const [sidebarView, setSidebarView] = useState<'details' | 'order'>('details');
  const [selectedSidebarOrder, setSelectedSidebarOrder] = useState<any>(null);
  const [sidebarWidth, setSidebarWidth] = useState(360);
  const [customerOrders, setCustomerOrders] = useState<any[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<any>(null);
  const [orderModalMode, setOrderModalMode] = useState<'create' | 'view' | 'edit'>('create');

  // All orders state for Report View
  const [allOrders, setAllOrders] = useState<any[]>([]);

  const fetchCustomerOrders = async (customerId: string) => {
    if (!customerId) return;
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/orders?customer_id=${customerId}`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });
      const data = await res.json();
      if (Array.isArray(data)) {
        setCustomerOrders(data);
      } else if (data.success && Array.isArray(data.data)) {
        setCustomerOrders(data.data);
      } else {
        setCustomerOrders([]);
      }
    } catch (error) {
      console.error('Failed to fetch customer orders:', error);
    }
  };

  const fetchAllOrders = async () => {
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/orders`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });
      const data = await res.json();
      if (Array.isArray(data)) {
        setAllOrders(data);
      } else if (data.success && Array.isArray(data.data)) {
        setAllOrders(data.data);
      } else {
        setAllOrders([]);
      }
    } catch (error) {
      console.error('Failed to fetch all orders:', error);
    }
  };

  // Find active conversation object
  // CRITICAL FIX: Lookup by UUID (id) OR CustomerID (fallback)
  const activeConversation = conversations.find(c => c.id === activeConversationId || c.customerId === activeConversationId);
  const customerName = activeConversation?.customerName || 'Unknown Customer';

  // Derived state from URL
  const activeView = (searchParams.get('view') as 'home' | 'messages' | 'orders' | 'settings' | 'profile' | 'report' | 'daily-report' | 'inventory-report' | 'finance' | 'delivery' | 'inventory' | 'sales' | 'manage-post' | 'marketplace-listing' | 'shop-inventory' | 'shop-pos') || 'home';

  // Sync conversationType with URL 'type' parameter
  useEffect(() => {
    const type = searchParams.get('type') as 'messages' | 'comments' | 'marketplace';
    if (type === 'messages' || type === 'comments' || type === 'marketplace') {
      setConversationType(type);
    } else {
      setConversationType('messages');
    }
  }, [searchParams]);

  const setActiveView = (view: 'home' | 'messages' | 'orders' | 'settings' | 'profile' | 'report' | 'daily-report' | 'inventory-report' | 'finance' | 'delivery' | 'inventory' | 'manage-post' | 'marketplace-listing' | 'shop-inventory' | 'shop-pos', type?: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('view', view);
    if (type) {
      params.set('type', type);
    } else {
      params.delete('type');
    }

    // Clear section param if moving away from settings
    if (view !== 'settings') {
      params.delete('section');
    }

    router.push(`${pathname}?${params.toString()}`);
  };

  // Fetch all orders when home or report/finance views are active
  useEffect(() => {
    if (activeView === 'home' || activeView === 'report' || activeView === 'daily-report' || activeView === 'inventory-report' || activeView === 'finance') {
      fetchAllOrders();
    }
  }, [activeView]);

  // Consolidated fetching for setup
  useEffect(() => {
    const initApp = async () => {
      try {
        // Run config fetches in parallel
        const [pagesRes, commentsRes, fbInfoRes] = await Promise.all([
          fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/pages`, {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
          }),
          fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/comments`),
          fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/facebook/page-info`)
        ]);

        const [pagesData, commentsData, fbInfoData] = await Promise.all([
          pagesRes.json(),
          commentsRes.json(),
          fbInfoRes.json()
        ]);

        const pageList = Array.isArray(pagesData) ? pagesData : [];
        setConnectedPages(pageList);
        if (commentsData && Array.isArray(commentsData)) setComments(commentsData);
        if (fbInfoData && fbInfoData.success) {
          setPageInfo({ ...fbInfoData.data, connected: true });
        }

        // Now load conversations (safest after pages are ready for resolution)
        await loadConversations(pageList);
      } catch (e) {
        console.error('Initialization failed:', e);
      }
    };
    initApp();
  }, []); // Run ONCE on mount

  // Periodically poll pages to refresh active/online extension status
  useEffect(() => {
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/pages`, {
          headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        });
        const data = await res.json();
        if (Array.isArray(data)) {
          setConnectedPages(data);
        }
      } catch (e) {
        // ignore periodic check error
      }
    }, 8000);
    return () => clearInterval(interval);
  }, []);

  // Clear all filters when navigating away from messages view
  useEffect(() => {
    if (activeView !== 'messages') {
      setShowFilterDropdown(false);
      setFilterPlatform('');
      setFilterOrderStatus('');
    }
  }, [activeView]);

  // Click-outside to close filter dropdown
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (filterDropdownRef.current && !filterDropdownRef.current.contains(e.target as Node)) {
        setShowFilterDropdown(false);
      }
    };
    if (showFilterDropdown) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showFilterDropdown]);

  const socketRef = useRef<Socket | null>(null);
  const activeConversationRef = useRef<{ id?: string, customerId: string, pageId?: string } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
  };

  useEffect(() => {
    scrollToBottom();
    if (activeConversationId) {
      setTimeout(() => chatInputRef.current?.focus(), 100);
    }
  }, [messages, activeConversationId]);

  useEffect(() => {
    const found = conversations.find(c => c.id === activeConversationId || c.customerId === activeConversationId);
    if (found) {
      activeConversationRef.current = { id: found.id, customerId: found.customerId, pageId: found.pageId };
    } else {
      activeConversationRef.current = null;
    }
  }, [activeConversationId, conversations]);

  // Load conversations from database
  const loadConversations = async (pageList = connectedPages) => {
    try {
      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/conversations`, {
        headers: {
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        }
      });
      const data = await response.json();

      if (data && data.length > 0) {
        const loadedConversations: Conversation[] = data.map((conv: any) => {
          const resolvedPageName = conv.page_name || pageList.find(p => p.page_id === conv.page_id)?.page_name;
          return {
            id: conv.id,
            customerId: conv.customer_id,
            customerName: conv.customer_name,
            lastMessage: conv.last_message || '',
            timestamp: new Date(conv.last_message_at || conv.created_at),
            unreadCount: conv.unread_count || 0,
            messages: [],
            hasOrders: conv.has_orders,
            orderStatus: conv.latest_order_status,
            orderNumber: conv.latest_order_number,
            orderCount: conv.order_count,
            pageName: resolvedPageName,
            pageId: conv.page_id,
            platform: conv.platform,
            hasPhoneNumber: !!conv.has_phone_number,
            customerProfilePic: conv.customer_profile_pic,
            productName: conv.product_name,
            productPrice: conv.product_price,
            referralSource: conv.referral_source,
            referralPostId: conv.referral_post_id,
            aiCutoffUntil: conv.ai_cutoff_until,
            aiReplyCount: conv.ai_reply_count,
            aiTriageStatus: conv.aiTriageStatus || conv.aiTriage?.status || null,
            aiTriage: conv.aiTriage || null,
          };
        });

        setConversations(loadedConversations);

        if (loadedConversations.length > 0) {
          const firstConv = loadedConversations[0];
          setActiveConversationId(firstConv.id!);
          setCurrentCustomerId(firstConv.customerId);

          // Parallel fetch messages and orders
          const [msgRes] = await Promise.all([
            fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/conversations/${firstConv.id}/messages`, {
              headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
            }),
            fetchCustomerOrders(firstConv.customerId)
          ]);

          const messagesData = await msgRes.json();
          if (messagesData && messagesData.length > 0) {
            const loadedMessages: Message[] = messagesData.map((msg: any) => ({
              id: msg.id,
              text: msg.text,
              sender: msg.sender,
              platform: msg.platform,
              pageId: msg.page_id,
              senderId: msg.sender === 'customer' ? firstConv.customerId : 'agent',
              conversationId: msg.conversation_id,
              timestamp: new Date(msg.created_at),
              metadata: msg.metadata
            }));

            setMessages(loadedMessages);
            setConversations(prev => prev.map(conv =>
              conv.id === firstConv.id ? { ...conv, messages: loadedMessages } : conv
            ));
          }
        }
      }
    } catch (error) {
      console.error('Failed to load conversations:', error);
    }
  };

  // Socket setup effect
  useEffect(() => {
    socketRef.current = io(process.env.NEXT_PUBLIC_WS_URL || 'http://localhost:3002', {
      auth: { token: typeof window !== 'undefined' ? localStorage.getItem('token') : '' }
    });

    socketRef.current.on('connect', () => {
      console.log('Connected to WebSocket server');
      setPageInfo(prev => ({
        ...(prev || { connected: true }),
        connected: true,
        pageName: prev?.pageName || 'Sasto Online Shopping',
        pageId: prev?.pageId || '104508142519049'
      }));
    });

    socketRef.current.on('disconnect', () => {
      console.log('Disconnected from WebSocket server');
      setPageInfo(prev => prev ? { ...prev, connected: false } : null);
    });

    socketRef.current.on('incomingMessage', (message: any) => {
      // Strict multivendor & logged-in user Marketplace ownership isolation
      if (message.store_id && user?.store_id && message.store_id !== user.store_id) {
        return;
      }
      if (message.platform === 'facebook_marketplace' && message.ownerUserId && user?.id) {
        if (message.ownerUserId !== user.id) return;
      }

      const isOwnMarketplaceMsg =
        message.platform === 'facebook_marketplace' &&
        Boolean(message.ownerUserId && user?.id && message.ownerUserId === user.id);

      if (!isOwnMarketplaceMsg && user && user.role === 'user') {
        const allowedPlatforms = user.platforms || [];
        const allowedAccounts = user.accounts || [];
        const hasPlatformAccess = allowedPlatforms.length === 0 || allowedPlatforms.includes(message.platform);
        const hasAccountAccess = allowedAccounts.length === 0 || (message.pageId && allowedAccounts.includes(message.pageId));
        if (!hasPlatformAccess || !hasAccountAccess) return;
      }

      let isOwnMessage = false;
      if (typeof message.isOwnMessage === 'boolean') {
        isOwnMessage = message.isOwnMessage;
      } else if (message.sender === 'agent') {
        isOwnMessage = true;
      } else if (message.sender === 'customer') {
        isOwnMessage = false;
      } else if (message.senderId && message.pageId) {
        isOwnMessage = message.senderId === message.pageId;
      }

      const senderRole: 'agent' | 'customer' = message.sender === 'agent' || message.sender === 'customer'
        ? message.sender
        : (isOwnMessage ? 'agent' : 'customer');

      const conversationId = isOwnMessage 
        ? (message.recipientId || message.customerId) 
        : (message.senderId || message.customerId);

      const newMessage: Message = {
        id: message.id || Date.now().toString(),
        tempId: message.tempId,
        text: message.text,
        sender: senderRole,
        platform: message.platform || 'facebook',
        pageId: message.pageId || message.page_id,
        senderId: message.senderId || (senderRole === 'customer' ? conversationId : message.pageId),
        recipientId: message.recipientId || (senderRole === 'agent' ? conversationId : message.pageId),
        conversationId: message.conversationId || message.conversation_id,
        timestamp: new Date(message.timestamp || message.created_at || Date.now()),
        metadata: message.metadata,
      };

      const active = activeConversationRef.current;
      const isMatch = active && (
        (message.conversationId && active.id === message.conversationId) ||
        (active.id && message.conversation_id && active.id === message.conversation_id) ||
        (active.customerId && conversationId && active.customerId === conversationId)
      );

      if (isMatch) {
        setMessages(prev => {
          const existingIndex = prev.findIndex(m =>
            (m.id && message.id && m.id === message.id) ||
            (m.tempId && message.tempId && m.tempId === message.tempId) ||
            (m.text === message.text && m.sender === senderRole && Math.abs(new Date(m.timestamp).getTime() - newMessage.timestamp.getTime()) < 3000)
          );
          let updatedList: Message[];
          if (existingIndex >= 0) {
            updatedList = [...prev];
            updatedList[existingIndex] = { ...updatedList[existingIndex], ...newMessage };
          } else {
            updatedList = [...prev, newMessage];
          }
          return updatedList.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
        });
      }

      setConversations(prev => {
        const existingConvIndex = prev.findIndex(c =>
          (message.conversationId && c.id === message.conversationId) ||
          (c.customerId === conversationId)
        );

        const isCustomerMsg = senderRole === 'customer';
        const msgDate = new Date(message.timestamp || message.created_at || Date.now());

        if (existingConvIndex >= 0) {
          const newConvs = [...prev];
          const c = newConvs[existingConvIndex];
          const isNewer = !c.timestamp || msgDate.getTime() >= new Date(c.timestamp).getTime();
          newConvs[existingConvIndex] = {
            ...c,
            lastMessage: isNewer ? message.text : c.lastMessage,
            timestamp: isNewer ? msgDate : new Date(c.timestamp),
            unreadCount: isCustomerMsg ? (c.unreadCount || 0) + 1 : 0,
            hasPhoneNumber: c.hasPhoneNumber || (senderRole === 'customer' && hasPhoneNumber(message.text)),
            productName: c.productName || message.productName,
            productPrice: c.productPrice || message.productPrice,
            referralSource: c.referralSource || message.referralSource,
            referralPostId: c.referralPostId || message.referralPostId,
            aiCutoffUntil: message.aiCutoffUntil !== undefined ? message.aiCutoffUntil : c.aiCutoffUntil,
            aiReplyCount: message.aiReplyCount !== undefined ? message.aiReplyCount : c.aiReplyCount,
          };
          return newConvs.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
        } else {
          return [
            {
              id: message.conversationId,
              customerId: conversationId,
              customerName: message.customerName || conversationId,
              lastMessage: message.text,
              timestamp: msgDate,
              unreadCount: isCustomerMsg ? 1 : 0,
              messages: [newMessage],
              pageName: connectedPages.find(p => p.page_id === message.pageId)?.page_name,
              platform: message.platform || 'facebook',
              customerProfilePic: message.customerProfilePic,
              hasPhoneNumber: (senderRole === 'customer' && hasPhoneNumber(message.text)) || hasPhoneNumber(conversationId),
              productName: message.productName,
              productPrice: message.productPrice,
              referralSource: message.referralSource,
              referralPostId: message.referralPostId,
            },
            ...prev
          ];
        }
      });
    });

    socketRef.current.on('new-comment', (data: any) => {
      if (data.comment) {
        const commentMessage: Message = {
          id: data.comment.comment_id,
          text: `💬 Comment: ${data.comment.comment_text}`,
          sender: 'customer',
          platform: data.comment.platform || 'facebook',
          pageId: data.comment.page_id,
          timestamp: new Date()
        };

        const isMatch = activeConversationRef.current && activeConversationRef.current.id === data.comment.conversation_id;
        if (isMatch) {
          setMessages(prev => [...prev, commentMessage]);
        }

        setConversations(prev => {
          const existingConvIndex = prev.findIndex(c => c.id === data.comment.conversation_id);

          if (existingConvIndex >= 0) {
            return prev.map(c =>
              c.id === data.comment.conversation_id
                ? {
                  ...c,
                  lastMessage: `💬 Comment: ${data.comment.comment_text}`,
                  timestamp: new Date(),
                  unreadCount: (c.unreadCount || 0) + 1,
                  hasPhoneNumber: c.hasPhoneNumber || hasPhoneNumber(data.comment.comment_text)
                }
                : c
            ).sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
          } else {
            return [
              {
                id: data.comment.conversation_id,
                customerId: data.customerId,
                customerName: data.comment.customer_name || data.customerId,
                lastMessage: `💬 Comment: ${data.comment.comment_text}`,
                timestamp: new Date(),
                unreadCount: 1,
                messages: [commentMessage],
                pageId: data.comment.page_id,
                pageName: data.comment.page_name || connectedPages.find(p => p.page_id === data.comment.page_id)?.page_name,
                platform: data.comment.platform || 'facebook',
                hasPhoneNumber: hasPhoneNumber(data.comment.comment_text) || hasPhoneNumber(data.comment.customer_name || '')
              },
              ...prev
            ];
          }
        });
      }
    });

    socketRef.current.on('conversationTriageUpdated', (data: { conversationId: string; triage: any }) => {
      if (data?.conversationId) {
        setConversations(prev => prev.map(c => {
          if (c.id === data.conversationId || c.customerId === data.conversationId) {
            return {
              ...c,
              aiTriage: data.triage,
              aiTriageStatus: data.triage?.status || null
            };
          }
          return c;
        }));
      }
    });

    socketRef.current.on('conversationRead', (data: { conversationId: string; unreadCount?: number }) => {
      if (data?.conversationId) {
        setConversations(prev => prev.map(c =>
          (c.id === data.conversationId || c.customerId === data.conversationId)
            ? { ...c, unreadCount: 0 }
            : c
        ));
      }
    });

    return () => {
      socketRef.current?.disconnect();
    };
  }, [user, connectedPages]);

  // Helper to detect 10-digit phone number
  const hasPhoneNumber = (text: string) => {
    if (!text) return false;
    // Matches 10-digit numbers (Nepali mobiles start with 9, e.g. 98 or 97)
    // We use a strict boundary check to avoid matching long numeric IDs (like Facebook IDs)
    const phoneRegex = /(?:\b9[78]\d{8}\b)|(?:\b\d{10}\b)/;
    return phoneRegex.test(text);
  };

  // Helper to clean page name
  const cleanPageName = (name: string) => {
    if (!name) return '';
    let cleaned = name;
    
    // Case 1: "Marketplace Profile (Profile-1)" -> "Profile-1"
    const match = name.match(/Marketplace Profile \(([^)]+)\)/i);
    if (match && match[1]) {
      cleaned = match[1];
    } else {
      // Case 2: replace "Marketplace Profile" with "" or clean it
      cleaned = cleaned.replace(/Marketplace Profile/gi, '').trim();
    }
    
    // If it's empty or still contains parentheses, strip them
    cleaned = cleaned.replace(/[()]/g, '').trim();
    
    return cleaned || name;
  };


  // Auto-select first conversation of active tab if current selection doesn't match
  useEffect(() => {
    // Re-filter conversations locally to find the first match
    const tabConvs = conversations.filter(conv => {
      if (conversationType === 'messages') {
        if (conv.platform === 'facebook_marketplace') return false;
        if (!(conv.messages.length === 0 || conv.messages.some(msg => msg.type !== 'comment'))) return false;
      } else if (conversationType === 'marketplace') {
        if (conv.platform !== 'facebook_marketplace') return false;
      } else {
        if (!conv.messages.some(msg => msg.type === 'comment')) return false;
      }
      if (filterPlatform && conv.pageId !== filterPlatform) return false;
      if (filterOrderStatus && conv.orderStatus !== filterOrderStatus) return false;
      return true;
    });

    if (tabConvs.length > 0) {
      const isCurrentActiveInFilter = tabConvs.some(c => c.id === activeConversationId || c.customerId === activeConversationId);
      if (!isCurrentActiveInFilter) {
        const firstConv = tabConvs[0];
        setActiveConversationId(firstConv.id!);
        setCurrentCustomerId(firstConv.customerId);
        fetchCustomerOrders(firstConv.customerId);

        if (firstConv.id) {
          fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/conversations/${firstConv.id}/messages`, {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
          })
            .then(res => res.json())
            .then(messagesData => {
              if (messagesData && messagesData.length > 0) {
                const loadedMessages: Message[] = messagesData.map((msg: any) => ({
                  id: msg.id,
                  text: msg.text,
                  sender: msg.sender,
                  platform: msg.platform,
                  pageId: msg.page_id,
                  senderId: msg.sender === 'customer' ? firstConv.customerId : 'agent',
                  conversationId: msg.conversation_id,
                  timestamp: new Date(msg.created_at),
                  metadata: msg.metadata
                }));
                setMessages(loadedMessages);
                setConversations(prev => prev.map(conv =>
                  conv.id === firstConv.id ? { ...conv, messages: loadedMessages } : conv
                ));
              } else {
                setMessages([]);
              }
            }).catch(err => console.error(err));
        }
      }
    } else {
      // If there are no conversations in this tab, reset selection
      if (activeConversationId) {
        const currentInConvs = conversations.some(c => c.id === activeConversationId || c.customerId === activeConversationId);
        if (currentInConvs) {
          const activeInAny = tabConvs.some(c => c.id === activeConversationId || c.customerId === activeConversationId);
          if (!activeInAny) {
            setActiveConversationId('');
            setCurrentCustomerId('');
            setMessages([]);
          }
        }
      }
    }
  }, [conversationType, conversations, filterPlatform, filterOrderStatus]);

  const handleSend = async (text: string) => {
    if ((!text.trim() && selectedFiles.length === 0) || !activeConversationId) return;

    const currentText = text;
    const currentFiles = [...selectedFiles];
    const currentReplyingTo = replyingTo;

    // Clear other states immediately for UX
    setSelectedFiles([]);
    setReplyingTo(null);

    let uploadedUrls: string[] = [];

    if (currentFiles.length > 0) {
      setIsUploading(true);
      try {
        const formData = new FormData();
        currentFiles.forEach(file => formData.append('files', file));

        const uploadRes = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/messages/upload`, {
          method: 'POST',
          body: formData,
          headers: {
            'Authorization': `Bearer ${localStorage.getItem('token')}`
          }
        });

        const uploadData = await uploadRes.json();
        if (uploadData.success && uploadData.urls) {
          uploadedUrls = uploadData.urls;
        }
      } catch (e) {
        console.error('Upload failed:', e);
      } finally {
        setIsUploading(false);
      }
    }

    const tempId = Date.now().toString();
    const newMessage: Message = {
      id: tempId,
      tempId: tempId,
      text: currentText || (uploadedUrls.length > 0 ? `📷 Sent ${uploadedUrls.length} image(s)` : ''),
      sender: 'agent',
      platform: activeConversation?.platform as any || 'facebook',
      timestamp: new Date(),
      imageUrl: uploadedUrls.length > 0 ? uploadedUrls[0] : undefined,
      fileType: uploadedUrls.length > 0 ? 'image' : 'text',
      isOptimistic: true,
      replyToMid: currentReplyingTo?.messageId || currentReplyingTo?.id,
      replyToText: currentReplyingTo?.text,
      replyToSender: currentReplyingTo?.sender,
      metadata: { source: 'webapp' }
    };

    setMessages(prev => [...prev, newMessage]);

    // Update conversation last message and move to Done group (unreadCount: 0)
    const convIdToMark = activeConversation?.id;
    setConversations(prev => prev.map(c =>
      (c.id === activeConversationId || c.customerId === activeConversationId)
        ? { ...c, lastMessage: newMessage.text, timestamp: new Date(), unreadCount: 0 }
        : c
    ).sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime()));

    if (convIdToMark) {
      fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/conversations/${convIdToMark}/read`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
      }).catch(() => {});
    }

    try {
      await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/messages/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({
          recipientId: currentCustomerId,
          text: currentText,
          imageUrl: uploadedUrls.length > 0 ? uploadedUrls : undefined,
          platform: activeConversation?.platform || 'facebook',
          pageId: activeConversation?.pageId,
          replyToMid: currentReplyingTo?.messageId || currentReplyingTo?.id,
          replyToText: currentReplyingTo?.text,
          replyToSender: currentReplyingTo?.sender,
          tempId: tempId
        }),
      });
    } catch (error) {
      console.error('Failed to send message:', error);
    }
  };

  const handleCommentReply = async (message: string, replyType: 'public' | 'private') => {
    if (!selectedComment) return;

    try {
      const endpoint = replyType === 'public'
        ? `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/comments/${selectedComment.id}/reply`
        : `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/comments/${selectedComment.id}/reply-private`;

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: message
        }),
      });

      if (response.ok) {
        console.log(`✅ ${replyType} reply sent successfully`);

        // Update the comment as replied in local state
        setComments(prev => prev.map(c =>
          c.id === selectedComment.id
            ? { ...c, is_replied: true }
            : c
        ));

        // Update messages to reflect the replied status
        setMessages(prev => prev.map(msg =>
          msg.comment?.id === selectedComment.id && msg.comment
            ? { ...msg, comment: { ...msg.comment, is_replied: true } }
            : msg
        ));
      } else {
        const errorData = await response.json();
        console.error('Failed to send comment reply:', errorData);
        alert(`Failed to send reply: ${errorData.message || 'Unknown error'}`);
      }
    } catch (error) {
      console.error('Error sending comment reply:', error);
      alert('Error sending reply. Please check console for details.');
    }
  };

  const handleQuickReplySend = async (message: string) => {
    if (!message.trim() || !activeConversationId) return;

    const newMessage: Message = {
      id: Date.now().toString(),
      text: message,
      sender: 'agent',
      platform: activeConversation?.platform as any || 'facebook',
      timestamp: new Date(),
      isOptimistic: true
    };

    setMessages(curr => [...curr, newMessage]);

    // Update conversation last message and move to Done group (unreadCount: 0)
    const convIdToMark = activeConversation?.id;
    setConversations(prev => prev.map(c =>
      (c.id === activeConversationId || c.customerId === activeConversationId)
        ? { ...c, lastMessage: message, timestamp: new Date(), unreadCount: 0 }
        : c
    ).sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime()));

    if (convIdToMark) {
      fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/conversations/${convIdToMark}/read`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
      }).catch(() => {});
    }

    try {
      await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/messages/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token')}`
        },
        body: JSON.stringify({
          recipientId: currentCustomerId,
          text: message,
          platform: activeConversation?.platform || 'facebook',
          pageId: activeConversation?.pageId,
        }),
      });
    } catch (error) {
      console.error('Failed to send message:', error);
    }
  };


  const handleMarkAsDone = async (convToMark?: Conversation) => {
    const targetConv = convToMark || activeConversation;
    if (!targetConv) return;

    setConversations(prev => prev.map(c =>
      (c.id && c.id === targetConv.id) || c.customerId === targetConv.customerId
        ? { ...c, unreadCount: 0 }
        : c
    ));

    try {
      if (targetConv.id) {
        await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/conversations/${targetConv.id}/read`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${localStorage.getItem('token')}`
          }
        });
      }
    } catch (error) {
      console.error('Failed to mark conversation as Done:', error);
    }
  };

  const handleConversationClick = async (conv: Conversation) => {
    // PREFER UUID (conv.id) to uniquely identify conversation. 
    // Fallback to customerId only if necessary (legacy behavior), but strictly UUID prevents cross-page merging.
    const uniqueId = conv.id || conv.customerId;
    setActiveConversationId(uniqueId);
    setCurrentCustomerId(conv.customerId);
    setSidebarView('details');
    setSelectedSidebarOrder(null);

    // Note: Conversations stay in Unread group until replied to or marked "Done" explicitly.

    // Load messages and comments
    try {
      // 1. Fetch messages using UNIQUE Conversation ID
      // We skip the search-by-customer-id step because we already have the ID!
      let messagesData = [];
      if (conv.id) {
        const messagesResponse = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/conversations/${conv.id}/messages`, {
          headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        });
        if (messagesResponse.ok) {
          messagesData = await messagesResponse.json();
        }
      }

      // Fallback: If no ID or 404, we might try old logic? 
      // But for this bug fix, we assume ID is present. 
      // If messagesData is empty, we just show empty.

      if (messagesData && messagesData.length > 0) {
        const loadedMessages: Message[] = messagesData.map((msg: any) => ({
          id: msg.id,
          text: msg.text,
          sender: msg.sender,
          platform: msg.platform,
          pageId: msg.page_id,
          senderId: msg.sender === 'customer' ? conv.customerId : 'agent', // Use the confirmed customerId
          conversationId: msg.conversation_id,
          timestamp: new Date(msg.created_at),
          metadata: msg.metadata
        }));

        // Load comments for this customer
        const commentsResponse = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/comments/customer/${conv.customerId}`, {
          headers: {
            'Authorization': `Bearer ${localStorage.getItem('token')}`
          }
        });
        const commentsData = await commentsResponse.json();

        // Convert comments to message format
        const commentMessages: Message[] = commentsData.map((comment: PostComment) => ({
          id: comment.id,
          text: comment.comment_text,
          sender: 'customer' as const,
          platform: comment.platform as 'facebook' | 'instagram' | 'tiktok',
          senderId: comment.customer_id,
          timestamp: new Date(comment.created_at),
          type: 'comment' as const,
          comment: comment
        }));

        // Combine messages and comments, then sort by timestamp
        const allMessages = [...loadedMessages, ...commentMessages].sort(
          (a, b) => a.timestamp.getTime() - b.timestamp.getTime()
        );

        setMessages(allMessages);

        // Update conversation with loaded messages
        setConversations(prev => prev.map(c =>
          c.id === conv.id
            ? { ...c, messages: allMessages }
            : c
        ));
      } else {
        // No messages, but check for comments
        const commentsResponse = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3002'}/api/comments/customer/${conv.customerId}`, {
          headers: {
            'Authorization': `Bearer ${localStorage.getItem('token')}`
          }
        });
        const commentsData = await commentsResponse.json();

        if (commentsData && commentsData.length > 0) {
          const commentMessages: Message[] = commentsData.map((comment: PostComment) => ({
            id: comment.id,
            text: comment.comment_text,
            sender: 'customer' as const,
            platform: comment.platform as 'facebook' | 'instagram' | 'tiktok',
            senderId: comment.customer_id,
            timestamp: new Date(comment.created_at),
            type: 'comment' as const,
            comment: comment
          }));
          setMessages(commentMessages);
        } else {
          setMessages([]);
        }
      }


      // Fetch orders for this customer
      fetchCustomerOrders(conv.customerId);

    } catch (error) {
      console.error('Error loading messages and comments', error);
    }
  };

  // EXTRACTING HELPER: Short status code
  const getStatusShortcode = (status: string) => {
    if (!status) return '';
    const statusMap: Record<string, string> = {
      'New Order': 'NEW',
      'Confirmed Order': 'CNF',
      'Ready to Ship': 'RTS',
      'Shipped': 'SHP',
      'Delivery Process': 'DEL',
      'Delivered': 'DLV',
      'Delivery Failed': 'FAI',
      'Hold': 'HLD',
      'Return Process': 'RET',
      'Return Delivered': 'RTD',
      'Cancelled': 'CAN'
    };
    return statusMap[status] || status.substring(0, 3).toUpperCase();
  };

  // EXTRACTING HELPER: Status color — light mode: soft colored bg + dark text; dark mode: dark tones
  // EXTRACTING HELPER: Status color — high contrast and vibrant for better visual tracking
  const getStatusColor = (status: string) => {
    if (!status) return 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700';
    
    const normalized = status.toLowerCase();
    
    if (normalized.includes('new')) 
      return 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800/50';
    
    if (normalized.includes('confirmed')) 
      return 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/50';
    
    if (normalized.includes('ready')) 
      return 'bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800/50';
    
    if (normalized.includes('shipped')) 
      return 'bg-cyan-50 dark:bg-cyan-900/30 text-cyan-600 dark:text-cyan-400 border border-cyan-200 dark:border-cyan-800/50';
    
    if (normalized.includes('delivery process')) 
      return 'bg-fuchsia-50 dark:bg-fuchsia-900/30 text-fuchsia-600 dark:text-fuchsia-400 border border-fuchsia-200 dark:border-fuchsia-800/50';
    
    if (normalized.includes('delivered') && !normalized.includes('return')) 
      return 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/50';
    
    if (normalized.includes('failed')) 
      return 'bg-red-50 dark:bg-red-900/30 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800/50';
    
    if (normalized.includes('hold')) 
      return 'bg-orange-50 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-800/50';
    
    if (normalized.includes('return process')) 
      return 'bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/50';
    
    if (normalized.includes('return delivered')) 
      return 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-600';
    
    if (normalized.includes('cancel')) 
      return 'bg-gray-100 dark:bg-gray-900/50 text-gray-600 dark:text-gray-400 border border-gray-300 dark:border-gray-700';

    return 'bg-slate-50 dark:bg-slate-900/50 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800';
  };

  // Filter conversations based on conversation type (messages vs comments vs marketplace) + platform + order status
  const filteredConversations = conversations.filter(conv => {
    // Type filter
    if (conversationType === 'messages') {
      if (conv.platform === 'facebook_marketplace') return false;
      if (!(conv.messages.length === 0 || conv.messages.some(msg => msg.type !== 'comment'))) return false;
    } else if (conversationType === 'marketplace') {
      if (conv.platform !== 'facebook_marketplace') return false;
    } else {
      if (!conv.messages.some(msg => msg.type === 'comment')) return false;
    }
    // Page filter (filterPlatform holds a page_id value)
    if (filterPlatform && conv.pageId !== filterPlatform) return false;

    // Order status filter
    if (filterOrderStatus && conv.orderStatus !== filterOrderStatus) return false;
    return true;
  });

  const isFilterActive = !!(filterPlatform || filterOrderStatus);

  const unreadFilteredConversations = filteredConversations
    .filter(c => (c.unreadCount || 0) > 0)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const doneFilteredConversations = filteredConversations
    .filter(c => (c.unreadCount || 0) === 0)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const messagesCount = conversations.filter(c => c.platform !== 'facebook_marketplace' && (c.messages.length === 0 || c.messages.some(m => m.type !== 'comment')) && (c.unreadCount || 0) > 0).length;
  const commentsCount = conversations.filter(c => c.messages.some(m => m.type === 'comment') && (c.unreadCount || 0) > 0).length;
  const marketplaceCount = conversations.filter(c => c.platform === 'facebook_marketplace' && (c.unreadCount || 0) > 0).length;



  // Helper to get extract phone and address...
  const extractPhoneNumber = (msgs: Message[]) => {
    const phoneRegex = /(\b9\d{9}\b)/;
    for (const m of msgs) {
      if (m.sender === 'customer') {
        const match = m.text.match(phoneRegex);
        if (match) return match[0];
      }
    }
    return '';
  };

  const extractAddress = (msgs: Message[]) => {
    // Very naive address extraction - just looks for common keywords
    // In a real app, use NLP or specific regex if possible
    const addressKeywords = ['kathmandu', 'lalitpur', 'bhaktapur', 'pokhara', 'street', 'marg', 'tol', 'chowk'];
    for (const m of msgs) {
      if (m.sender === 'customer') {
        if (addressKeywords.some(kw => m.text.toLowerCase().includes(kw))) {
          return m.text;
        }
      }
    }
    return '';
  };

  // Filter messages to only show those for the active conversation AND matching the active tab
  const displayMessages = messages.filter(msg => {
    if (!activeConversation) return false;

    // 1. Must belong to active conversation
    // Prefer strict UUID match for perfect isolation
    if (msg.conversationId && activeConversation.id) {
      if (msg.conversationId !== activeConversation.id) return false;
    } else {
      // Fallback to customerId + pageId matching for legacy/unsaved messages
      const targetCustomerId = activeConversation.customerId;
      const targetPageId = activeConversation.pageId;

      if (msg.sender === 'customer') {
        if (msg.senderId !== targetCustomerId) return false;
        if (msg.pageId && targetPageId && msg.pageId !== targetPageId) return false;
      } else if (msg.sender === 'agent') {
        if (msg.recipientId && msg.recipientId !== targetCustomerId) return false;
      }
    }

    // 2. Must match the active tab type
    if (conversationType === 'comments') {
      return msg.type === 'comment';
    } else {
      return msg.type !== 'comment';
    }
  });

  // activeConversation moved up

  // Debugging state mismatch
  useEffect(() => {
    if (activeConversationId) {
      console.log('🔄 state debug:', {
        activeId: activeConversationId,
        found: !!activeConversation,
        totalConvs: conversations.length,
        convIds: conversations.map(c => c.customerId)
      });
    }
  }, [activeConversationId, conversations, activeConversation]);


  const extractedPhone = extractPhoneNumber(displayMessages);
  const extractedAddress = extractAddress(displayMessages);


  const renderMessagesView = () => (
    <Fragment>
      <div className="flex-1 flex overflow-hidden">
        {/* Conversations List */}
        <div
          style={{ width: `${sidebarWidth}px` }}
          className="bg-white dark:bg-slate-800 border-r border-gray-200 dark:border-slate-700 flex flex-col flex-shrink-0 relative transition-all duration-75"
        >
          {/* Inbox Header */}
          <div className="relative">
            <div className="px-4 py-3 border-b border-gray-200 dark:border-slate-700 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold text-slate-900 dark:text-white">
                  {conversationType === 'messages' ? 'Messages' : conversationType === 'marketplace' ? 'Marketplace' : 'Comments'}
                </h1>
                {conversationType === 'messages' && messagesCount > 0 && (
                  <span className="bg-blue-500 text-white text-[10px] rounded-full min-w-[1.25rem] h-4 flex items-center justify-center px-1">{messagesCount}</span>
                )}
                {conversationType === 'marketplace' && marketplaceCount > 0 && (
                  <span className="bg-blue-500 text-white text-[10px] rounded-full min-w-[1.25rem] h-4 flex items-center justify-center px-1">{marketplaceCount}</span>
                )}
                {conversationType === 'comments' && commentsCount > 0 && (
                  <span className="bg-blue-500 text-white text-[10px] rounded-full min-w-[1.25rem] h-4 flex items-center justify-center px-1">{commentsCount}</span>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setShowFilterDropdown(v => !v)}
                  className={`p-2 rounded-lg transition-colors relative ${showFilterDropdown || isFilterActive ? 'bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400 hover:bg-gray-100 dark:hover:bg-slate-700'}`}
                  title="Filter"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" /></svg>
                  {isFilterActive && <span className="absolute top-1 right-1 w-2 h-2 bg-indigo-500 rounded-full" />}
                </button>
              </div>
            </div>

            {/* Filter Dropdown */}
            {showFilterDropdown && (
              <div ref={filterDropdownRef} className="absolute top-full left-0 right-0 z-30 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 shadow-xl rounded-b-xl p-3 space-y-3">
                {/* Platform / Pages filter */}
                <div>
                  <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">Pages & Accounts</p>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      onClick={() => { setFilterPlatform(''); }}
                      className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${filterPlatform === '' ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-gray-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 border-gray-200 dark:border-slate-600 hover:border-indigo-400'}`}
                    >
                      All
                    </button>
                    {connectedPages.filter(p => p.is_active).map(page => (
                      <button
                        key={page.id}
                        onClick={() => { setFilterPlatform(page.page_id); }}
                        className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors flex items-center gap-1 ${filterPlatform === page.page_id ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-gray-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 border-gray-200 dark:border-slate-600 hover:border-indigo-400'}`}
                      >
                        {page.platform === 'facebook' && <span className="text-[9px] font-bold opacity-70">FB</span>}
                        {page.platform === 'instagram' && <span className="text-[9px] font-bold opacity-70">IG</span>}
                        {page.platform === 'tiktok' && <span className="text-[9px] font-bold opacity-70">TT</span>}
                        {page.page_name || page.page_id}
                      </button>
                    ))}
                  </div>
                </div>
                {/* Order Status filter */}
                <div>
                  <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-2">Order Status</p>
                  <div className="flex flex-wrap gap-1.5">
                    {['', 'New Order', 'Confirmed Order', 'Ready to Ship', 'Shipped', 'Delivery Process', 'Delivered', 'Delivery Failed', 'Hold', 'Return Process', 'Return Delivered', 'Cancelled'].map(s => (
                      <button
                        key={s || 'all'}
                        onClick={() => { setFilterOrderStatus(s); }}
                        className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${filterOrderStatus === s ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-gray-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 border-gray-200 dark:border-slate-600 hover:border-indigo-400'}`}
                      >
                        {s === '' ? 'All' : s}
                      </button>
                    ))}
                  </div>
                </div>
                {/* Clear filters */}
                {isFilterActive && (
                  <button
                    onClick={() => { setFilterPlatform(''); setFilterOrderStatus(''); setShowFilterDropdown(false); }}
                    className="text-xs text-red-500 hover:text-red-600 font-medium"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto overflow-x-hidden custom-scrollbar">
            {(() => {
              const renderConvItem = (conv: Conversation, isUnread: boolean) => {
                const convKey = conv.id || conv.customerId;
                const isSameCustomer = activeConversation && conv.customerId === activeConversation.customerId && conv.id !== activeConversation.id;
                const isActive = activeConversationId === convKey;
                return (
                  <div
                    key={convKey}
                    onClick={() => handleConversationClick(conv)}
                    className={`py-4 px-5 border-b border-gray-100 dark:border-slate-800 cursor-pointer transition-colors ${
                      isActive
                        ? 'bg-blue-50 dark:bg-slate-700/60 border-l-4 border-l-blue-600 pl-[15px]'
                        : isSameCustomer
                          ? 'bg-indigo-50/20 dark:bg-indigo-950/10 border-l-4 border-l-indigo-400 dark:border-l-indigo-500 pl-[15px]'
                          : isUnread
                            ? 'bg-blue-50/35 dark:bg-blue-950/15 hover:bg-blue-50/60 dark:hover:bg-blue-950/25 border-l-4 border-l-blue-500 pl-[15px]'
                            : 'bg-emerald-50/20 dark:bg-emerald-950/10 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20 border-l-4 border-l-emerald-500/70 pl-[15px]'
                    }`}
                  >
                    <div className="flex items-center gap-4">
                      <div className="relative">
                        <div className={`w-14 h-14 rounded-full flex items-center justify-center text-white text-xl font-bold overflow-hidden transition-transform ${isActive ? 'scale-105 shadow-lg' : ''} ${(conv.customerId || '').length % 2 === 0 ? 'bg-gradient-to-br from-blue-500 to-indigo-600' :
                          (conv.customerId || '').length % 3 === 0 ? 'bg-gradient-to-br from-purple-500 to-pink-600' :
                            'bg-gradient-to-br from-teal-400 to-emerald-500'
                          }`}>
                          {conv.customerProfilePic ? (
                            <img src={conv.customerProfilePic} alt={conv.customerName} className="w-full h-full object-cover" />
                          ) : (
                            conv.customerName ? conv.customerName.charAt(0).toUpperCase() : '?'
                          )}
                        </div>
                        <div className="absolute -bottom-1 -right-1 bg-white dark:bg-slate-900 p-1 rounded-full shadow-md">
                          {getPlatformIcon(conv.platform || 'facebook')}
                        </div>
                      </div>
                      <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                        {/* Line 1: Name and Time */}
                        <div className="flex justify-between items-center">
                          <h3 className={`text-[16px] truncate flex items-center gap-1.5 ${isUnread
                            ? 'font-[850] text-black dark:text-white'
                            : 'font-semibold text-slate-700 dark:text-slate-300'}`}>
                            <span className="truncate">{conv.customerName}</span>
                            {(conv.hasPhoneNumber || hasPhoneNumber(conv.customerName)) && (
                              <span className="inline-flex items-center justify-center w-4.5 h-4.5 text-[10px] font-black bg-emerald-500 text-white rounded-full shadow-sm flex-shrink-0 animate-pulse" title="Phone number available">
                                N
                              </span>
                            )}
                            {/* AI Triage Status Badges */}
                            {conv.aiTriageStatus === 'order_confirmed' && (
                              <span
                                className="inline-flex items-center justify-center w-4.5 h-4.5 text-white bg-emerald-600 rounded-full shadow-sm flex-shrink-0"
                                title="Order Confirmed (Phone / Address given)"
                              >
                                <ShoppingBag size={11} className="stroke-[2.5]" />
                              </span>
                            )}
                            {conv.aiTriageStatus === 'urgent_issue' && (
                              <span
                                className="inline-flex items-center justify-center w-4.5 h-4.5 text-white bg-rose-600 rounded-full shadow-sm flex-shrink-0 animate-bounce"
                                title="Urgent Issue: Defect / damage / complaint reported"
                              >
                                <AlertTriangle size={11} className="stroke-[2.5]" />
                              </span>
                            )}
                            {conv.aiTriageStatus === 'item_inquiry' && (
                              <span
                                className="inline-flex items-center justify-center w-4.5 h-4.5 text-white bg-amber-500 rounded-full shadow-sm flex-shrink-0"
                                title="Product Inquiry / Price inquiry"
                              >
                                <HelpCircle size={11} className="stroke-[2.5]" />
                              </span>
                            )}
                          </h3>
                          <span className={`text-[11px] tabular-nums whitespace-nowrap ml-2 ${isUnread
                            ? 'text-blue-600 dark:text-blue-400 font-bold'
                            : 'text-slate-400 dark:text-slate-500 font-medium'}`}>
                            {new Date(conv.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>

                        {/* Line 2: Badges and Status */}
                        {(() => {
                          const isAiCutoff = conv.aiCutoffUntil ? new Date(conv.aiCutoffUntil).getTime() > Date.now() : false;
                          return (
                            <div className="flex items-center gap-2 flex-nowrap overflow-hidden">
                              {(conv.pageName || connectedPages.find(p => p.page_id === conv.pageId)?.page_name) && (
                                <span className={`text-[10px] px-2 py-0.5 font-bold rounded-md uppercase tracking-tighter border truncate max-w-[65%] flex-shrink-0 ${
                                  isSameCustomer 
                                    ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-700/50' 
                                    : 'bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 border border-blue-100 dark:border-blue-800/30'
                                }`}>
                                  {cleanPageName(conv.pageName || connectedPages.find(p => p.page_id === conv.pageId)?.page_name || '')}
                                </span>
                              )}
                              {conv.hasOrders && conv.orderStatus && (
                                <span className={`text-[11px] px-2 py-0.5 rounded-md font-extrabold shadow-sm flex items-center gap-1 flex-shrink-0 ${getStatusColor(conv.orderStatus)}`}>
                                  {conv.orderNumber ? `#${conv.orderNumber}` : getStatusShortcode(conv.orderStatus)}
                                </span>
                              )}
                              {isSameCustomer && (
                                <span className="text-[10px] px-2 py-0.5 bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-400 font-extrabold rounded-md uppercase tracking-tighter border border-indigo-200 dark:border-indigo-800/50 flex-shrink-0 animate-pulse">
                                  Same Buyer
                                </span>
                              )}
                              {isAiCutoff && (
                                <span 
                                  className="text-[10px] px-2 py-0.5 bg-red-600 text-white font-black rounded-md uppercase tracking-tighter shadow-sm flex items-center gap-1 flex-shrink-0 animate-pulse"
                                  title="AI is currently cut off for this customer."
                                >
                                  <span className="w-1.5 h-1.5 bg-white rounded-full" />
                                  AI CUT OFF
                                </span>
                              )}
                            </div>
                          );
                        })()}

                        {/* Line 3: Message Preview and Phone / Cut-Off Red Dot */}
                        {(() => {
                          const isAiCutoff = conv.aiCutoffUntil ? new Date(conv.aiCutoffUntil).getTime() > Date.now() : false;
                          return (
                            <div className="flex justify-between items-center gap-2">
                              <p className={`text-[13px] truncate flex-1 ${isUnread
                                ? 'text-slate-900 dark:text-slate-100 font-bold'
                                : 'text-slate-500 dark:text-slate-400 font-medium'}`}>
                                {conv.lastMessage}
                              </p>
                              <div className="flex items-center gap-1.5 flex-shrink-0">
                                {isAiCutoff && (
                                  <span 
                                    className="w-3 h-3 bg-red-600 rounded-full shadow-sm shadow-red-500/80 animate-pulse border-2 border-white dark:border-slate-800" 
                                    title="AI is currently cut off for this customer."
                                  />
                                )}
                                {isUnread ? (
                                  <span className="w-2.5 h-2.5 bg-blue-600 dark:bg-blue-500 rounded-full shadow-sm shadow-blue-500/50" />
                                ) : (
                                  <span className="w-2 h-2 bg-emerald-500/70 rounded-full" title="Done" />
                                )}
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                );
              };

              return (
                <>
                  {/* UNREAD GROUP (Always at top) */}
                  <div className="sticky top-0 z-10 px-4 py-2 bg-blue-50/90 dark:bg-slate-800/95 backdrop-blur border-y border-blue-200/70 dark:border-blue-900/50 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse" />
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                        Unread
                      </span>
                    </div>
                    <span className="bg-blue-600 text-white text-[11px] font-bold rounded-full min-w-[1.35rem] h-5 flex items-center justify-center px-1.5 shadow-sm">
                      {unreadFilteredConversations.length}
                    </span>
                  </div>
                  {unreadFilteredConversations.length > 0 ? (
                    unreadFilteredConversations.map(c => renderConvItem(c, true))
                  ) : (
                    <div className="px-5 py-3 text-xs text-slate-400 dark:text-slate-500 italic border-b border-gray-100 dark:border-slate-800">
                      All caught up — no unread messages
                    </div>
                  )}

                  {/* DONE GROUP (No count badge in header) */}
                  <div className="sticky top-0 z-10 px-4 py-2 bg-emerald-50/90 dark:bg-slate-800/95 backdrop-blur border-y border-emerald-200/70 dark:border-emerald-900/50 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                        Done
                      </span>
                    </div>
                  </div>
                  {doneFilteredConversations.map(c => renderConvItem(c, false))}
                </>
              );
            })()}

            {filteredConversations.length === 0 && (
              <div className="p-8 text-center text-slate-500 dark:text-slate-400">
                <p className="text-sm">No {conversationType === 'messages' ? 'messages' : conversationType === 'marketplace' ? 'marketplace chats' : 'comments'} yet</p>
              </div>
            )}
          </div>

          {/* Resize Handle */}
          <div className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-blue-500 transition-colors z-10" onMouseDown={handleMouseDown} />
        </div>

        {/* Chat Area */}
        <div className="flex-1 flex flex-col min-w-0 bg-gray-50 dark:bg-slate-900 relative">
          <div className="h-16 bg-white dark:bg-slate-800 border-b border-gray-200 dark:border-slate-700 flex items-center justify-between px-6 flex-shrink-0 z-10 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-blue-600 text-white rounded-full flex items-center justify-center text-lg font-bold shadow-md shadow-blue-500/20 overflow-hidden">
                {activeConversation?.customerProfilePic ? (
                  <img src={activeConversation.customerProfilePic} alt={activeConversation.customerName} className="w-full h-full object-cover" />
                ) : (
                  activeConversation?.customerName?.charAt(0).toUpperCase() || '?'
                )}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                    {activeConversation?.customerName || 'Select a conversation'}
                  </h2>
                  <div className="flex items-center gap-2">
                    {activeConversation?.orderNumber && (
                      <span className="text-xs font-black text-indigo-700 dark:text-indigo-300 px-2 py-0.5 bg-indigo-50 dark:bg-indigo-900/30 rounded-md border border-indigo-100 dark:border-indigo-800/50 shadow-sm">
                        #{activeConversation.orderNumber}
                      </span>
                    )}
                    {activeConversation?.orderStatus && (
                      <span className={`text-xs px-2.5 py-0.5 rounded-full border shadow-sm ${getStatusColor(activeConversation.orderStatus)}`}>
                        {activeConversation.orderStatus}
                      </span>
                    )}
                  </div>
                </div>
                {activeConversation && (activeConversation.pageName || connectedPages.find(p => p.page_id === activeConversation.pageId)?.page_name) && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold mt-0.5">
                    {cleanPageName(activeConversation.pageName || connectedPages.find(p => p.page_id === activeConversation.pageId)?.page_name || '')}
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {activeConversation && (
                <button
                  onClick={() => handleMarkAsDone()}
                  disabled={(activeConversation.unreadCount || 0) === 0}
                  className={`px-3.5 py-2 rounded-lg text-sm font-semibold transition-all flex items-center gap-1.5 border ${
                    (activeConversation.unreadCount || 0) > 0
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 shadow-sm cursor-pointer'
                      : 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/50 cursor-default'
                  }`}
                  title={(activeConversation.unreadCount || 0) > 0 ? 'Mark conversation as Done' : 'Already in Done group'}
                >
                  <CheckCircle2 size={16} />
                  Done
                </button>
              )}
              <button onClick={() => { setOrderModalMode('create'); setIsOrderModalOpen(true); }} className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg text-sm font-semibold transition-all">
                Create Order
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto overflow-x-hidden p-6 space-y-4">
            {displayMessages.map((msg, index) => {
              const hasPhone = msg.sender === 'customer' && hasPhoneNumber(msg.text);
              // Show the referral banner ONCE above the very first customer message,
              // but only if the conversation was started via a post or ad click.
              const isFirstCustomerMessage = msg.sender === 'customer' &&
                index === displayMessages.findIndex(m => m.sender === 'customer');
              const showReferralBanner = isFirstCustomerMessage &&
                (activeConversation?.referralSource === 'POST' || activeConversation?.referralSource === 'ADS');
              return (
                <>
                  {showReferralBanner && (
                    <div key={`ref-banner-${msg.id}`} className="flex items-center gap-3 py-1">
                      <div className="flex-1 h-px bg-gradient-to-r from-transparent via-blue-300 dark:via-blue-700 to-transparent" />
                      <span className={`flex items-center gap-1.5 text-[11px] font-bold px-3 py-1 rounded-full border shadow-sm whitespace-nowrap ${
                        activeConversation?.referralSource === 'ADS'
                          ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800/50'
                          : 'bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400 border-blue-200 dark:border-blue-800/50'
                      }`}>
                        {activeConversation?.referralSource === 'ADS' ? (
                          <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>
                        ) : (
                          <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                        )}
                        {activeConversation?.referralSource === 'ADS' ? 'First message via Facebook Ad' : 'First message via Facebook Post'}
                      </span>
                      <div className="flex-1 h-px bg-gradient-to-r from-transparent via-blue-300 dark:via-blue-700 to-transparent" />
                    </div>
                  )}
                  <div key={msg.id || index} className={`flex group ${msg.sender === 'agent' ? 'justify-end' : 'justify-start'} gap-2`}>
                {msg.sender !== 'agent' && (
                  <div className="w-8 h-8 rounded-full overflow-hidden flex-shrink-0 self-start mt-1 shadow-sm">
                    {activeConversation?.customerProfilePic ? (
                      <img src={activeConversation.customerProfilePic} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-[10px] font-bold text-slate-500">
                        {activeConversation?.customerName?.charAt(0).toUpperCase() || '?'}
                      </div>
                    )}
                  </div>
                )}
                {msg.sender === 'agent' && (
                  <button
                    onClick={() => setReplyingTo(msg)}
                    className="self-center mr-2 p-1.5 text-slate-400 opacity-0 group-hover:opacity-100 transition-all hover:bg-gray-100 dark:hover:bg-slate-700 rounded-full hover:text-indigo-600"
                    title="Reply"
                  >
                    <Reply size={16} />
                  </button>
                )}
                <div className={`max-w-[80%] rounded-2xl shadow-sm border ${msg.sender === 'agent'
                  ? 'bg-gradient-to-br from-blue-600 to-indigo-600 text-white rounded-br-none border-blue-500 shadow-blue-500/10'
                  : hasPhone
                    ? 'bg-emerald-50/80 dark:bg-emerald-950/20 text-emerald-950 dark:text-emerald-50 rounded-bl-none border-emerald-300 dark:border-emerald-800 shadow-sm shadow-emerald-500/5 ring-2 ring-emerald-500/10'
                    : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-none border-gray-100 dark:border-slate-700'
                  }`}>

                  {/* Replied Message Context */}
                  {(msg.replyToMid || msg.replyToText) && (
                    <div className={`m-1 p-2 rounded-xl text-xs border-l-4 ${msg.sender === 'agent'
                      ? 'bg-blue-700/50 border-blue-400 text-blue-100'
                      : 'bg-gray-200 dark:bg-slate-800 border-indigo-500 text-slate-600 dark:text-slate-400'
                      }`}>
                      <p className="font-bold mb-0.5">{msg.replyToSender === 'agent' ? 'You' : (activeConversation?.customerName || 'Customer')}</p>
                      <p className="truncate line-clamp-1">{msg.replyToText || 'Original message'}</p>
                    </div>
                  )}

                  <div className="p-3">
                    {msg.imageUrl && (
                      <div className="mb-2 -mx-3 -mt-3 overflow-hidden bg-gray-200 dark:bg-slate-800">
                        <img
                          src={msg.imageUrl}
                          alt="Attachment"
                          className="max-w-full max-h-[300px] object-contain cursor-pointer transition-transform hover:scale-[1.02]"
                          onClick={() => window.open(msg.imageUrl, '_blank')}
                        />
                      </div>
                    )}
                    {msg.text && (
                      <p className="text-[15px] whitespace-pre-wrap break-words leading-relaxed">
                        {msg.text}
                        {hasPhone && (
                          <span className="inline-flex items-center justify-center w-5 h-5 ml-2 text-[11px] font-extrabold bg-emerald-600 dark:bg-emerald-500 text-white rounded-full shadow-sm align-middle select-none animate-pulse" title="Nepali Phone Number Detected">
                            N
                          </span>
                        )}
                      </p>
                    )}
                    <div className="flex items-center gap-2 mt-1.5 opacity-80">
                      <p className={`text-[11px] font-medium ${msg.sender === 'agent' ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'}`}>
                        {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </p>
                      {msg.metadata?.source === 'webapp' && (
                        <span className={`text-[9px] px-1.5 py-0.5 rounded-full uppercase font-black tracking-wider ${msg.sender === 'agent' ? 'bg-white/20 text-white' : 'bg-gray-100 dark:bg-slate-700 text-slate-500'}`}>
                          Web
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                {msg.sender !== 'agent' && (
                  <button
                    onClick={() => setReplyingTo(msg)}
                    className="self-center ml-2 p-1.5 text-slate-400 opacity-0 group-hover:opacity-100 transition-all hover:bg-gray-100 dark:hover:bg-slate-700 rounded-full hover:text-indigo-600"
                    title="Reply"
                  >
                    <Reply size={16} />
                  </button>
                )}
              </div>
              </>
            );
          })}


            <div ref={messagesEndRef} />
            {displayMessages.length === 0 && (
              <div className="flex flex-col items-center justify-center h-full text-slate-400 dark:text-slate-500 opacity-60">
                <MessageCircle className="w-12 h-12 mb-3" />
                <p className="text-sm font-medium">No messages to display</p>
              </div>
            )}
          </div>

          {conversationType !== 'marketplace' ? (
            <MessageInput
              onSend={handleSend}
              isUploading={isUploading}
              onFileClick={() => fileInputRef.current?.click()}
              selectedFiles={selectedFiles}
              onFileRemove={(i) => setSelectedFiles(prev => prev.filter((_, idx) => idx !== i))}
              chatInputRef={chatInputRef}
            />
          ) : (
            (() => {
              const marketplacePages = connectedPages.filter(p => p.platform === 'facebook_marketplace');
              const onlineMktPages = marketplacePages.filter(p => p.isOnline);
              const activePage = activeConversation?.pageId
                ? connectedPages.find(p => p.page_id === activeConversation.pageId)
                : null;
              const isOnline = activeConversation ? Boolean(activePage?.isOnline) : onlineMktPages.length > 0;

              if (isOnline && activeConversation) {
                return (
                  <MessageInput
                    onSend={handleSend}
                    isUploading={isUploading}
                    onFileClick={() => fileInputRef.current?.click()}
                    selectedFiles={selectedFiles}
                    onFileRemove={(i) => setSelectedFiles(prev => prev.filter((_, idx) => idx !== i))}
                    chatInputRef={chatInputRef}
                  />
                );
              } else if (isOnline && !activeConversation) {
                return (
                  <div className="bg-emerald-50 dark:bg-emerald-950/20 border-t border-emerald-200 dark:border-emerald-800/40 p-3.5 text-center">
                    <p className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                      ● Marketplace Extension Online ({onlineMktPages.map(p => p.page_name).join(', ')})
                    </p>
                    <p className="text-xs text-emerald-600 dark:text-emerald-400/80 mt-0.5">
                      Select a conversation on the left to reply directly from here.
                    </p>
                  </div>
                );
              } else {
                return (
                  <div className="bg-rose-50 dark:bg-rose-950/20 border-t border-rose-200 dark:border-rose-800/40 p-4 text-center">
                    <p className="text-sm font-bold text-rose-700 dark:text-rose-400">
                      Marketplace Profile is Offline
                    </p>
                    <p className="text-xs text-rose-500 dark:text-rose-400 mt-1">
                      Please open Facebook Marketplace in Chrome and sign into the Chrome Extension using your same account ({user?.email || 'your account'}) so it shows Online.
                    </p>
                  </div>
                );
              }
            })()
          )}
        </div>

        {/* Right Panel */}
        <div className="w-[28rem] bg-white dark:bg-slate-800 border-l border-gray-200 dark:border-slate-700 p-4 flex flex-col gap-2 overflow-y-auto custom-scrollbar">
          {sidebarView === 'details' ? (
            <Fragment>
              <div className="flex items-center gap-3 pb-2.5 border-b border-gray-100 dark:border-slate-700">
                <div className="w-10 h-10 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-full flex items-center justify-center text-base font-bold shadow-inner overflow-hidden flex-shrink-0">
                  {activeConversation?.customerProfilePic ? (
                    <img src={activeConversation.customerProfilePic} alt={customerName} className="w-full h-full object-cover" />
                  ) : (
                    customerName.charAt(0).toUpperCase()
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-[15px] font-bold text-slate-900 dark:text-white truncate">{customerName}</h2>
                  {(activeConversation?.pageName || connectedPages.find(p => p.page_id === activeConversation?.pageId)?.page_name) && (
                    <span className="text-[12px] font-semibold text-indigo-600 dark:text-indigo-400 block truncate">
                      {cleanPageName(activeConversation?.pageName || connectedPages.find(p => p.page_id === activeConversation?.pageId)?.page_name || '')}
                    </span>
                  )}
                  <span className="text-[11px] text-slate-400 dark:text-slate-500 block">Customer Details</span>
                </div>
              </div>

              {/* Referral Source Card — only shown when customer messaged via a Post or Ad click */}
              {activeConversation && (activeConversation.referralSource === 'POST' || activeConversation.referralSource === 'ADS') && (
                <div className="rounded-2xl overflow-hidden border border-blue-200 dark:border-blue-800/50">
                  {/* Coloured header stripe */}
                  <div className={`px-4 py-2.5 flex items-center gap-2 ${
                    activeConversation.referralSource === 'ADS'
                      ? 'bg-gradient-to-r from-amber-500 to-orange-500'
                      : 'bg-gradient-to-r from-blue-600 to-indigo-600'
                  }`}>
                    <span className="text-white text-[11px] font-black uppercase tracking-widest flex items-center gap-1.5">
                      {activeConversation.referralSource === 'ADS' ? (
                        <>
                          <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>
                          Via Facebook Ad
                        </>
                      ) : (
                        <>
                          <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                          Via Facebook Post
                        </>
                      )}
                    </span>
                  </div>
                  {/* Body */}
                  <div className="bg-blue-50 dark:bg-blue-950/20 px-4 py-3">
                    <p className="text-[11px] text-blue-700 dark:text-blue-300 font-medium leading-relaxed">
                      {activeConversation.referralSource === 'ADS'
                        ? 'Customer clicked \u201cSend Message\u201d on one of your boosted ads.'
                        : 'Customer clicked \u201cSend Message\u201d on one of your Facebook posts.'}
                    </p>
                    {activeConversation.referralPostId && (
                      <div className="mt-2 flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-bold text-blue-500 dark:text-blue-400 uppercase tracking-wider flex-shrink-0">
                          {activeConversation.referralSource === 'ADS' ? 'Ad ID' : 'Post ID'}
                        </span>
                        <code className="text-[10px] font-mono bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 px-2 py-0.5 rounded-md border border-blue-200 dark:border-blue-800/50 truncate max-w-[160px]">
                          {activeConversation.referralPostId}
                        </code>
                        <a
                          href={`https://www.facebook.com/${activeConversation.referralPostId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[10px] text-blue-500 hover:text-blue-700 dark:hover:text-blue-300 underline underline-offset-2 transition-colors font-semibold flex-shrink-0"
                          title="Open post in Facebook"
                        >
                          View Post ↗
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {conversationType === 'marketplace' && activeConversation && (activeConversation.productName || activeConversation.productPrice) && (
                <div className="bg-indigo-50/50 dark:bg-slate-800/40 border border-indigo-100/50 dark:border-slate-700/50 rounded-2xl p-4 mb-4">
                  <div className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <Tag size={13} /> Listing Details
                  </div>
                  {activeConversation.productName && (
                    <div className="text-[14px] font-black text-slate-800 dark:text-slate-100 leading-snug break-words">
                      {activeConversation.productName}
                    </div>
                  )}
                  {activeConversation.productPrice && (
                    <div className="text-[14px] font-black text-emerald-600 dark:text-emerald-400 mt-1.5">
                      {activeConversation.productPrice}
                    </div>
                  )}
                </div>
              )}

              {/* 1. AI Chat Intelligence & Dynamic Summary Card (Directly Below Profile) */}
              {activeConversation && (activeConversation.id || activeConversation.customerId) && (
                <AiChatIntelligence
                  conversationId={activeConversation.id || activeConversation.customerId}
                  initialTriage={activeConversation.aiTriage}
                  customerOrders={customerOrders}
                  onTriageChange={(newTriage) => {
                    setConversations(prev => prev.map(c =>
                      (c.id === activeConversation.id || c.customerId === activeConversation.customerId)
                        ? { ...c, aiTriage: newTriage, aiTriageStatus: newTriage.status }
                        : c
                    ));
                  }}
                  onCreateOrderPrefill={({ phone, address }) => {
                    setSelectedOrder(null);
                    setOrderModalMode('create');
                    setIsOrderModalOpen(true);
                  }}
                />
              )}

              {/* 2. Compact Recent Orders Section */}
              <div className="flex flex-col mt-1">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-[13px] font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <ShoppingBag size={14} className="text-indigo-500" /> Recent Orders
                    {customerOrders.length > 0 && (
                      <span className="text-[11px] font-semibold text-slate-400">({customerOrders.length})</span>
                    )}
                  </h3>
                </div>
                <div className="max-h-[140px] overflow-y-auto space-y-2 custom-scrollbar pr-1">
                  {customerOrders.length > 0 ? (
                    customerOrders.map(order => (
                      <div key={order.id} className="bg-white dark:bg-slate-900 border border-gray-200/80 dark:border-slate-700/80 rounded-xl p-2.5 shadow-xs hover:shadow-sm transition-shadow">
                        <div className="flex justify-between items-center mb-1.5">
                          <span className="text-[12px] text-indigo-600 dark:text-indigo-400 font-extrabold">{order.order_number}</span>
                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold shadow-xs ${getStatusColor(order.order_status)}`}>{order.order_status}</span>
                        </div>
                        <div className="flex justify-between items-center text-xs text-slate-900 dark:text-white">
                          <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium">{order.items?.length || 0} Items • <span className="font-bold text-slate-800 dark:text-slate-200">Rs. {order.total_amount?.toLocaleString()}</span></span>
                          <button
                            onClick={() => {
                              setSelectedSidebarOrder(order);
                              setSidebarView('order');
                            }}
                            className="px-2 py-1 bg-gray-50 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400 text-[11px] font-bold rounded-lg border border-gray-100 dark:border-slate-700 transition-all flex items-center gap-1"
                          >
                            <Eye size={12} /> Details
                          </button>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-center py-3 bg-gray-50/70 dark:bg-slate-800/30 rounded-xl border border-dashed border-gray-200 dark:border-slate-700/70 flex items-center justify-center gap-2">
                      <ShoppingBag size={14} className="text-slate-400 opacity-60" />
                      <p className="text-slate-400 text-xs font-medium">No recent orders</p>
                    </div>
                  )}
                </div>
              </div>

              {/* 3. Action Buttons: First Quick Reply, then Create Order (Smaller Sleeker Size) */}
              <div className="flex gap-2 mt-3 pt-3 border-t border-gray-100 dark:border-slate-800">
                <button
                  onClick={() => setIsQuickReplyModalOpen(true)}
                  className="flex-1 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl py-2 px-3 border border-gray-200/80 dark:border-slate-700 flex items-center justify-center gap-1.5 text-xs font-bold transition-all shadow-xs"
                >
                  <MessageCircle size={14} /> Quick Reply
                </button>
                <button
                  onClick={() => { setOrderModalMode('create'); setIsOrderModalOpen(true); }}
                  className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl py-2 px-3 flex items-center justify-center gap-1.5 text-xs font-bold transition-all shadow-sm shadow-indigo-500/20"
                >
                  <ShoppingBag size={14} /> Create Order
                </button>
              </div>
            </Fragment>
          ) : (
            <Fragment>
              {/* Sidebar Header */}
              <div className="flex items-center gap-3 mb-4 pb-4 border-b border-gray-100 dark:border-slate-700">
                <button
                  onClick={() => setSidebarView('details')}
                  className="p-2 hover:bg-gray-100 dark:hover:bg-slate-700 rounded-xl transition-all text-slate-400 hover:text-indigo-600"
                >
                  <X size={20} />
                </button>
                <div className="flex-1 min-w-0">
                  <h2 className="text-[20px] font-semibold text-slate-900 dark:text-white leading-tight tracking-tight truncate">
                    Order <span className="text-indigo-600 dark:text-indigo-400">#{selectedSidebarOrder?.order_number}</span>
                  </h2>
                  <div className="flex items-center gap-1.5 text-[12px] text-slate-400 font-medium uppercase tracking-widest">
                    <Calendar size={13} />
                    <span>Placed {new Date(selectedSidebarOrder?.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
                <span className={`px-4 py-1.5 rounded-full text-[11px] font-semibold uppercase tracking-tighter shadow-sm border ${getStatusColor(selectedSidebarOrder?.order_status)}`}>
                  {selectedSidebarOrder?.order_status}
                </span>
              </div>

              <div className="flex-1 space-y-6 custom-scrollbar pb-6 pr-1">
                {/* Customer Info Card */}
                <div className="bg-white dark:bg-slate-900 border border-gray-100 dark:border-slate-700 rounded-3xl p-5 shadow-sm space-y-4">
                  <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 mb-1">
                    <User size={18} />
                    <h4 className="text-[11px] font-semibold uppercase tracking-[0.2em]">Customer Info</h4>
                  </div>
                  <div className="grid grid-cols-1 gap-4">
                    <div className="flex items-start gap-4">
                      <div className="mt-0.5 p-2 bg-indigo-50 dark:bg-indigo-900/20 rounded-xl text-indigo-500">
                        <User size={16} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest mb-0.5">Recipient Name</p>
                        <p className="text-[16px] font-medium text-slate-900 dark:text-white leading-none">{selectedSidebarOrder?.customer_name}</p>
                      </div>
                    </div>
                    <div className="flex items-start gap-4">
                      <div className="mt-0.5 p-2 bg-emerald-50 dark:bg-emerald-900/20 rounded-xl text-emerald-500">
                        <Phone size={16} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest mb-0.5">Contact Number</p>
                        <p className="text-[16px] font-medium text-slate-900 dark:text-white leading-none tracking-tight">{selectedSidebarOrder?.phone_number}</p>
                        {selectedSidebarOrder?.alternative_phone && (
                          <p className="text-xs text-slate-500 font-medium mt-1 bg-gray-100 dark:bg-slate-800 px-2 py-0.5 rounded-md inline-block">{selectedSidebarOrder.alternative_phone}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-start gap-4">
                      <div className="mt-0.5 p-2 bg-amber-50 dark:bg-amber-900/20 rounded-xl text-amber-500">
                        <MapPin size={16} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-widest mb-0.5">Shipping Address</p>
                        <p className="text-[15px] font-medium text-slate-800 dark:text-slate-200 leading-relaxed">{selectedSidebarOrder?.address}</p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Logistics Info Card */}
                {(selectedSidebarOrder?.logistic_name || selectedSidebarOrder?.courier_provider) && (
                  <div className="bg-gradient-to-br from-indigo-50/50 to-blue-50/50 dark:from-indigo-900/10 dark:to-blue-900/10 border border-indigo-100/50 dark:border-indigo-800/30 rounded-3xl p-5 shadow-sm">
                    <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 mb-4">
                      <Truck size={18} />
                      <h4 className="text-[11px] font-semibold uppercase tracking-[0.2em]">Delivery Details</h4>
                    </div>
                    <div className="grid grid-cols-2 gap-y-5 gap-x-4">
                      <div className="col-span-1">
                        <p className="text-[10px] text-slate-400 font-semibold uppercase tracking-widest mb-1">Provider</p>
                        <p className="text-[14px] font-semibold text-slate-900 dark:text-white truncate">
                          {selectedSidebarOrder?.logistic_name || (selectedSidebarOrder?.courier_provider === 'self' ? 'Self Delivery' : selectedSidebarOrder?.courier_provider?.toUpperCase())}
                        </p>
                      </div>
                      {selectedSidebarOrder?.courier_consignment_id && (
                        <div className="col-span-1">
                          <p className="text-[10px] text-slate-400 font-semibold uppercase tracking-widest mb-1">Consignment</p>
                          <p className="text-[13px] font-mono font-semibold text-indigo-600 dark:text-indigo-400 bg-indigo-100/50 dark:bg-indigo-900/30 px-2 py-0.5 rounded-lg border border-indigo-200/50 inline-block">#{selectedSidebarOrder.courier_consignment_id}</p>
                        </div>
                      )}
                      <div className="col-span-1">
                        <p className="text-[10px] text-slate-400 font-semibold uppercase tracking-widest mb-1">Destination</p>
                        <p className="text-[14px] font-medium text-slate-900 dark:text-white truncate leading-tight">
                          {selectedSidebarOrder?.city_name || selectedSidebarOrder?.delivery_branch || 'N/A'}
                        </p>
                      </div>
                      <div className="col-span-1">
                        <p className="text-[10px] text-slate-400 font-semibold uppercase tracking-widest mb-1">Est. Shipping</p>
                        <p className="text-[16px] font-semibold text-emerald-600 dark:text-emerald-400 tracking-tighter">Rs. {selectedSidebarOrder?.courier_delivery_fee || 0}</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Package Description Card */}
                {selectedSidebarOrder?.package_description && (
                  <div className="bg-slate-50 dark:bg-slate-900/40 border border-slate-100 dark:border-slate-800/30 rounded-2xl p-4 shadow-sm">
                    <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400 mb-2">
                      <Package size={16} />
                      <h4 className="text-[10px] font-semibold uppercase tracking-widest">Package Description</h4>
                    </div>
                    <p className="text-[14px] font-medium text-slate-900 dark:text-white leading-relaxed">
                      {selectedSidebarOrder.package_description}
                    </p>
                  </div>
                )}

                {/* Remarks Card */}
                {selectedSidebarOrder?.remarks && (
                  <div className="bg-amber-50/50 dark:bg-amber-900/10 border border-amber-100 dark:border-amber-800/30 rounded-2xl p-4 shadow-sm">
                    <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 mb-2">
                      <ClipboardList size={16} />
                      <h4 className="text-xs font-semibold uppercase tracking-widest">Order Remarks</h4>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-300 italic leading-relaxed">"{selectedSidebarOrder.remarks}"</p>
                  </div>
                )}

                {/* Items List */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between px-1">
                    <div className="flex items-center gap-2 text-slate-500">
                      <Package size={16} />
                      <h4 className="text-[11px] font-semibold uppercase tracking-widest">Order Items ({selectedSidebarOrder?.items?.length || 0})</h4>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {selectedSidebarOrder?.items?.map((item: any, idx: number) => (
                      <div key={idx} className="bg-white dark:bg-slate-900 border border-gray-100 dark:border-slate-700 p-3.5 rounded-2xl shadow-sm flex items-center justify-between gap-4 group hover:border-indigo-200 transition-colors">
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-medium text-slate-900 dark:text-white truncate">{item.product_name}</p>
                          <p className="text-[11px] text-slate-500 font-medium">{item.qty} UNIT{item.qty > 1 ? 'S' : ''} <span className="mx-1 opacity-30">|</span> Rs. {item.amount?.toLocaleString()}</p>
                        </div>
                        <p className="text-[14px] font-semibold text-slate-900 dark:text-white whitespace-nowrap">Rs. {item.total_amount?.toLocaleString()}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Financial Summary */}
                <div className="bg-slate-800 dark:bg-slate-900 text-white p-6 rounded-3xl shadow-xl shadow-slate-800/20 relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-500/10 rounded-full blur-3xl -mr-16 -mt-16" />
                  <div className="relative z-10 space-y-3">
                    <div className="flex justify-between items-center opacity-60 text-[10px] font-semibold uppercase tracking-widest">
                      <span>Subtotal</span>
                      <span className="font-mono">Rs. {(selectedSidebarOrder?.total_amount - (selectedSidebarOrder?.delivery_charge || 0)).toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between items-center opacity-60 text-[10px] font-semibold uppercase tracking-widest">
                      <span>Delivery Charge</span>
                      <span className="font-mono">Rs. {(selectedSidebarOrder?.delivery_charge || 0).toLocaleString()}</span>
                    </div>
                    <div className="h-px bg-white/10 my-2" />
                    <div className="flex justify-between items-end">
                      <span className="text-[11px] font-semibold uppercase tracking-widest opacity-80 mb-1">Total Payable</span>
                      <span className="text-2xl font-semibold text-indigo-400 font-mono tracking-tighter">Rs. {selectedSidebarOrder?.total_amount?.toLocaleString()}</span>
                    </div>
                  </div>
                </div>

                {/* Bottom Actions */}
                <div className="flex gap-3 pt-2">
                  <button
                    onClick={() => {
                      setSelectedOrder(selectedSidebarOrder);
                      setOrderModalMode('edit');
                      setIsOrderModalOpen(true);
                    }}
                    className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white py-3.5 rounded-2xl font-semibold text-sm shadow-lg shadow-indigo-500/20 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                  >
                    <Edit2 size={16} /> Edit Order
                  </button>
                  <button
                    onClick={() => setSidebarView('details')}
                    className="px-6 bg-gray-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 py-3.5 rounded-2xl font-medium text-sm hover:bg-gray-200 dark:hover:bg-slate-700 transition-all"
                  >
                    Back
                  </button>
                </div>
              </div>
            </Fragment>
          )}
        </div>
      </div>
    </Fragment>
  );

  const renderMainContent = () => {
    if (activeView === 'messages' && conversationType === 'comments') {
      return <CommentsView />;
    }

    switch (activeView) {
      case 'home': return (
        <HomeView
          orders={allOrders}
          conversations={conversations}
          connectedPages={connectedPages}
          user={user}
          setActiveView={setActiveView as any}
        />
      );
      case 'daily-report': return <DailyReportView orders={allOrders} />;
      case 'inventory-report': return <InventoryReportView orders={allOrders} />;
      case 'report': return (
        <ReportView
          orders={allOrders}
          userRole={user?.role || 'user'}
          userName={(user as any)?.name || user?.full_name || ''}
          userEmail={user?.email || ''}
        />
      );
      case 'profile': return <ProfileView />;
      case 'finance': return <FinanceView orders={allOrders} />;
      case 'orders': return <OrdersView />;
      case 'settings': return <SettingsView />;
      case 'delivery': return <DeliveryView />;
      case 'inventory': return <InventoryView />;
      case 'sales': return <SalesView />;
      case 'manage-post': return <ManagePostView />;
      case 'marketplace-listing': return <MarketplaceListingView />;
      case 'shop-inventory': return <ShopInventoryView />;
      case 'shop-pos': return <ShopFullPosPage />;
      default: return renderMessagesView();
    }
  };

  const isAnyModalOpen = isOrderModalOpen || isViewOrderModalOpen || isQuickReplyModalOpen || isCommentReplyModalOpen;

  return (
    <div className="flex h-screen bg-gray-50 dark:bg-slate-900 text-slate-900 dark:text-white font-sans transition-colors duration-200">
      <div className="relative flex-shrink-0">
        <Sidebar activeView={activeView as any} />
        {isAnyModalOpen && <div className="absolute inset-0 z-40 cursor-not-allowed" aria-hidden="true" />}
      </div>
      <div className="flex-1 flex flex-col overflow-hidden">
        {renderMainContent()}
      </div>

      {isOrderModalOpen && (() => {
        const isPlaceholderPhone = (p?: string | null) => {
          if (!p) return true;
          const lower = String(p).toLowerCase();
          return (lower.includes('already') || lower.includes('previous') || lower.includes('record') || lower.includes('available') || lower.includes('on file')) && !/(?:98\d{8}|97\d{8}|01\d{7})/.test(p);
        };
        const pastOrderPhone = customerOrders?.find(o => o.phone_number || o.customer_phone)?.phone_number || customerOrders?.find(o => o.phone_number || o.customer_phone)?.customer_phone || '';
        const modalPhone = (!isPlaceholderPhone(activeConversation?.aiTriage?.order_analysis?.phone) ? activeConversation?.aiTriage?.order_analysis?.phone : '') || extractedPhone || pastOrderPhone || '';
        const modalAddress = activeConversation?.aiTriage?.order_analysis?.address || extractedAddress || customerOrders?.find(o => o.address || o.delivery_address)?.address || customerOrders?.find(o => o.address || o.delivery_address)?.delivery_address || '';

        return (
          <OrderModal
            isOpen={isOrderModalOpen}
            onClose={() => setIsOrderModalOpen(false)}
            customerName={activeConversation?.customerName}
            customerId={activeConversation?.customerId}
            pageName={activeConversation?.pageName || connectedPages.find(p => p.page_id === activeConversation?.pageId)?.page_name}
            pageId={activeConversation?.pageId || connectedPages.find(p => p.page_name?.toLowerCase() === activeConversation?.pageName?.toLowerCase())?.page_id}
            platform={activeConversation?.platform || connectedPages.find(p => p.page_id === activeConversation?.pageId || p.page_name?.toLowerCase() === activeConversation?.pageName?.toLowerCase())?.platform}
            phone={modalPhone}
            address={modalAddress}
            mode={orderModalMode}
            initialOrder={selectedOrder}
            onOrderUpdate={() => {
              if (activeConversation?.customerId) fetchCustomerOrders(activeConversation.customerId);
              fetchAllOrders();
            }}
          />
        );
      })()}
      {isViewOrderModalOpen && (
        <ViewOrderModal
          isOpen={isViewOrderModalOpen}
          onClose={() => setIsViewOrderModalOpen(false)}
          customerId={activeConversation?.customerId || ''}
        />
      )}
      <QuickReplyModal isOpen={isQuickReplyModalOpen} onClose={() => setIsQuickReplyModalOpen(false)} onSend={handleQuickReplySend} />
      {selectedComment && (
        <CommentReplyModal
          isOpen={isCommentReplyModalOpen}
          onClose={() => { setIsCommentReplyModalOpen(false); setSelectedComment(null); }}
          onSend={handleCommentReply}
          commentText={selectedComment.comment_text}
        />
      )}
    </div>
  );
}



export default function UnifiedInboxPage() {
  const { user } = useAuth();

  if (user?.role === 'superadmin') {
    return <SuperadminDashboard />;
  }

  return (
    <Suspense fallback={<div className="flex h-screen items-center justify-center bg-gray-50 dark:bg-slate-900 text-slate-600 dark:text-white">Loading...</div>}>
      <UnifiedInboxContent />
    </Suspense>
  );
}
