import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import type { SavedPdf } from '../../features/pdfreader/types';
import type { SavedPlace } from '../../features/places/types';
import type { ScannedDocument } from '../../features/scanner/types';
import type { SavedSnap } from '../../features/snaps/types';
import type { ManagedFolder } from '../storage/fileCleanup';
import type { GoogleDriveSyncSelection } from '../store/settingsSlice';
import {
  pdfAssetKey,
  placePhotoAssetKey,
  savedInkStampAssetKey,
  scanPageAssetKey,
  scanStampAssetKey,
  snapAssetKey,
} from './driveMediaSync';
import { isBackupFileAvailable } from './fileAvailability';
import { readLocalFileAsBase64, writeRestoredMediaFile } from './mediaFileIo';
import {
  type BackupSettings,
  type EmbeddedAssetRef,
  parseSuiteBackup,
  type ParsedSuiteBackup,
  serializeSuiteBackup,
  stripDeselectedDataUris,
} from './suiteBackup';

export const MAX_LOCAL_FILE_BYTES = 10 * 1024 * 1024; // 10 MB per file for single-JSON offline export
export const MAX_LOCAL_BUNDLE_BYTES = 25 * 1024 * 1024; // 25 MB total embedded RAM budget
export const MAX_LOCAL_IMPORT_JSON_BYTES = 45 * 1024 * 1024; // Accounts for 25MB * 4/3 Base64 + metadata

export type LocalBackupExportSummary = {
  json: string;
  embeddedCount: number;
  skippedTooLargeCount: number;
  skippedBudgetCount: number;
  failedCount: number;
};

export type LocalBackupRestoreSummary = {
  backup: ParsedSuiteBackup;
  createdUris: string[];
  restoredFilesCount: number;
  failedCount: number;
};

function sanitizeSegment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
}

function inferExtAndMime(
  uri: string,
  fallbackExt: 'jpg' | 'png' | 'pdf',
): { ext: string; mimeType: string } {
  const clean = uri.split('?')[0].toLowerCase();
  if (fallbackExt === 'pdf' || clean.endsWith('.pdf') || uri.startsWith('data:application/pdf')) {
    return { ext: 'pdf', mimeType: 'application/pdf' };
  }
  if (clean.endsWith('.png') || uri.startsWith('data:image/png')) {
    return { ext: 'png', mimeType: 'image/png' };
  }
  if (clean.endsWith('.webp') || uri.startsWith('data:image/webp')) {
    return { ext: 'webp', mimeType: 'image/webp' };
  }
  if (fallbackExt === 'png') {
    return { ext: 'png', mimeType: 'image/png' };
  }
  return { ext: 'jpg', mimeType: 'image/jpeg' };
}

const BASE64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let i = 0; i < alphabet.length; i++) {
    table[alphabet.charCodeAt(i)] = i;
  }
  return table;
})();

/**
 * Pure-JS RFC 4648 Base64 decoder (works identically in Hermes, JSC, V8, Android release,
 * iOS, Web, and Node with zero dependency on `globalThis.atob` or Node `Buffer`).
 */
export function decodeBase64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/[\r\n\s]+/g, '');
  if (!clean) return new Uint8Array(0);
  if (clean.length % 4 === 1) {
    throw new Error('Invalid Base64 data in backup file.');
  }
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const outLen = Math.floor((clean.length * 3) / 4) - pad;
  const out = new Uint8Array(outLen);
  let outIdx = 0;

  for (let i = 0; i < clean.length; i += 4) {
    const c0 = clean.charCodeAt(i);
    const c1 = clean.charCodeAt(i + 1);
    const c2 = i + 2 < clean.length ? clean.charCodeAt(i + 2) : 61;
    const c3 = i + 3 < clean.length ? clean.charCodeAt(i + 3) : 61;

    const v0 = c0 < 128 ? BASE64_LOOKUP[c0] : -1;
    const v1 = c1 < 128 ? BASE64_LOOKUP[c1] : -1;
    const v2 = c2 === 61 ? 0 : c2 < 128 ? BASE64_LOOKUP[c2] : -1;
    const v3 = c3 === 61 ? 0 : c3 < 128 ? BASE64_LOOKUP[c3] : -1;

    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) {
      throw new Error('Invalid Base64 character in backup file.');
    }

    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    if (outIdx < outLen) out[outIdx++] = (triple >> 16) & 0xff;
    if (outIdx < outLen) out[outIdx++] = (triple >> 8) & 0xff;
    if (outIdx < outLen) out[outIdx++] = triple & 0xff;
  }

  return out;
}

/**
 * Builds a single offline JSON backup bundle, optionally embedding base64 files
 * for any combination of Photos, Scans, Snaps, and PDFs.
 */
export async function buildLocalBackupJson(
  data: {
    places: SavedPlace[];
    documents: ScannedDocument[];
    snaps: SavedSnap[];
    pdfFiles: SavedPdf[];
    settings?: BackupSettings;
  },
  selection: GoogleDriveSyncSelection,
): Promise<LocalBackupExportSummary> {
  const pending: {
    key: string;
    uri: string;
    folder: ManagedFolder;
    name: string;
    mimeType: string;
  }[] = [];

  if (selection.placePhotos) {
    for (const place of data.places) {
      if (!place.photoUri) continue;
      const { ext, mimeType } = inferExtAndMime(place.photoUri, 'jpg');
      pending.push({
        key: placePhotoAssetKey(place.id),
        uri: place.photoUri,
        folder: 'place-photos',
        name: `local__place-photos__${sanitizeSegment(place.id)}.${ext}`,
        mimeType,
      });
    }
  }

  if (selection.scans) {
    for (const doc of data.documents) {
      for (const page of doc.pages) {
        if (page.uri) {
          const { ext, mimeType } = inferExtAndMime(page.uri, 'jpg');
          pending.push({
            key: scanPageAssetKey(doc.id, page.id),
            uri: page.uri,
            folder: 'scanned-docs',
            name: `local__scanned-docs__${sanitizeSegment(doc.id)}_${sanitizeSegment(page.id)}.${ext}`,
            mimeType,
          });
        }
        for (const ann of page.annotations ?? []) {
          if (ann.type !== 'stamp' || !ann.imageUri) continue;
          const { ext, mimeType } = inferExtAndMime(ann.imageUri, 'png');
          pending.push({
            key: scanStampAssetKey(doc.id, page.id, ann.id),
            uri: ann.imageUri,
            folder: 'scanned-docs',
            name: `local__scanned-docs__${sanitizeSegment(doc.id)}_${sanitizeSegment(page.id)}_stamp_${sanitizeSegment(ann.id)}.${ext}`,
            mimeType,
          });
        }
      }
    }
    if (data.settings?.savedInkStampUri) {
      const { ext, mimeType } = inferExtAndMime(data.settings.savedInkStampUri, 'png');
      pending.push({
        key: savedInkStampAssetKey(),
        uri: data.settings.savedInkStampUri,
        folder: 'scanned-docs',
        name: `local__scanned-docs__saved_ink_stamp.${ext}`,
        mimeType,
      });
    }
  }

  if (selection.snaps) {
    for (const snap of data.snaps) {
      if (!snap.imageUri) continue;
      const { ext, mimeType } = inferExtAndMime(snap.imageUri, 'jpg');
      pending.push({
        key: snapAssetKey(snap.id),
        uri: snap.imageUri,
        folder: 'snap-vault',
        name: `local__snap-vault__${sanitizeSegment(snap.id)}.${ext}`,
        mimeType,
      });
    }
  }

  if (selection.pdfs) {
    for (const pdf of data.pdfFiles) {
      if (!pdf.fileUri) continue;
      const { ext, mimeType } = inferExtAndMime(pdf.fileUri, 'pdf');
      pending.push({
        key: pdfAssetKey(pdf.id),
        uri: pdf.fileUri,
        folder: 'pdf-library',
        name: `local__pdf-library__${sanitizeSegment(pdf.id)}.${ext}`,
        mimeType,
      });
    }
  }

  const embeddedFiles: Record<string, EmbeddedAssetRef> = {};
  let embeddedCount = 0;
  let embeddedTotalBytes = 0;
  let skippedTooLargeCount = 0;
  let skippedBudgetCount = 0;
  let failedCount = 0;

  for (const item of pending) {
    const remainingBudget = MAX_LOCAL_BUNDLE_BYTES - embeddedTotalBytes;
    if (remainingBudget <= 0) {
      skippedBudgetCount++;
      continue;
    }
    // Check per-file and remaining-bundle caps BEFORE reading base64 into memory
    const cap = Math.min(MAX_LOCAL_FILE_BYTES, remainingBudget);
    const read = await readLocalFileAsBase64(item.uri, cap);
    if (!read.ok) {
      if (read.reason === 'too_large') {
        if (remainingBudget < MAX_LOCAL_FILE_BYTES) {
          skippedBudgetCount++;
        } else {
          skippedTooLargeCount++;
        }
      } else {
        failedCount++;
      }
      continue;
    }
    if (read.sizeBytes > MAX_LOCAL_FILE_BYTES) {
      skippedTooLargeCount++;
      continue;
    }
    if (embeddedTotalBytes + read.sizeBytes > MAX_LOCAL_BUNDLE_BYTES) {
      skippedBudgetCount++;
      continue;
    }
    embeddedFiles[item.key] = {
      name: item.name,
      folder: item.folder,
      mimeType: item.mimeType,
      base64: read.base64,
    };
    embeddedTotalBytes += read.sizeBytes;
    embeddedCount++;
  }

  // Strip all inline `data:` URIs from metadata so selected web blobs are never duplicated
  // or leaked past the 25MB offline bundle budget (restorable blobs live in `embeddedFiles`).
  const sanitized = stripDeselectedDataUris(data, {
    placePhotos: false,
    scans: false,
    snaps: false,
    pdfs: false,
  });
  const json = serializeSuiteBackup({
    ...sanitized,
    embeddedFiles,
  });

  return { json, embeddedCount, skippedTooLargeCount, skippedBudgetCount, failedCount };
}

/**
 * Restores any embedded files in a local backup JSON for the user-selected
 * categories into on-device managed folders and rewrites item URIs.
 */
export async function restoreEmbeddedLocalMedia(
  rawJson: string,
  selection: GoogleDriveSyncSelection,
): Promise<LocalBackupRestoreSummary> {
  const parsed = parseSuiteBackup(rawJson);
  const embedded = parsed.embeddedFiles ?? {};
  const keysToRestore = new Map<string, EmbeddedAssetRef>();

  const maybeQueue = (key: string, currentUri: string | undefined, enabled: boolean) => {
    if (!enabled) return;
    if (currentUri && isBackupFileAvailable(currentUri)) return;
    const ref = embedded[key];
    if (ref) {
      keysToRestore.set(key, ref);
    }
  };

  for (const place of parsed.places) {
    maybeQueue(placePhotoAssetKey(place.id), place.photoUri, selection.placePhotos);
  }
  for (const doc of parsed.documents) {
    for (const page of doc.pages) {
      maybeQueue(scanPageAssetKey(doc.id, page.id), page.uri, selection.scans);
      for (const ann of page.annotations ?? []) {
        if (ann.type === 'stamp') {
          maybeQueue(scanStampAssetKey(doc.id, page.id, ann.id), ann.imageUri, selection.scans);
        }
      }
    }
  }
  if (parsed.settings) {
    maybeQueue(
      savedInkStampAssetKey(),
      parsed.settings.savedInkStampUri ?? undefined,
      selection.scans,
    );
  }
  for (const snap of parsed.snaps) {
    maybeQueue(snapAssetKey(snap.id), snap.imageUri, selection.snaps);
  }
  for (const pdf of parsed.pdfFiles) {
    maybeQueue(pdfAssetKey(pdf.id), pdf.fileUri, selection.pdfs);
  }

  if (keysToRestore.size === 0) {
    return { backup: parsed, createdUris: [], restoredFilesCount: 0, failedCount: 0 };
  }

  const restoredUriByKey = new Map<string, string>();
  const createdUris: string[] = [];
  let restoredFilesCount = 0;
  let failedCount = 0;

  for (const [key, ref] of keysToRestore.entries()) {
    try {
      const bytes = decodeBase64ToBytes(ref.base64);
      if (bytes.byteLength > MAX_LOCAL_FILE_BYTES) {
        failedCount++;
        continue;
      }
      if (Platform.OS === 'web') {
        const mime = ref.mimeType || 'application/octet-stream';
        const dataUri = `data:${mime};base64,${ref.base64}`;
        restoredUriByKey.set(key, dataUri);
        restoredFilesCount++;
        continue;
      }
      const localUri = await writeRestoredMediaFile(ref.folder, ref.name, bytes);
      if (localUri) {
        restoredUriByKey.set(key, localUri);
        createdUris.push(localUri);
        restoredFilesCount++;
      } else {
        failedCount++;
      }
    } catch {
      failedCount++;
    }
  }

  const places = parsed.places.map((place) => {
    const uri = restoredUriByKey.get(placePhotoAssetKey(place.id));
    return uri ? { ...place, photoUri: uri } : place;
  });

  const documents = parsed.documents.map((doc) => ({
    ...doc,
    pages: doc.pages.map((page) => {
      const uri = restoredUriByKey.get(scanPageAssetKey(doc.id, page.id));
      let nextPage = uri ? { ...page, uri } : page;
      if (page.annotations?.some((a) => a.type === 'stamp')) {
        nextPage = {
          ...nextPage,
          annotations: page.annotations.map((ann) => {
            if (ann.type !== 'stamp') return ann;
            const stampUri = restoredUriByKey.get(scanStampAssetKey(doc.id, page.id, ann.id));
            return stampUri ? { ...ann, imageUri: stampUri } : ann;
          }),
        };
      }
      return nextPage;
    }),
  }));

  const snaps = parsed.snaps.map((snap) => {
    const uri = restoredUriByKey.get(snapAssetKey(snap.id));
    return uri ? { ...snap, imageUri: uri } : snap;
  });

  const pdfFiles = parsed.pdfFiles.map((pdf) => {
    const uri = restoredUriByKey.get(pdfAssetKey(pdf.id));
    return uri ? { ...pdf, fileUri: uri } : pdf;
  });

  const restoredInkStampUri = restoredUriByKey.get(savedInkStampAssetKey());
  const settings =
    parsed.settings && restoredInkStampUri
      ? { ...parsed.settings, savedInkStampUri: restoredInkStampUri }
      : parsed.settings;

  return {
    backup: {
      ...parsed,
      places,
      documents,
      snaps,
      pdfFiles,
      ...(settings ? { settings } : {}),
    },
    createdUris,
    restoredFilesCount,
    failedCount,
  };
}

/** Shares / saves a backup JSON file using the OS share sheet (or browser download on web). */
export async function shareLocalBackupFile(json: string): Promise<void> {
  const dateStamp = new Date().toISOString().slice(0, 10);
  const fileName = `daily-utility-backup-${dateStamp}.json`;

  if (Platform.OS === 'web') {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }

  const target = new File(Paths.cache, fileName);
  await target.write(json);

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('File sharing is not available on this device.');
  }

  await Sharing.shareAsync(target.uri, {
    mimeType: 'application/json',
    dialogTitle: 'Export Daily Utility Backup',
    UTI: 'public.json',
  });
}

/** Opens the system file picker to select a Daily Utility backup JSON file and returns its text. */
export async function pickLocalBackupJson(): Promise<string | null> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (res.canceled || !res.assets || res.assets.length === 0) {
    return null;
  }

  const asset = res.assets[0];
  if (!asset.uri) return null;
  if (typeof asset.size === 'number' && asset.size > MAX_LOCAL_IMPORT_JSON_BYTES) {
    throw new Error('Backup file is too large to import on this device (limit: 45 MB).');
  }

  if (Platform.OS === 'web') {
    const response = await fetch(asset.uri);
    return await response.text();
  }

  const pickedFile = new File(asset.uri);
  if (typeof pickedFile.size === 'number' && pickedFile.size > MAX_LOCAL_IMPORT_JSON_BYTES) {
    throw new Error('Backup file is too large to import on this device (limit: 45 MB).');
  }
  return await pickedFile.text();
}
