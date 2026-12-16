import React, { useState, useEffect } from 'react';
import {
    StyleSheet,
    View,
    Text,
    TextInput,
    TouchableOpacity,
    ScrollView,
    ActivityIndicator,
    Alert,
    Platform,
    Modal,
    FlatList,
    KeyboardAvoidingView
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
    ChevronLeft,
    User,
    Phone,
    MapPin,
    Trash2,
    Search,
    X,
    Plus,
    Truck,
    ChevronDown,
    ChevronUp,
    Check,
    CreditCard,
    FileText
} from 'lucide-react-native';
import { Colors, Spacing, Radius } from '../theme/theme';
import { supabase } from '../api/supabase';
import { useAuth } from '../context/AuthContext';
import { API_URL } from '../api/config';

const CreateOrderScreen = ({ route, navigation }: any) => {
    const insets = useSafeAreaInsets();
    const { token } = useAuth();

    // Initial Params from Route (e.g. from Chat Intelligence or Chat)
    const {
        conversationId,
        customerId,
        customerName: initialCustomerName,
        platform,
        pageName,
        pageId,
        phone: extractedPhone,
        address: extractedAddress
    } = route.params || {};

    const [submitting, setSubmitting] = useState(false);

    // 1. Top Collapsible Source Configuration (Platform, Order Type, Page Name)
    const [isTopRowExpanded, setIsTopRowExpanded] = useState(false);
    const [orderPlatform, setOrderPlatform] = useState<string>('Facebook');
    const [orderType, setOrderType] = useState<string>('Ads');
    const [orderPageName, setOrderPageName] = useState<string>(pageName || '');
    const [orderPageId, setOrderPageId] = useState<string>(pageId || '');
    const [connectedPages, setConnectedPages] = useState<any[]>([]);

    const [platformModalVisible, setPlatformModalVisible] = useState(false);
    const [orderTypeModalVisible, setOrderTypeModalVisible] = useState(false);
    const [pageModalVisible, setPageModalVisible] = useState(false);
    const platformOptions = ['Facebook', 'Instagram', 'Tiktok', 'Website', 'Others'];

    // 2. Customer Details State
    const [customerName, setCustomerName] = useState(initialCustomerName || '');
    const [phone, setPhone] = useState(extractedPhone || '');
    const [altPhone, setAltPhone] = useState('');
    const [address, setAddress] = useState(extractedAddress || '');
    const [remarks, setRemarks] = useState('');

    // 3. Order Items State
    const [items, setItems] = useState<any[]>([
        { product_name: '', qty: 1, amount: 0, total_amount: 0 }
    ]);

    // 4. Shipping & Status State
    const [deliveryCharge, setDeliveryCharge] = useState('0');
    const [orderStatus, setOrderStatus] = useState('New Order');
    const [statusModalVisible, setStatusModalVisible] = useState(false);
    const statusOptions = [
        'New Order', 'Confirmed Order', 'Shipped', 'Arrived',
        'Delivered', 'Returning to Seller', 'Fail Delivered',
        'Follow up again', 'Cancel'
    ];

    // 5. Payment Status & Prepayment State
    const [paymentStatus, setPaymentStatus] = useState<'COD' | 'Prepayment'>('COD');
    const [prepaymentAmount, setPrepaymentAmount] = useState('0');
    const [paymentStatusModalVisible, setPaymentStatusModalVisible] = useState(false);

    // 6. Package Description
    const [packageDescription, setPackageDescription] = useState('');

    // 7. Logistics Partner State
    const [courierProvider, setCourierProvider] = useState('');
    const [providerModalVisible, setProviderModalVisible] = useState(false);

    // Pathao Logistics
    const [cities, setCities] = useState<any[]>([]);
    const [zones, setZones] = useState<any[]>([]);
    const [areas, setAreas] = useState<any[]>([]);
    const [selectedCity, setSelectedCity] = useState<any>(null);
    const [selectedZone, setSelectedZone] = useState<any>(null);
    const [selectedArea, setSelectedArea] = useState<any>(null);
    const [itemWeight, setItemWeight] = useState('0.5');
    const [pathaoPrice, setPathaoPrice] = useState('0');
    const [cityModalVisible, setCityModalVisible] = useState(false);
    const [zoneModalVisible, setZoneModalVisible] = useState(false);
    const [areaModalVisible, setAreaModalVisible] = useState(false);
    const [citySearchQuery, setCitySearchQuery] = useState('');
    const [filteredCities, setFilteredCities] = useState<any[]>([]);

    // Pick & Drop Logistics
    const [pickdropBranches, setPickdropBranches] = useState<any[]>([]);
    const [selectedPickdropBranch, setSelectedPickdropBranch] = useState<any>(null);
    const [pickdropCityArea, setPickdropCityArea] = useState('');
    const [pickdropDeliveryCost, setPickdropDeliveryCost] = useState('0');
    const [pickdropBranchModalVisible, setPickdropBranchModalVisible] = useState(false);

    // NCM Logistics
    const [ncmBranches, setNcmBranches] = useState<any[]>([]);
    const [ncmFromBranch, setNcmFromBranch] = useState('NAYA BUSPARK');
    const [ncmToBranch, setNcmToBranch] = useState<any>(null);
    const [ncmDeliveryType, setNcmDeliveryType] = useState('Door2Door');
    const [ncmDeliveryCost, setNcmDeliveryCost] = useState('0');
    const [ncmBranchModalVisible, setNcmBranchModalVisible] = useState(false);

    // Local Logistics
    const [logisticName, setLogisticName] = useState('');
    const [deliveryBranch, setDeliveryBranch] = useState('');
    const [courierDeliveryFee, setCourierDeliveryFee] = useState('0');

    // Product Search Modal State
    const [searchModalVisible, setSearchModalVisible] = useState(false);
    const [products, setProducts] = useState<any[]>([]);
    const [searchingIndex, setSearchingIndex] = useState<number | null>(null);
    const [searchLoading, setSearchLoading] = useState(false);

    useEffect(() => {
        fetchCities();
        fetchConnectedPages();
    }, []);

    const fetchConnectedPages = async () => {
        try {
            const response = await fetch(`${API_URL}/api/pages`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (response.ok) {
                const data = await response.json();
                const pagesList = Array.isArray(data) ? data : [];
                setConnectedPages(pagesList);
            }
        } catch (err) {
            console.error('Failed to fetch pages in CreateOrderScreen:', err);
        }
    };

    useEffect(() => {
        let initialPlat = platform;
        if (initialPlat) {
            const pLower = initialPlat.toLowerCase();
            if (pLower === 'facebook' || pLower === 'facebook_marketplace') initialPlat = 'Facebook';
            else if (pLower === 'instagram') initialPlat = 'Instagram';
            else if (pLower === 'tiktok') initialPlat = 'Tiktok';
            else if (pLower === 'website') initialPlat = 'Website';
            else if (pLower === 'others') initialPlat = 'Others';
            else initialPlat = initialPlat.charAt(0).toUpperCase() + initialPlat.slice(1);
            setOrderPlatform(initialPlat);
        } else {
            setOrderPlatform('Facebook');
        }

        if (pageName) {
            setOrderPageName(pageName);
        } else if (pageId && connectedPages.length > 0) {
            const found = connectedPages.find(p => p.page_id === pageId || p.page_name?.toLowerCase() === pageId.toLowerCase());
            if (found) {
                setOrderPageName(found.page_name || pageId);
                setOrderPageId(found.page_id || pageId);
                if (!platform && found.platform) {
                    const pLower = found.platform.toLowerCase();
                    setOrderPlatform(pLower === 'facebook' ? 'Facebook' : pLower === 'instagram' ? 'Instagram' : pLower === 'tiktok' ? 'Tiktok' : found.platform);
                }
            }
        }
    }, [platform, pageName, pageId, connectedPages]);

    useEffect(() => {
        if (citySearchQuery.trim() === '') {
            setFilteredCities(cities);
        } else {
            const lowerQ = citySearchQuery.toLowerCase();
            setFilteredCities(cities.filter(c => c.city_name.toLowerCase().includes(lowerQ)));
        }
    }, [citySearchQuery, cities]);

    // Recalculate Totals with Prepayment Deduction
    const itemsTotal = items.reduce((sum, item) => sum + ((item.qty || 0) * (item.amount || 0)), 0);
    const delivery = parseFloat(deliveryCharge) || 0;
    const currentPrepayment = paymentStatus === 'Prepayment' ? (parseFloat(prepaymentAmount) || 0) : 0;
    const totalAmount = Math.max(0, itemsTotal + delivery - currentPrepayment);

    // Pathao Price Fetch
    useEffect(() => {
        if (courierProvider === 'pathao' && selectedCity && selectedZone && selectedArea) {
            fetchPathaoPrice();
        }
    }, [selectedCity, selectedZone, selectedArea, itemWeight, courierProvider]);

    const fetchPathaoPrice = async () => {
        if (!selectedCity || !selectedZone) return;
        try {
            const payload = {
                recipient_city: selectedCity.city_id || selectedCity.id,
                recipient_zone: selectedZone.zone_id || selectedZone.id,
                item_weight: parseFloat(itemWeight) || 0.5,
            };

            const response = await fetch(`${API_URL}/api/logistics/price-plan`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify(payload)
            });

            const data = await response.json();
            const price = data.final_price || data.price || data.total_price || 0;
            if (price) {
                setPathaoPrice(String(price));
            }
        } catch (error) {
            console.error('Failed to fetch Pathao price', error);
        }
    };

    const fetchCities = async () => {
        try {
            const response = await fetch(`${API_URL}/api/logistics/cities`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const data = await response.json();
            setCities(data || []);
        } catch (error) {
            console.error('Failed to load cities', error);
        }
    };

    const fetchZones = async (cityId: number) => {
        try {
            const response = await fetch(`${API_URL}/api/logistics/zones/${cityId}`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const data = await response.json();
            setZones(data || []);
        } catch (error) {
            console.error('Failed to load zones', error);
        }
    };

    const fetchAreas = async (zoneId: number) => {
        try {
            const response = await fetch(`${API_URL}/api/logistics/areas/${zoneId}`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const data = await response.json();
            setAreas(data || []);
        } catch (error) {
            console.error('Failed to load areas', error);
        }
    };

    const handleCitySelect = (city: any) => {
        setSelectedCity(city);
        setCityModalVisible(false);
        setSelectedZone(null);
        setSelectedArea(null);
        setZones([]);
        setAreas([]);
        fetchZones(city.city_id);
    };

    const handleZoneSelect = (zone: any) => {
        setSelectedZone(zone);
        setZoneModalVisible(false);
        setSelectedArea(null);
        setAreas([]);
        fetchAreas(zone.zone_id);
    };

    const handleAreaSelect = (area: any) => {
        setSelectedArea(area);
        setAreaModalVisible(false);
    };

    // Pick & Drop Helpers
    const fetchPickdropBranches = async () => {
        try {
            const response = await fetch(`${API_URL}/api/logistics/pickdrop/branches`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const data = await response.json();
            if (data.success) setPickdropBranches(data.data || []);
        } catch (error) {
            console.error('Failed to load Pickdrop branches', error);
        }
    };

    const fetchPickdropRate = async () => {
        if (!selectedPickdropBranch || !pickdropCityArea) return;
        try {
            const response = await fetch(`${API_URL}/api/logistics/pickdrop/delivery-rate`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({
                    destination_branch: selectedPickdropBranch.branch_name || selectedPickdropBranch.name,
                    city_area: pickdropCityArea,
                    package_weight: parseFloat(itemWeight) || 1
                })
            });
            const data = await response.json();
            if (data.success) {
                const resData = data.data || {};
                const cost = resData.total || resData.delivery_amount || resData.rate || resData.amount || 0;
                setPickdropDeliveryCost(String(cost));
            }
        } catch (error) {
            console.error('Failed to fetch Pickdrop rate', error);
        }
    };

    const handlePickdropBranchSelect = (branch: any) => {
        setSelectedPickdropBranch(branch);
        setPickdropBranchModalVisible(false);
    };

    // NCM Helpers
    const fetchNcmBranches = async () => {
        try {
            const response = await fetch(`${API_URL}/api/logistics/ncm/branches`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const data = await response.json();
            if (data.success) setNcmBranches(data.data || []);
        } catch (error) {
            console.error('Failed to load NCM branches', error);
        }
    };

    const fetchNcmRate = async () => {
        if (!ncmToBranch) return;
        try {
            const response = await fetch(`${API_URL}/api/logistics/ncm/shipping-rate`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({
                    creation: ncmFromBranch,
                    destination: ncmToBranch.branch_name || ncmToBranch.name,
                    type: ncmDeliveryType
                })
            });
            const data = await response.json();
            if (data.success) {
                const resData = data.data || {};
                const rate = resData.rate || resData.amount || resData.total || resData.delivery_charge || resData.delivery_cost || resData.charge || 0;
                setNcmDeliveryCost(String(rate));
            }
        } catch (error) {
            console.error('Failed to fetch NCM rate', error);
        }
    };

    const handleNcmBranchSelect = (branch: any) => {
        setNcmToBranch(branch);
        setNcmBranchModalVisible(false);
    };

    useEffect(() => {
        if (courierProvider === 'pickdrop') fetchPickdropRate();
    }, [selectedPickdropBranch, pickdropCityArea, itemWeight, courierProvider]);

    useEffect(() => {
        if (courierProvider === 'ncm') fetchNcmRate();
    }, [ncmToBranch, ncmFromBranch, ncmDeliveryType, courierProvider]);

    // Product Search Helpers
    const fetchProducts = async (query = '') => {
        setSearchLoading(true);
        try {
            const url = query
                ? `${API_URL}/api/orders/inventory-products?search=${encodeURIComponent(query)}`
                : `${API_URL}/api/orders/inventory-products`;

            const response = await fetch(url, {
                headers: { 'Authorization': `Bearer ${token}` }
            });

            if (!response.ok) throw new Error('Failed to fetch products');
            const data = await response.json();
            setProducts(data.data || data || []);
        } catch (error: any) {
            console.error('Error fetching products:', error);
            setProducts([]);
        } finally {
            setSearchLoading(false);
        }
    };

    const handleProductSelect = (product: any) => {
        if (searchingIndex !== null) {
            const newItems = [...items];
            newItems[searchingIndex] = {
                ...newItems[searchingIndex],
                product_name: product.product_name,
            };
            setItems(newItems);
            setSearchModalVisible(false);
            setSearchingIndex(null);
        }
    };

    const updateItem = (index: number, field: string, value: any) => {
        const newItems = [...items];
        newItems[index] = { ...newItems[index], [field]: value };
        if (field === 'qty' || field === 'amount') {
            newItems[index].total_amount = (newItems[index].qty || 0) * (newItems[index].amount || 0);
        }
        setItems(newItems);
    };

    const addItem = () => {
        const lastItem = items[items.length - 1];
        if (lastItem && (!lastItem.product_name || !lastItem.qty || !lastItem.amount)) {
            Alert.alert('Incomplete Item', 'Please select a product and enter quantity and price for the current item before adding another.');
            return;
        }
        setItems([...items, { product_name: '', qty: 1, amount: 0, total_amount: 0 }]);
    };

    const removeItem = (index: number) => {
        if (items.length <= 1) return;
        setItems(items.filter((_, i) => i !== index));
    };

    // Validation & Submit
    const validateOrder = () => {
        if (!customerName.trim()) {
            Alert.alert('Validation Error', 'Customer Name is required');
            return false;
        }
        if (!phone.trim()) {
            Alert.alert('Validation Error', 'Phone Number is required');
            return false;
        }
        if (!items || items.length === 0 || !items[0].product_name.trim()) {
            Alert.alert('Validation Error', 'At least one product is required');
            return false;
        }

        const maxAllowedPrepayment = itemsTotal + delivery;
        if (paymentStatus === 'Prepayment') {
            if (currentPrepayment <= 0) {
                Alert.alert('Validation Error', 'Prepayment Amount must be greater than 0');
                return false;
            }
            if (currentPrepayment > maxAllowedPrepayment) {
                Alert.alert('Validation Error', `Prepayment Amount cannot exceed Total Order Value (Rs. ${maxAllowedPrepayment.toLocaleString()})`);
                return false;
            }
        } else {
            if (maxAllowedPrepayment <= 0) {
                Alert.alert('Validation Error', 'Total Price must be greater than 0');
                return false;
            }
        }

        if (orderStatus !== 'New Order' && !packageDescription.trim()) {
            Alert.alert('Validation Error', 'Package Description is required');
            return false;
        }

        if (courierProvider === 'pathao') {
            if (!selectedCity) {
                Alert.alert('Validation Error', 'City is required for Pathao');
                return false;
            }
            if (!selectedZone) {
                Alert.alert('Validation Error', 'Zone is required for Pathao');
                return false;
            }
            if (!selectedArea) {
                Alert.alert('Validation Error', 'Area is required for Pathao');
                return false;
            }
        } else if (courierProvider === 'pickdrop') {
            if (!selectedPickdropBranch) {
                Alert.alert('Validation Error', 'Destination Branch is required for Pick & Drop');
                return false;
            }
            if (!pickdropCityArea.trim()) {
                Alert.alert('Validation Error', 'City Area is required for Pick & Drop');
                return false;
            }
        } else if (courierProvider === 'ncm') {
            if (!ncmToBranch) {
                Alert.alert('Validation Error', 'Destination Branch is required for NCM');
                return false;
            }
        } else if (courierProvider === 'local') {
            if (!logisticName.trim()) {
                Alert.alert('Validation Error', 'Logistic Name is required for Local');
                return false;
            }
            if (!deliveryBranch.trim()) {
                Alert.alert('Validation Error', 'Delivery Branch is required for Local');
                return false;
            }
        }
        return true;
    };

    const handleCreateOrder = async () => {
        if (!validateOrder()) return;

        setSubmitting(true);
        try {
            const orderNumber = `MOB-${Math.floor(100000 + Math.random() * 900000)}`;

            const payload = {
                order_number: orderNumber,
                conversation_id: conversationId,
                customer_id: customerId,
                customer_name: customerName,
                phone_number: phone,
                alternative_phone: altPhone,
                address: address,
                platform: orderPlatform || 'Facebook',
                page_name: orderPageName || pageName || '',
                platform_account: orderPageId || pageId || orderPageName || pageName || '',

                items: items,
                delivery_charge: delivery,
                payment_status: paymentStatus,
                prepayment_amount: paymentStatus === 'Prepayment' ? currentPrepayment : 0,
                total_amount: totalAmount,
                order_status: orderStatus,
                courier_provider: courierProvider,
                remarks: remarks,

                // Pathao
                city_id: selectedCity?.city_id,
                city_name: selectedCity?.city_name,
                zone_id: selectedZone?.zone_id,
                zone_name: selectedZone?.zone_name,
                area_id: selectedArea?.area_id,
                area_name: selectedArea?.area_name,
                weight: parseFloat(itemWeight) || 0.5,
                package_description: packageDescription,

                // Pick & Drop
                pickdrop_destination_branch: selectedPickdropBranch?.branch_name || selectedPickdropBranch?.name || null,
                pickdrop_city_area: pickdropCityArea || null,

                // NCM
                ncm_from_branch: ncmFromBranch || null,
                ncm_to_branch: ncmToBranch?.branch_name || ncmToBranch?.name || null,
                ncm_delivery_type: ncmDeliveryType || null,

                // Local
                logistic_name: courierProvider === 'local' ? logisticName : null,
                delivery_branch: courierProvider === 'local' ? deliveryBranch : null,
                courier_delivery_fee: courierProvider === 'pickdrop' ? (parseFloat(pickdropDeliveryCost) || 0) :
                    courierProvider === 'ncm' ? (parseFloat(ncmDeliveryCost) || 0) :
                        courierProvider === 'pathao' ? (parseFloat(pathaoPrice) || 0) :
                            (parseFloat(courierDeliveryFee) || 0),
                order_type: orderType,
            };

            const { error } = await supabase
                .from('orders')
                .insert([payload])
                .select();

            if (error) throw error;

            Alert.alert('Success', 'Order created successfully!', [
                { text: 'OK', onPress: () => navigation.goBack() }
            ]);

        } catch (error: any) {
            console.error('Error creating order:', error);
            Alert.alert('Error', error.message || 'Failed to create order');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <View style={styles.container}>
            {/* Header */}
            <View style={[styles.header, { paddingTop: insets.top }]}>
                <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
                    <ChevronLeft size={24} color={Colors.text} />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>Create Order</Text>
                <View style={{ width: 40 }} />
            </View>

            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                style={{ flex: 1 }}
                keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
            >
                <ScrollView
                    style={styles.content}
                    contentContainerStyle={styles.contentContainer}
                    keyboardShouldPersistTaps="handled"
                >
                    {/* 1. TOP COLLAPSIBLE ROW: Platform, Type, Page */}
                    <View style={styles.topSourceSection}>
                        <TouchableOpacity
                            style={styles.topSourceHeader}
                            onPress={() => setIsTopRowExpanded(!isTopRowExpanded)}
                            activeOpacity={0.7}
                        >
                            <View style={styles.topSourceSummary}>
                                <Text style={styles.topSourceTag}>SOURCE</Text>
                                <Text style={styles.topSourceSummaryText} numberOfLines={1}>
                                    {orderPlatform} • {orderType} • {orderPageName || 'Page'}
                                </Text>
                            </View>
                            <View style={styles.topSourceChevron}>
                                {isTopRowExpanded ? (
                                    <ChevronUp size={16} color={Colors.primary} />
                                ) : (
                                    <ChevronDown size={16} color={Colors.textSecondary} />
                                )}
                            </View>
                        </TouchableOpacity>

                        {isTopRowExpanded && (
                            <View style={styles.topSourceFieldsRow}>
                                {/* Platform */}
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.compactLabel}>
                                        Platform <Text style={styles.requiredAsterisk}>*</Text>
                                    </Text>
                                    <TouchableOpacity
                                        style={styles.compactDropdown}
                                        onPress={() => setPlatformModalVisible(true)}
                                    >
                                        <Text style={styles.compactDropdownText} numberOfLines={1}>
                                            {orderPlatform}
                                        </Text>
                                        <ChevronDown size={12} color={Colors.textSecondary} />
                                    </TouchableOpacity>
                                </View>

                                {/* Type (Order Type) */}
                                <View style={{ flex: 0.9 }}>
                                    <Text style={styles.compactLabel}>
                                        Type <Text style={styles.requiredAsterisk}>*</Text>
                                    </Text>
                                    <TouchableOpacity
                                        style={styles.compactDropdown}
                                        onPress={() => setOrderTypeModalVisible(true)}
                                    >
                                        <Text style={styles.compactDropdownText} numberOfLines={1}>
                                            {orderType}
                                        </Text>
                                        <ChevronDown size={12} color={Colors.textSecondary} />
                                    </TouchableOpacity>
                                </View>

                                {/* Page (Page Name) */}
                                <View style={{ flex: 1.1 }}>
                                    <Text style={styles.compactLabel}>Page</Text>
                                    <TouchableOpacity
                                        style={styles.compactDropdown}
                                        onPress={() => setPageModalVisible(true)}
                                    >
                                        <Text style={styles.compactDropdownText} numberOfLines={1}>
                                            {orderPageName || 'Select'}
                                        </Text>
                                        <ChevronDown size={12} color={Colors.textSecondary} />
                                    </TouchableOpacity>
                                </View>
                            </View>
                        )}
                    </View>

                    {/* 2. CUSTOMER NAME */}
                    <View style={styles.compactField}>
                        <Text style={styles.compactLabel}>
                            Customer Name <Text style={styles.requiredAsterisk}>*</Text>
                        </Text>
                        <View style={styles.compactInputContainer}>
                            <User size={16} color={Colors.textSecondary} />
                            <TextInput
                                style={styles.compactInput}
                                value={customerName}
                                onChangeText={setCustomerName}
                                placeholder="Full Name"
                                placeholderTextColor="#9CA3AF"
                            />
                        </View>
                    </View>

                    {/* 3. PHONE NUMBER & ALT PHONE (Single Row, 2 Columns) */}
                    <View style={styles.compactRow}>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.compactLabel}>
                                Phone Number <Text style={styles.requiredAsterisk}>*</Text>
                            </Text>
                            <View style={styles.compactInputContainer}>
                                <Phone size={15} color={Colors.textSecondary} />
                                <TextInput
                                    style={styles.compactInput}
                                    value={phone}
                                    onChangeText={setPhone}
                                    keyboardType="phone-pad"
                                    placeholder="98XXXXXXXX"
                                    placeholderTextColor="#9CA3AF"
                                />
                            </View>
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.compactLabel}>Alt Phone</Text>
                            <View style={styles.compactInputContainer}>
                                <Phone size={15} color={Colors.textSecondary} />
                                <TextInput
                                    style={styles.compactInput}
                                    value={altPhone}
                                    onChangeText={setAltPhone}
                                    keyboardType="phone-pad"
                                    placeholder="Optional"
                                    placeholderTextColor="#9CA3AF"
                                />
                            </View>
                        </View>
                    </View>

                    {/* 4. ADDRESS */}
                    <View style={styles.compactField}>
                        <Text style={styles.compactLabel}>
                            Address <Text style={styles.requiredAsterisk}>*</Text>
                        </Text>
                        <View style={[styles.compactInputContainer, styles.compactMultiline, { minHeight: 52 }]}>
                            <MapPin size={16} color={Colors.textSecondary} style={{ marginTop: 2 }} />
                            <TextInput
                                style={[styles.compactInput, { textAlignVertical: 'top' }]}
                                value={address}
                                onChangeText={setAddress}
                                multiline
                                placeholder="Enter full delivery address"
                                placeholderTextColor="#9CA3AF"
                            />
                        </View>
                    </View>

                    {/* 5. REMARKS (Immediately below Address as requested) */}
                    <View style={styles.compactField}>
                        <Text style={styles.compactLabel}>Remarks</Text>
                        <View style={[styles.compactInputContainer, styles.compactMultiline, { minHeight: 46 }]}>
                            <FileText size={16} color={Colors.textSecondary} style={{ marginTop: 2 }} />
                            <TextInput
                                style={[styles.compactInput, { textAlignVertical: 'top' }]}
                                value={remarks}
                                onChangeText={setRemarks}
                                multiline
                                placeholder="Any special instructions..."
                                placeholderTextColor="#9CA3AF"
                            />
                        </View>
                    </View>

                    {/* 6. ORDER ITEM FORM (Perfect fit in mobile) */}
                    <View style={styles.compactSection}>
                        <View style={styles.compactSectionHeader}>
                            <Text style={styles.compactSectionTitle}>Order Items</Text>
                            <TouchableOpacity onPress={addItem} style={styles.compactAddButton}>
                                <Plus size={14} color={Colors.primary} />
                                <Text style={styles.compactAddText}>Add Product</Text>
                            </TouchableOpacity>
                        </View>

                        {items.map((item, index) => (
                            <View key={index} style={styles.compactItemCard}>
                                {/* Row 1: Product Selector */}
                                <TouchableOpacity
                                    style={styles.compactProductSelect}
                                    onPress={() => {
                                        setSearchingIndex(index);
                                        setSearchModalVisible(true);
                                        fetchProducts(item.product_name);
                                    }}
                                >
                                    <Text
                                        style={[
                                            styles.compactProductText,
                                            !item.product_name && { color: '#9CA3AF', fontWeight: '400' }
                                        ]}
                                        numberOfLines={1}
                                    >
                                        {item.product_name || 'Search & Select Product'}
                                    </Text>
                                    <Search size={15} color={Colors.textSecondary} />
                                </TouchableOpacity>

                                {/* Row 2: Qty, Price, Total, Delete */}
                                <View style={styles.compactItemRow}>
                                    <View style={{ flex: 1.1 }}>
                                        <Text style={styles.compactSubLabel}>Qty</Text>
                                        <TextInput
                                            style={styles.compactItemInput}
                                            value={String(item.qty || '')}
                                            onChangeText={(v) => updateItem(index, 'qty', parseInt(v) || 0)}
                                            keyboardType="numeric"
                                            placeholder="1"
                                        />
                                    </View>

                                    <View style={{ flex: 1.5 }}>
                                        <Text style={styles.compactSubLabel}>Price</Text>
                                        <TextInput
                                            style={styles.compactItemInput}
                                            value={String(item.amount || '')}
                                            onChangeText={(v) => updateItem(index, 'amount', parseFloat(v) || 0)}
                                            keyboardType="numeric"
                                            placeholder="0"
                                        />
                                    </View>

                                    <View style={{ flex: 1.6 }}>
                                        <Text style={styles.compactSubLabel}>Total</Text>
                                        <View style={styles.compactItemTotalContainer}>
                                            <Text style={styles.compactItemTotalText} numberOfLines={1}>
                                                Rs. {((item.qty || 0) * (item.amount || 0)).toLocaleString()}
                                            </Text>
                                        </View>
                                    </View>

                                    {items.length > 1 && (
                                        <TouchableOpacity
                                            onPress={() => removeItem(index)}
                                            style={styles.compactRemoveButton}
                                        >
                                            <Trash2 size={16} color="#EF4444" />
                                        </TouchableOpacity>
                                    )}
                                </View>
                            </View>
                        ))}
                    </View>

                    {/* 7. DELIVERY CHARGE & ORDER STATUS (Single Row, 2 Columns) */}
                    <View style={styles.compactRow}>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.compactLabel}>Delivery Charge</Text>
                            <View style={styles.compactInputContainer}>
                                <TextInput
                                    style={[styles.compactInput, { marginLeft: 0 }]}
                                    value={deliveryCharge}
                                    onChangeText={setDeliveryCharge}
                                    keyboardType="numeric"
                                    placeholder="0"
                                    placeholderTextColor="#9CA3AF"
                                />
                            </View>
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.compactLabel}>Order Status</Text>
                            <TouchableOpacity
                                style={styles.compactDropdown}
                                onPress={() => setStatusModalVisible(true)}
                            >
                                <Text style={styles.compactDropdownText} numberOfLines={1}>
                                    {orderStatus}
                                </Text>
                                <ChevronDown size={14} color={Colors.textSecondary} />
                            </TouchableOpacity>
                        </View>
                    </View>

                    {/* 8. PAYMENT STATUS & PREPAYMENT AMOUNT (Same row when Prepayment chosen) */}
                    <View style={styles.compactField}>
                        {paymentStatus === 'Prepayment' ? (
                            <View style={styles.compactRow}>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.compactLabel}>Payment Status</Text>
                                    <TouchableOpacity
                                        style={[styles.compactDropdown, { borderColor: '#818CF8', backgroundColor: '#EEF2FF' }]}
                                        onPress={() => setPaymentStatusModalVisible(true)}
                                    >
                                        <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                                            <CreditCard size={14} color={Colors.primary} style={{ marginRight: 4 }} />
                                            <Text style={[styles.compactDropdownText, { color: Colors.primary, fontWeight: '700' }]}>
                                                Prepayment
                                            </Text>
                                        </View>
                                        <ChevronDown size={14} color={Colors.primary} />
                                    </TouchableOpacity>
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.compactLabel}>
                                        Prepayment Amt <Text style={styles.requiredAsterisk}>*</Text>
                                    </Text>
                                    <View style={[styles.compactInputContainer, { borderColor: '#818CF8', backgroundColor: '#EEF2FF' }]}>
                                        <Text style={{ fontSize: 13, fontWeight: '700', color: Colors.primary, marginRight: 2 }}>Rs.</Text>
                                        <TextInput
                                            style={[styles.compactInput, { marginLeft: 0, fontWeight: '700', color: Colors.primary }]}
                                            value={prepaymentAmount}
                                            onChangeText={setPrepaymentAmount}
                                            keyboardType="numeric"
                                            placeholder="0"
                                            placeholderTextColor="#9CA3AF"
                                        />
                                    </View>
                                </View>
                            </View>
                        ) : (
                            <View>
                                <Text style={styles.compactLabel}>Payment Status</Text>
                                <TouchableOpacity
                                    style={styles.compactDropdown}
                                    onPress={() => setPaymentStatusModalVisible(true)}
                                >
                                    <Text style={[styles.compactDropdownText, { fontWeight: '600' }]}>
                                        Cash on Delivery (COD)
                                    </Text>
                                    <ChevronDown size={14} color={Colors.textSecondary} />
                                </TouchableOpacity>
                            </View>
                        )}
                    </View>

                    {/* 9. PACKAGE DESCRIPTION */}
                    <View style={styles.compactField}>
                        <Text style={styles.compactLabel}>
                            Package Description {orderStatus !== 'New Order' && <Text style={styles.requiredAsterisk}>*</Text>}
                        </Text>
                        <View style={styles.compactInputContainer}>
                            <TextInput
                                style={[styles.compactInput, { marginLeft: 0 }]}
                                value={packageDescription}
                                onChangeText={setPackageDescription}
                                placeholder="e.g. Clothes, Electronics..."
                                placeholderTextColor="#9CA3AF"
                            />
                        </View>
                        {items.some(i => i.product_name && i.qty) && (
                            <TouchableOpacity 
                                style={styles.suggestionContainer}
                                onPress={() => {
                                    const suggestion = items
                                        .filter(item => item.product_name && item.qty)
                                        .map(item => `${item.qty} Pc X ${item.product_name}`)
                                        .join(', ');
                                    setPackageDescription(suggestion);
                                }}
                            >
                                <Text style={styles.suggestionTitle}>Suggest:</Text>
                                <Text style={styles.suggestionText} numberOfLines={1}>
                                    {items
                                        .filter(item => item.product_name && item.qty)
                                        .map(item => `${item.qty} Pc X ${item.product_name}`)
                                        .join(', ')}
                                </Text>
                            </TouchableOpacity>
                        )}
                    </View>

                    {/* 10. LOGISTIC PARTNER */}
                    <View style={styles.compactField}>
                        <Text style={styles.compactLabel}>Logistic Partner</Text>
                        <TouchableOpacity
                            style={styles.compactDropdown}
                            onPress={() => setProviderModalVisible(true)}
                        >
                            <Text style={[styles.compactDropdownText, !courierProvider && { color: '#9CA3AF' }]}>
                                {courierProvider === 'pathao' ? 'Pathao Parcel' :
                                    courierProvider === 'pickdrop' ? 'Pick & Drop' :
                                        courierProvider === 'ncm' ? 'Nepal Can Move (NCM)' :
                                            courierProvider === 'local' ? 'Local' :
                                                courierProvider === 'self' ? 'Self Delivered' :
                                                    'Select Partner'}
                            </Text>
                            <ChevronDown size={16} color={Colors.textSecondary} />
                        </TouchableOpacity>
                    </View>

                    {/* Logistics Provider Options (if selected) */}
                    {courierProvider === 'pathao' && (
                        <View style={[styles.logisticsContainer, { backgroundColor: '#F0F9FF', borderColor: '#BAE6FD' }]}>
                            <View style={styles.logisticsHeader}>
                                <Truck size={16} color="#0284C7" />
                                <Text style={[styles.logisticsHeaderTitle, { color: '#0284C7' }]}>Pathao Parcel</Text>
                            </View>
                            <View style={styles.compactRow}>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.compactSubLabel}>City <Text style={styles.requiredAsterisk}>*</Text></Text>
                                    <TouchableOpacity style={styles.compactDropdown} onPress={() => setCityModalVisible(true)}>
                                        <Text style={[styles.compactDropdownText, { fontSize: 12 }]} numberOfLines={1}>
                                            {selectedCity?.city_name || 'Select City'}
                                        </Text>
                                        <ChevronDown size={14} color={Colors.textSecondary} />
                                    </TouchableOpacity>
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.compactSubLabel}>Zone <Text style={styles.requiredAsterisk}>*</Text></Text>
                                    <TouchableOpacity 
                                        style={[styles.compactDropdown, !selectedCity && styles.disabledButton]} 
                                        onPress={() => selectedCity && setZoneModalVisible(true)}
                                        disabled={!selectedCity}
                                    >
                                        <Text style={[styles.compactDropdownText, { fontSize: 12 }]} numberOfLines={1}>
                                            {selectedZone?.zone_name || 'Select Zone'}
                                        </Text>
                                        <ChevronDown size={14} color={Colors.textSecondary} />
                                    </TouchableOpacity>
                                </View>
                            </View>

                            <View style={{ marginTop: 8 }}>
                                <Text style={styles.compactSubLabel}>Area <Text style={styles.requiredAsterisk}>*</Text></Text>
                                <TouchableOpacity 
                                    style={[styles.compactDropdown, !selectedZone && styles.disabledButton]} 
                                    onPress={() => selectedZone && setAreaModalVisible(true)}
                                    disabled={!selectedZone}
                                >
                                    <Text style={[styles.compactDropdownText, { fontSize: 12 }]} numberOfLines={1}>
                                        {selectedArea?.area_name || 'Select Area'}
                                    </Text>
                                    <ChevronDown size={14} color={Colors.textSecondary} />
                                </TouchableOpacity>
                            </View>

                            <View style={[styles.compactRow, { marginTop: 8, marginBottom: 0 }]}>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.compactSubLabel}>Weight (kg)</Text>
                                    <TextInput style={styles.compactItemInput} value={itemWeight} onChangeText={setItemWeight} keyboardType="numeric" />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.compactSubLabel}>COD Due</Text>
                                    <Text style={[styles.compactItemInput, { backgroundColor: '#F3F4F6' }]}>Rs. {totalAmount}</Text>
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.compactSubLabel}>Est. Cost</Text>
                                    <Text style={[styles.compactItemInput, { color: '#0284C7', fontWeight: '800' }]}>Rs. {pathaoPrice}</Text>
                                </View>
                            </View>
                        </View>
                    )}

                    {courierProvider === 'pickdrop' && (
                        <View style={[styles.logisticsContainer, { backgroundColor: '#FFF7ED', borderColor: '#FED7AA' }]}>
                            <View style={styles.logisticsHeader}>
                                <Truck size={16} color="#EA580C" />
                                <Text style={[styles.logisticsHeaderTitle, { color: '#EA580C' }]}>Pick & Drop</Text>
                            </View>
                            <View style={{ marginBottom: 8 }}>
                                <Text style={styles.compactSubLabel}>Destination Branch <Text style={styles.requiredAsterisk}>*</Text></Text>
                                <TouchableOpacity style={styles.compactDropdown} onPress={() => { setPickdropBranchModalVisible(true); if (pickdropBranches.length === 0) fetchPickdropBranches(); }}>
                                    <Text style={[styles.compactDropdownText, { fontSize: 12 }]} numberOfLines={1}>
                                        {selectedPickdropBranch?.branch_name || selectedPickdropBranch?.name || 'Select Branch'}
                                    </Text>
                                    <Search size={14} color={Colors.textSecondary} />
                                </TouchableOpacity>
                            </View>
                            <View style={{ marginBottom: 8 }}>
                                <Text style={styles.compactSubLabel}>City Area <Text style={styles.requiredAsterisk}>*</Text></Text>
                                <View style={styles.compactInputContainer}>
                                    <TextInput style={[styles.compactInput, { marginLeft: 0 }]} value={pickdropCityArea} onChangeText={setPickdropCityArea} placeholder="e.g. Kathmandu" placeholderTextColor="#9CA3AF" />
                                </View>
                            </View>
                            <View style={[styles.compactRow, { justifyContent: 'space-between', alignItems: 'center', backgroundColor: Colors.white, padding: 10, borderRadius: 8, borderWidth: 1, borderColor: '#FED7AA', marginBottom: 0 }]}>
                                <Text style={[styles.compactSubLabel, { marginBottom: 0 }]}>Est. Delivery Cost</Text>
                                <Text style={{ fontWeight: '800', color: '#EA580C', fontSize: 14 }}>Rs. {pickdropDeliveryCost}</Text>
                            </View>
                        </View>
                    )}

                    {courierProvider === 'ncm' && (
                        <View style={[styles.logisticsContainer, { backgroundColor: '#F0FDF4', borderColor: '#BBF7D0' }]}>
                            <View style={styles.logisticsHeader}>
                                <Truck size={16} color="#16A34A" />
                                <Text style={[styles.logisticsHeaderTitle, { color: '#16A34A' }]}>Nepal Can Move</Text>
                            </View>
                            <View style={styles.compactRow}>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.compactSubLabel}>From</Text>
                                    <TouchableOpacity style={styles.compactDropdown} onPress={() => {
                                        Alert.alert('From Branch', '', [
                                            { text: 'Naya Buspark', onPress: () => setNcmFromBranch('NAYA BUSPARK') },
                                            { text: 'Tinkune', onPress: () => setNcmFromBranch('TINKUNE') },
                                            { text: 'Cancel', style: 'cancel' }
                                        ]);
                                    }}>
                                        <Text style={[styles.compactDropdownText, { fontSize: 12 }]} numberOfLines={1}>{ncmFromBranch}</Text>
                                        <ChevronDown size={14} color={Colors.textSecondary} />
                                    </TouchableOpacity>
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.compactSubLabel}>Type</Text>
                                    <TouchableOpacity style={styles.compactDropdown} onPress={() => {
                                        Alert.alert('Delivery Type', '', [
                                            { text: 'Door to Door', onPress: () => setNcmDeliveryType('Door2Door') },
                                            { text: 'Branch Pickup', onPress: () => setNcmDeliveryType('BranchPickup') },
                                            { text: 'Cancel', style: 'cancel' }
                                        ]);
                                    }}>
                                        <Text style={[styles.compactDropdownText, { fontSize: 12 }]}>{ncmDeliveryType === 'Door2Door' ? 'D2D' : 'Pickup'}</Text>
                                        <ChevronDown size={14} color={Colors.textSecondary} />
                                    </TouchableOpacity>
                                </View>
                            </View>
                            <View style={{ marginTop: 8, marginBottom: 8 }}>
                                <Text style={styles.compactSubLabel}>Destination <Text style={styles.requiredAsterisk}>*</Text></Text>
                                <TouchableOpacity style={styles.compactDropdown} onPress={() => { setNcmBranchModalVisible(true); if (ncmBranches.length === 0) fetchNcmBranches(); }}>
                                    <Text style={[styles.compactDropdownText, { fontSize: 12 }]} numberOfLines={1}>{ncmToBranch?.branch_name || ncmToBranch?.name || 'Select Branch'}</Text>
                                    <Search size={14} color={Colors.textSecondary} />
                                </TouchableOpacity>
                            </View>
                            <View style={[styles.compactRow, { justifyContent: 'space-between', alignItems: 'center', backgroundColor: Colors.white, padding: 10, borderRadius: 8, borderWidth: 1, borderColor: '#BBF7D0', marginBottom: 0 }]}>
                                <Text style={[styles.compactSubLabel, { marginBottom: 0 }]}>Est. Delivery Cost</Text>
                                <Text style={{ fontWeight: '800', color: '#16A34A', fontSize: 14 }}>Rs. {ncmDeliveryCost}</Text>
                            </View>
                        </View>
                    )}

                    {courierProvider === 'local' && (
                        <View style={[styles.logisticsContainer, { backgroundColor: '#F9FAFB', borderColor: '#E5E7EB' }]}>
                            <View style={styles.logisticsHeader}>
                                <Truck size={16} color={Colors.text} />
                                <Text style={styles.logisticsHeaderTitle}>Local Delivery</Text>
                            </View>
                            <View style={{ marginBottom: 8 }}>
                                <Text style={styles.compactSubLabel}>Logistic Name <Text style={styles.requiredAsterisk}>*</Text></Text>
                                <View style={styles.compactInputContainer}>
                                    <TextInput style={[styles.compactInput, { marginLeft: 0 }]} value={logisticName} onChangeText={setLogisticName} placeholder="e.g. Local Bus" placeholderTextColor="#9CA3AF" />
                                </View>
                            </View>
                            <View style={styles.compactRow}>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.compactSubLabel}>Branch</Text>
                                    <View style={styles.compactInputContainer}>
                                        <TextInput style={[styles.compactInput, { marginLeft: 0 }]} value={deliveryBranch} onChangeText={setDeliveryBranch} placeholder="e.g. Kalanki" placeholderTextColor="#9CA3AF" />
                                    </View>
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.compactSubLabel}>Cost</Text>
                                    <View style={styles.compactInputContainer}>
                                        <TextInput style={[styles.compactInput, { marginLeft: 0 }]} value={courierDeliveryFee} onChangeText={setCourierDeliveryFee} keyboardType="numeric" placeholder="0" placeholderTextColor="#9CA3AF" />
                                    </View>
                                </View>
                            </View>
                        </View>
                    )}

                    {courierProvider === 'self' && (
                        <View style={[styles.logisticsContainer, { backgroundColor: '#F3F4F6', borderColor: '#E5E7EB' }]}>
                            <View style={styles.logisticsHeader}>
                                <User size={16} color={Colors.text} />
                                <Text style={styles.logisticsHeaderTitle}>Self Delivered</Text>
                            </View>
                            <Text style={{ fontSize: 12, color: Colors.textSecondary, fontStyle: 'italic' }}>
                                Delivered directly by own staff.
                            </Text>
                        </View>
                    )}

                    {/* 11. TOTAL AMOUNT SUMMARY CARD */}
                    <View style={styles.totalCard}>
                        <View style={styles.totalRow}>
                            <Text style={styles.totalSubText}>Items Subtotal</Text>
                            <Text style={styles.totalSubVal}>Rs. {itemsTotal.toLocaleString()}</Text>
                        </View>
                        <View style={styles.totalRow}>
                            <Text style={styles.totalSubText}>Delivery Charge</Text>
                            <Text style={styles.totalSubVal}>+Rs. {delivery.toLocaleString()}</Text>
                        </View>
                        {paymentStatus === 'Prepayment' && currentPrepayment > 0 && (
                            <View style={styles.totalRow}>
                                <Text style={[styles.totalSubText, { color: '#059669', fontWeight: '600' }]}>
                                    Prepayment Paid
                                </Text>
                                <Text style={[styles.totalSubVal, { color: '#059669', fontWeight: '700' }]}>
                                    -Rs. {currentPrepayment.toLocaleString()}
                                </Text>
                            </View>
                        )}
                        <View style={styles.totalDivider} />
                        <View style={styles.totalMainRow}>
                            <View>
                                <Text style={styles.totalMainLabel}>
                                    {paymentStatus === 'Prepayment' ? 'Remaining Due (COD)' : 'Total Payable (COD)'}
                                </Text>
                                {paymentStatus === 'Prepayment' && (
                                    <View style={styles.prepaidBadge}>
                                        <Text style={styles.prepaidBadgeText}>PREPAID ORDER</Text>
                                    </View>
                                )}
                            </View>
                            <Text style={styles.totalMainVal}>Rs. {totalAmount.toLocaleString()}</Text>
                        </View>
                    </View>

                    {/* Spacing for floating footer */}
                    <View style={{ height: 110 }} />
                </ScrollView>
            </KeyboardAvoidingView>

            {/* Footer Buttons */}
            <View style={[styles.footer, { paddingBottom: insets.bottom + 8 }]}>
                <TouchableOpacity
                    style={styles.cancelButton}
                    onPress={() => navigation.goBack()}
                >
                    <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                    style={styles.createButton}
                    onPress={handleCreateOrder}
                    disabled={submitting}
                >
                    {submitting ? (
                        <ActivityIndicator color={Colors.white} />
                    ) : (
                        <Text style={styles.createButtonText}>Create Order</Text>
                    )}
                </TouchableOpacity>
            </View>

            {/* Product Search Modal */}
            <Modal visible={searchModalVisible} animationType="slide">
                <View style={styles.modalContainer}>
                    <View style={styles.modalHeader}>
                        <Text style={styles.modalTitle}>Select Product</Text>
                        <TouchableOpacity onPress={() => setSearchModalVisible(false)}>
                            <X size={22} color={Colors.text} />
                        </TouchableOpacity>
                    </View>
                    <View style={styles.searchBar}>
                        <Search size={18} color={Colors.textSecondary} />
                        <TextInput
                            style={styles.searchInput}
                            placeholder="Search products..."
                            onChangeText={(text) => fetchProducts(text)}
                        />
                    </View>
                    {searchLoading ? (
                        <ActivityIndicator style={{ marginTop: 20 }} color={Colors.primary} />
                    ) : (
                        <FlatList
                            data={products}
                            keyExtractor={(item) => String(item.id)}
                            renderItem={({ item }) => (
                                <TouchableOpacity
                                    style={styles.productItem}
                                    onPress={() => handleProductSelect(item)}
                                >
                                    <Text style={styles.productItemName}>{item.product_name}</Text>
                                    <Text style={styles.productItemPrice}>Rs. {item.est_price}</Text>
                                </TouchableOpacity>
                            )}
                        />
                    )}
                </View>
            </Modal>

            {/* City Modal */}
            <Modal visible={cityModalVisible} animationType="slide">
                <View style={styles.modalContainer}>
                    <View style={styles.modalHeader}>
                        <Text style={styles.modalTitle}>Select City</Text>
                        <TouchableOpacity onPress={() => setCityModalVisible(false)}><X size={22} color={Colors.text} /></TouchableOpacity>
                    </View>
                    <View style={styles.searchBar}>
                        <Search size={18} color={Colors.textSecondary} />
                        <TextInput
                            style={styles.searchInput}
                            placeholder="Search City..."
                            value={citySearchQuery}
                            onChangeText={setCitySearchQuery}
                        />
                    </View>
                    <FlatList
                        data={filteredCities}
                        keyExtractor={(item) => String(item.city_id)}
                        renderItem={({ item }) => (
                            <TouchableOpacity style={styles.listItem} onPress={() => handleCitySelect(item)}>
                                <Text style={styles.listItemText}>{item.city_name}</Text>
                            </TouchableOpacity>
                        )}
                    />
                </View>
            </Modal>

            {/* Zone Modal */}
            <Modal visible={zoneModalVisible} animationType="slide">
                <View style={styles.modalContainer}>
                    <View style={styles.modalHeader}>
                        <Text style={styles.modalTitle}>Select Zone</Text>
                        <TouchableOpacity onPress={() => setZoneModalVisible(false)}><X size={22} color={Colors.text} /></TouchableOpacity>
                    </View>
                    <FlatList
                        data={zones}
                        keyExtractor={(item) => String(item.zone_id)}
                        renderItem={({ item }) => (
                            <TouchableOpacity style={styles.listItem} onPress={() => handleZoneSelect(item)}>
                                <Text style={styles.listItemText}>{item.zone_name}</Text>
                            </TouchableOpacity>
                        )}
                    />
                </View>
            </Modal>

            {/* Area Modal */}
            <Modal visible={areaModalVisible} animationType="slide">
                <View style={styles.modalContainer}>
                    <View style={styles.modalHeader}>
                        <Text style={styles.modalTitle}>Select Area</Text>
                        <TouchableOpacity onPress={() => setAreaModalVisible(false)}><X size={22} color={Colors.text} /></TouchableOpacity>
                    </View>
                    <FlatList
                        data={areas}
                        keyExtractor={(item) => String(item.area_id)}
                        renderItem={({ item }) => (
                            <TouchableOpacity style={styles.listItem} onPress={() => handleAreaSelect(item)}>
                                <Text style={styles.listItemText}>{item.area_name}</Text>
                            </TouchableOpacity>
                        )}
                    />
                </View>
            </Modal>

            {/* Logistics Provider Modal */}
            <Modal
                visible={providerModalVisible}
                animationType="slide"
                transparent={true}
                onRequestClose={() => setProviderModalVisible(false)}
            >
                <View style={styles.bottomSheetOverlay}>
                    <View style={styles.bottomSheetContainer}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Select Logistics Partner</Text>
                            <TouchableOpacity onPress={() => setProviderModalVisible(false)}>
                                <X size={22} color={Colors.text} />
                            </TouchableOpacity>
                        </View>
                        <FlatList
                            data={[
                                { id: 'pathao', name: 'Pathao Parcel' },
                                { id: 'pickdrop', name: 'Pick & Drop' },
                                { id: 'ncm', name: 'Nepal Can Move (NCM)' },
                                { id: 'local', name: 'Local' },
                                { id: 'self', name: 'Self Delivered' }
                            ]}
                            keyExtractor={(item) => item.id}
                            renderItem={({ item }) => (
                                <TouchableOpacity
                                    style={styles.modalItem}
                                    onPress={() => {
                                        setCourierProvider(item.id);
                                        setProviderModalVisible(false);
                                    }}
                                >
                                    <Text style={[styles.modalItemText, courierProvider === item.id && styles.selectedItemText]}>
                                        {item.name}
                                    </Text>
                                    {courierProvider === item.id && <Check size={18} color={Colors.primary} />}
                                </TouchableOpacity>
                            )}
                        />
                    </View>
                </View>
            </Modal>

            {/* Pick & Drop Branch Modal */}
            <Modal visible={pickdropBranchModalVisible} animationType="slide">
                <View style={styles.modalContainer}>
                    <View style={styles.modalHeader}>
                        <Text style={styles.modalTitle}>Select P&D Branch</Text>
                        <TouchableOpacity onPress={() => setPickdropBranchModalVisible(false)}><X size={22} color={Colors.text} /></TouchableOpacity>
                    </View>
                    <FlatList
                        data={pickdropBranches}
                        keyExtractor={(item, index) => index.toString()}
                        renderItem={({ item }) => (
                            <TouchableOpacity style={styles.listItem} onPress={() => handlePickdropBranchSelect(item)}>
                                <Text style={styles.listItemText}>{item.branch_name || item.name}</Text>
                            </TouchableOpacity>
                        )}
                    />
                </View>
            </Modal>

            {/* NCM Branch Modal */}
            <Modal visible={ncmBranchModalVisible} animationType="slide">
                <View style={styles.modalContainer}>
                    <View style={styles.modalHeader}>
                        <Text style={styles.modalTitle}>Select NCM Branch</Text>
                        <TouchableOpacity onPress={() => setNcmBranchModalVisible(false)}><X size={22} color={Colors.text} /></TouchableOpacity>
                    </View>
                    <FlatList
                        data={ncmBranches}
                        keyExtractor={(item, index) => index.toString()}
                        renderItem={({ item }) => (
                            <TouchableOpacity style={styles.listItem} onPress={() => handleNcmBranchSelect(item)}>
                                <View>
                                    <Text style={styles.listItemText}>{item.branch_name || item.name}</Text>
                                    {item.district_name && <Text style={{ fontSize: 12, color: Colors.textSecondary }}>{item.district_name}</Text>}
                                </View>
                            </TouchableOpacity>
                        )}
                    />
                </View>
            </Modal>

            {/* Status Selection Modal */}
            <Modal
                visible={statusModalVisible}
                animationType="slide"
                transparent={true}
                onRequestClose={() => setStatusModalVisible(false)}
            >
                <View style={styles.bottomSheetOverlay}>
                    <View style={styles.bottomSheetContainer}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Select Status</Text>
                            <TouchableOpacity onPress={() => setStatusModalVisible(false)}>
                                <X size={22} color={Colors.text} />
                            </TouchableOpacity>
                        </View>
                        <FlatList
                            data={statusOptions}
                            keyExtractor={(item) => item}
                            renderItem={({ item }) => (
                                <TouchableOpacity
                                    style={styles.modalItem}
                                    onPress={() => {
                                        setOrderStatus(item);
                                        setStatusModalVisible(false);
                                    }}
                                >
                                    <Text style={[styles.modalItemText, orderStatus === item && styles.selectedItemText]}>
                                        {item}
                                    </Text>
                                    {orderStatus === item && <Check size={18} color={Colors.primary} />}
                                </TouchableOpacity>
                            )}
                        />
                    </View>
                </View>
            </Modal>

            {/* Payment Status Modal */}
            <Modal
                visible={paymentStatusModalVisible}
                transparent={true}
                animationType="fade"
                onRequestClose={() => setPaymentStatusModalVisible(false)}
            >
                <TouchableOpacity
                    style={styles.modalOverlay}
                    activeOpacity={1}
                    onPress={() => setPaymentStatusModalVisible(false)}
                >
                    <View style={styles.modalContent}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Select Payment Status</Text>
                            <TouchableOpacity onPress={() => setPaymentStatusModalVisible(false)}>
                                <X size={20} color={Colors.text} />
                            </TouchableOpacity>
                        </View>
                        {[
                            { id: 'COD', label: 'Cash on Delivery (COD)', desc: 'Collect payment upon delivery' },
                            { id: 'Prepayment', label: 'Prepayment', desc: 'Paid in advance by customer' }
                        ].map((item) => (
                            <TouchableOpacity
                                key={item.id}
                                style={styles.modalItem}
                                onPress={() => {
                                    setPaymentStatus(item.id as 'COD' | 'Prepayment');
                                    if (item.id === 'COD') setPrepaymentAmount('0');
                                    setPaymentStatusModalVisible(false);
                                }}
                            >
                                <View>
                                    <Text style={[styles.modalItemText, paymentStatus === item.id && styles.selectedItemText]}>
                                        {item.label}
                                    </Text>
                                    <Text style={{ fontSize: 11, color: Colors.textSecondary, marginTop: 2 }}>
                                        {item.desc}
                                    </Text>
                                </View>
                                {paymentStatus === item.id && <Check size={18} color={Colors.primary} />}
                            </TouchableOpacity>
                        ))}
                    </View>
                </TouchableOpacity>
            </Modal>

            {/* Order Type Modal */}
            <Modal
                visible={orderTypeModalVisible}
                transparent={true}
                animationType="fade"
                onRequestClose={() => setOrderTypeModalVisible(false)}
            >
                <TouchableOpacity
                    style={styles.modalOverlay}
                    activeOpacity={1}
                    onPress={() => setOrderTypeModalVisible(false)}
                >
                    <View style={styles.modalContent}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Select Order Type</Text>
                            <TouchableOpacity onPress={() => setOrderTypeModalVisible(false)}>
                                <X size={20} color={Colors.text} />
                            </TouchableOpacity>
                        </View>
                        {['Ads', 'Others'].map((item) => (
                            <TouchableOpacity
                                key={item}
                                style={styles.modalItem}
                                onPress={() => {
                                    setOrderType(item);
                                    setOrderTypeModalVisible(false);
                                }}
                            >
                                <Text style={[styles.modalItemText, orderType === item && styles.selectedItemText]}>
                                    {item}
                                </Text>
                                {orderType === item && <Check size={18} color={Colors.primary} />}
                            </TouchableOpacity>
                        ))}
                    </View>
                </TouchableOpacity>
            </Modal>

            {/* Platform Selection Modal */}
            <Modal
                visible={platformModalVisible}
                transparent
                animationType="fade"
                onRequestClose={() => setPlatformModalVisible(false)}
            >
                <TouchableOpacity
                    style={styles.modalOverlay}
                    activeOpacity={1}
                    onPress={() => setPlatformModalVisible(false)}
                >
                    <View style={styles.modalContent}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Select Platform</Text>
                            <TouchableOpacity onPress={() => setPlatformModalVisible(false)}>
                                <X size={20} color={Colors.text} />
                            </TouchableOpacity>
                        </View>
                        {platformOptions.map((item) => (
                            <TouchableOpacity
                                key={item}
                                style={styles.modalItem}
                                onPress={() => {
                                    setOrderPlatform(item);
                                    if (item === 'Others') {
                                        setOrderPageName('Others');
                                        setOrderPageId('Others');
                                    }
                                    setPlatformModalVisible(false);
                                }}
                            >
                                <Text style={[styles.modalItemText, orderPlatform === item && styles.selectedItemText]}>
                                    {item}
                                </Text>
                                {orderPlatform === item && <Check size={18} color={Colors.primary} />}
                            </TouchableOpacity>
                        ))}
                    </View>
                </TouchableOpacity>
            </Modal>

            {/* Page Selection Modal */}
            <Modal
                visible={pageModalVisible}
                transparent
                animationType="fade"
                onRequestClose={() => setPageModalVisible(false)}
            >
                <TouchableOpacity
                    style={styles.modalOverlay}
                    activeOpacity={1}
                    onPress={() => setPageModalVisible(false)}
                >
                    <View style={styles.modalContent}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Select Page</Text>
                            <TouchableOpacity onPress={() => setPageModalVisible(false)}>
                                <X size={20} color={Colors.text} />
                            </TouchableOpacity>
                        </View>
                        <ScrollView style={{ maxHeight: 300 }}>
                            {connectedPages
                                .filter(p => !orderPlatform || orderPlatform === 'Others' || (p.platform && p.platform.toLowerCase() === orderPlatform.toLowerCase()))
                                .map((page) => (
                                    <TouchableOpacity
                                        key={page.id || page.page_id || page.page_name}
                                        style={styles.modalItem}
                                        onPress={() => {
                                            setOrderPageName(page.page_name || page.page_id);
                                            setOrderPageId(page.page_id || page.id || page.page_name);
                                            setPageModalVisible(false);
                                        }}
                                    >
                                        <Text style={[styles.modalItemText, orderPageName === page.page_name && styles.selectedItemText]}>
                                            {page.page_name || page.page_id}
                                        </Text>
                                        {orderPageName === page.page_name && <Check size={18} color={Colors.primary} />}
                                    </TouchableOpacity>
                                ))}
                            {connectedPages.length === 0 && (
                                <TouchableOpacity
                                    style={styles.modalItem}
                                    onPress={() => {
                                        setOrderPageName('Others');
                                        setPageModalVisible(false);
                                    }}
                                >
                                    <Text style={styles.modalItemText}>Others</Text>
                                </TouchableOpacity>
                            )}
                        </ScrollView>
                    </View>
                </TouchableOpacity>
            </Modal>
        </View>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#F8FAFC',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: Spacing.m,
        paddingVertical: Spacing.s,
        backgroundColor: Colors.white,
        borderBottomWidth: 1,
        borderBottomColor: '#E2E8F0',
    },
    backButton: {
        padding: 4,
    },
    headerTitle: {
        fontSize: 18,
        fontWeight: 'bold',
        color: Colors.text,
    },
    content: {
        flex: 1,
    },
    contentContainer: {
        paddingHorizontal: 12,
        paddingTop: 10,
        paddingBottom: 20,
    },

    // 1. TOP SOURCE SECTION
    topSourceSection: {
        backgroundColor: Colors.white,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: '#E2E8F0',
        marginBottom: 8,
        overflow: 'hidden',
    },
    topSourceHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 12,
        paddingVertical: 9,
        backgroundColor: '#F8FAFC',
    },
    topSourceSummary: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
        marginRight: 8,
    },
    topSourceTag: {
        fontSize: 10,
        fontWeight: '800',
        color: Colors.primary,
        backgroundColor: '#EEF2FF',
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        marginRight: 8,
        letterSpacing: 0.5,
    },
    topSourceSummaryText: {
        fontSize: 12,
        fontWeight: '600',
        color: '#475569',
        flex: 1,
    },
    topSourceChevron: {
        padding: 2,
    },
    topSourceFieldsRow: {
        flexDirection: 'row',
        gap: 6,
        padding: 10,
        backgroundColor: Colors.white,
        borderTopWidth: 1,
        borderTopColor: '#F1F5F9',
    },

    // COMPACT COMMON LAYOUT
    compactField: {
        marginBottom: 8,
    },
    compactRow: {
        flexDirection: 'row',
        gap: 8,
        marginBottom: 8,
    },
    compactLabel: {
        fontSize: 11,
        fontWeight: '700',
        color: '#475569',
        marginBottom: 3,
        textTransform: 'uppercase',
        letterSpacing: 0.3,
    },
    requiredAsterisk: {
        color: '#EF4444',
    },
    compactInputContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.white,
        borderWidth: 1,
        borderColor: '#CBD5E1',
        borderRadius: 8,
        paddingHorizontal: 10,
        height: 40,
    },
    compactInput: {
        flex: 1,
        marginLeft: 6,
        color: Colors.text,
        fontSize: 14,
        fontWeight: '500',
        paddingVertical: 0,
    },
    compactMultiline: {
        paddingTop: 8,
        paddingBottom: 8,
        alignItems: 'flex-start',
    },
    compactDropdown: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: Colors.white,
        borderWidth: 1,
        borderColor: '#CBD5E1',
        borderRadius: 8,
        paddingHorizontal: 10,
        height: 40,
    },
    compactDropdownText: {
        flex: 1,
        fontSize: 13,
        color: Colors.text,
        fontWeight: '500',
    },
    disabledButton: {
        backgroundColor: '#F1F5F9',
        borderColor: '#E2E8F0',
    },

    // ORDER ITEMS COMPACT
    compactSection: {
        marginBottom: 8,
        backgroundColor: Colors.white,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: '#E2E8F0',
        padding: 10,
    },
    compactSectionHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 8,
    },
    compactSectionTitle: {
        fontSize: 13,
        fontWeight: '700',
        color: Colors.text,
        textTransform: 'uppercase',
        letterSpacing: 0.4,
    },
    compactAddButton: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#EEF2FF',
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: '#E0E7FF',
    },
    compactAddText: {
        color: Colors.primary,
        fontSize: 12,
        fontWeight: '700',
        marginLeft: 4,
    },
    compactItemCard: {
        backgroundColor: '#F8FAFC',
        borderRadius: 8,
        padding: 8,
        marginBottom: 8,
        borderWidth: 1,
        borderColor: '#E2E8F0',
    },
    compactProductSelect: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: Colors.white,
        borderWidth: 1,
        borderColor: '#CBD5E1',
        borderRadius: 6,
        paddingHorizontal: 10,
        height: 38,
        marginBottom: 6,
    },
    compactProductText: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.text,
        flex: 1,
        marginRight: 6,
    },
    compactItemRow: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 6,
    },
    compactSubLabel: {
        fontSize: 10,
        fontWeight: '700',
        color: '#64748B',
        marginBottom: 2,
        textTransform: 'uppercase',
    },
    compactItemInput: {
        backgroundColor: Colors.white,
        borderWidth: 1,
        borderColor: '#CBD5E1',
        borderRadius: 6,
        height: 36,
        paddingHorizontal: 8,
        paddingVertical: 0,
        fontSize: 13,
        fontWeight: '600',
        color: Colors.text,
        textAlign: 'center',
    },
    compactItemTotalContainer: {
        backgroundColor: '#F1F5F9',
        borderWidth: 1,
        borderColor: '#E2E8F0',
        borderRadius: 6,
        height: 36,
        justifyContent: 'center',
        alignItems: 'flex-end',
        paddingHorizontal: 8,
    },
    compactItemTotalText: {
        fontSize: 12,
        fontWeight: '700',
        color: Colors.primary,
    },
    compactRemoveButton: {
        height: 36,
        width: 36,
        backgroundColor: '#FEE2E2',
        borderRadius: 6,
        justifyContent: 'center',
        alignItems: 'center',
    },

    // SUGGESTION
    suggestionContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 4,
        paddingHorizontal: 8,
        paddingVertical: 4,
        backgroundColor: '#EEF2FF',
        borderRadius: 6,
        borderWidth: 1,
        borderColor: '#E0E7FF',
    },
    suggestionTitle: {
        fontSize: 10,
        fontWeight: '800',
        color: Colors.primary,
        textTransform: 'uppercase',
        marginRight: 4,
    },
    suggestionText: {
        flex: 1,
        fontSize: 11,
        color: Colors.primary,
        fontStyle: 'italic',
    },

    // LOGISTICS
    logisticsContainer: {
        backgroundColor: '#F8FAFC',
        borderRadius: 10,
        borderWidth: 1,
        borderColor: '#E2E8F0',
        padding: 10,
        marginBottom: 8,
    },
    logisticsHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 8,
        paddingBottom: 6,
        borderBottomWidth: 1,
        borderBottomColor: 'rgba(0,0,0,0.05)',
    },
    logisticsHeaderTitle: {
        fontSize: 13,
        fontWeight: '800',
        color: Colors.primary,
        marginLeft: 6,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },

    // TOTAL AMOUNT CARD
    totalCard: {
        backgroundColor: Colors.white,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: '#E2E8F0',
        padding: 12,
        marginTop: 4,
        marginBottom: 10,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.05,
        shadowRadius: 3,
        elevation: 1,
    },
    totalRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 4,
    },
    totalSubText: {
        fontSize: 12,
        color: '#64748B',
        fontWeight: '500',
    },
    totalSubVal: {
        fontSize: 12,
        color: '#334155',
        fontWeight: '600',
    },
    totalDivider: {
        height: 1,
        backgroundColor: '#E2E8F0',
        marginVertical: 6,
    },
    totalMainRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    totalMainLabel: {
        fontSize: 13,
        fontWeight: '800',
        color: '#0F172A',
        textTransform: 'uppercase',
    },
    totalMainVal: {
        fontSize: 18,
        fontWeight: '900',
        color: Colors.primary,
    },
    prepaidBadge: {
        backgroundColor: '#DCFCE7',
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        alignSelf: 'flex-start',
        marginTop: 2,
    },
    prepaidBadgeText: {
        fontSize: 9,
        fontWeight: '800',
        color: '#15803D',
        letterSpacing: 0.5,
    },

    // FOOTER
    footer: {
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        backgroundColor: Colors.white,
        borderTopWidth: 1,
        borderTopColor: '#E2E8F0',
        paddingHorizontal: 12,
        paddingTop: 10,
        flexDirection: 'row',
        gap: 8,
    },
    cancelButton: {
        flex: 1,
        paddingVertical: 11,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: '#CBD5E1',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#F8FAFC',
    },
    cancelButtonText: {
        fontSize: 14,
        fontWeight: '600',
        color: '#475569',
    },
    createButton: {
        flex: 2,
        paddingVertical: 11,
        borderRadius: 8,
        backgroundColor: Colors.primary,
        alignItems: 'center',
        justifyContent: 'center',
    },
    createButtonText: {
        fontSize: 14,
        fontWeight: '700',
        color: Colors.white,
    },

    // MODALS
    modalContainer: {
        flex: 1,
        backgroundColor: Colors.background,
        marginTop: 50,
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
        padding: Spacing.m,
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: Spacing.m,
    },
    modalTitle: {
        fontSize: 16,
        fontWeight: 'bold',
        color: Colors.text,
    },
    searchBar: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.white,
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: Radius.m,
        paddingHorizontal: Spacing.s,
        height: 40,
        marginBottom: Spacing.m,
    },
    searchInput: {
        flex: 1,
        marginLeft: Spacing.s,
        fontSize: 14,
        color: Colors.text,
    },
    productItem: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: '#F1F5F9',
    },
    productItemName: {
        fontSize: 14,
        fontWeight: '500',
        color: Colors.text,
    },
    productItemPrice: {
        fontSize: 13,
        fontWeight: '700',
        color: Colors.primary,
    },
    listItem: {
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: '#F1F5F9',
    },
    listItemText: {
        fontSize: 14,
        color: Colors.text,
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'center',
        padding: 20,
    },
    modalContent: {
        backgroundColor: '#FFFFFF',
        borderRadius: 14,
        padding: 16,
        maxHeight: '80%',
    },
    bottomSheetOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'flex-end',
    },
    bottomSheetContainer: {
        backgroundColor: Colors.white,
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
        padding: 16,
        maxHeight: '65%',
    },
    modalItem: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: '#F1F5F9',
    },
    modalItemText: {
        fontSize: 14,
        color: '#1F2937',
    },
    selectedItemText: {
        color: Colors.primary,
        fontWeight: 'bold',
    },
});

export default CreateOrderScreen;
