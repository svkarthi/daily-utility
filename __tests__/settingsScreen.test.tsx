import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Provider } from 'react-redux';

import { serializeSuiteBackup } from '../src/core/backup/suiteBackup';
import SettingsScreen from '../src/core/screens/SettingsScreen';
import settings, { setGoogleDriveSession } from '../src/core/store/settingsSlice';
import pdfFiles, { addPdfFile } from '../src/features/pdfreader/store/pdfFilesSlice';
import places from '../src/features/places/store/placesSlice';
import documents from '../src/features/scanner/store/documentsSlice';
import snaps from '../src/features/snaps/store/snapsSlice';

const mockToast = jest.fn();
const mockUpload = jest.fn();
const mockDownload = jest.fn();
const mockFindRemote = jest.fn();
const mockNativeSignIn = jest.fn();
const mockNativeSupported = jest.fn();
const mockPrompt = jest.fn();
const mockCapture = jest.fn();
let mockAuthResponse: unknown;

jest.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: () => null }));
jest.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: jest.fn() }));
jest.mock('expo-auth-session/providers/google', () => ({
  useAuthRequest: () => [{}, mockAuthResponse, mockPrompt],
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0 }),
}));
jest.mock('../src/core/components/ToastProvider', () => ({ useToast: () => ({ showToast: mockToast }) }));
jest.mock('../src/core/components/BottomSheetModal', () => ({
  BottomSheetModal: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
    visible ? children : null,
}));
jest.mock('../src/core/theme', () => ({
  useTheme: () => ({ colors: {} }), fonts: {},
  spacing: { xs: 4, sm: 8, md: 16, lg: 24 }, radius: { lg: 16, md: 10, pill: 30 },
}));
jest.mock('../src/core/security/biometricAuth', () => ({ canUseBiometricAuth: async () => true }));
jest.mock('../src/core/monitoring/sentry', () => ({
  captureError: (...args: unknown[]) => mockCapture(...args),
}));
jest.mock('../src/core/backup/fileAvailability', () => ({
  isBackupFileAvailable: () => true,
}));
jest.mock('../src/core/sync/nativeGoogleSignIn', () => ({
  isNativeGoogleSignInSupported: () => mockNativeSupported(),
  nativeGoogleSignIn: (webClientId?: string) => mockNativeSignIn(webClientId),
  nativeGoogleSignOut: jest.fn(),
}));
jest.mock('../src/core/sync/googleDriveBackup', () => ({
  ...jest.requireActual('../src/core/sync/googleDriveBackup'),
  getDefaultGoogleClientIds: () => ({ webClientId: '', androidClientId: '', iosClientId: '' }),
  fetchGoogleUserEmail: async () => 'test@example.com',
  uploadSuiteBackupToDrive: (...args: unknown[]) => mockUpload(...args),
  downloadSuiteBackupFromDrive: (token: string) => mockDownload(token),
  findDriveBackupFile: (token: string) => mockFindRemote(token),
  listDriveAppDataFiles: async () => new Map(),
  uploadDriveBinaryFile: async (_t: string, name: string) => ({ id: `drv_${name}`, name }),
  downloadDriveBinaryFile: async () => new Uint8Array([1, 2, 3]),
}));

const createStore = () => configureStore({ reducer: { settings, places, documents, snaps, pdfFiles } });
const file = {
  id: 'guide', title: 'Guide', fileName: 'guide.pdf', fileUri: 'file:///guide.pdf',
  category: 'work' as const, fileSizeBytes: 100,
};
const showSettings = (store: ReturnType<typeof createStore>) =>
  render(<Provider store={store}><SettingsScreen /></Provider>);

beforeEach(() => {
  jest.clearAllMocks();
  mockNativeSupported.mockReturnValue(false);
  mockFindRemote.mockResolvedValue(null);
  mockAuthResponse = undefined;
});

it('stores appearance and maps preferences and requires the current PIN before disabling app lock', async () => {
  const store = createStore();
  await showSettings(store);
  await fireEvent.press(screen.getByText('Dark'));
  await fireEvent.press(screen.getByText('Default'));
  expect(store.getState().settings).toMatchObject({ themeMode: 'dark', mapApp: 'system' });

  await fireEvent(screen.getByRole('switch'), 'valueChange', true);
  await fireEvent.changeText(screen.getByLabelText('4-digit PIN'), '12a34');
  await fireEvent.press(screen.getByText('Enable'));
  expect(store.getState().settings.security).toEqual({ lockEnabled: true, fallbackPin: '1234' });

  await fireEvent(screen.getByRole('switch'), 'valueChange', false);
  await fireEvent.changeText(screen.getByLabelText('Current PIN'), '4321');
  await fireEvent.press(screen.getByText('Disable'));
  expect(screen.getByText(/Incorrect PIN/)).toBeTruthy();
  expect(store.getState().settings.security.lockEnabled).toBe(true);
  await fireEvent.changeText(screen.getByLabelText('Current PIN'), '1234');
  await fireEvent.press(screen.getByText('Disable'));
  expect(store.getState().settings.security).toEqual({ lockEnabled: false, fallbackPin: null });
  await fireEvent.press(screen.getByText('Shortcuts & Tips'));
  expect(screen.getByText('Open PDFs Anywhere')).toBeTruthy();
});

it('configures an OAuth client and starts the Google sign-in flow', async () => {
  const store = createStore();
  await showSettings(store);
  await fireEvent.press(screen.getByText('Sign in with Google'));
  await fireEvent.changeText(screen.getByPlaceholderText(/123456789-xxxx/), 'web.apps.googleusercontent.com');
  await fireEvent.press(screen.getByText('Save Client IDs'));
  expect(store.getState().settings.googleDrive.webClientId).toBe('web.apps.googleusercontent.com');
  await fireEvent.press(screen.getByText('Sign in with Google'));
  expect(mockPrompt).toHaveBeenCalledTimes(1);
});

it('saves a native Google session and backs up the current PDF library', async () => {
  const store = createStore();
  store.dispatch(addPdfFile(file));
  mockNativeSupported.mockReturnValue(true);
  mockNativeSignIn.mockResolvedValue({ accessToken: 'fake-token', email: 'test@example.com' });
  mockUpload.mockResolvedValue({ modifiedTime: '2026-12-01T00:00:00.000Z' });
  await showSettings(store);
  await fireEvent.press(screen.getByText('Sign in with Google'));
  expect(mockNativeSignIn).toHaveBeenCalledTimes(1);
  expect(store.getState().settings.googleDrive.userEmail).toBe('test@example.com');
  // Toggle PDFs off and back on via the shared per-category chip
  await fireEvent.press(screen.getByText('PDFs'));
  expect(store.getState().settings.googleDrive.syncFiles?.pdfs).toBe(false);
  await fireEvent.press(screen.getByText('PDFs'));
  expect(store.getState().settings.googleDrive.syncFiles?.pdfs).toBe(true);
  await fireEvent.press(screen.getByText('Back Up'));
  const [token, json] = mockUpload.mock.calls[0];
  expect(token).toBe('fake-token');
  expect(JSON.parse(json)).toMatchObject({ pdfFiles: [{ id: 'guide' }] });
  expect(store.getState().settings.googleDrive.lastBackedUpAt).toBe('2026-12-01T00:00:00.000Z');
});

it('merges a restored PDF and clears an expired session on a subsequent restore', async () => {
  const store = createStore();
  store.dispatch(addPdfFile({
    ...file, id: 'existing', fileName: 'local.pdf', fileUri: 'file:///local.pdf',
  }));
  store.dispatch(setGoogleDriveSession({ accessToken: 'fake-token', userEmail: null }));
  const pdf = pdfFiles(undefined, addPdfFile(file)).items[0];
  mockDownload.mockResolvedValueOnce(serializeSuiteBackup({ places: [], documents: [], snaps: [], pdfFiles: [pdf] }));
  await showSettings(store);
  await fireEvent.press(screen.getByText('Restore'));
  expect(store.getState().pdfFiles.items.map((item) => item.id).sort()).toEqual(['existing', 'guide']);

  const error = new Error('Google session expired');
  mockDownload.mockRejectedValueOnce(error);
  await fireEvent.press(screen.getByText('Restore'));
  expect(mockCapture).toHaveBeenCalledWith(error, 'googleDrive.restore');
  expect(store.getState().settings.googleDrive.accessToken).toBeNull();
  expect(screen.getByText('Sign in with Google')).toBeTruthy();
});

it('aborts backup without uploading when checking the existing Drive backup fails or is malformed', async () => {
  const store = createStore();
  store.dispatch(addPdfFile(file));
  store.dispatch(setGoogleDriveSession({ accessToken: 'fake-token', userEmail: 'test@example.com' }));
  mockFindRemote.mockResolvedValue({ id: 'remote_1', name: 'daily-utility-backup.json' });

  // 1. Download error
  mockDownload.mockRejectedValueOnce(new Error('Network offline'));
  await showSettings(store);
  await fireEvent.press(screen.getByText('Back Up'));
  expect(mockUpload).not.toHaveBeenCalled();
  expect(store.getState().settings.googleDrive.lastBackedUpAt).toBeNull();

  // 2. Malformed JSON
  mockDownload.mockResolvedValueOnce('{bad-json');
  await fireEvent.press(screen.getByText('Back Up'));
  expect(mockUpload).not.toHaveBeenCalled();
  expect(store.getState().settings.googleDrive.lastBackedUpAt).toBeNull();
});

it('warns before overwriting a Drive backup with missing records and allows Restore Instead without uploading', async () => {
  const store = createStore();
  store.dispatch(setGoogleDriveSession({ accessToken: 'fake-token', userEmail: 'test@example.com' }));
  const remotePdf = pdfFiles(undefined, addPdfFile(file)).items[0];
  const remoteJson = serializeSuiteBackup({
    places: [],
    documents: [],
    snaps: [],
    pdfFiles: [remotePdf],
  });
  mockFindRemote.mockResolvedValue({ id: 'remote_1', name: 'daily-utility-backup.json' });
  mockDownload.mockResolvedValue(remoteJson);

  await showSettings(store);
  await fireEvent.press(screen.getByText('Back Up'));

  // Overwrite sheet opens, nothing uploaded yet
  expect(screen.getByText('Restore Instead')).toBeTruthy();
  expect(mockUpload).not.toHaveBeenCalled();

  // Choosing Restore Instead restores the PDF and never overwrites Drive
  await fireEvent.press(screen.getByText('Restore Instead'));
  expect(mockUpload).not.toHaveBeenCalled();
  expect(store.getState().pdfFiles.items.map((p) => p.id)).toEqual(['guide']);
});
