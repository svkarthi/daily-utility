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

/**
 * Checks whether the OS has any device-level lock enrolled (device PIN/pattern/passcode or biometrics)
 * that can authenticate a user when the app's saved PIN is missing or unreadable.
 */
export async function canUseDeviceCredentialRecovery(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    if (typeof LocalAuthentication.getEnrolledLevelAsync === 'function') {
      const level = await LocalAuthentication.getEnrolledLevelAsync();
      const noneLevel = LocalAuthentication.SecurityLevel?.NONE ?? 0;
      return level !== noneLevel;
    }
    return await canUseBiometricAuth();
  } catch {
    return false;
  }
}

export async function promptDeviceCredentialRecovery(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const res = await LocalAuthentication.authenticateAsync({
      promptMessage: 'Verify device passcode to unlock Daily Utility',
      cancelLabel: 'Cancel',
      disableDeviceFallback: false,
    });
    return res.success;
  } catch {
    return false;
  }
}
