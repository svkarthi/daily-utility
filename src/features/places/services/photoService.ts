import { Directory, File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

export type PhotoSource = 'camera' | 'library';

export async function pickPlacePhoto(source: PhotoSource): Promise<string | null> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      throw new Error('Camera permission is required to capture a landmark photo.');
    }
  } else if (Platform.OS !== 'web') {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      throw new Error('Photo library permission is required to select a photo.');
    }
  }

  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [16, 10],
    quality: 0.65,
    base64: Platform.OS === 'web',
  };

  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);

  if (result.canceled || !result.assets?.[0]) {
    return null;
  }

  const asset = result.assets[0];

  if (Platform.OS === 'web') {
    if (asset.base64) {
      const mime = asset.mimeType || 'image/jpeg';
      return `data:${mime};base64,${asset.base64}`;
    }
    return asset.uri;
  }

  // Copy into permanent app document storage so OS cache cleanup never deletes saved photos.
  try {
    const photosDir = new Directory(Paths.document, 'place-photos');
    if (!photosDir.exists) {
      photosDir.create({ intermediates: true });
    }
    const ext = asset.uri.split('.').pop()?.split('?')[0] || 'jpg';
    const dest = new File(photosDir, `place_${Date.now()}.${ext}`);
    const src = new File(asset.uri);
    src.copy(dest);
    return dest.uri;
  } catch {
    return asset.uri;
  }
}
