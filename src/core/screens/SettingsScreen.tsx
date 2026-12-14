import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import Constants from 'expo-constants';
import { useState } from 'react';
import {
  ScrollView,
  Share,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import {
  clearAllPdfFiles,
  importPdfFiles,
} from '../../features/pdfreader/store/pdfFilesSlice';
import {
  clearAllPlaces,
  importPlaces,
  replaceAllPlaces,
} from '../../features/places/store/placesSlice';
import { buildGoogleMapsUrl } from '../../features/places/utils/maps';
import {
  clearAllDocuments,
  importDocuments,
} from '../../features/scanner/store/documentsSlice';
import {
  clearAllSnaps,
  importSnaps,
} from '../../features/snaps/store/snapsSlice';
import { parseSuiteBackup, serializeSuiteBackup } from '../backup/suiteBackup';
import { BottomSheetModal, ConfirmSheet } from '../components/BottomSheetModal';
import { GoogleDriveBackupCard } from '../components/GoogleDriveBackupCard';
import { useToast } from '../components/ToastProvider';
import { AppButton, AppText, Card, Chip, useBottomInset } from '../components/ui';
import { captureError, isMonitoringEnabled } from '../monitoring/sentry';
import { canUseBiometricAuth } from '../security/biometricAuth';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import {
  clearCloudSession,
  clearPendingDeletedPlaceIds,
  setAppLock,
  setCloudCredentials,
  setCloudSession,
  setLastSyncedAt,
  setMapApp,
  setThemeMode,
  type MapAppPreference,
} from '../store/settingsSlice';
import {
  isSupabaseConfigured,
  signInWithEmail,
  signUpWithEmail,
  syncPlacesWithCloud,
} from '../sync/supabaseSync';
import { radius, spacing, useTheme, type ThemeMode } from '../theme';

export default function SettingsScreen() {
  const dispatch = useAppDispatch();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const bottomInset = useBottomInset();

  const appVersion = Constants.expoConfig?.version ?? '1.5.0';

  const mapApp = useAppSelector((s) => s.settings.mapApp);
  const themeMode = useAppSelector((s) => s.settings.themeMode);
  const cloudSync = useAppSelector((s) => s.settings.cloudSync);
  const security = useAppSelector((s) => s.settings.security);

  const places = useAppSelector((s) => s.places.items);
  const documents = useAppSelector((s) => s.documents.items);
  const snaps = useAppSelector((s) => s.snaps.items);
  const pdfFiles = useAppSelector((s) => s.pdfFiles.items);
  const storageEngine = useAppSelector((s) => s.places.storageEngine);

  const totalItems = places.length + documents.length + snaps.length + pdfFiles.length;

  // Modals
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [importSheetOpen, setImportSheetOpen] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');
  const [cloudSheetOpen, setCloudSheetOpen] = useState(false);
  const [lockSheetOpen, setLockSheetOpen] = useState(false);
  const [pinDraft, setPinDraft] = useState('');

  // Cloud auth / config local state
  const [supabaseUrl, setSupabaseUrl] = useState(cloudSync.supabaseUrl);
  const [supabaseAnonKey, setSupabaseAnonKey] = useState(cloudSync.supabaseAnonKey);
  const [email, setEmail] = useState(cloudSync.userEmail ?? '');
  const [password, setPassword] = useState('');
  const [cloudBusy, setCloudBusy] = useState(false);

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

  const handleCopyJsonBackup = async () => {
    if (totalItems === 0) {
      showToast('Save at least one item first', 'info');
      return;
    }
    const json = serializeSuiteBackup({ places, documents, snaps, pdfFiles });
    await Clipboard.setStringAsync(json);
    showToast(
      `Copied suite backup (${places.length} places · ${documents.length} docs · ${snaps.length} snaps · ${pdfFiles.length} PDFs)`,
      'success',
    );
  };

  const handleShareTextBackup = async () => {
    if (totalItems === 0) {
      showToast('Save at least one item first', 'info');
      return;
    }

    const blocks: string[] = [];

    if (places.length > 0) {
      const placeLines = places
        .map((p, idx) =>
          [
            `${idx + 1}. ${p.name} (${p.category})`,
            p.person ? `   Person: ${p.person}` : null,
            p.address ? `   Address: ${p.address}` : null,
            p.notes ? `   Notes: ${p.notes}` : null,
            `   Map: ${buildGoogleMapsUrl(p.latitude, p.longitude, p.name)}`,
          ]
            .filter(Boolean)
            .join('\n'),
        )
        .join('\n\n');
      blocks.push(`SAVED PLACES (${places.length})\n${placeLines}`);
    }

    if (documents.length > 0) {
      const docLines = documents
        .map(
          (d, idx) =>
            `${idx + 1}. ${d.title} (${d.category}, ${d.pages.length} ${d.pages.length === 1 ? 'page' : 'pages'})${d.notes ? ` — ${d.notes}` : ''}`,
        )
        .join('\n');
      blocks.push(`SCANNED DOCUMENTS (${documents.length})\n${docLines}`);
    }

    if (snaps.length > 0) {
      const snapLines = snaps
        .map(
          (s, idx) =>
            `${idx + 1}. ${s.title} (${s.collection})${s.tags.length > 0 ? ` [${s.tags.map((t) => `#${t}`).join(' ')}]` : ''}`,
        )
        .join('\n');
      blocks.push(`SNAP VAULT (${snaps.length})\n${snapLines}`);
    }

    try {
      await Share.share({
        title: 'Daily Utility — Suite Summary',
        message: `Daily Utility Backup Summary\n\n${blocks.join('\n\n---\n\n')}`,
      });
    } catch {
      showToast('Share cancelled', 'info');
    }
  };

  const handlePasteFromClipboard = async () => {
    const clip = await Clipboard.getStringAsync();
    if (!clip) {
      showToast('Clipboard is empty', 'info');
      return;
    }
    setImportJsonText(clip);
    showToast('Pasted clipboard contents', 'info');
  };

  const handleImportJson = () => {
    try {
      const {
        places: inPlaces,
        documents: inDocs,
        snaps: inSnaps,
        pdfFiles: inPdfs,
        skippedCount,
      } = parseSuiteBackup(importJsonText);
      const importedTotal = inPlaces.length + inDocs.length + inSnaps.length + inPdfs.length;

      if (importedTotal === 0) {
        showToast('No valid records found in backup JSON', 'error');
        return;
      }
      if (inPlaces.length > 0) dispatch(importPlaces(inPlaces));
      if (inDocs.length > 0) dispatch(importDocuments(inDocs));
      if (inSnaps.length > 0) dispatch(importSnaps(inSnaps));
      if (inPdfs.length > 0) dispatch(importPdfFiles(inPdfs));

      setImportSheetOpen(false);
      setImportJsonText('');
      showToast(
        `Restored ${importedTotal} item${importedTotal === 1 ? '' : 's'}${skippedCount > 0 ? ` (${skippedCount} skipped)` : ''}`,
        'success',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid backup JSON';
      showToast(msg, 'error');
    }
  };

  const handleCloudAuth = async (mode: 'signin' | 'signup') => {
    const cfg = { url: supabaseUrl.trim().replace(/\/+$/, ''), anonKey: supabaseAnonKey.trim() };
    if (!isSupabaseConfigured(cfg)) {
      showToast('Enter a valid Supabase https:// URL and Anon Key', 'error');
      return;
    }
    if (!email.trim() || password.length < 6) {
      showToast('Enter email and password (min 6 chars)', 'error');
      return;
    }

    setCloudBusy(true);
    try {
      dispatch(setCloudCredentials({ supabaseUrl: cfg.url, supabaseAnonKey: cfg.anonKey }));
      if (mode === 'signin') {
        const session = await signInWithEmail(cfg, email, password);
        dispatch(setCloudSession(session));
        setPassword('');
        setCloudSheetOpen(false);
        showToast(`Signed in as ${session.email}`, 'success');
      } else {
        const res = await signUpWithEmail(cfg, email, password);
        if ('confirmationRequired' in res) {
          showToast('Check your email to confirm your account, then Sign In', 'info');
        } else {
          dispatch(setCloudSession(res));
          setPassword('');
          setCloudSheetOpen(false);
          showToast(`Account created for ${res.email}`, 'success');
        }
      }
    } catch (err) {
      captureError(err, 'cloudSync.auth');
      showToast(err instanceof Error ? err.message : 'Cloud sign-in failed', 'error');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleSyncNow = async () => {
    if (!cloudSync.accessToken || !cloudSync.userId || !cloudSync.userEmail) {
      setCloudSheetOpen(true);
      return;
    }
    setCloudBusy(true);
    try {
      const result = await syncPlacesWithCloud(
        { url: cloudSync.supabaseUrl, anonKey: cloudSync.supabaseAnonKey },
        {
          accessToken: cloudSync.accessToken,
          userId: cloudSync.userId,
          email: cloudSync.userEmail,
        },
        places,
        cloudSync.pendingDeletedPlaceIds ?? [],
      );
      dispatch(replaceAllPlaces(result.mergedPlaces));
      dispatch(clearPendingDeletedPlaceIds());
      dispatch(setLastSyncedAt(result.syncedAt));
      showToast(
        `Synced! ↑${result.pushed} pushed · ↓${result.pulled} pulled${result.deleted > 0 ? ` · ✕${result.deleted} deleted` : ''}`,
        'success',
      );
    } catch (err) {
      captureError(err, 'cloudSync.sync');
      showToast(err instanceof Error ? err.message : 'Cloud sync failed', 'error');
    } finally {
      setCloudBusy(false);
    }
  };

  const isSignedIn = Boolean(cloudSync.userEmail && cloudSync.accessToken);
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
            Privacy & Biometric Lock
          </AppText>
          <Chip
            label={lockEnabled ? 'Protected' : 'Unlocked'}
            icon={lockEnabled ? 'shield-lock-outline' : 'lock-open-outline'}
            color={lockEnabled ? colors.success : colors.muted}
            bg={lockEnabled ? colors.successBg : colors.surface}
          />
        </View>
        <AppText size={13} color={colors.muted}>
          Protect your scanned IDs, payment screenshots, and saved locations with Fingerprint / Face
          ID and a 4-digit backup PIN whenever the app opens.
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

      {/* Cloud Sync (Optional Supabase) */}
      <Card style={styles.section}>
        <View style={styles.rowBetween}>
          <AppText bold size={16} color={colors.primaryDark}>
            Cloud Sync (Supabase)
          </AppText>
          <Chip
            label={isSignedIn ? 'Connected' : 'Offline-Only'}
            color={isSignedIn ? colors.success : colors.muted}
            bg={isSignedIn ? colors.successBg : colors.surface}
          />
        </View>
        <AppText size={13} color={colors.muted}>
          {isSignedIn
            ? `Signed in as ${cloudSync.userEmail}${cloudSync.lastSyncedAt ? ` · Last synced ${new Date(cloudSync.lastSyncedAt).toLocaleString()}` : ''}`
            : 'Optional multi-device sync using your own Supabase project (see supabase/schema.sql).'}
        </AppText>
        <View style={styles.buttonStack}>
          {isSignedIn ? (
            <>
              <AppButton
                label={cloudBusy ? 'Syncing...' : 'Sync Now'}
                icon="cloud-sync-outline"
                onPress={() => void handleSyncNow()}
                disabled={cloudBusy}
              />
              <AppButton
                label="Sign Out"
                icon="logout"
                variant="secondary"
                onPress={() => {
                  dispatch(clearCloudSession());
                  showToast('Signed out of cloud sync', 'info');
                }}
              />
            </>
          ) : (
            <AppButton
              label="Connect Cloud Sync"
              icon="cloud-outline"
              variant="secondary"
              onPress={() => setCloudSheetOpen(true)}
            />
          )}
        </View>
      </Card>

      {/* Suite-Wide Database & Backups */}
      <Card style={styles.section}>
        <View style={styles.rowBetween}>
          <AppText bold size={16} color={colors.primaryDark}>
            Suite Database & Backups
          </AppText>
          <Chip
            label={storageEngine === 'sqlite' ? 'SQLite WAL' : 'Browser DB'}
            color={colors.primary}
            bg={colors.primaryBg}
          />
        </View>
        <AppText size={13} color={colors.muted}>
          {places.length} {places.length === 1 ? 'place' : 'places'} · {documents.length}{' '}
          {documents.length === 1 ? 'document' : 'documents'} · {snaps.length}{' '}
          {snaps.length === 1 ? 'snap' : 'snaps'} stored locally. Export a unified JSON backup or
          restore anytime.
        </AppText>
        <View style={styles.buttonStack}>
          <AppButton
            label="Copy Full Suite JSON Backup"
            icon="code-json"
            variant="secondary"
            onPress={() => void handleCopyJsonBackup()}
            disabled={totalItems === 0}
          />
          <AppButton
            label="Import / Restore Suite JSON Backup"
            icon="database-import-outline"
            variant="secondary"
            onPress={() => setImportSheetOpen(true)}
          />
          <AppButton
            label="Share Readable Suite Summary"
            icon="export-variant"
            variant="secondary"
            onPress={() => void handleShareTextBackup()}
            disabled={totalItems === 0}
          />
          <AppButton
            label="Clear All Suite Data"
            icon="trash-can-outline"
            variant="danger"
            onPress={() => setConfirmClearOpen(true)}
            disabled={totalItems === 0}
          />
        </View>
      </Card>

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
          <MaterialCommunityIcons name="shield-check-outline" size={18} color={colors.primary} />
          <AppText size={13} color={colors.muted} style={styles.flex}>
            Crash monitoring (Sentry):{' '}
            {isMonitoringEnabled() ? 'Active' : 'Ready (set EXPO_PUBLIC_SENTRY_DSN)'}
          </AppText>
        </View>
        <AppText size={12} color={colors.muted}>
          Daily Utility v{appVersion} · Modular React Native & Expo Suite
        </AppText>
      </Card>

      {/* Confirm Clear Suite Sheet */}
      <ConfirmSheet
        visible={confirmClearOpen}
        title="Delete all local suite data?"
        message={`This will permanently remove ${places.length} places, ${documents.length} scanned documents, and ${snaps.length} screenshots (along with their stored image files) from this device.`}
        confirmLabel="Delete Everything"
        destructive
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={() => {
          dispatch(clearAllPlaces());
          dispatch(clearAllDocuments());
          dispatch(clearAllSnaps());
          dispatch(clearAllPdfFiles());
          setConfirmClearOpen(false);
          showToast('All local suite data & image files cleared', 'info');
        }}
      />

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

      {/* Import JSON Sheet */}
      <BottomSheetModal
        visible={importSheetOpen}
        title="Restore Suite JSON Backup"
        subtitle="Paste a Daily Utility JSON backup (v2 or v3). Places, scanned documents, and snaps are merged safely."
        onClose={() => setImportSheetOpen(false)}
      >
        <AppButton
          label="Paste from Clipboard"
          icon="content-paste"
          variant="secondary"
          onPress={() => void handlePasteFromClipboard()}
        />
        <TextInput
          value={importJsonText}
          onChangeText={setImportJsonText}
          placeholder='{"app":"daily-utility","version":3,"places":[...],"documents":[...],"snaps":[...]}'
          placeholderTextColor={colors.muted}
          multiline
          numberOfLines={6}
          style={[
            styles.jsonInput,
            {
              backgroundColor: colors.inputBg,
              borderColor: colors.border,
              color: colors.text,
            },
          ]}
        />
        <AppButton
          label="Restore Backup"
          icon="check"
          onPress={handleImportJson}
          disabled={!importJsonText.trim()}
        />
      </BottomSheetModal>

      {/* Supabase Cloud Sync Sheet */}
      <BottomSheetModal
        visible={cloudSheetOpen}
        title="Connect Cloud Sync"
        subtitle="Sign in with your Supabase project to sync across devices."
        onClose={() => setCloudSheetOpen(false)}
      >
        <View style={styles.field}>
          <AppText size={12} bold color={colors.primaryDark}>
            Supabase Project URL
          </AppText>
          <TextInput
            value={supabaseUrl}
            onChangeText={setSupabaseUrl}
            placeholder="https://your-project.supabase.co"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            style={[
              styles.input,
              { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
            ]}
          />
        </View>

        <View style={styles.field}>
          <AppText size={12} bold color={colors.primaryDark}>
            Supabase Anon Key
          </AppText>
          <TextInput
            value={supabaseAnonKey}
            onChangeText={setSupabaseAnonKey}
            placeholder="eyJhbGciOi..."
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            style={[
              styles.input,
              { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
            ]}
          />
        </View>

        <View style={styles.field}>
          <AppText size={12} bold color={colors.primaryDark}>
            Email
          </AppText>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={colors.muted}
            keyboardType="email-address"
            autoCapitalize="none"
            style={[
              styles.input,
              { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
            ]}
          />
        </View>

        <View style={styles.field}>
          <AppText size={12} bold color={colors.primaryDark}>
            Password
          </AppText>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="Minimum 6 characters"
            placeholderTextColor={colors.muted}
            secureTextEntry
            style={[
              styles.input,
              { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
            ]}
          />
        </View>

        <View style={styles.rowActions}>
          <AppButton
            label={cloudBusy ? 'Working...' : 'Sign In'}
            icon="login"
            onPress={() => void handleCloudAuth('signin')}
            disabled={cloudBusy}
            style={styles.flex}
          />
          <AppButton
            label="Create Account"
            icon="account-plus-outline"
            variant="secondary"
            onPress={() => void handleCloudAuth('signup')}
            disabled={cloudBusy}
            style={styles.flex}
          />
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
  buttonStack: {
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
  jsonInput: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 12,
    fontSize: 12,
    minHeight: 130,
    textAlignVertical: 'top',
  },
  rowActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
});
