import type { AppDispatch, RootState } from '../store';
import { hydrateSecureSession } from '../store/settingsSlice';
import { SECURE_GOOGLE_TOKEN_KEY, SECURE_PIN_KEY } from './secureKeys';
import { getSecureItem, readSecureItem } from './secureStorage';

/**
 * Restores secrets from OS secure storage into Redux state, preserving whether
 * reading the App Lock PIN failed vs succeeded with no stored PIN.
 */
export async function restoreSecureSession(
  _getState: () => RootState,
  dispatch: AppDispatch,
): Promise<void> {
  const [pinResult, storedToken] = await Promise.all([
    typeof readSecureItem === 'function'
      ? readSecureItem(SECURE_PIN_KEY)
      : getSecureItem(SECURE_PIN_KEY).then((value) => ({ status: 'ok' as const, value })),
    getSecureItem(SECURE_GOOGLE_TOKEN_KEY),
  ]);

  if (pinResult.status === 'error') {
    dispatch(
      hydrateSecureSession({
        fallbackPin: null,
        pinStatus: 'error',
        googleAccessToken: storedToken,
      }),
    );
    return;
  }

  dispatch(
    hydrateSecureSession({
      fallbackPin: pinResult.value,
      pinStatus: pinResult.value ? 'loaded' : 'missing',
      googleAccessToken: storedToken,
    }),
  );
}
