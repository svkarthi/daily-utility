export type NativeGoogleSignInResult = {
  accessToken: string;
  email: string | null;
};

export function isNativeGoogleSignInSupported(): boolean {
  return false;
}

export async function nativeGoogleSignIn(
  _webClientId?: string,
): Promise<NativeGoogleSignInResult | null> {
  return null;
}

export async function nativeGoogleSignOut(): Promise<void> {
  // No-op on web
}
