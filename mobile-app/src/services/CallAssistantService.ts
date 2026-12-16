import { Platform, PermissionsAndroid, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../api/supabase';
import * as NavigationService from '../navigation/NavigationService';
import {
    isCallStateAvailable,
    setCallStateEnabled,
} from '../../modules/call-state';

const STORAGE_KEY = 'call_assistant_enabled';

export const isCallAssistantSupported = () => Platform.OS === 'android' && isCallStateAvailable;

const getRequiredPermissions = (): any[] => {
    const P = PermissionsAndroid.PERMISSIONS;
    const list: any[] = [P.READ_PHONE_STATE, P.READ_CALL_LOG];
    if (Number(Platform.Version) >= 33) list.push(P.POST_NOTIFICATIONS);
    return list;
};

const hasAllPermissions = async (): Promise<boolean> => {
    for (const p of getRequiredPermissions()) {
        if (!(await PermissionsAndroid.check(p))) return false;
    }
    return true;
};

/** Turn ON: ask permissions, then tell the native receiver to start working. */
export const enableCallAssistant = async (): Promise<{ ok: boolean; reason?: string }> => {
    if (!isCallAssistantSupported()) {
        return { ok: false, reason: 'This build does not include the call module. Install the latest APK.' };
    }
    const result = await PermissionsAndroid.requestMultiple(getRequiredPermissions());
    const granted = Object.values(result).every(s => s === PermissionsAndroid.RESULTS.GRANTED);
    if (!granted) {
        return { ok: false, reason: 'Phone, Call log and Notification permissions are required.' };
    }
    setCallStateEnabled(true);
    await AsyncStorage.setItem(STORAGE_KEY, 'true');
    return { ok: true };
};

export const disableCallAssistant = async () => {
    setCallStateEnabled(false);
    await AsyncStorage.setItem(STORAGE_KEY, 'false');
};

/** Call on app start: keep the native flag in sync with the saved setting + permissions. */
export const syncCallAssistant = async () => {
    if (!isCallAssistantSupported()) return;
    const saved = await AsyncStorage.getItem(STORAGE_KEY);
    const enabled = saved === 'true' && (await hasAllPermissions());
    setCallStateEnabled(enabled);
};

/** Lets the user disable battery optimisation so calls are detected in background. */
export const openBatterySettings = () => {
    if (Platform.OS !== 'android') return;
    Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS').catch(() =>
        Linking.openSettings()
    );
};

/** Handles messagesorders://create-order?phone=... (from the post-call notification). */
export const handleCallDeepLink = async (url: string | null): Promise<boolean> => {
    if (!url || !url.startsWith('messagesorders://create-order')) return false;

    const query = url.split('?')[1] || '';
    const params: Record<string, string> = {};
    query.split('&').forEach(pair => {
        const [k, v] = pair.split('=');
        if (k) params[decodeURIComponent(k)] = decodeURIComponent(v || '');
    });
    const phone = params.phone;
    if (!phone) return false;

    // Best effort: existing customer name by last 10 digits.
    let customerName = '';
    try {
        const clean = phone.replace(/\D/g, '').slice(-10);
        const { data } = await supabase
            .from('orders')
            .select('customer_name')
            .ilike('phone_number', `%${clean}%`)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
        customerName = data?.customer_name || '';
    } catch {
        // ignore lookup errors
    }

    // Navigator may not be ready yet on cold start.
    for (let i = 0; i < 20; i++) {
        if (NavigationService.navigationRef.isReady()) {
            NavigationService.navigate('CreateOrder', { phone, customerName });
            return true;
        }
        await new Promise(r => setTimeout(r, 250));
    }
    return false;
};
