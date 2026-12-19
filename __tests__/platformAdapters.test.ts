import {
  isNativeGoogleSignInSupported, nativeGoogleSignIn, nativeGoogleSignOut,
} from '../src/core/sync/nativeGoogleSignIn.native';
import {
  isAutoCornerScannerAvailable, scanWithAutoCornerDetection,
} from '../src/features/scanner/services/nativeScanner.native';
import { extractTextFromPages, isOnDeviceOcrAvailable } from '../src/features/scanner/services/ocrService.web';

const mockNativeGet = jest.fn();
const mockScan = jest.fn();
const mockGoogleConfigure = jest.fn();
const mockPlayServices = jest.fn();
const mockSignIn = jest.fn();
const mockTokens = jest.fn();
const mockSignOut = jest.fn();
let mockPlatform = 'android';

jest.mock('react-native', () => ({
  Platform: { get OS() { return mockPlatform; } },
  TurboModuleRegistry: { get: (name: string) => mockNativeGet(name) },
}));
jest.mock('react-native-document-scanner-plugin', () => ({
  __esModule: true,
  default: { scanDocument: (options: unknown) => mockScan(options) },
  ResponseType: { ImageFilePath: 'imageFilePath' },
  ScanDocumentResponseStatus: { Cancel: 'cancel' },
}));
jest.mock('@react-native-google-signin/google-signin', () => ({
  statusCodes: { SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED' },
  GoogleSignin: {
    configure: (...args: unknown[]) => mockGoogleConfigure(...args),
    hasPlayServices: (...args: unknown[]) => mockPlayServices(...args),
    signIn: () => mockSignIn(),
    getTokens: () => mockTokens(),
    signOut: () => mockSignOut(),
  },
}));
beforeEach(() => {
  jest.clearAllMocks();
  mockPlatform = 'android';
});

it('detects a missing scanner module and provides safe fallbacks for cancellation and native errors', async () => {
  mockNativeGet.mockReturnValueOnce(null);
  await expect(scanWithAutoCornerDetection()).resolves.toEqual({ kind: 'unavailable' });
  mockNativeGet.mockImplementationOnce(() => { throw new Error('Module registry unavailable'); });
  expect(isAutoCornerScannerAvailable()).toBe(false);
  mockNativeGet.mockReturnValue({});
  mockScan.mockResolvedValueOnce({ status: 'cancel' })
    .mockResolvedValueOnce({ status: 'success', scannedImages: [] })
    .mockRejectedValueOnce(new Error('Scanner failed'));
  await expect(scanWithAutoCornerDetection()).resolves.toEqual({ kind: 'cancelled' });
  await expect(scanWithAutoCornerDetection()).resolves.toEqual({ kind: 'cancelled' });
  await expect(scanWithAutoCornerDetection()).resolves.toEqual({ kind: 'unavailable' });
  mockScan.mockResolvedValueOnce({ status: 'success', scannedImages: ['', null, 'file:///page.jpg'] });
  await expect(scanWithAutoCornerDetection(5)).resolves.toEqual({ kind: 'scanned', uris: ['file:///page.jpg'] });
  expect(mockScan).toHaveBeenLastCalledWith({ croppedImageQuality: 92, maxNumDocuments: 5, responseType: 'imageFilePath' });
});

it('requests Android Drive credentials, distinguishes cancellation, and handles sign-out errors', async () => {
  expect(isNativeGoogleSignInSupported()).toBe(true);
  mockPlatform = 'ios';
  expect(isNativeGoogleSignInSupported()).toBe(false);
  mockPlatform = 'android';
  await expect(nativeGoogleSignIn('')).rejects.toThrow('Web Client ID is missing');
  mockSignIn.mockResolvedValueOnce({ type: 'cancelled' })
    .mockResolvedValueOnce({ type: 'success', data: { user: { email: 'test@example.com' } } })
    .mockResolvedValueOnce({ type: 'success', data: { user: { email: 'test@example.com' } } })
    .mockRejectedValueOnce({ code: 'DEVELOPER_ERROR', message: 'code 10' });
  await expect(nativeGoogleSignIn('web-client-id')).resolves.toBeNull();
  expect(mockTokens).not.toHaveBeenCalled();
  mockTokens.mockResolvedValueOnce({ accessToken: '' }).mockResolvedValueOnce({ accessToken: 'fake-token' });
  await expect(nativeGoogleSignIn('web-client-id')).rejects.toThrow('did not return a Drive access token');
  await expect(nativeGoogleSignIn('web-client-id')).resolves.toEqual({ accessToken: 'fake-token', email: 'test@example.com' });
  await expect(nativeGoogleSignIn('web-client-id')).rejects.toThrow('DEVELOPER_ERROR 10');
  expect(mockGoogleConfigure).toHaveBeenCalledTimes(1);
  expect(mockGoogleConfigure).toHaveBeenCalledWith(expect.objectContaining({ webClientId: 'web-client-id' }));
  expect(mockPlayServices).toHaveBeenCalledWith({ showPlayServicesUpdateDialog: true });
  mockSignOut.mockRejectedValueOnce(new Error('Already signed out'));
  await expect(nativeGoogleSignOut()).resolves.toBeUndefined();
});

it('returns immediately for an empty web OCR request', async () => {
  expect(isOnDeviceOcrAvailable()).toBe(true);
  const progress = jest.fn();
  await expect(extractTextFromPages([], progress)).resolves.toBe('');
  expect(progress).not.toHaveBeenCalled();
});
