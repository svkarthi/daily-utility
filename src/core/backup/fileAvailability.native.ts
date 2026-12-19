import { File } from 'expo-file-system';

export function isBackupFileAvailable(uri: string): boolean {
  if (!uri) return false;
  if (uri.startsWith('data:') || uri.startsWith('http://') || uri.startsWith('https://')) {
    return true;
  }
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}
