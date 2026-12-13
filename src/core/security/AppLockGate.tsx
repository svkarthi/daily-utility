import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';

import { AppButton, AppText } from '../components/ui';
import { useAppSelector } from '../store/hooks';
import { radius, spacing, useTheme } from '../theme';
import { canUseBiometricAuth, promptBiometricUnlock } from './biometricAuth';

const BACKGROUND_LOCK_GRACE_MS = 15_000;
const PIN_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'] as const;

export function AppLockGate({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const security = useAppSelector((s) => s.settings.security);
  const lockEnabled = Boolean(security?.lockEnabled);
  const savedPin = security?.fallbackPin ?? null;

  const [locked, setLocked] = useState(lockEnabled);
  const [hasBiometric, setHasBiometric] = useState(false);
  const [pinEntry, setPinEntry] = useState('');
  const [pinError, setPinError] = useState(false);
  const backgroundedAtRef = useRef<number | null>(null);
  const wasLockEnabledRef = useRef(lockEnabled);

  const attemptBiometric = useCallback(async () => {
    const supported = await canUseBiometricAuth();
    setHasBiometric(supported);
    if (!supported) return;
    const ok = await promptBiometricUnlock();
    if (ok) {
      setLocked(false);
      setPinEntry('');
      setPinError(false);
    }
  }, []);

  // Lock on initial mount if lockEnabled is true; don't lock immediately when user just toggles it on in Settings
  useEffect(() => {
    if (!wasLockEnabledRef.current && lockEnabled) {
      wasLockEnabledRef.current = true;
      return;
    }
    wasLockEnabledRef.current = lockEnabled;
    if (!lockEnabled) {
      setLocked(false);
      setPinEntry('');
    }
  }, [lockEnabled]);

  useEffect(() => {
    if (locked && lockEnabled) {
      void attemptBiometric();
    }
  }, [locked, lockEnabled, attemptBiometric]);

  // Re-lock when returning from background after grace period
  useEffect(() => {
    if (!lockEnabled) return;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background') {
        backgroundedAtRef.current = Date.now();
      } else if (nextState === 'active' && backgroundedAtRef.current !== null) {
        const elapsed = Date.now() - backgroundedAtRef.current;
        backgroundedAtRef.current = null;
        if (elapsed >= BACKGROUND_LOCK_GRACE_MS) {
          setPinEntry('');
          setPinError(false);
          setLocked(true);
        }
      }
    });
    return () => sub.remove();
  }, [lockEnabled]);

  const handleDigit = (key: (typeof PIN_KEYS)[number]) => {
    if (key === '') return;
    setPinError(false);
    if (key === 'del') {
      setPinEntry((prev) => prev.slice(0, -1));
      return;
    }
    setPinEntry((prev) => {
      if (prev.length >= 4) return prev;
      const next = prev + key;
      if (next.length === 4) {
        if (savedPin && next === savedPin) {
          setLocked(false);
          return '';
        }
        setPinError(true);
        return '';
      }
      return next;
    });
  };

  if (!lockEnabled || !locked) {
    return <>{children}</>;
  }

  return (
    <View style={[styles.lockScreen, { backgroundColor: colors.heroBg }]}>
      <View style={styles.lockHeader}>
        <View style={[styles.iconCircle, { backgroundColor: colors.heroSurface }]}>
          <MaterialCommunityIcons name="shield-lock-outline" size={34} color={colors.heroAccent} />
        </View>
        <AppText bold size={22} color={colors.heroText}>
          Daily Utility Locked
        </AppText>
        <AppText size={13} color={colors.heroMuted} style={styles.center}>
          {savedPin
            ? 'Unlock with your 4-digit PIN or biometrics to access your places, scans & screenshots.'
            : 'Authenticate to unlock your private suite.'}
        </AppText>
      </View>

      {savedPin ? (
        <>
          <View style={styles.dotsRow}>
            {[0, 1, 2, 3].map((idx) => {
              const filled = pinEntry.length > idx;
              return (
                <View
                  key={idx}
                  style={[
                    styles.dot,
                    {
                      backgroundColor: pinError
                        ? colors.danger
                        : filled
                          ? '#FFFFFF'
                          : 'transparent',
                      borderColor: pinError ? colors.danger : colors.heroAccent,
                    },
                  ]}
                />
              );
            })}
          </View>
          {pinError ? (
            <AppText size={12} bold color="#FCA5A5">
              Incorrect PIN — try again
            </AppText>
          ) : null}

          <View style={styles.keypad}>
            {PIN_KEYS.map((key, idx) => (
              <Pressable
                key={idx}
                disabled={key === ''}
                onPress={() => handleDigit(key)}
                style={({ pressed }) => [
                  styles.key,
                  key !== '' && { backgroundColor: colors.heroSurface },
                  pressed && key !== '' && { opacity: 0.75 },
                ]}
              >
                {key === 'del' ? (
                  <MaterialCommunityIcons name="backspace-outline" size={22} color={colors.heroText} />
                ) : (
                  <AppText bold size={22} color={colors.heroText}>
                    {key}
                  </AppText>
                )}
              </Pressable>
            ))}
          </View>
        </>
      ) : null}

      {hasBiometric ? (
        <AppButton
          label="Unlock with Biometrics"
          icon="fingerprint"
          onPress={() => void attemptBiometric()}
          style={styles.bioBtn}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  lockScreen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.lg,
  },
  lockHeader: {
    alignItems: 'center',
    gap: spacing.xs + 4,
    maxWidth: 320,
  },
  iconCircle: {
    width: 68,
    height: 68,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  center: { textAlign: 'center', lineHeight: 19 },
  dotsRow: {
    flexDirection: 'row',
    gap: 16,
    marginVertical: 4,
  },
  dot: {
    width: 15,
    height: 15,
    borderRadius: 8,
    borderWidth: 2,
  },
  keypad: {
    width: 264,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 14,
  },
  key: {
    width: 74,
    height: 62,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bioBtn: { minWidth: 220 },
});
