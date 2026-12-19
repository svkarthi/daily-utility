import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { importPdfFiles } from '../../features/pdfreader/store/pdfFilesSlice';
import { importPlaces } from '../../features/places/store/placesSlice';
import { importDocuments } from '../../features/scanner/store/documentsSlice';
import { importSnaps } from '../../features/snaps/store/snapsSlice';
import { isBackupFileAvailable } from '../backup/fileAvailability';
import { filterBackupForAvailableFiles, parseSuiteBackup, serializeSuiteBackup } from '../backup/suiteBackup';
import { captureError } from '../monitoring/sentry';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import {
  clearGoogleDriveSession,
  setGoogleClientIds,
  setGoogleDriveSession,
  setGoogleLastBackedUpAt,
} from '../store/settingsSlice';
import {
  downloadSuiteBackupFromDrive,
  fetchGoogleUserEmail,
  getDefaultGoogleClientIds,
  GOOGLE_DRIVE_SCOPES,
  hasAnyGoogleClientId,
  uploadSuiteBackupToDrive,
} from '../sync/googleDriveBackup';
import {
  isNativeGoogleSignInSupported,
  nativeGoogleSignIn,
  nativeGoogleSignOut,
} from '../sync/nativeGoogleSignIn';
import { radius, spacing, useTheme } from '../theme';
import { BottomSheetModal } from './BottomSheetModal';
import { useToast } from './ToastProvider';
import { AppButton, AppText, Card, Chip, IconBadge } from './ui';

WebBrowser.maybeCompleteAuthSession();

export function GoogleDriveBackupCard() {
  const dispatch = useAppDispatch();
  const { colors } = useTheme();
  const { showToast } = useToast();

  const googleDrive = useAppSelector((s) => s.settings.googleDrive);
  const places = useAppSelector((s) => s.places.items);
  const documents = useAppSelector((s) => s.documents.items);
  const snaps = useAppSelector((s) => s.snaps.items);
  const pdfFiles = useAppSelector((s) => s.pdfFiles.items);

  const envDefaults = getDefaultGoogleClientIds();
  const webId = googleDrive?.webClientId?.trim() || envDefaults.webClientId;
  const androidId = googleDrive?.androidClientId?.trim() || envDefaults.androidClientId;
  const iosId = googleDrive?.iosClientId?.trim() || envDefaults.iosClientId;
  const accessToken = googleDrive?.accessToken ?? null;
  const userEmail = googleDrive?.userEmail ?? null;
  const lastBackedUpAt = googleDrive?.lastBackedUpAt ?? null;

  const [configSheetOpen, setConfigSheetOpen] = useState(false);
  const [webDraft, setWebDraft] = useState(webId);
  const [androidDraft, setAndroidDraft] = useState(androidId);
  const [iosDraft, setIosDraft] = useState(iosId);
  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null);

  const useNativeAndroidSignIn = isNativeGoogleSignInSupported();

  const configured =
    useNativeAndroidSignIn ||
    hasAnyGoogleClientId({
      webClientId: webId,
      androidClientId: androidId,
      iosClientId: iosId,
    });

  const activePlatformClientId = useNativeAndroidSignIn
    ? 'native-android-play-services'
    : Platform.OS === 'android'
      ? androidId || webId
      : Platform.OS === 'ios'
        ? iosId || webId
        : webId;

  const [request, response, promptAsync] = Google.useAuthRequest({
    webClientId: webId || 'unconfigured-web-client-id',
    androidClientId: androidId || webId || 'unconfigured-android-client-id',
    iosClientId: iosId || webId || 'unconfigured-ios-client-id',
    scopes: GOOGLE_DRIVE_SCOPES,
  });

  useEffect(() => {
    if (response?.type === 'success') {
      const token = response.authentication?.accessToken;
      if (!token) return;
      void (async () => {
        try {
          const email = await fetchGoogleUserEmail(token);
          dispatch(setGoogleDriveSession({ accessToken: token, userEmail: email }));
          showToast(
            email ? `Connected Google Drive (${email})` : 'Connected Google Drive',
            'success',
          );
        } catch (err) {
          captureError(err, 'googleDrive.userinfo');
          dispatch(setGoogleDriveSession({ accessToken: token, userEmail: null }));
          showToast('Connected Google Drive', 'success');
        }
      })();
    } else if (response?.type === 'error') {
      showToast(response.error?.message || 'Google sign-in failed', 'error');
    }
  }, [response, dispatch, showToast]);

  const handleSignInPress = async () => {
    if (useNativeAndroidSignIn) {
      if (!webId) {
        setWebDraft(webId);
        setAndroidDraft(androidId);
        setIosDraft(iosId);
        setConfigSheetOpen(true);
        showToast('Add the Web Client ID to use Google Sign-In on Android', 'info');
        return;
      }
      setBusy('backup');
      try {
        const res = await nativeGoogleSignIn(webId);
        if (!res) {
          showToast('Google sign-in cancelled', 'info');
          return;
        }
        dispatch(setGoogleDriveSession({ accessToken: res.accessToken, userEmail: res.email }));
        showToast(
          res.email ? `Connected Google Drive (${res.email})` : 'Connected Google Drive',
          'success',
        );
      } catch (err) {
        captureError(err, 'googleDrive.nativeSignIn');
        showToast(err instanceof Error ? err.message : 'Google sign-in failed', 'error');
      } finally {
        setBusy(null);
      }
      return;
    }

    if (!configured || !activePlatformClientId) {
      setWebDraft(webId);
      setAndroidDraft(androidId);
      setIosDraft(iosId);
      setConfigSheetOpen(true);
      return;
    }
    void promptAsync();
  };

  const handleSaveClientIds = () => {
    dispatch(
      setGoogleClientIds({
        webClientId: webDraft,
        androidClientId: androidDraft,
        iosClientId: iosDraft,
      }),
    );
    setConfigSheetOpen(false);
    showToast('Saved Google OAuth Client IDs — tap Sign in with Google', 'success');
  };

  const handleBackupNow = async () => {
    if (!accessToken) {
      handleSignInPress();
      return;
    }
    setBusy('backup');
    try {
      const json = serializeSuiteBackup({ places, documents, snaps, pdfFiles });
      const meta = await uploadSuiteBackupToDrive(accessToken, json);
      const ts = meta.modifiedTime || new Date().toISOString();
      dispatch(setGoogleLastBackedUpAt(ts));
      showToast(
        `Backed up metadata (${places.length} places · ${documents.length} docs · ${snaps.length} snaps · ${pdfFiles.length} PDFs)`,
        'success',
      );
    } catch (err) {
      captureError(err, 'googleDrive.backup');
      const msg = err instanceof Error ? err.message : 'Google Drive backup failed';
      if (msg.includes('expired')) {
        dispatch(clearGoogleDriveSession());
      }
      showToast(msg, 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleRestoreNow = async () => {
    if (!accessToken) {
      handleSignInPress();
      return;
    }
    setBusy('restore');
    try {
      const rawJson = await downloadSuiteBackupFromDrive(accessToken);
      const parsed = filterBackupForAvailableFiles(parseSuiteBackup(rawJson), isBackupFileAvailable);
      const total =
        parsed.places.length +
        parsed.documents.length +
        parsed.snaps.length +
        parsed.pdfFiles.length;

      if (parsed.places.length > 0) dispatch(importPlaces(parsed.places));
      if (parsed.documents.length > 0) dispatch(importDocuments(parsed.documents));
      if (parsed.snaps.length > 0) dispatch(importSnaps(parsed.snaps));
      if (parsed.pdfFiles.length > 0) dispatch(importPdfFiles(parsed.pdfFiles));

      const skipped = parsed.skippedCount;
      const message =
        total > 0
          ? `Restored ${parsed.places.length} places · ${parsed.documents.length} docs · ${parsed.snaps.length} snaps · ${parsed.pdfFiles.length} PDFs${skipped > 0 ? ` · ${skipped} skipped (files not in backup)` : ''}`
          : skipped > 0
            ? `Nothing restored — ${skipped} item${skipped === 1 ? '' : 's'} skipped (files not in backup)`
            : 'Google Drive backup is empty';
      showToast(message, total > 0 ? 'success' : 'info');
    } catch (err) {
      captureError(err, 'googleDrive.restore');
      const msg = err instanceof Error ? err.message : 'Google Drive restore failed';
      if (msg.includes('expired')) {
        dispatch(clearGoogleDriveSession());
      }
      showToast(msg, 'error');
    } finally {
      setBusy(null);
    }
  };

  const isConnected = Boolean(accessToken);

  return (
    <>
      <Card style={styles.section}>
        <View style={styles.rowBetween}>
          <View style={styles.titleRow}>
            <IconBadge
              icon="google-drive"
              color={isConnected ? colors.success : colors.primary}
              bg={isConnected ? colors.successBg : colors.surface}
              size={32}
            />
            <View style={styles.flex}>
              <AppText semibold size={15} color={colors.text}>
                Google Drive Backup
              </AppText>
              <AppText size={12} color={colors.muted} numberOfLines={1}>
                {isConnected
                  ? `${userEmail || 'Connected'}${lastBackedUpAt ? ` · ${new Date(lastBackedUpAt).toLocaleDateString()}` : ''}`
                  : 'Metadata backup · files stay on device'}
              </AppText>
            </View>
          </View>
          {isConnected ? (
            <Pressable
              accessibilityLabel="Disconnect Google Drive"
              onPress={() => {
                void nativeGoogleSignOut();
                dispatch(clearGoogleDriveSession());
                showToast('Disconnected Google Drive', 'info');
              }}
              style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
            >
              <MaterialCommunityIcons name="logout" size={18} color={colors.muted} />
            </Pressable>
          ) : (
            <Chip
              label="Off"
              color={colors.muted}
              bg={colors.surface}
            />
          )}
        </View>

        {isConnected ? (
          <View style={styles.actionRow}>
            <AppButton
              label={busy === 'backup' ? 'Backing up…' : 'Back Up Info'}
              icon="cloud-upload-outline"
              disabled={busy !== null}
              onPress={() => void handleBackupNow()}
              style={styles.flex}
            />
            <AppButton
              label={busy === 'restore' ? 'Restoring…' : 'Restore Info'}
              icon="cloud-download-outline"
              variant="secondary"
              disabled={busy !== null}
              onPress={() => void handleRestoreNow()}
              style={styles.flex}
            />
          </View>
        ) : (
          <AppButton
            label={busy ? 'Signing in…' : 'Sign in with Google'}
            icon="google"
            disabled={busy !== null || (!useNativeAndroidSignIn && Boolean(configured && !request))}
            onPress={() => void handleSignInPress()}
          />
        )}
      </Card>

      <BottomSheetModal
        visible={configSheetOpen}
        title="Google Drive OAuth Setup"
        subtitle="Create free OAuth 2.0 Client IDs in Google Cloud Console with the Google Drive API enabled, then paste them below (or set EXPO_PUBLIC_GOOGLE_*_CLIENT_ID)."
        onClose={() => setConfigSheetOpen(false)}
      >
        <View style={styles.field}>
          <AppText size={12} bold color={colors.primaryDark}>
            Web Client ID (required — Android native & Web)
          </AppText>
          <TextInput
            value={webDraft}
            onChangeText={setWebDraft}
            placeholder="123456789-xxxx.apps.googleusercontent.com"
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
            Android Client ID (optional — fallback)
          </AppText>
          <TextInput
            value={androidDraft}
            onChangeText={setAndroidDraft}
            placeholder="123456789-yyyy.apps.googleusercontent.com"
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
            iOS Client ID (optional)
          </AppText>
          <TextInput
            value={iosDraft}
            onChangeText={setIosDraft}
            placeholder="123456789-zzzz.apps.googleusercontent.com"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            style={[
              styles.input,
              { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
            ]}
          />
        </View>

        <AppButton
          label="Save Client IDs"
          icon="check"
          onPress={handleSaveClientIds}
        />
      </BottomSheetModal>
    </>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 12,
  },
  flex: { flex: 1 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  iconBtn: {
    padding: 6,
  },
  pressed: {
    opacity: 0.7,
  },
  field: { gap: 5 },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
  },
});
