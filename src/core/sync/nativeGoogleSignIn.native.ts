import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';
import { Platform } from 'react-native';

import { getDefaultGoogleClientIds, GOOGLE_DRIVE_SCOPES } from './googleDriveBackup';

export type NativeGoogleSignInResult = {
  accessToken: string;
  email: string | null;
};

let configuredWebClientId: string | null = null;

function resolveWebClientId(webClientId?: string): string {
  const id = (webClientId ?? getDefaultGoogleClientIds().webClientId).trim();
  if (!id) {
    throw new Error(
      'Google Web Client ID is missing. Add the Web OAuth client ID in Google Drive Backup settings.',
    );
  }
  return id;
}

function ensureConfigured(webClientId?: string): void {
  const id = resolveWebClientId(webClientId);
  if (configuredWebClientId === id) return;
  GoogleSignin.configure({
    webClientId: id,
    scopes: GOOGLE_DRIVE_SCOPES,
  });
  configuredWebClientId = id;
}

function isDeveloperError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return /DEVELOPER_ERROR|code\s*[:=]?\s*10\b/i.test(String(err));
  }
  const error = err as { code?: unknown; message?: unknown };
  return (
    /DEVELOPER_ERROR/i.test(String(error.code ?? '')) ||
    /DEVELOPER_ERROR/i.test(String(error.message ?? '')) ||
    /code\s*[:=]?\s*10\b/i.test(String(error.message ?? ''))
  );
}

export function isNativeGoogleSignInSupported(): boolean {
  return Platform.OS === 'android';
}

export async function nativeGoogleSignIn(
  webClientId?: string,
): Promise<NativeGoogleSignInResult | null> {
  ensureConfigured(webClientId);

  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (response.type !== 'success') {
      return null;
    }
    const tokens = await GoogleSignin.getTokens();
    if (!tokens.accessToken) {
      throw new Error('Google Sign-In succeeded but did not return a Drive access token.');
    }
    return {
      accessToken: tokens.accessToken,
      email: response.data.user.email ?? null,
    };
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === statusCodes.SIGN_IN_CANCELLED) {
      return null;
    }
    if (isDeveloperError(err)) {
      throw new Error(
        'Google Sign-In configuration error (DEVELOPER_ERROR 10). Register this build’s Play App Signing SHA-1 for com.svkarthi.dailyutility in Google Cloud and use the Web Client ID.',
      );
    }
    throw err instanceof Error ? err : new Error('Google Sign-In failed');
  }
}

export async function nativeGoogleSignOut(): Promise<void> {
  try {
    await GoogleSignin.signOut();
  } catch {
    // Ignore sign-out errors when not currently signed in
  }
}
