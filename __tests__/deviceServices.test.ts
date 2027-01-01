import { clearManagedFolder, deleteManagedFile, isManagedLocalFile } from '../src/core/storage/fileCleanup';
import { captureCurrentLocation, getSilentCurrentCoords, reverseGeocodeCoords } from '../src/features/places/services/locationService';
import { pickPlacePhoto } from '../src/features/places/services/photoService';
import { captureScanPages, rotateNativeImage90 } from '../src/features/scanner/services/scanImageService';
import {
  fetchRecentDeviceScreenshots, hasScreenshotsPermission, requestScreenshotsPermission,
} from '../src/features/snaps/services/recentScreenshotsService';
import {
  extractTextFromSnap, persistSnapToVaultIfNeeded, pickSnapImages, shareSnapImage,
} from '../src/features/snaps/services/snapMediaService';

let mockPlatform = 'android';
const mockDirectories = new Set<string>();
const mockFiles = new Map<string, string>();
const mockCameraPermission = jest.fn();
const mockPhotoPermission = jest.fn();
const mockLaunchCamera = jest.fn();
const mockLaunchLibrary = jest.fn();
const mockAutoScan = jest.fn();
const mockRotate = jest.fn();
const mockGetGeolocation = jest.fn();
const mockCheckLocationPermission = jest.fn();
const mockRequestLocationPermission = jest.fn();
const mockCurrentPosition = jest.fn();
const mockLastPosition = jest.fn();
const mockAddress = jest.fn();
const mockGetPhotoPermission = jest.fn();
const mockAlbum = jest.fn();
const mockAssets = jest.fn();
const mockClipboard = jest.fn();
const mockShareFile = jest.fn();
const mockShareText = jest.fn();
const mockCanShare = jest.fn();
const mockOcr = jest.fn();

jest.mock('react-native', () => ({
  Platform: { get OS() { return mockPlatform; } },
  Share: { share: (...args: unknown[]) => mockShareText(...args) },
  ToastAndroid: { show: jest.fn(), SHORT: 0 },
}));
jest.mock('expo-file-system', () => ({
  Paths: { document: 'file:///documents' },
  Directory: class {
    uri: string;
    constructor(root: string, name: string) { this.uri = `${root}/${name}`; }
    get exists() { return mockDirectories.has(this.uri); }
    create() { mockDirectories.add(this.uri); }
    delete() { mockDirectories.delete(this.uri); }
  },
  File: class {
    uri: string;
    constructor(parent: string | { uri: string }, name?: string) {
      this.uri = typeof parent === 'string' ? parent : `${parent.uri}/${name}`;
    }
    get exists() { return mockFiles.has(this.uri); }
    delete() { mockFiles.delete(this.uri); }
    copy(destination: { uri: string }) {
      const value = mockFiles.get(this.uri);
      if (value === undefined) throw new Error('Missing source file');
      mockFiles.set(destination.uri, value);
    }
  },
}));
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: () => mockCameraPermission(),
  requestMediaLibraryPermissionsAsync: () => mockPhotoPermission(),
  launchCameraAsync: (options: unknown) => mockLaunchCamera(options),
  launchImageLibraryAsync: (options: unknown) => mockLaunchLibrary(options),
}));
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  manipulateAsync: (...args: unknown[]) => mockRotate(...args),
}));
jest.mock('../src/features/scanner/services/nativeScanner', () => ({
  isAutoCornerScannerAvailable: () => true,
  scanWithAutoCornerDetection: (limit: number) => mockAutoScan(limit),
}));
jest.mock('expo-location', () => ({
  Accuracy: { High: 5, Balanced: 3 },
  requestForegroundPermissionsAsync: () => mockRequestLocationPermission(),
  getForegroundPermissionsAsync: () => mockCheckLocationPermission(),
  getCurrentPositionAsync: (options: unknown) => mockCurrentPosition(options),
  getLastKnownPositionAsync: () => mockLastPosition(),
  reverseGeocodeAsync: (coords: unknown) => mockAddress(coords),
}));
jest.mock('expo-media-library/legacy', () => ({
  requestPermissionsAsync: (...args: unknown[]) => mockPhotoPermission(...args),
  getPermissionsAsync: (...args: unknown[]) => mockGetPhotoPermission(...args),
  getAlbumAsync: (title: string) => mockAlbum(title),
  getAssetsAsync: (options: unknown) => mockAssets(options),
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: (text: string) => mockClipboard(text) }));
jest.mock('expo-sharing', () => ({
  isAvailableAsync: () => mockCanShare(),
  shareAsync: (...args: unknown[]) => mockShareFile(...args),
}));
jest.mock('../src/features/scanner/services/ocrService', () => ({
  extractTextFromPages: (...args: unknown[]) => mockOcr(...args),
}));

const coords = { latitude: 13, longitude: 80, accuracy: 9.6 };
const rawPhoto = 'file:///cache/image.jpg';
const asset = { uri: rawPhoto, base64: 'YWJj', mimeType: 'image/png' };

beforeEach(() => {
  jest.resetAllMocks();
  mockPlatform = 'android';
  mockDirectories.clear();
  mockFiles.clear();
  mockFiles.set(rawPhoto, 'original image');
  mockCameraPermission.mockResolvedValue({ granted: true });
  mockPhotoPermission.mockResolvedValue({ granted: true });
  mockLaunchCamera.mockResolvedValue({ canceled: false, assets: [asset] });
  mockLaunchLibrary.mockResolvedValue({ canceled: false, assets: [asset] });
});

afterEach(() => jest.restoreAllMocks());

it('uses a cached GPS fix if a fresh fix fails and keeps coordinates when geocoding is offline', async () => {
  mockRequestLocationPermission.mockResolvedValue({ status: 'granted' });
  mockCurrentPosition.mockRejectedValueOnce(new Error('GPS busy'));
  mockLastPosition.mockResolvedValue({ coords });
  mockAddress.mockResolvedValueOnce([{
    name: 'Library', streetNumber: '1', street: 'Main Street', district: 'North',
    city: 'North', region: 'Tamil Nadu', postalCode: '600001',
  }]);
  await expect(captureCurrentLocation()).resolves.toEqual({
    latitude: 13, longitude: 80, accuracyMeters: 10,
    address: 'Library, 1 Main Street, North, Tamil Nadu, 600001',
  });
  mockAddress.mockRejectedValueOnce(new Error('Offline'));
  await expect(reverseGeocodeCoords(13, 80)).resolves.toBe('');
  mockLastPosition.mockResolvedValueOnce(null);
  mockCurrentPosition.mockRejectedValueOnce(new Error('GPS busy'));
  await expect(captureCurrentLocation()).rejects.toThrow('Could not get a GPS fix');
  mockRequestLocationPermission.mockResolvedValueOnce({ status: 'denied' });
  await expect(captureCurrentLocation()).rejects.toThrow('Location permission was denied');
});

it('retrieves silent GPS coordinates only with existing permission', async () => {
  mockCheckLocationPermission.mockResolvedValueOnce({ status: 'denied' });
  await expect(getSilentCurrentCoords()).resolves.toBeNull();
  mockCheckLocationPermission.mockResolvedValue({ status: 'granted' });
  mockLastPosition.mockResolvedValue(null);
  mockCurrentPosition.mockResolvedValueOnce({ coords });
  await expect(getSilentCurrentCoords()).resolves.toEqual({ latitude: 13, longitude: 80 });
  mockCurrentPosition.mockRejectedValueOnce(new Error('No GPS'));
  await expect(getSilentCurrentCoords()).resolves.toBeNull();
  expect(mockRequestLocationPermission).not.toHaveBeenCalled();
});

it('uses browser geolocation and the returned address on web', async () => {
  mockPlatform = 'web';
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    geolocation: { getCurrentPosition: mockGetGeolocation },
  } });
  const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  const get = jest.fn();
  Object.defineProperty(globalThis, 'fetch', { configurable: true, value: get });
  try {
    mockGetGeolocation.mockImplementationOnce((success) => success({ coords }));
    get.mockResolvedValueOnce({ ok: true, json: async () => ({ display_name: 'Main Street' }) });
    await expect(captureCurrentLocation()).resolves.toMatchObject({ latitude: 13, address: 'Main Street' });
    expect(get).toHaveBeenCalledWith(expect.stringMatching(/lat=13&lon=80/), expect.anything());
    mockGetGeolocation.mockImplementationOnce((_success, failure) => failure({ message: 'Denied' }));
    await expect(captureCurrentLocation()).rejects.toThrow('Denied');
    await expect(getSilentCurrentCoords()).resolves.toBeNull();
  } finally {
    if (originalFetch) Object.defineProperty(globalThis, 'fetch', originalFetch);
    else Reflect.deleteProperty(globalThis, 'fetch');
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
    else Reflect.deleteProperty(globalThis, 'navigator');
  }
});

it('copies native landmark photos out of cache and only cleans up managed paths', async () => {
  const uri = await pickPlacePhoto('camera');
  expect(uri).toMatch(/\/place-photos\/place_.*\.jpg$/);
  expect(mockFiles.get(uri!)).toBe('original image');
  expect(isManagedLocalFile(rawPhoto)).toBe(false);
  deleteManagedFile(rawPhoto);
  expect(mockFiles.has(rawPhoto)).toBe(true);
  deleteManagedFile(uri!);
  expect(mockFiles.has(uri!)).toBe(false);
  clearManagedFolder('place-photos');
  expect(mockDirectories.has('file:///documents/place-photos')).toBe(false);
  mockPhotoPermission.mockResolvedValueOnce({ granted: false });
  await expect(pickPlacePhoto('library')).rejects.toThrow('Photo library permission');
});

it('imports web images as data URLs and returns cleanly when a picker is cancelled', async () => {
  mockPlatform = 'web';
  await expect(pickPlacePhoto('library')).resolves.toBe('data:image/png;base64,YWJj');
  await expect(pickSnapImages('library')).resolves.toEqual(['data:image/png;base64,YWJj']);
  await expect(captureScanPages('library')).resolves.toMatchObject({
    pages: [{ uri: 'data:image/png;base64,YWJj', rotation: 0, filter: 'document' }],
    usedAutoCornerDetection: false,
  });
  mockLaunchLibrary.mockResolvedValue({ canceled: true, assets: null });
  await expect(pickPlacePhoto('library')).resolves.toBeNull();
  await expect(pickSnapImages('library')).resolves.toEqual([]);
  await expect(captureScanPages('library')).resolves.toEqual({ pages: [], usedAutoCornerDetection: false });
  expect(mockPhotoPermission).not.toHaveBeenCalled();
});

it('uses automatic document capture, falls back to camera with permission, and persists native rotation', async () => {
  mockAutoScan.mockResolvedValueOnce({ kind: 'scanned', uris: ['/cache/image.jpg'] });
  const result = await captureScanPages('camera');
  expect(result).toMatchObject({
    pages: [{ uri: expect.stringContaining('/scanned-docs/'), filter: 'original', rotation: 0 }],
    usedAutoCornerDetection: true,
  });
  expect(mockCameraPermission).not.toHaveBeenCalled();
  mockAutoScan.mockResolvedValueOnce({ kind: 'cancelled' });
  await expect(captureScanPages('camera')).resolves.toEqual({ pages: [], usedAutoCornerDetection: true });
  mockAutoScan.mockResolvedValue({ kind: 'unavailable' });
  await expect(captureScanPages('camera')).resolves.toMatchObject({
    pages: [{ filter: 'document' }], usedAutoCornerDetection: false,
  });
  mockCameraPermission.mockResolvedValueOnce({ granted: false });
  await expect(captureScanPages('camera')).rejects.toThrow('Camera permission');
  mockRotate.mockResolvedValueOnce({ uri: rawPhoto });
  await expect(rotateNativeImage90(rawPhoto)).resolves.toMatch(/\/scanned-docs\//);
  expect(mockRotate).toHaveBeenCalledWith(rawPhoto, [{ rotate: 90 }], expect.objectContaining({ format: 'jpeg' }));
  mockRotate.mockRejectedValueOnce(new Error('Bad image'));
  await expect(rotateNativeImage90(rawPhoto)).resolves.toBeNull();
});

it('extracts snap text and shares the image and notes on the supported platform', async () => {
  const [uri] = await pickSnapImages('library', false);
  expect(mockLaunchLibrary).toHaveBeenCalledWith(expect.objectContaining({ allowsMultipleSelection: false }));
  expect(mockFiles.get(uri)).toBe('original image');
  await expect(persistSnapToVaultIfNeeded(uri)).resolves.toBe(uri);
  mockOcr.mockResolvedValueOnce('ABC123');
  await expect(extractTextFromSnap(uri)).resolves.toBe('ABC123');
  expect(mockOcr).toHaveBeenCalledWith([expect.objectContaining({ uri, rotation: 0 })], undefined);

  const snap = {
    id: 'snap', title: 'Ticket', caption: 'Train', collection: 'tickets' as const,
    imageUri: uri, isFavorite: false, tags: [], ocrText: 'ABC123',
    createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
  };
  mockCanShare.mockResolvedValueOnce(true);
  await shareSnapImage(snap);
  expect(mockShareFile).toHaveBeenCalledWith(uri, {
    mimeType: 'image/jpeg',
    dialogTitle: 'Ticket',
  });
  expect(mockClipboard).toHaveBeenCalledWith('Ticket\n\nTrain\n\nExtracted text:\nABC123');
  mockPlatform = 'ios';
  await shareSnapImage(snap);
  expect(mockShareText).toHaveBeenCalledWith(expect.objectContaining({ url: uri, title: 'Ticket' }));
  mockPlatform = 'web';
  await shareSnapImage(snap);
  expect(mockShareText).toHaveBeenLastCalledWith({ title: 'Ticket', message: 'Ticket\n\nTrain\n\nExtracted text:\nABC123' });
});

it('reads the Screenshots album or filters the fallback photo list', async () => {
  const screenshot = { id: 'ss', uri: rawPhoto, filename: 'screenshot_001.jpg', creationTime: 10 };
  const other = { id: 'cam', uri: rawPhoto, filename: 'camera.jpg', creationTime: 20 };
  mockGetPhotoPermission.mockResolvedValue({ granted: true });
  await expect(hasScreenshotsPermission()).resolves.toBe(true);
  await expect(requestScreenshotsPermission()).resolves.toBe(true);
  const album = { id: 'album', title: 'Screenshots' };
  mockAlbum.mockResolvedValueOnce(album);
  mockAssets.mockResolvedValueOnce({ assets: [screenshot] });
  await expect(fetchRecentDeviceScreenshots(3)).resolves.toEqual([screenshot]);
  expect(mockAssets).toHaveBeenCalledWith(expect.objectContaining({ album, first: 3 }));

  mockAlbum.mockResolvedValueOnce(null);
  mockAssets.mockResolvedValueOnce({ assets: [other, screenshot] });
  await expect(fetchRecentDeviceScreenshots(1)).resolves.toEqual([screenshot]);
  mockGetPhotoPermission.mockRejectedValueOnce(new Error('Service unavailable'));
  await expect(fetchRecentDeviceScreenshots()).resolves.toEqual([]);
});
