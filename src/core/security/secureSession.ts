import type { AppDispatch, RootState } from '../store';
import { hydrateSecureSession } from '../store/settingsSlice';
import { SECURE_GOOGLE_TOKEN_KEY, SECURE_PIN_KEY } from './secureKeys';
import { getSecureItem, setSecureItem } from './secureStorage';

/**
 * Restores secrets from OS secure storage and migrates any legacy plaintext
 * values that were previously persisted in AsyncStorage by redux-persist.
 */
export async function restoreSecureSession(
  getState: () => RootState,
  dispatch: AppDispatch,
): Promise<void> {
  const [storedPin, storedToken] = await Promise.all([
    getSecureItem(SECURE_PIN_KEY),
    getSecureItem(SECURE_GOOGLE_TOKEN_KEY),
  ]);
  const state = getState();
  const legacyPin = state.settings?.security?.fallbackPin ?? null;
  const legacyToken = state.settings?.googleDrive?.accessToken ?? null;

  if (!storedPin && legacyPin) {
    await setSecureItem(SECURE_PIN_KEY, legacyPin);
  }
  if (!storedToken && legacyToken) {
    await setSecureItem(SECURE_GOOGLE_TOKEN_KEY, legacyToken);
  }

  dispatch(
    hydrateSecureSession({
      fallbackPin: storedPin ?? legacyPin ?? null,
      googleAccessToken: storedToken ?? legacyToken ?? null,
    }),
  );
}
