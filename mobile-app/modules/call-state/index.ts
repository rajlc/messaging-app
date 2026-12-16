import { requireOptionalNativeModule } from 'expo-modules-core';

type CallStateNative = {
    setEnabled(enabled: boolean): void;
    isEnabled(): boolean;
};

// null when running in Expo Go / an old build without the native module.
const Native = requireOptionalNativeModule<CallStateNative>('CallState');

export const isCallStateAvailable = !!Native;

export function setCallStateEnabled(enabled: boolean) {
    Native?.setEnabled(enabled);
}

export function isCallStateEnabled(): boolean {
    return Native?.isEnabled() ?? false;
}

