import { MaterialCommunityIcons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { BottomSheetModal } from '../components/BottomSheetModal';
import { GoogleDriveBackupCard } from '../components/GoogleDriveBackupCard';
import { useToast } from '../components/ToastProvider';
import { AppButton, AppText, Card, Chip, useBottomInset } from '../components/ui';
import { isMonitoringEnabled } from '../monitoring/sentry';
import { canUseBiometricAuth } from '../security/biometricAuth';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import {
  setAppLock,
  setMapApp,
  setThemeMode,
  type MapAppPreference,
} from '../store/settingsSlice';
import { radius, spacing, useTheme, type ThemeMode } from '../theme';

export default function SettingsScreen() {
  const dispatch = useAppDispatch();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const bottomInset = useBottomInset();

  const appVersion = Constants.expoConfig?.version ?? '1.8.2';

  const mapApp = useAppSelector((s) => s.settings.mapApp);
  const themeMode = useAppSelector((s) => s.settings.themeMode);
  const security = useAppSelector((s) => s.settings.security);

  const [lockSheetOpen, setLockSheetOpen] = useState(false);
  const [pinDraft, setPinDraft] = useState('');

  const handleSelectTheme = (mode: ThemeMode) => {
    dispatch(setThemeMode(mode));
    showToast(`Theme set to ${mode}`, 'info');
  };

  const handleSelectMapApp = (pref: MapAppPreference) => {
    dispatch(setMapApp(pref));
    showToast(pref === 'google' ? 'Using Google Maps' : 'Using system default maps', 'info');
  };

  const handleEnableLock = async () => {
    const cleanPin = pinDraft.trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      showToast('Enter a 4-digit numeric PIN', 'error');
      return;
    }
    const bioAvailable = await canUseBiometricAuth();
    dispatch(setAppLock({ lockEnabled: true, fallbackPin: cleanPin }));
    setPinDraft('');
    setLockSheetOpen(false);
    showToast(
      bioAvailable
        ? 'App Lock enabled (Biometrics + 4-digit PIN)'
        : 'App Lock enabled (4-digit PIN)',
      'success',
    );
  };

  const handleDisableLock = () => {
    dispatch(setAppLock({ lockEnabled: false, fallbackPin: null }));
    showToast('App Lock disabled', 'info');
  };

  const lockEnabled = Boolean(security?.lockEnabled);

  return (
    <ScrollView
      contentContainerStyle={[
        styles.container,
        { backgroundColor: colors.bg, paddingBottom: bottomInset },
      ]}
    >
      {/* Theme */}
      <Card style={styles.section}>
        <AppText bold size={16} color={colors.primaryDark}>
          Appearance
        </AppText>
        <AppText size={13} color={colors.muted}>
          Switch between System, Light, and Dark themes across all sub-apps.
        </AppText>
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
      </Card>

      {/* Privacy & Biometric App Lock */}
      <Card style={styles.section}>
        <View style={styles.rowBetween}>
          <AppText bold size={16} color={colors.primaryDark}>
            Privacy &amp; Biometric Lock
          </AppText>
          <Chip
            label={lockEnabled ? 'Protected' : 'Unlocked'}
            icon={lockEnabled ? 'shield-lock-outline' : 'lock-open-outline'}
            color={lockEnabled ? colors.success : colors.muted}
            bg={lockEnabled ? colors.successBg : colors.surface}
          />
        </View>
        <AppText size={13} color={colors.muted}>
          Protect your scanned IDs, payment screenshots, PDFs, and saved locations with Fingerprint
          / Face ID and a 4-digit backup PIN whenever the app opens.
        </AppText>
        {lockEnabled ? (
          <AppButton
            label="Disable App Lock"
            icon="lock-open-variant-outline"
            variant="secondary"
            onPress={handleDisableLock}
          />
        ) : (
          <AppButton
            label="Enable Biometric / PIN Lock"
            icon="fingerprint"
            variant="secondary"
            onPress={() => setLockSheetOpen(true)}
          />
        )}
      </Card>

      {/* Navigation App */}
      <Card style={styles.section}>
        <AppText bold size={16} color={colors.primaryDark}>
          Navigation App
        </AppText>
        <AppText size={13} color={colors.muted}>
          Choose how Saved Places opens turn-by-turn directions.
        </AppText>
        <View style={styles.chipRow}>
          <Chip
            label="Google Maps"
            icon="google-maps"
            active={mapApp === 'google'}
            onPress={() => handleSelectMapApp('google')}
          />
          <Chip
            label="System Default"
            icon="map-outline"
            active={mapApp === 'system'}
            onPress={() => handleSelectMapApp('system')}
          />
        </View>
      </Card>

      {/* Google Drive Private Backup (Free) */}
      <GoogleDriveBackupCard />

      {/* Android Widgets, Quick Settings & Diagnostics */}
      <Card style={styles.section}>
        <AppText bold size={16} color={colors.primaryDark}>
          Android Quick Shortcuts &amp; Diagnostics
        </AppText>
        <View style={styles.diagRow}>
          <MaterialCommunityIcons name="cellphone-screenshot" size={18} color={colors.primary} />
          <AppText size={13} color={colors.muted} style={styles.flex}>
            Swipe down Android Quick Settings → Edit tiles → drag “Snap Screenshot” to capture your
            screen directly into Snap Vault, or use Share → “Save to Snap Vault” from any system
            screenshot.
          </AppText>
        </View>
        <View style={styles.diagRow}>
          <MaterialCommunityIcons name="widgets-outline" size={18} color={colors.primary} />
          <AppText size={13} color={colors.muted} style={styles.flex}>
            Long-press your Android home screen → Widgets → Daily Utility → “Pin Current Spot” for
            1-tap GPS capture.
          </AppText>
        </View>
        <View style={styles.diagRow}>
          <MaterialCommunityIcons name="file-pdf-box" size={18} color={colors.primary} />
          <AppText size={13} color={colors.muted} style={styles.flex}>
            Tap any PDF in WhatsApp, Gmail, or Files → Open with “Daily Utility PDF Reader” to read,
            search, bookmark, or split it offline.
          </AppText>
        </View>
        <View style={styles.diagRow}>
          <MaterialCommunityIcons name="shield-check-outline" size={18} color={colors.primary} />
          <AppText size={13} color={colors.muted} style={styles.flex}>
            Crash monitoring (Sentry):{' '}
            {isMonitoringEnabled() ? 'Active' : 'Ready (set EXPO_PUBLIC_SENTRY_DSN)'}
          </AppText>
        </View>
        <AppText size={12} color={colors.muted}>
          Daily Utility v{appVersion} · Modular React Native &amp; Expo Suite
        </AppText>
      </Card>

      {/* Setup App Lock Sheet */}
      <BottomSheetModal
        visible={lockSheetOpen}
        title="Set Up App Lock"
        subtitle="Set a 4-digit PIN. On mobile devices with Fingerprint or Face ID enrolled, biometrics will be prompted automatically first."
        onClose={() => setLockSheetOpen(false)}
      >
        <View style={styles.field}>
          <AppText size={12} bold color={colors.primaryDark}>
            4-Digit Backup PIN
          </AppText>
          <TextInput
            value={pinDraft}
            onChangeText={(txt) => setPinDraft(txt.replace(/\D/g, '').slice(0, 4))}
            placeholder="e.g., 2580"
            placeholderTextColor={colors.muted}
            keyboardType="number-pad"
            maxLength={4}
            secureTextEntry
            style={[
              styles.input,
              { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
            ]}
          />
        </View>
        <AppButton
          label="Enable Lock"
          icon="shield-check-outline"
          disabled={pinDraft.length !== 4}
          onPress={() => void handleEnableLock()}
        />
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
  section: { gap: spacing.sm },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: 4,
  },
  diagRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  field: { gap: 5 },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
});
