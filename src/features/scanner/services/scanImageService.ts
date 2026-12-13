import { Directory, File, Paths } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import type { ScannedPage } from '../types';

export type ScanSource = 'camera' | 'library';

function makePageId(): string {
  return `page_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

async function persistNativeFile(uri: string): Promise<string> {
  try {
    const docsDir = new Directory(Paths.document, 'scanned-docs');
    if (!docsDir.exists) {
      docsDir.create({ intermediates: true });
    }
    const ext = uri.split('.').pop()?.split('?')[0] || 'jpg';
    const dest = new File(docsDir, `scan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`);
    const src = new File(uri);
    src.copy(dest);
    return dest.uri;
  } catch {
    return uri;
  }
}

export async function captureScanPages(source: ScanSource): Promise<ScannedPage[]> {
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
    allowsMultipleSelection: source === 'library',
    quality: 0.8,
    base64: Platform.OS === 'web',
  };

  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return [];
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

  return pages;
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
