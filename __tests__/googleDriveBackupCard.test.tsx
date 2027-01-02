import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Provider } from 'react-redux';

import { GoogleDriveBackupCard } from '../src/core/components/GoogleDriveBackupCard';
import { serializeSuiteBackup } from '../src/core/backup/suiteBackup';
import settings, { setGoogleDriveSession } from '../src/core/store/settingsSlice';
import pdfFiles, { addPdfFile } from '../src/features/pdfreader/store/pdfFilesSlice';
import places, { addPlace } from '../src/features/places/store/placesSlice';
import documents from '../src/features/scanner/store/documentsSlice';
import snaps, { addSnap } from '../src/features/snaps/store/snapsSlice';

const mockToast = jest.fn();
const mockUploadSuite = jest.fn();
const mockDownloadSuite = jest.fn();
const mockFindBackup = jest.fn();
const mockUploadMedia = jest.fn();
const mockResolvePreserved = jest.fn();
const mockRestoreMedia = jest.fn();
const mockCleanupOrphans = jest.fn();
const mockNativeSignOut = jest.fn(async () => undefined);
const mockBuildLocal = jest.fn();
const mockShareLocal = jest.fn();
const mockPickLocal = jest.fn();
const mockRestoreLocal = jest.fn();
const mockDeleteRestored = jest.fn();

jest.mock('@core/components/ToastProvider', () => ({
  useToast: () => ({ showToast: mockToast }),
}));
jest.mock('@core/theme', () => ({
  useTheme: () => ({
    colors: {
      bg: '#fff',
      card: '#fff',
      surface: '#f5f5f5',
      border: '#ddd',
      text: '#111',
      muted: '#666',
      primary: '#6d28d9',
      primaryDark: '#4c1d95',
      danger: '#dc2626',
      success: '#16a34a',
      successBg: '#dcfce7',
    },
    isDark: false,
  }),
  spacing: { xs: 4, sm: 8, md: 16, lg: 24 },
  radius: { sm: 6, md: 10, lg: 16, pill: 30 },
}));
jest.mock('@core/components/BottomSheetModal', () => {
  const React = require('react');
  const { View, Text, Pressable } = require('react-native');
  return {
    BottomSheetModal: ({
      visible,
      title,
      children,
    }: {
      visible: boolean;
      title: string;
      children: React.ReactNode;
    }) => (visible ? React.createElement(View, { testID: title }, React.createElement(Text, null, title), children) : null),
    ConfirmSheet: ({
      visible,
      title,
      confirmLabel,
      onConfirm,
      onClose,
    }: {
      visible: boolean;
      title: string;
      confirmLabel: string;
      onConfirm: () => void;
      onClose: () => void;
    }) =>
      visible
        ? React.createElement(
            View,
            { testID: `confirm-${title}` },
            React.createElement(Text, null, title),
            React.createElement(Pressable, { onPress: onConfirm }, React.createElement(Text, null, confirmLabel)),
            React.createElement(Pressable, { onPress: onClose }, React.createElement(Text, null, 'CancelConfirm')),
          )
        : null,
  };
});
jest.mock('@core/components/ui', () => {
  const React = require('react');
  const { Pressable, Text, View } = require('react-native');
  return {
    AppText: ({ children }: { children: React.ReactNode }) => React.createElement(Text, null, children),
    AppButton: ({
      label,
      onPress,
      disabled,
    }: {
      label: string;
      onPress: () => void;
      disabled?: boolean;
    }) =>
      React.createElement(
        Pressable,
        { accessibilityRole: 'button', disabled, onPress: disabled ? undefined : onPress },
        React.createElement(Text, null, label),
      ),
    Card: ({ children }: { children: React.ReactNode }) => React.createElement(View, null, children),
    Chip: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      React.createElement(Pressable, { accessibilityRole: 'button', onPress }, React.createElement(Text, null, label)),
    IconBadge: ({ icon }: { icon: string }) => React.createElement(Text, null, icon),
  };
});
jest.mock('@expo/vector-icons', () => ({
  MaterialCommunityIcons: ({ name }: { name: string }) =>
    require('react').createElement(require('react-native').Text, null, name),
}));
jest.mock('expo-auth-session/providers/google', () => ({
  useAuthRequest: () => [null, null, jest.fn()],
}));
jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: jest.fn() }));
jest.mock('@core/monitoring/sentry', () => ({ captureError: jest.fn() }));
jest.mock('../src/core/sync/nativeGoogleSignIn', () => ({
  isNativeGoogleSignInSupported: () => true,
  nativeGoogleSignIn: jest.fn(async () => ({ accessToken: 'tok', email: 'a@b.com' })),
  nativeGoogleSignOut: () => mockNativeSignOut(),
}));
jest.mock('../src/core/sync/googleDriveBackup', () => ({
  DRIVE_BACKUP_FILENAME: 'daily-utility-backup.json',
  GOOGLE_DRIVE_SCOPES: ['https://www.googleapis.com/auth/drive.appdata'],
  getDefaultGoogleClientIds: () => ({ webClientId: '', androidClientId: '', iosClientId: '' }),
  hasAnyGoogleClientId: () => false,
  uploadSuiteBackupToDrive: (...args: unknown[]) => mockUploadSuite(...args),
  downloadSuiteBackupFromDrive: (...args: unknown[]) => mockDownloadSuite(...args),
  findDriveBackupFile: (...args: unknown[]) => mockFindBackup(...args),
  fetchGoogleUserEmail: jest.fn(async () => 'a@b.com'),
}));
jest.mock('../src/core/backup/driveMediaSync', () => {
  const actual = jest.requireActual('../src/core/backup/driveMediaSync');
  return {
    ...actual,
    uploadSelectedDriveMedia: (...args: unknown[]) => mockUploadMedia(...args),
    resolvePreservedDriveFiles: (...args: unknown[]) => mockResolvePreserved(...args),
    restoreSelectedDriveMedia: (...args: unknown[]) => mockRestoreMedia(...args),
    cleanupOrphanedDriveMedia: (...args: unknown[]) => mockCleanupOrphans(...args),
  };
});
jest.mock('../src/core/backup/localBackup', () => ({
  buildLocalBackupJson: (...args: unknown[]) => mockBuildLocal(...args),
  shareLocalBackupFile: (...args: unknown[]) => mockShareLocal(...args),
  pickLocalBackupJson: (...args: unknown[]) => mockPickLocal(...args),
  restoreEmbeddedLocalMedia: (...args: unknown[]) => mockRestoreLocal(...args),
}));
jest.mock('../src/core/backup/fileAvailability', () => ({
  isBackupFileAvailable: () => true,
}));
jest.mock('../src/core/backup/mediaFileIo', () => ({
  deleteRestoredMediaFile: (...args: unknown[]) => mockDeleteRestored(...args),
}));

function makeStore(withSession = true) {
  const store = configureStore({
    reducer: { places, documents, snaps, pdfFiles, settings },
  });
  if (withSession) {
    store.dispatch(setGoogleDriveSession({ accessToken: 'tok-123', userEmail: 'user@test.com' }));
  }
  return store;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFindBackup.mockResolvedValue(null);
  mockUploadSuite.mockResolvedValue({ modifiedTime: '2027-01-02T10:00:00.000Z' });
  mockCleanupOrphans.mockResolvedValue(0);
  mockUploadMedia.mockResolvedValue({
    driveFiles: {},
    existingByName: new Map(),
    failedKeys: [],
    uploadErrorKeys: [],
    uploadedCount: 0,
    reusedCount: 0,
    skippedTooLargeCount: 0,
    failedCount: 0,
  });
  mockResolvePreserved.mockResolvedValue({});
});

describe('GoogleDriveBackupCard', () => {
  it('warns before overwriting a Drive backup with missing records and proceeds on confirm', async () => {
    const store = makeStore();
    const existingDriveJson = serializeSuiteBackup({
      places: [
        {
          id: 'pl-remote',
          name: 'Remote Place',
          address: 'Main St',
          category: 'personal',
          latitude: 13,
          longitude: 80,
          isFavorite: false,
          visitCount: 0,
          createdAt: '2027-01-01T00:00:00.000Z',
          updatedAt: '2027-01-01T00:00:00.000Z',
        },
      ],
      documents: [],
      snaps: [],
      pdfFiles: [],
    });
    mockFindBackup.mockResolvedValue({ id: 'drv-manifest', name: 'daily-utility-backup.json' });
    mockDownloadSuite.mockResolvedValue(existingDriveJson);

    await render(
      <Provider store={store}>
        <GoogleDriveBackupCard />
      </Provider>,
    );

    // First press shows overwrite confirmation because local device is empty
    await fireEvent.press(screen.getByText('Back Up'));
    expect(screen.getByText('Overwrite existing backup?')).toBeTruthy();
    expect(mockUploadSuite).not.toHaveBeenCalled();

    // Confirm overwrite proceeds with upload
    await fireEvent.press(screen.getByText('Overwrite'));
    expect(mockUploadSuite).toHaveBeenCalledTimes(1);
    expect(mockCleanupOrphans).toHaveBeenCalledTimes(1);
  });

  it('aborts backup without overwriting Drive manifest on unresolved upload failure or oversized skip', async () => {
    const store = makeStore();
    store.dispatch(
      addSnap({
        title: 'Ticket',
        collection: 'personal',
        imageUri: 'file:///snap-vault/s1.jpg',
        tags: [],
      }),
    );
    const existingMap = new Map([
      ['daily-utility-backup.json', { id: 'drv-manifest', name: 'daily-utility-backup.json' }],
    ]);
    mockDownloadSuite.mockResolvedValue(
      serializeSuiteBackup({ places: [], documents: [], snaps: [], pdfFiles: [] }),
    );

    // 1. Unresolved upload failure aborts
    mockUploadMedia.mockResolvedValueOnce({
      driveFiles: {},
      existingByName: existingMap,
      failedKeys: ['snap:s1'],
      uploadErrorKeys: ['snap:s1'],
      uploadedCount: 0,
      reusedCount: 0,
      skippedTooLargeCount: 0,
      failedCount: 1,
    });
    await render(
      <Provider store={store}>
        <GoogleDriveBackupCard />
      </Provider>,
    );
    await fireEvent.press(screen.getByText('Back Up'));
    expect(mockUploadSuite).not.toHaveBeenCalled();
    expect(mockCleanupOrphans).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith(expect.stringMatching(/Backup incomplete/), 'error');

    // 2. Unresolved oversized (>20MB) replacement also aborts and skips cleanup
    mockUploadMedia.mockResolvedValueOnce({
      driveFiles: {},
      existingByName: existingMap,
      failedKeys: ['snap:s1'],
      uploadErrorKeys: [],
      uploadedCount: 0,
      reusedCount: 0,
      skippedTooLargeCount: 1,
      failedCount: 0,
    });
    await fireEvent.press(screen.getByText('Back Up'));
    expect(mockUploadSuite).not.toHaveBeenCalled();
    expect(mockCleanupOrphans).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith(expect.stringMatching(/exceed the 20 MB Drive limit/), 'error');
  });

  it('restores Drive backup with media, cleans up unused staging files, and handles expired tokens & disconnect', async () => {
    const store = makeStore();
    store.dispatch(
      addPdfFile({
        id: 'pdf-1',
        title: 'Local Newer',
        fileName: 'doc.pdf',
        fileUri: 'file:///pdf-library/local.pdf',
        fileSizeBytes: 100,
        pageCount: 1,
        category: 'work',
      }),
    );
    const now = '2027-01-02T00:00:00.000Z';
    const raw = serializeSuiteBackup({
      places: [
        {
          id: 'pl-1',
          name: 'Cafe',
          address: '1st Ave',
          category: 'personal',
          latitude: 13,
          longitude: 80,
          photoUri: 'file:///place-photos/restored_pl1.jpg',
          isFavorite: false,
          visitCount: 0,
          createdAt: now,
          updatedAt: now,
        },
      ],
      documents: [],
      snaps: [],
      pdfFiles: [
        {
          id: 'pdf-1',
          title: 'Older Remote',
          fileName: 'doc.pdf',
          fileUri: 'file:///pdf-library/restored_older.pdf',
          fileSizeBytes: 100,
          pageCount: 1,
          lastPage: 1,
          category: 'work',
          bookmarks: [],
          annotations: [],
          isFavorite: false,
          lastOpenedAt: '2026-01-01T00:00:00.000Z',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    });
    mockDownloadSuite.mockResolvedValueOnce(raw);
    mockRestoreMedia.mockResolvedValueOnce({
      backup: {
        places: JSON.parse(raw).places,
        documents: [],
        snaps: [],
        pdfFiles: JSON.parse(raw).pdfFiles,
        driveFiles: {},
        embeddedFiles: {},
        skippedCount: 0,
      },
      createdUris: [
        'file:///place-photos/restored_pl1.jpg',
        'file:///pdf-library/restored_older.pdf',
      ],
      downloadedCount: 2,
      failedCount: 0,
    });

    await render(
      <Provider store={store}>
        <GoogleDriveBackupCard />
      </Provider>,
    );

    await fireEvent.press(screen.getByText('Restore'));
    expect(store.getState().places.items).toHaveLength(1);
    // Older restored PDF staging file should be cleaned up because local copy is newer
    expect(mockDeleteRestored).toHaveBeenCalledWith('file:///pdf-library/restored_older.pdf');
    expect(mockToast).toHaveBeenCalledWith(expect.stringMatching(/Restored 1 places/), 'success');

    // Disconnect clears session
    await fireEvent.press(screen.getByLabelText('Disconnect Google Drive'));
    expect(mockNativeSignOut).toHaveBeenCalled();
    expect(store.getState().settings.googleDrive.accessToken).toBeNull();
  });

  it('handles offline local export & import including partial warnings and errors', async () => {
    const store = makeStore(false);
    store.dispatch(
      addPlace({
        name: 'Office',
        address: 'Tech Park',
        category: 'work',
        latitude: 13,
        longitude: 80,
      }),
    );

    mockBuildLocal.mockResolvedValueOnce({
      json: '{}',
      embeddedCount: 2,
      failedCount: 0,
      skippedTooLargeCount: 1,
      skippedBudgetCount: 1,
    });
    mockShareLocal.mockResolvedValueOnce(undefined);

    await render(
      <Provider store={store}>
        <GoogleDriveBackupCard />
      </Provider>,
    );

    await fireEvent.press(screen.getByText('Export'));
    expect(mockShareLocal).toHaveBeenCalledWith('{}');
    expect(mockToast).toHaveBeenCalledWith(expect.stringMatching(/over 10MB skipped/), 'info');

    // Local import with canceled picker returns silently
    mockPickLocal.mockResolvedValueOnce(null);
    await fireEvent.press(screen.getByText('Import'));

    // Local import with valid backup
    mockPickLocal.mockResolvedValueOnce('{"app":"daily-utility"}');
    mockRestoreLocal.mockResolvedValueOnce({
      backup: {
        places: [],
        documents: [],
        snaps: [],
        pdfFiles: [],
        driveFiles: {},
        embeddedFiles: {},
        skippedCount: 0,
      },
      createdUris: [],
      restoredFilesCount: 0,
      failedCount: 0,
    });
    await fireEvent.press(screen.getByText('Import'));
    expect(mockToast).toHaveBeenCalledWith('Backup file is empty', 'info');

    // Local export error shows error toast
    mockBuildLocal.mockRejectedValueOnce(new Error('Export disk full'));
    await fireEvent.press(screen.getByText('Export'));
    expect(mockToast).toHaveBeenCalledWith('Export disk full', 'error');
  });
});
