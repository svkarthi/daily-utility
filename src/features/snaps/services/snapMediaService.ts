import * as Clipboard from 'expo-clipboard';
import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import { Platform, Share, ToastAndroid } from 'react-native';

import {
  extractTextFromPages,
  type OcrProgressCallback,
} from '../../scanner/services/ocrService';
import type { SavedSnap } from '../types';

export type SnapMediaSource = 'camera' | 'library';

async function persistNativeSnap(uri: string): Promise<string> {
  try {
    const dir = new Directory(Paths.document, 'snap-vault');
    if (!dir.exists) {
      dir.create({ intermediates: true });
    }
    const ext = uri.split('.').pop()?.split('?')[0] || 'jpg';
    const dest = new File(
      dir,
      `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`,
    );
    const src = new File(uri);
    src.copy(dest);
    return dest.uri;
  } catch {
    return uri;
  }
}

export async function persistSnapToVaultIfNeeded(uri: string): Promise<string> {
  if (Platform.OS === 'web' || uri.startsWith('data:') || uri.includes('/snap-vault/')) {
    return uri;
  }
  return persistNativeSnap(uri);
}

export async function pickSnapImages(
  source: SnapMediaSource,
  allowMultiple = true,
): Promise<string[]> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      throw new Error('Camera permission is required to take a photo.');
    }
  } else if (Platform.OS !== 'web') {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      throw new Error('Photo library permission is required to import screenshots or photos.');
    }
  }

  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    allowsMultipleSelection: source === 'library' && allowMultiple,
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

  const uris: string[] = [];
  for (const asset of result.assets) {
    if (Platform.OS === 'web') {
      if (asset.base64) {
        const mime = asset.mimeType || 'image/jpeg';
        uris.push(`data:${mime};base64,${asset.base64}`);
      } else {
        uris.push(asset.uri);
      }
    } else {
      uris.push(await persistNativeSnap(asset.uri));
    }
  }

  return uris;
}

export async function extractTextFromSnap(
  imageUri: string,
  onProgress?: OcrProgressCallback,
): Promise<string> {
  return extractTextFromPages(
    [
      {
        id: 'snap-ocr',
        uri: imageUri,
        rotation: 0,
        filter: 'original',
        addedAt: new Date().toISOString(),
      },
    ],
    onProgress,
  );
}

export async function shareSnapImage(snap: SavedSnap): Promise<void> {
  const lines = [
    snap.title,
    snap.caption ? snap.caption : null,
    snap.ocrText ? `Extracted text:\n${snap.ocrText}` : null,
  ].filter(Boolean);
  const message = lines.join('\n\n');

  if (!snap.imageUri.startsWith('data:')) {
    // iOS supports sharing a file URL and message together.
    if (Platform.OS === 'ios') {
      await Share.share({ title: snap.title, message, url: snap.imageUri });
      return;
    }

    // Android ignores Share.share's url property. Share the actual image via
    // expo-sharing and copy the notes so they can be pasted alongside it.
    if (Platform.OS === 'android' && (await Sharing.isAvailableAsync())) {
      await Clipboard.setStringAsync(message);
      await Sharing.shareAsync(snap.imageUri, { dialogTitle: snap.title });
      ToastAndroid.show('Notes copied — paste with image', ToastAndroid.SHORT);
      return;
    }
  }

  await Share.share({ title: snap.title, message });
}
