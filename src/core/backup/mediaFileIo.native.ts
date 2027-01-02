import { Directory, File, Paths } from 'expo-file-system';

import type { ManagedFolder } from '../storage/fileCleanup';

export const MAX_DRIVE_MEDIA_BYTES = 20 * 1024 * 1024; // 20 MB per file safety cap

export type LocalBinaryReadResult =
  | { ok: true; base64: string; sizeBytes: number }
  | { ok: false; reason: 'missing' | 'too_large' | 'unreadable' };

export async function readLocalFileAsBase64(
  uri: string,
  maxBytes: number = MAX_DRIVE_MEDIA_BYTES,
): Promise<LocalBinaryReadResult> {
  if (!uri) return { ok: false, reason: 'missing' };
  if (uri.startsWith('data:')) {
    const commaIdx = uri.indexOf(',');
    if (commaIdx === -1) return { ok: false, reason: 'unreadable' };
    const b64 = uri.slice(commaIdx + 1);
    const estBytes = Math.floor((b64.length * 3) / 4);
    if (estBytes > maxBytes) return { ok: false, reason: 'too_large' };
    return { ok: true, base64: b64, sizeBytes: estBytes };
  }
  try {
    const file = new File(uri);
    if (!file.exists) return { ok: false, reason: 'missing' };
    const size = typeof file.size === 'number' ? file.size : 0;
    if (size > maxBytes) return { ok: false, reason: 'too_large' };
    const base64 = await file.base64();
    const estBytes = size > 0 ? size : Math.floor((base64.length * 3) / 4);
    if (estBytes > maxBytes) return { ok: false, reason: 'too_large' };
    return { ok: true, base64, sizeBytes: estBytes };
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
}

export async function writeRestoredMediaFile(
  folder: ManagedFolder,
  fileName: string,
  bytes: Uint8Array,
): Promise<string | null> {
  try {
    const dir = new Directory(Paths.document, folder);
    dir.create({ intermediates: true, idempotent: true });
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const uniquePrefix = `r_${Date.now()}_${Math.random().toString(36).slice(2, 7)}_`;
    const target = new File(dir, `${uniquePrefix}${safeName}`);
    await target.write(bytes);
    return target.uri;
  } catch {
    return null;
  }
}

export function deleteRestoredMediaFile(uri: string): void {
  if (!uri || uri.startsWith('data:') || uri.startsWith('http')) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Best-effort cleanup of unused restored staging file.
  }
}
