import * as MediaLibrary from 'expo-media-library/legacy';
import { Platform } from 'react-native';

export type DeviceScreenshotAsset = {
  id: string;
  uri: string;
  filename: string;
  creationTime: number;
};

export async function hasScreenshotsPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const { granted } = await MediaLibrary.getPermissionsAsync(false, ['photo']);
    return granted;
  } catch {
    return false;
  }
}

export async function requestScreenshotsPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const { granted } = await MediaLibrary.requestPermissionsAsync(false, ['photo']);
    return granted;
  } catch {
    return false;
  }
}

export async function fetchRecentDeviceScreenshots(
  limit = 12,
): Promise<DeviceScreenshotAsset[]> {
  if (Platform.OS === 'web') return [];

  try {
    const granted = await hasScreenshotsPermission();
    if (!granted) return [];

    const album = await MediaLibrary.getAlbumAsync('Screenshots');
    if (album) {
      const page = await MediaLibrary.getAssetsAsync({
        album,
        mediaType: ['photo'],
        sortBy: [['creationTime', false]],
        first: limit,
      });
      return page.assets.map((a) => ({
        id: a.id,
        uri: a.uri,
        filename: a.filename,
        creationTime: a.creationTime,
      }));
    }

    // Fallback for devices where the Screenshots folder has a localized/OEM name
    const recent = await MediaLibrary.getAssetsAsync({
      mediaType: ['photo'],
      sortBy: [['creationTime', false]],
      first: 40,
    });
    const matched = recent.assets.filter((a) =>
      a.filename.toLowerCase().includes('screenshot'),
    );
    return (matched.length > 0 ? matched : recent.assets).slice(0, limit).map((a) => ({
      id: a.id,
      uri: a.uri,
      filename: a.filename,
      creationTime: a.creationTime,
    }));
  } catch {
    return [];
  }
}
