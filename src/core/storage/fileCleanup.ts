import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

export type ManagedFolder =
  | 'place-photos'
  | 'scanned-docs'
  | 'snap-vault'
  | 'pdf-library'
  | 'signatures';

const MANAGED_SEGMENTS: ManagedFolder[] = [
  'place-photos',
  'scanned-docs',
  'snap-vault',
  'pdf-library',
  'signatures',
];

export function isManagedLocalFile(uri?: string): boolean {
  if (!uri || Platform.OS === 'web' || uri.startsWith('data:')) return false;
  return MANAGED_SEGMENTS.some((seg) => uri.includes(`/${seg}/`));
}

export function deleteManagedFile(uri?: string): void {
  if (!uri || !isManagedLocalFile(uri)) return;
  try {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Ignore already-deleted or inaccessible files.
  }
}

export function clearManagedFolder(folder: ManagedFolder): void {
  if (Platform.OS === 'web') return;
  try {
    const dir = new Directory(Paths.document, folder);
    if (dir.exists) {
      dir.delete();
    }
  } catch {
    // Ignore cleanup errors.
  }
}
