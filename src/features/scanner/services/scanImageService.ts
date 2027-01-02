import { Directory, File, Paths } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import type { ScannedPage } from '../types';
import {
  isAutoCornerScannerAvailable,
  scanWithAutoCornerDetection,
} from './nativeScanner';

export type ScanSource = 'camera' | 'library';

export type CaptureScanResult = {
  pages: ScannedPage[];
  usedAutoCornerDetection: boolean;
};

export { isAutoCornerScannerAvailable };

function makePageId(): string {
  return `page_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeFileUri(uri: string): string {
  if (
    uri.startsWith('file://') ||
    uri.startsWith('content://') ||
    uri.startsWith('data:') ||
    uri.startsWith('http://') ||
    uri.startsWith('https://')
  ) {
    return uri;
  }
  return `file://${uri}`;
}

async function persistNativeFile(uri: string): Promise<string> {
  const normalized = normalizeFileUri(uri);
  if (normalized.includes('/scanned-docs/')) return normalized;
  const docsDir = new Directory(Paths.document, 'scanned-docs');
  if (!docsDir.exists) {
    docsDir.create({ intermediates: true });
  }
  const ext = normalized.split('.').pop()?.split('?')[0] || 'jpg';
  const dest = new File(
    docsDir,
    `scan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`,
  );
  try {
    const src = new File(normalized);
    await src.copy(dest);
    return dest.uri;
  } catch (err) {
    try {
      if (dest.exists) dest.delete();
    } catch {
      // ignore cleanup failure
    }
    throw new Error(
      err instanceof Error && err.message
        ? `Could not save scanned page to app storage: ${err.message}`
        : 'Could not save scanned page to app storage. Check available storage space and try again.',
    );
  }
}

export async function captureScanPages(
  source: ScanSource,
  captureOpts?: { maxPages?: number },
): Promise<CaptureScanResult> {
  const maxPages = captureOpts?.maxPages ?? 24;
  // Prefer native Google ML Kit (Android) / Apple VisionKit (iOS) automatic paper corner
  // detection & perspective de-warping whenever available in native builds.
  if (source === 'camera' && Platform.OS !== 'web') {
    const autoOutcome = await scanWithAutoCornerDetection(maxPages);
    if (autoOutcome.kind === 'cancelled') {
      return { pages: [], usedAutoCornerDetection: true };
    }
    if (autoOutcome.kind === 'scanned') {
      const now = new Date().toISOString();
      const pages: ScannedPage[] = [];
      for (const rawUri of autoOutcome.uris) {
        const storedUri = await persistNativeFile(rawUri);
        pages.push({
          id: makePageId(),
          uri: storedUri,
          rotation: 0,
          // ML Kit / VisionKit already flattens & enhances the paper, so default to 'original'
          // while still letting the user switch to Crisp Doc or B&W in the editor.
          filter: 'original',
          addedAt: now,
        });
      }
      return { pages, usedAutoCornerDetection: true };
    }
  }

  // Fallback for Web, Expo Go, or Gallery multi-page import:
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      throw new Error('Camera permission is required to scan documents.');
    }
  } else if (Platform.OS !== 'web') {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      throw new Error('Photo library permission is required to import document pages.');
    }
  }

  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    allowsEditing: source === 'camera',
    allowsMultipleSelection: source === 'library' && maxPages > 1,
    quality: 1,
    base64: Platform.OS === 'web',
  };

  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return { pages: [], usedAutoCornerDetection: false };
  }

  const now = new Date().toISOString();
  const pages: ScannedPage[] = [];

  for (const asset of result.assets) {
    let uri = asset.uri;
    if (Platform.OS === 'web') {
      if (asset.base64) {
        const mime = asset.mimeType || 'image/jpeg';
        uri = `data:${mime};base64,${asset.base64}`;
      }
    } else {
      uri = await persistNativeFile(asset.uri);
    }

    pages.push({
      id: makePageId(),
      uri,
      rotation: 0,
      filter: 'document',
      addedAt: now,
    });
  }

  return { pages, usedAutoCornerDetection: false };
}

/**
 * Physically rotates the image file 90° clockwise on native devices (baked into the file),
 * or returns null on Web so the UI/PDF CSS rotation handles it smoothly.
 */
export async function rotateNativeImage90(uri: string): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  try {
    const res = await manipulateAsync(uri, [{ rotate: 90 }], {
      compress: 0.85,
      format: SaveFormat.JPEG,
    });
    return await persistNativeFile(res.uri);
  } catch {
    return null;
  }
}
