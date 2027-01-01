import { TurboModuleRegistry } from 'react-native';

export type AutoScanOutcome =
  | { kind: 'unavailable' }
  | { kind: 'cancelled' }
  | { kind: 'scanned'; uris: string[] };

/**
 * True inside native Android APK / Play Store AAB / iOS dev & release builds
 * where react-native-document-scanner-plugin (ML Kit / VisionKit) is linked.
 * Returns false in Expo Go so the app falls back smoothly to expo-image-picker.
 */
export function isAutoCornerScannerAvailable(): boolean {
  try {
    return Boolean(TurboModuleRegistry.get('DocumentScanner'));
  } catch {
    return false;
  }
}

export async function scanWithAutoCornerDetection(
  maxPages = 24,
): Promise<AutoScanOutcome> {
  if (!isAutoCornerScannerAvailable()) {
    return { kind: 'unavailable' };
  }

  try {
    // Lazy require so Jest / Expo Go never crash on module load if native module is absent.
    const mod = require('react-native-document-scanner-plugin') as typeof import('react-native-document-scanner-plugin');
    const scanner = mod.default;

    const response = await scanner.scanDocument({
      croppedImageQuality: 100,
      maxNumDocuments: maxPages,
      responseType: mod.ResponseType.ImageFilePath,
    });

    if (response.status === mod.ScanDocumentResponseStatus.Cancel) {
      return { kind: 'cancelled' };
    }

    const uris = (response.scannedImages ?? []).filter((u) => typeof u === 'string' && u.length > 0);
    if (uris.length === 0) {
      return { kind: 'cancelled' };
    }

    return { kind: 'scanned', uris };
  } catch {
    return { kind: 'unavailable' };
  }
}
