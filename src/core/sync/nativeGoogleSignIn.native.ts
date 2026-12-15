import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { Platform } from 'react-native';

import { GOOGLE_DRIVE_SCOPES } from './googleDriveBackup';

export type NativeGoogleSignInResult = {
  accessToken: string;
  email: string | null;
};

let configured = false;

function ensureConfigured(): void {
  if (configured) return;
  GoogleSignin.configure({
    scopes: GOOGLE_DRIVE_SCOPES,
  });
  configured = true;
}

export function isNativeGoogleSignInSupported(): boolean {
  return Platform.OS === 'android';
}

export async function nativeGoogleSignIn(): Promise<NativeGoogleSignInResult | null> {
  ensureConfigured();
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
}

export async function nativeGoogleSignOut(): Promise<void> {
  try {
    ensureConfigured();
    await GoogleSignin.signOut();
  } catch {
    // Ignore sign-out errors when not currently signed in
  }
}
