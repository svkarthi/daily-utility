import * as LocalAuthentication from 'expo-local-authentication';
import { Platform } from 'react-native';

export async function canUseBiometricAuth(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    if (!hasHardware) return false;
    const isEnrolled = await LocalAuthentication.isEnrolledAsync();
    return isEnrolled;
  } catch {
    return false;
  }
}

export async function promptBiometricUnlock(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const res = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Unlock Daily Utility',
      cancelLabel: 'Use PIN',
      disableDeviceFallback: false,
    });
    return res.success;
  } catch {
    return false;
  }
}
