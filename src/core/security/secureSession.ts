import type { AppDispatch, RootState } from '../store';
import { hydrateSecureSession } from '../store/settingsSlice';
import { SECURE_GOOGLE_TOKEN_KEY, SECURE_PIN_KEY } from './secureKeys';
import { getSecureItem } from './secureStorage';

/**
 * Restores secrets from OS secure storage into Redux state.
 */
export async function restoreSecureSession(
  _getState: () => RootState,
  dispatch: AppDispatch,
): Promise<void> {
  const [storedPin, storedToken] = await Promise.all([
    getSecureItem(SECURE_PIN_KEY),
    getSecureItem(SECURE_GOOGLE_TOKEN_KEY),
  ]);

  dispatch(
    hydrateSecureSession({
      fallbackPin: storedPin,
      googleAccessToken: storedToken,
    }),
  );
}
