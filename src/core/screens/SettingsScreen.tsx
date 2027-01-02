import { MaterialCommunityIcons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';

import { BottomSheetModal } from '../components/BottomSheetModal';
import { GoogleDriveBackupCard } from '../components/GoogleDriveBackupCard';
import { useToast } from '../components/ToastProvider';
import { AppButton, AppText, Card, Chip, IconBadge, useBottomInset } from '../components/ui';
import { canUseBiometricAuth } from '../security/biometricAuth';
import { SECURE_PIN_KEY } from '../security/secureKeys';
import { setSecureItem } from '../security/secureStorage';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import {
  setAppLock,
  setMapApp,
  setThemeMode,
  type MapAppPreference,
} from '../store/settingsSlice';
import { radius, spacing, useTheme, type ThemeMode } from '../theme';
import { openStoreReview } from '../utils/reviewPrompt';

export default function SettingsScreen() {
  const dispatch = useAppDispatch();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const bottomInset = useBottomInset();

  const appVersion = Constants.expoConfig?.version ?? '2.4.2';

  const mapApp = useAppSelector((s) => s.settings.mapApp);
  const themeMode = useAppSelector((s) => s.settings.themeMode);
  const security = useAppSelector((s) => s.settings.security);

  const [lockSheetOpen, setLockSheetOpen] = useState(false);
  const [disableSheetOpen, setDisableSheetOpen] = useState(false);
  const [tipsSheetOpen, setTipsSheetOpen] = useState(false);
  const [pinDraft, setPinDraft] = useState('');
  const [disablePin, setDisablePin] = useState('');
  const [disableError, setDisableError] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const setupPinRef = useRef<ComponentRef<typeof TextInput>>(null);
  const disablePinRef = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (!lockSheetOpen) return;
    const t = setTimeout(() => setupPinRef.current?.focus(), 180);
    return () => clearTimeout(t);
  }, [lockSheetOpen]);

  useEffect(() => {
    if (!disableSheetOpen) return;
    const t = setTimeout(() => disablePinRef.current?.focus(), 180);
    return () => clearTimeout(t);
  }, [disableSheetOpen]);

  const handleSelectTheme = (mode: ThemeMode) => {
    dispatch(setThemeMode(mode));
    showToast(`Theme set to ${mode}`, 'info');
  };

  const handleSelectMapApp = (pref: MapAppPreference) => {
    dispatch(setMapApp(pref));
    showToast(pref === 'google' ? 'Using Google Maps' : 'Using default maps', 'info');
  };

  const handleEnableLock = async () => {
    const cleanPin = pinDraft.trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      showToast('Enter a 4-digit PIN', 'error');
      return;
    }
    const persisted = await setSecureItem(SECURE_PIN_KEY, cleanPin);
    if (!persisted) {
      showToast('Could not save PIN securely. App Lock was not enabled.', 'error');
      return;
    }
    const bioAvailable = await canUseBiometricAuth();
    dispatch(setAppLock({ lockEnabled: true, fallbackPin: cleanPin }));
    setPinDraft('');
    setLockSheetOpen(false);
    showToast(
      bioAvailable ? 'App Lock enabled (Biometrics + PIN)' : 'App Lock enabled',
      'success',
    );
  };

  const handleDisableLock = () => {
    dispatch(setAppLock({ lockEnabled: false, fallbackPin: null }));
    setDisablePin('');
    setDisableError(false);
    setDisableSheetOpen(false);
    showToast('App Lock disabled', 'info');
  };

  const lockEnabled = Boolean(security?.lockEnabled);

  const handleToggleLock = (next: boolean) => {
    setShowPin(false);
    if (next) {
      setPinDraft('');
      setLockSheetOpen(true);
    } else {
      setDisablePin('');
      setDisableError(false);
      setDisableSheetOpen(true);
    }
  };

  const handleVerifyDisable = () => {
    if (disablePin === security?.fallbackPin) {
      handleDisableLock();
    } else {
      setDisableError(true);
      setDisablePin('');
    }
  };

  return (
    <ScrollView
      contentContainerStyle={[
        styles.container,
        { backgroundColor: colors.bg, paddingBottom: bottomInset },
      ]}
    >
      {/* Unified Preferences Card */}
      <Card style={styles.groupCard}>
        {/* Theme */}
        <View style={styles.settingBlock}>
          <View style={styles.labelRow}>
            <IconBadge
              icon="palette-outline"
              color={colors.primary}
              bg={colors.surface}
              size={32}
            />
            <AppText semibold size={15} color={colors.text}>
              Theme
            </AppText>
          </View>
          <View style={styles.chipRow}>
            <Chip
              label="System"
              icon="theme-light-dark"
              active={themeMode === 'system'}
              onPress={() => handleSelectTheme('system')}
            />
            <Chip
              label="Light"
              icon="white-balance-sunny"
              active={themeMode === 'light'}
              onPress={() => handleSelectTheme('light')}
            />
            <Chip
              label="Dark"
              icon="weather-night"
              active={themeMode === 'dark'}
              onPress={() => handleSelectTheme('dark')}
            />
          </View>
        </View>

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        {/* Maps */}
        <View style={styles.settingBlock}>
          <View style={styles.labelRow}>
            <IconBadge
              icon="map-marker-outline"
              color={colors.primary}
              bg={colors.surface}
              size={32}
            />
            <AppText semibold size={15} color={colors.text}>
              Navigation
            </AppText>
          </View>
          <View style={styles.chipRow}>
            <Chip
              label="Google Maps"
              icon="google-maps"
              active={mapApp === 'google'}
              onPress={() => handleSelectMapApp('google')}
            />
            <Chip
              label="Default"
              icon="map-outline"
              active={mapApp === 'system'}
              onPress={() => handleSelectMapApp('system')}
            />
          </View>
        </View>

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        {/* App Lock */}
        <View style={styles.switchRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => handleToggleLock(!lockEnabled)}
            style={({ pressed }) => [styles.labelRow, styles.flex, pressed && styles.pressed]}
          >
            <IconBadge
              icon={lockEnabled ? 'shield-lock-outline' : 'lock-open-outline'}
              color={lockEnabled ? colors.success : colors.primary}
              bg={lockEnabled ? colors.successBg : colors.surface}
              size={32}
            />
            <View style={styles.flex}>
              <AppText semibold size={15} color={colors.text}>
                App Lock
              </AppText>
              <AppText size={12} color={colors.muted} numberOfLines={1}>
                {lockEnabled ? 'Biometrics & PIN active' : 'Biometrics or 4-digit PIN'}
              </AppText>
            </View>
          </Pressable>
          <Switch
            value={lockEnabled}
            onValueChange={handleToggleLock}
            trackColor={{ false: colors.border, true: colors.primary }}
            thumbColor="#FFFFFF"
          />
        </View>
      </Card>

      {/* Google Drive & Local Backup */}
      <GoogleDriveBackupCard />

      {/* Shortcuts & Tips (collapsed into a clean 1-line row) */}
      <Pressable
        onPress={() => setTipsSheetOpen(true)}
        style={({ pressed }) => pressed && styles.pressed}
      >
        <Card style={styles.linkRow}>
          <View style={styles.labelRow}>
            <IconBadge
              icon="lightning-bolt-outline"
              color={colors.primary}
              bg={colors.surface}
              size={32}
            />
            <AppText semibold size={15} color={colors.text}>
              Shortcuts &amp; Tips
            </AppText>
          </View>
          <MaterialCommunityIcons name="chevron-right" size={20} color={colors.muted} />
        </Card>
      </Pressable>

      {/* Rate Daily Utility */}
      <Pressable
        onPress={() => void openStoreReview()}
        style={({ pressed }) => pressed && styles.pressed}
      >
        <Card style={styles.linkRow}>
          <View style={styles.labelRow}>
            <IconBadge
              icon="star-outline"
              color="#F59E0B"
              bg={colors.surface}
              size={32}
            />
            <AppText semibold size={15} color={colors.text}>
              Rate Daily Utility
            </AppText>
          </View>
          <MaterialCommunityIcons name="chevron-right" size={20} color={colors.muted} />
        </Card>
      </Pressable>

      {/* Version Footer */}
      <AppText size={12} color={colors.muted} style={styles.footer}>
        Daily Utility v{appVersion}
      </AppText>

      {/* Setup App Lock Sheet */}
      <BottomSheetModal
        visible={lockSheetOpen}
        title="Set Up App Lock"
        subtitle="Create a 4-digit PIN. Fingerprint or Face ID will prompt automatically when available."
        onClose={() => {
          setShowPin(false);
          setLockSheetOpen(false);
        }}
      >
        <View style={styles.field}>
          <View style={styles.pinLabelRow}>
            <AppText size={12} bold color={colors.primaryDark}>
              4-Digit PIN
            </AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showPin ? 'Hide PIN' : 'Show PIN'}
              onPress={() => setShowPin((v) => !v)}
              hitSlop={8}
              style={styles.pinEyeBtn}
            >
              <MaterialCommunityIcons
                name={showPin ? 'eye-off-outline' : 'eye-outline'}
                size={16}
                color={colors.primary}
              />
              <AppText size={12} semibold color={colors.primary}>
                {showPin ? 'Hide' : 'Show'}
              </AppText>
            </Pressable>
          </View>
          {/* Transparent input overlays the digit boxes: autofocus and tap-to-focus both work. */}
          <View style={styles.pinInputArea}>
            <View style={styles.pinDotsRow} pointerEvents="none">
              {[0, 1, 2, 3].map((i) => {
                const filled = i < pinDraft.length;
                const active = i === pinDraft.length;
                return (
                  <View
                    key={i}
                    style={[
                      styles.pinBox,
                      {
                        backgroundColor: filled ? colors.primaryBg : colors.inputBg,
                        borderColor: filled || active ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <AppText bold size={20} color={colors.text}>
                      {filled ? (showPin ? pinDraft[i] : '•') : ''}
                    </AppText>
                  </View>
                );
              })}
            </View>
            <TextInput
              ref={setupPinRef}
              value={pinDraft}
              onChangeText={(txt) => setPinDraft(txt.replace(/\D/g, '').slice(0, 4))}
              keyboardType="number-pad"
              maxLength={4}
              secureTextEntry={!showPin}
              autoFocus={lockSheetOpen}
              accessibilityLabel="4-digit PIN"
              style={styles.pinInputOverlay}
            />
          </View>
        </View>
        <AppButton
          label="Enable"
          icon="shield-check-outline"
          disabled={pinDraft.length !== 4}
          onPress={() => void handleEnableLock()}
        />
      </BottomSheetModal>

      {/* Disable App Lock — verify PIN first */}
      <BottomSheetModal
        visible={disableSheetOpen}
        title="Disable App Lock"
        subtitle="Enter your current PIN to disable the lock."
        onClose={() => {
          setShowPin(false);
          setDisableSheetOpen(false);
        }}
      >
        <View style={styles.field}>
          <View style={styles.pinLabelRow}>
            <AppText size={12} bold color={colors.primaryDark}>
              Current PIN
            </AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showPin ? 'Hide PIN' : 'Show PIN'}
              onPress={() => setShowPin((v) => !v)}
              hitSlop={8}
              style={styles.pinEyeBtn}
            >
              <MaterialCommunityIcons
                name={showPin ? 'eye-off-outline' : 'eye-outline'}
                size={16}
                color={colors.primary}
              />
              <AppText size={12} semibold color={colors.primary}>
                {showPin ? 'Hide' : 'Show'}
              </AppText>
            </Pressable>
          </View>
          <View style={styles.pinInputArea}>
            <View style={styles.pinDotsRow} pointerEvents="none">
              {[0, 1, 2, 3].map((i) => {
                const filled = i < disablePin.length;
                const active = i === disablePin.length;
                return (
                  <View
                    key={i}
                    style={[
                      styles.pinBox,
                      {
                        backgroundColor: filled ? colors.primaryBg : colors.inputBg,
                        borderColor: disableError
                          ? colors.danger
                          : filled || active
                            ? colors.primary
                            : colors.border,
                      },
                    ]}
                  >
                    <AppText bold size={20} color={colors.text}>
                      {filled ? (showPin ? disablePin[i] : '•') : ''}
                    </AppText>
                  </View>
                );
              })}
            </View>
            <TextInput
              ref={disablePinRef}
              value={disablePin}
              onChangeText={(txt) => {
                setDisablePin(txt.replace(/\D/g, '').slice(0, 4));
                setDisableError(false);
              }}
              keyboardType="number-pad"
              maxLength={4}
              secureTextEntry={!showPin}
              autoFocus={disableSheetOpen}
              accessibilityLabel="Current PIN"
              style={styles.pinInputOverlay}
            />
          </View>
          {disableError ? (
            <AppText size={12} color={colors.danger} style={styles.errorText}>
              Incorrect PIN — try again
            </AppText>
          ) : null}
        </View>
        <AppButton
          label="Disable"
          icon="shield-off-outline"
          variant="danger"
          disabled={disablePin.length !== 4}
          onPress={handleVerifyDisable}
        />
      </BottomSheetModal>

      {/* Shortcuts & Tips Sheet */}
      <BottomSheetModal
        visible={tipsSheetOpen}
        title="Shortcuts & Tips"
        onClose={() => setTipsSheetOpen(false)}
      >
        <View style={styles.tipRow}>
          <IconBadge
            icon="cellphone-screenshot"
            color={colors.primary}
            bg={colors.surface}
            size={34}
          />
          <View style={styles.flex}>
            <AppText semibold size={14} color={colors.text}>
              Quick Screenshot
            </AppText>
            <AppText size={12} color={colors.muted}>
              Add Snap Screenshot to Quick Settings, or use Share → Snap Vault from any screenshot.
            </AppText>
          </View>
        </View>

        <View style={styles.tipRow}>
          <IconBadge
            icon="widgets-outline"
            color={colors.primary}
            bg={colors.surface}
            size={34}
          />
          <View style={styles.flex}>
            <AppText semibold size={14} color={colors.text}>
              Home Screen Widget
            </AppText>
            <AppText size={12} color={colors.muted}>
              Long-press home screen → Widgets → Daily Utility → Pin Current Spot.
            </AppText>
          </View>
        </View>

        <View style={styles.tipRow}>
          <IconBadge
            icon="file-pdf-box"
            color={colors.primary}
            bg={colors.surface}
            size={34}
          />
          <View style={styles.flex}>
            <AppText semibold size={14} color={colors.text}>
              Open PDFs Anywhere
            </AppText>
            <AppText size={12} color={colors.muted}>
              Open any PDF from WhatsApp, Gmail, or Files with Daily Utility.
            </AppText>
          </View>
        </View>
      </BottomSheetModal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: spacing.md,
    gap: spacing.md,
    flexGrow: 1,
  },
  flex: { flex: 1 },
  groupCard: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 12,
  },
  settingBlock: {
    gap: 10,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  pressed: {
    opacity: 0.85,
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginBottom: spacing.md,
  },
  footer: {
    textAlign: 'center',
    marginTop: 4,
  },
  field: { gap: 8 },
  pinDotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 14,
    paddingVertical: 8,
  },
  errorText: {
    textAlign: 'center',
  },
  pinLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pinEyeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pinBox: {
    width: 48,
    height: 52,
    borderRadius: radius.md,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinInputArea: {
    alignSelf: 'center',
    position: 'relative',
  },
  pinInputOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0,
  },
});
