import type { ManagedFolder } from '../storage/fileCleanup';

export const MAX_DRIVE_MEDIA_BYTES = 20 * 1024 * 1024;

export type LocalBinaryReadResult =
  | { ok: true; base64: string; sizeBytes: number }
  | { ok: false; reason: 'missing' | 'too_large' | 'unreadable' };

export async function readLocalFileAsBase64(
  uri: string,
  maxBytes: number = MAX_DRIVE_MEDIA_BYTES,
): Promise<LocalBinaryReadResult> {
  if (!uri || !uri.startsWith('data:')) return { ok: false, reason: 'missing' };
  const commaIdx = uri.indexOf(',');
  if (commaIdx === -1) return { ok: false, reason: 'unreadable' };
  const base64 = uri.slice(commaIdx + 1).replace(/\s+/g, '');
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  const exactBytes = Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
  if (exactBytes > maxBytes) return { ok: false, reason: 'too_large' };
  return { ok: true, base64, sizeBytes: exactBytes };
}

export async function writeRestoredMediaFile(
  _folder: ManagedFolder,
  _fileName: string,
  _bytes: Uint8Array,
): Promise<string | null> {
  return null;
}

export function deleteRestoredMediaFile(_uri: string): void {
  // No-op on web.
}
