import { selectCurrentPdfs } from '../../features/pdfreader/store/currentPdfs';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { importPdfFiles } from '../../features/pdfreader/store/pdfFilesSlice';
import { importPlaces } from '../../features/places/store/placesSlice';
import { importDocuments } from '../../features/scanner/store/documentsSlice';
import { importSnaps } from '../../features/snaps/store/snapsSlice';
import {
  cleanupOrphanedDriveMedia,
  cleanupUnusedRestoredUris,
  detectMissingBackupRecords,
  type DriveMediaProgress,
  resolvePreservedDriveFiles,
  restoreSelectedDriveMedia,
  uploadSelectedDriveMedia,
} from '../backup/driveMediaSync';
import { isBackupFileAvailable } from '../backup/fileAvailability';
import {
  buildLocalBackupJson,
  pickLocalBackupJson,
  restoreEmbeddedLocalMedia,
  shareLocalBackupFile,
} from '../backup/localBackup';
import { deleteRestoredMediaFile } from '../backup/mediaFileIo';
import {
  type BackupSettings,
  filterBackupForAvailableFiles,
  parseSuiteBackup,
  serializeSuiteBackup,
  stripDeselectedDataUris,
} from '../backup/suiteBackup';
import { captureError } from '../monitoring/sentry';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import {
  clearGoogleDriveSession,
  type GoogleDriveSyncSelection,
  setGoogleClientIds,
  setGoogleDriveSession,
  setGoogleDriveSyncFiles,
  setGoogleLastBackedUpAt,
  setSavedEditPresets,
  setSavedInkStampUri,
  setSavedSignatureSvg,
} from '../store/settingsSlice';
import {
  downloadSuiteBackupFromDrive,
  DRIVE_BACKUP_FILENAME,
  fetchGoogleUserEmail,
  findDriveBackupFile,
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
  const pdfFiles = useAppSelector(selectCurrentPdfs);
  const savedSignatureSvg = useAppSelector((s) => s.settings.savedSignatureSvg);
  const savedInkStampUri = useAppSelector((s) => s.settings.savedInkStampUri ?? null);
  const savedEditPresets = useAppSelector((s) => s.settings.savedEditPresets ?? []);
  const backupSettings: BackupSettings = {
    savedSignatureSvg,
    savedInkStampUri,
    savedEditPresets,
  };

  const envDefaults = getDefaultGoogleClientIds();
  const webId = googleDrive?.webClientId?.trim() || envDefaults.webClientId;
  const androidId = googleDrive?.androidClientId?.trim() || envDefaults.androidClientId;
  const iosId = googleDrive?.iosClientId?.trim() || envDefaults.iosClientId;
  const accessToken = googleDrive?.accessToken ?? null;
  const userEmail = googleDrive?.userEmail ?? null;
  const lastBackedUpAt = googleDrive?.lastBackedUpAt ?? null;
  const syncFiles: GoogleDriveSyncSelection = {
    placePhotos: googleDrive?.syncFiles?.placePhotos ?? true,
    scans: googleDrive?.syncFiles?.scans ?? true,
    snaps: googleDrive?.syncFiles?.snaps ?? true,
    pdfs: googleDrive?.syncFiles?.pdfs ?? true,
  };
  const allSelected =
    syncFiles.placePhotos && syncFiles.scans && syncFiles.snaps && syncFiles.pdfs;

  const restoreBackupSettings = (settings?: BackupSettings) => {
    if (!settings) return;
    dispatch(setSavedSignatureSvg(settings.savedSignatureSvg ?? null));
    dispatch(setSavedInkStampUri(settings.savedInkStampUri ?? null));
    dispatch(setSavedEditPresets(settings.savedEditPresets ?? []));
  };

  const [configSheetOpen, setConfigSheetOpen] = useState(false);
  const [overwriteConfirm, setOverwriteConfirm] = useState<{
    isEmptyDevice: boolean;
    missingSummary: string;
  } | null>(null);
  const [webDraft, setWebDraft] = useState(webId);
  const [androidDraft, setAndroidDraft] = useState(androidId);
  const [iosDraft, setIosDraft] = useState(iosId);
  const [busy, setBusy] = useState<'backup' | 'restore' | 'export' | 'import' | null>(null);
  const [progress, setProgress] = useState<DriveMediaProgress | null>(null);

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
      setBusy('backup');
      try {
        const res = await nativeGoogleSignIn();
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

  const handleBackupNow = async (confirmedOverwrite = false) => {
    if (!accessToken) {
      handleSignInPress();
      return;
    }
    setBusy('backup');
    setProgress(null);
    try {
      const localTotal = places.length + documents.length + snaps.length + pdfFiles.length;
      let cachedPrevBackup: ReturnType<typeof parseSuiteBackup> | null = null;

      if (!confirmedOverwrite) {
        const existingRemote = await findDriveBackupFile(accessToken);
        if (existingRemote) {
          let prevRaw: string;
          try {
            prevRaw = await downloadSuiteBackupFromDrive(accessToken);
            cachedPrevBackup = parseSuiteBackup(prevRaw);
          } catch (err) {
            if (err instanceof Error && err.message.includes('expired')) {
              throw err;
            }
            throw new Error(
              'Could not verify your existing Drive backup before uploading. Nothing was changed — please retry.',
            );
          }

          const diff = detectMissingBackupRecords(cachedPrevBackup, {
            places,
            documents,
            snaps,
            pdfFiles,
          });
          if (localTotal === 0 || diff.totalMissing > 0) {
            setOverwriteConfirm({
              isEmptyDevice: localTotal === 0,
              missingSummary: diff.summaryText,
            });
            return;
          }
        }
      }

      const media = await uploadSelectedDriveMedia(
        accessToken,
        { places, documents, snaps, pdfFiles, settings: backupSettings },
        syncFiles,
        setProgress,
      );
      let finalDriveFiles = media.driveFiles;
      const needsPreservation =
        !allSelected || media.failedCount > 0 || media.skippedTooLargeCount > 0;
      if (needsPreservation && media.existingByName.has(DRIVE_BACKUP_FILENAME)) {
        try {
          const prevParsed =
            cachedPrevBackup ?? parseSuiteBackup(await downloadSuiteBackupFromDrive(accessToken));
          finalDriveFiles = await resolvePreservedDriveFiles(
            prevParsed.driveFiles,
            media.driveFiles,
            syncFiles,
            new Set(media.failedKeys),
            { places, documents, snaps, pdfFiles, settings: backupSettings },
          );
        } catch (err) {
          if (
            err instanceof Error &&
            (err.message.includes('expired') || err.message.includes('Could not verify'))
          ) {
            throw err;
          }
          throw new Error(
            'Could not read your existing Drive backup to preserve other files. Backup aborted — please try again.',
          );
        }
      }

      // If any selected file failed to upload OR was skipped (>20 MB) and could NOT be verified
      // against an existing unchanged Drive blob, abort before overwriting the previous recoverable
      // Drive manifest (and before running any remote cleanup).
      const unresolvedKeys = media.failedKeys.filter((k) => !finalDriveFiles[k]);
      if (unresolvedKeys.length > 0 && media.existingByName.has(DRIVE_BACKUP_FILENAME)) {
        const hasUploadErr = media.uploadErrorKeys.some((k) => !finalDriveFiles[k]);
        throw new Error(
          hasUploadErr
            ? `Backup incomplete: ${unresolvedKeys.length} file${unresolvedKeys.length === 1 ? '' : 's'} failed to upload. Your previous Drive backup was kept intact — please retry.`
            : `Backup paused: ${unresolvedKeys.length} file${unresolvedKeys.length === 1 ? '' : 's'} exceed the 20 MB Drive limit. Your previous Drive backup was kept intact.`,
        );
      }

      const sanitized = stripDeselectedDataUris(
        { places, documents, snaps, pdfFiles, settings: backupSettings },
        syncFiles,
      );
      const json = serializeSuiteBackup({
        ...sanitized,
        driveFiles: finalDriveFiles,
      });
      const meta = await uploadSuiteBackupToDrive(accessToken, json);
      const ts = meta.modifiedTime || new Date().toISOString();
      dispatch(setGoogleLastBackedUpAt(ts));

      // Only clean up obsolete Drive media for actively selected categories when there were zero failures or oversized skips
      if (media.failedCount === 0 && media.skippedTooLargeCount === 0) {
        void cleanupOrphanedDriveMedia(
          accessToken,
          media.existingByName,
          finalDriveFiles,
          syncFiles,
        );
      }

      const syncedFiles = media.uploadedCount + media.reusedCount;
      const fileSummary =
        syncedFiles > 0
          ? ` · ${media.uploadedCount} new / ${syncedFiles} files`
          : ' · metadata only';
      const warnings: string[] = [];
      if (media.failedCount > 0) {
        warnings.push(`${media.failedCount} file${media.failedCount === 1 ? '' : 's'} failed`);
      }
      if (media.skippedTooLargeCount > 0) {
        warnings.push(`${media.skippedTooLargeCount} over 20MB skipped`);
      }
      const warningSuffix = warnings.length > 0 ? ` · ${warnings.join(' · ')}` : '';
      const toastKind =
        media.failedCount > 0 ? 'error' : media.skippedTooLargeCount > 0 ? 'info' : 'success';
      const prefix = media.failedCount > 0 ? 'Partial backup' : 'Backed up';
      showToast(
        `${prefix} (${places.length} places · ${documents.length} docs · ${snaps.length} snaps · ${pdfFiles.length} PDFs${fileSummary}${warningSuffix})`,
        toastKind,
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
      setProgress(null);
    }
  };

  const handleRestoreNow = async () => {
    if (!accessToken) {
      handleSignInPress();
      return;
    }
    setBusy('restore');
    setProgress(null);
    try {
      const rawJson = await downloadSuiteBackupFromDrive(accessToken);
      const initial = parseSuiteBackup(rawJson);
      const restored = await restoreSelectedDriveMedia(
        accessToken,
        initial,
        syncFiles,
        setProgress,
      );
      const parsed = filterBackupForAvailableFiles(restored.backup, isBackupFileAvailable);
      const total =
        parsed.places.length +
        parsed.documents.length +
        parsed.snaps.length +
        parsed.pdfFiles.length;

      if (parsed.places.length > 0) dispatch(importPlaces(parsed.places));
      if (parsed.documents.length > 0) dispatch(importDocuments(parsed.documents));
      if (parsed.snaps.length > 0) dispatch(importSnaps(parsed.snaps));
      if (parsed.pdfFiles.length > 0) dispatch(importPdfFiles(parsed.pdfFiles));
      restoreBackupSettings(parsed.settings);

      if (restored.createdUris.length > 0) {
        const retainedUris = new Set<string>();
        for (const p of parsed.places) {
          if (p.photoUri) retainedUris.add(p.photoUri);
        }
        for (const d of parsed.documents) {
          for (const pg of d.pages) {
            retainedUris.add(pg.uri);
            for (const ann of pg.annotations ?? []) {
              if (ann.type === 'stamp' && ann.imageUri) retainedUris.add(ann.imageUri);
            }
          }
        }
        if (parsed.settings?.savedInkStampUri) retainedUris.add(parsed.settings.savedInkStampUri);
        for (const s of parsed.snaps) retainedUris.add(s.imageUri);
        const existingPdfById = new Map(pdfFiles.map((p) => [p.id, p]));
        for (const incoming of parsed.pdfFiles) {
          const existing = existingPdfById.get(incoming.id);
          const keepExisting =
            existing &&
            (existing.updatedAt || existing.lastOpenedAt || '') >=
              (incoming.updatedAt || incoming.lastOpenedAt || '');
          retainedUris.add(keepExisting ? existing.fileUri : incoming.fileUri);
        }
        cleanupUnusedRestoredUris(restored.createdUris, retainedUris, deleteRestoredMediaFile);
      }

      const skipped = parsed.skippedCount;
      const fileNote =
        restored.downloadedCount > 0 ? ` · ${restored.downloadedCount} files restored` : '';
      const failNote =
        restored.failedCount > 0
          ? ` · ${restored.failedCount} file${restored.failedCount === 1 ? '' : 's'} failed`
          : '';
      const message =
        total > 0
          ? `Restored ${parsed.places.length} places · ${parsed.documents.length} docs · ${parsed.snaps.length} snaps · ${parsed.pdfFiles.length} PDFs${fileNote}${failNote}${skipped > 0 ? ` · ${skipped} skipped` : ''}`
          : skipped > 0
            ? `Nothing restored — ${skipped} item${skipped === 1 ? '' : 's'} skipped (files not selected or missing)`
            : 'Google Drive backup is empty';
      showToast(message, restored.failedCount > 0 ? 'error' : total > 0 ? 'success' : 'info');
    } catch (err) {
      captureError(err, 'googleDrive.restore');
      const msg = err instanceof Error ? err.message : 'Google Drive restore failed';
      if (msg.includes('expired')) {
        dispatch(clearGoogleDriveSession());
      }
      showToast(msg, 'error');
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const handleLocalExport = async () => {
    setBusy('export');
    setProgress(null);
    try {
      const built = await buildLocalBackupJson(
        { places, documents, snaps, pdfFiles, settings: backupSettings },
        syncFiles,
      );
      await shareLocalBackupFile(built.json);
      const fileSummary =
        built.embeddedCount > 0
          ? ` · ${built.embeddedCount} file${built.embeddedCount === 1 ? '' : 's'} included`
          : ' · metadata only';
      const warnings: string[] = [];
      if (built.failedCount > 0) {
        warnings.push(`${built.failedCount} failed`);
      }
      if (built.skippedTooLargeCount > 0) {
        warnings.push(`${built.skippedTooLargeCount} over 10MB skipped`);
      }
      if (built.skippedBudgetCount > 0) {
        warnings.push(`${built.skippedBudgetCount} skipped (25MB offline limit — use Drive)`);
      }
      const warningSuffix = warnings.length > 0 ? ` · ${warnings.join(' · ')}` : '';
      const toastKind =
        built.failedCount > 0
          ? 'error'
          : built.skippedTooLargeCount > 0 || built.skippedBudgetCount > 0
            ? 'info'
            : 'success';
      const prefix = built.failedCount > 0 ? 'Partial export' : 'Exported';
      showToast(
        `${prefix} (${places.length} places · ${documents.length} docs · ${snaps.length} snaps · ${pdfFiles.length} PDFs${fileSummary}${warningSuffix})`,
        toastKind,
      );
    } catch (err) {
      captureError(err, 'localBackup.export');
      showToast(err instanceof Error ? err.message : 'Backup export failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleLocalImport = async () => {
    setBusy('import');
    setProgress(null);
    try {
      const rawJson = await pickLocalBackupJson();
      if (!rawJson) return;

      const restored = await restoreEmbeddedLocalMedia(rawJson, syncFiles);
      const parsed = filterBackupForAvailableFiles(restored.backup, isBackupFileAvailable);
      const total =
        parsed.places.length +
        parsed.documents.length +
        parsed.snaps.length +
        parsed.pdfFiles.length;

      if (parsed.places.length > 0) dispatch(importPlaces(parsed.places));
      if (parsed.documents.length > 0) dispatch(importDocuments(parsed.documents));
      if (parsed.snaps.length > 0) dispatch(importSnaps(parsed.snaps));
      if (parsed.pdfFiles.length > 0) dispatch(importPdfFiles(parsed.pdfFiles));
      restoreBackupSettings(parsed.settings);

      if (restored.createdUris.length > 0) {
        const retainedUris = new Set<string>();
        for (const p of parsed.places) {
          if (p.photoUri) retainedUris.add(p.photoUri);
        }
        for (const d of parsed.documents) {
          for (const pg of d.pages) {
            retainedUris.add(pg.uri);
            for (const ann of pg.annotations ?? []) {
              if (ann.type === 'stamp' && ann.imageUri) retainedUris.add(ann.imageUri);
            }
          }
        }
        if (parsed.settings?.savedInkStampUri) retainedUris.add(parsed.settings.savedInkStampUri);
        for (const s of parsed.snaps) retainedUris.add(s.imageUri);
        const existingPdfById = new Map(pdfFiles.map((p) => [p.id, p]));
        for (const incoming of parsed.pdfFiles) {
          const existing = existingPdfById.get(incoming.id);
          const keepExisting =
            existing &&
            (existing.updatedAt || existing.lastOpenedAt || '') >=
              (incoming.updatedAt || incoming.lastOpenedAt || '');
          retainedUris.add(keepExisting ? existing.fileUri : incoming.fileUri);
        }
        cleanupUnusedRestoredUris(restored.createdUris, retainedUris, deleteRestoredMediaFile);
      }

      const skipped = parsed.skippedCount;
      const fileNote =
        restored.restoredFilesCount > 0
          ? ` · ${restored.restoredFilesCount} file${restored.restoredFilesCount === 1 ? '' : 's'} restored`
          : '';
      const failNote =
        restored.failedCount > 0
          ? ` · ${restored.failedCount} file${restored.failedCount === 1 ? '' : 's'} failed`
          : '';
      const message =
        total > 0
          ? `Imported ${parsed.places.length} places · ${parsed.documents.length} docs · ${parsed.snaps.length} snaps · ${parsed.pdfFiles.length} PDFs${fileNote}${failNote}${skipped > 0 ? ` · ${skipped} skipped` : ''}`
          : skipped > 0
            ? `Nothing imported — ${skipped} item${skipped === 1 ? '' : 's'} skipped (files not selected or missing)`
            : 'Backup file is empty';
      showToast(message, restored.failedCount > 0 ? 'error' : total > 0 ? 'success' : 'info');
    } catch (err) {
      captureError(err, 'localBackup.import');
      showToast(err instanceof Error ? err.message : 'Backup import failed', 'error');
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
                  : 'Back up & restore across devices'}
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
          <>
            {progress ? (
              <AppText size={12} semibold color={colors.primary} style={styles.progressText}>
                {busy === 'backup'
                  ? `Uploading file ${progress.completed} of ${progress.total}…`
                  : `Restoring file ${progress.completed} of ${progress.total}…`}
              </AppText>
            ) : null}

            <View style={styles.actionRow}>
              <AppButton
                label={busy === 'backup' ? 'Saving…' : 'Back Up'}
                icon="cloud-upload-outline"
                disabled={busy !== null}
                onPress={() => void handleBackupNow()}
                style={styles.flex}
              />
              <AppButton
                label={busy === 'restore' ? 'Loading…' : 'Restore'}
                icon="cloud-download-outline"
                variant="secondary"
                disabled={busy !== null}
                onPress={() => void handleRestoreNow()}
                style={styles.flex}
              />
            </View>
          </>
        ) : (
          <AppButton
            label={busy === 'backup' ? 'Signing in…' : 'Sign in with Google'}
            icon="google"
            disabled={busy !== null || (!useNativeAndroidSignIn && Boolean(configured && !request))}
            onPress={() => void handleSignInPress()}
          />
        )}

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        {/* Shared per-category file selection (applies to both Drive & Local Backup) */}
        <View style={styles.selectionBlock}>
          <View style={styles.rowBetween}>
            <AppText size={12} semibold color={colors.muted}>
              Include files
            </AppText>
            <Pressable
              accessibilityRole="button"
              hitSlop={10}
              disabled={busy !== null}
              onPress={() =>
                dispatch(
                  setGoogleDriveSyncFiles({
                    placePhotos: !allSelected,
                    scans: !allSelected,
                    snaps: !allSelected,
                    pdfs: !allSelected,
                  }),
                )
              }
              style={({ pressed }) => pressed && styles.pressed}
            >
              <AppText size={12} semibold color={colors.primary}>
                {allSelected ? 'None' : 'All'}
              </AppText>
            </Pressable>
          </View>
          <View style={styles.toggleRow}>
            {(
              [
                { key: 'placePhotos', label: 'Photos', icon: 'image-outline' },
                { key: 'scans', label: 'Scans', icon: 'file-document-outline' },
                { key: 'snaps', label: 'Snaps', icon: 'cellphone-screenshot' },
                { key: 'pdfs', label: 'PDFs', icon: 'file-pdf-box' },
              ] as const
            ).map((item) => {
              const active = syncFiles[item.key];
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: active }}
                  disabled={busy !== null}
                  onPress={() =>
                    dispatch(setGoogleDriveSyncFiles({ [item.key]: !active }))
                  }
                  style={({ pressed }) => [
                    styles.toggleChip,
                    {
                      backgroundColor: active ? colors.primaryBg : colors.surface,
                      borderColor: active ? colors.primary : colors.border,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialCommunityIcons
                    name={active ? 'check-circle' : item.icon}
                    size={14}
                    color={active ? colors.primary : colors.muted}
                  />
                  <AppText
                    size={12}
                    semibold
                    color={active ? colors.primary : colors.muted}
                  >
                    {item.label}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        {/* Offline Local Backup (Export / Import) */}
        <View style={styles.localBlock}>
          <View style={styles.titleRow}>
            <IconBadge
              icon="folder-download-outline"
              color={colors.primary}
              bg={colors.surface}
              size={30}
            />
            <View style={styles.flex}>
              <AppText semibold size={14} color={colors.text}>
                Local Backup
              </AppText>
              <AppText size={12} color={colors.muted} numberOfLines={1}>
                Unencrypted offline file · save privately
              </AppText>
            </View>
          </View>
          <View style={styles.actionRow}>
            <AppButton
              label={busy === 'export' ? 'Saving…' : 'Export'}
              icon="export-variant"
              variant="secondary"
              disabled={busy !== null}
              onPress={() => void handleLocalExport()}
              style={styles.flex}
            />
            <AppButton
              label={busy === 'import' ? 'Loading…' : 'Import'}
              icon="import"
              variant="secondary"
              disabled={busy !== null}
              onPress={() => void handleLocalImport()}
              style={styles.flex}
            />
          </View>
        </View>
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

      <BottomSheetModal
        visible={overwriteConfirm !== null}
        title="Overwrite existing backup?"
        subtitle={
          overwriteConfirm?.missingSummary
            ? `Backing up now would remove ${overwriteConfirm.missingSummary} currently in your Google Drive backup. Restore first, or confirm to overwrite.`
            : 'This device has no saved items yet, but a Google Drive backup already exists. Restore it instead, or confirm if you really want to replace it.'
        }
        onClose={() => setOverwriteConfirm(null)}
      >
        <AppButton
          label="Restore Instead"
          icon="cloud-download-outline"
          onPress={() => {
            setOverwriteConfirm(null);
            void handleRestoreNow();
          }}
        />
        <AppButton
          label="Overwrite"
          icon="alert-outline"
          variant="danger"
          onPress={() => {
            setOverwriteConfirm(null);
            void handleBackupNow(true);
          }}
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
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  progressText: {
    textAlign: 'center',
  },
  localBlock: {
    gap: 10,
  },
  selectionBlock: {
    gap: 8,
  },
  toggleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  toggleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 34,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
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
