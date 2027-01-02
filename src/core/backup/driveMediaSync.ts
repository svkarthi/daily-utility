import type { SavedPdf } from '../../features/pdfreader/types';
import type { SavedPlace } from '../../features/places/types';
import type { ScannedDocument } from '../../features/scanner/types';
import type { SavedSnap } from '../../features/snaps/types';
import type { ManagedFolder } from '../storage/fileCleanup';
import type { GoogleDriveSyncSelection } from '../store/settingsSlice';
import {
  deleteDriveFileById,
  downloadDriveBinaryFile,
  type DriveBackupMetadata,
  listDriveAppDataFiles,
  uploadDriveBinaryFile,
} from '../sync/googleDriveBackup';
import { isBackupFileAvailable } from './fileAvailability';
import { readLocalFileAsBase64, writeRestoredMediaFile } from './mediaFileIo';
import type { BackupSettings, DriveAssetRef, ParsedSuiteBackup } from './suiteBackup';

export type DriveMediaProgress = {
  completed: number;
  total: number;
};

export type DriveMediaUploadSummary = {
  driveFiles: Record<string, DriveAssetRef>;
  existingByName: Map<string, DriveBackupMetadata>;
  failedKeys: string[];
  uploadErrorKeys: string[];
  uploadedCount: number;
  reusedCount: number;
  skippedTooLargeCount: number;
  failedCount: number;
};

export type DriveMediaRestoreSummary = {
  backup: ParsedSuiteBackup;
  createdUris: string[];
  downloadedCount: number;
  failedCount: number;
};

function sanitizeSegment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
}

/** Fast deterministic FNV-1a 32-bit hex digest so replaced photos/docs never collide with stale Drive files. */
export function contentFingerprint(base64: string, sizeBytes: number): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < base64.length; i++) {
    hash ^= base64.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${sizeBytes}_${(hash >>> 0).toString(16).padStart(8, '0')}`;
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

export function placePhotoAssetKey(placeId: string): string {
  return `place:${placeId}`;
}

export function scanPageAssetKey(docId: string, pageId: string): string {
  return `scan:${docId}:${pageId}`;
}

export function scanStampAssetKey(docId: string, pageId: string, annotationId: string): string {
  return `scanstamp:${docId}:${pageId}:${annotationId}`;
}

export function savedInkStampAssetKey(): string {
  return 'settings:inkStamp';
}

export function snapAssetKey(snapId: string): string {
  return `snap:${snapId}`;
}

export function pdfAssetKey(pdfId: string): string {
  return `pdf:${pdfId}`;
}

type PendingUpload = {
  key: string;
  uri: string;
  folder: ManagedFolder;
  namePrefix: string;
  ext: string;
  mimeType: string;
  sourceScanUpdatedAt?: string;
};

/**
 * Incrementally uploads selected binary assets (Place photos, Scans, Snaps, PDFs)
 * into Google Drive's hidden appDataFolder. Filenames include a content fingerprint
 * so replaced photos/pages always upload fresh while unchanged files are reused.
 */
export async function uploadSelectedDriveMedia(
  accessToken: string,
  data: {
    places: SavedPlace[];
    documents: ScannedDocument[];
    snaps: SavedSnap[];
    pdfFiles: SavedPdf[];
    settings?: BackupSettings;
  },
  selection: GoogleDriveSyncSelection,
  onProgress?: (progress: DriveMediaProgress) => void,
): Promise<DriveMediaUploadSummary> {
  const pending: PendingUpload[] = [];

  if (selection.placePhotos) {
    for (const place of data.places) {
      if (!place.photoUri) continue;
      const { ext, mimeType } = inferExtAndMime(place.photoUri, 'jpg');
      pending.push({
        key: placePhotoAssetKey(place.id),
        uri: place.photoUri,
        folder: 'place-photos',
        namePrefix: `media__place-photos__${sanitizeSegment(place.id)}`,
        ext,
        mimeType,
      });
    }
  }

  if (selection.scans) {
    for (const doc of data.documents) {
      for (const page of doc.pages) {
        if (!page.uri) continue;
        const { ext, mimeType } = inferExtAndMime(page.uri, 'jpg');
        pending.push({
          key: scanPageAssetKey(doc.id, page.id),
          uri: page.uri,
          folder: 'scanned-docs',
          namePrefix: `media__scanned-docs__${sanitizeSegment(doc.id)}_${sanitizeSegment(page.id)}`,
          ext,
          mimeType,
        });
        for (const ann of page.annotations ?? []) {
          if (ann.type !== 'stamp' || !ann.imageUri) continue;
          const stamp = inferExtAndMime(ann.imageUri, 'png');
          pending.push({
            key: scanStampAssetKey(doc.id, page.id, ann.id),
            uri: ann.imageUri,
            folder: 'scanned-docs',
            namePrefix: `media__scanned-docs__${sanitizeSegment(doc.id)}_${sanitizeSegment(page.id)}_stamp_${sanitizeSegment(ann.id)}`,
            ext: stamp.ext,
            mimeType: stamp.mimeType,
          });
        }
      }
    }
    const savedInkStampUri = data.settings?.savedInkStampUri;
    if (savedInkStampUri) {
      const stamp = inferExtAndMime(savedInkStampUri, 'png');
      pending.push({
        key: savedInkStampAssetKey(),
        uri: savedInkStampUri,
        folder: 'scanned-docs',
        namePrefix: 'media__scanned-docs__saved_ink_stamp',
        ext: stamp.ext,
        mimeType: stamp.mimeType,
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
        namePrefix: `media__snap-vault__${sanitizeSegment(snap.id)}`,
        ext,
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
        namePrefix: `media__pdf-library__${sanitizeSegment(pdf.id)}`,
        ext,
        mimeType,
        sourceScanUpdatedAt: pdf.id.startsWith('scan_pdf_') ? pdf.sourceScanUpdatedAt : undefined,
      });
    }
  }

  const existingByName = await listDriveAppDataFiles(accessToken);

  if (pending.length === 0) {
    return {
      driveFiles: {},
      existingByName,
      failedKeys: [],
      uploadErrorKeys: [],
      uploadedCount: 0,
      reusedCount: 0,
      skippedTooLargeCount: 0,
      failedCount: 0,
    };
  }

  const driveFiles: Record<string, DriveAssetRef> = {};
  const failedKeys: string[] = [];
  const uploadErrorKeys: string[] = [];
  let uploadedCount = 0;
  let reusedCount = 0;
  let skippedTooLargeCount = 0;
  let failedCount = 0;
  let completed = 0;

  onProgress?.({ completed: 0, total: pending.length });

  for (const item of pending) {
    const read = await readLocalFileAsBase64(item.uri);
    if (!read.ok) {
      if (read.reason === 'too_large') {
        skippedTooLargeCount++;
        failedKeys.push(item.key);
      } else {
        failedCount++;
        failedKeys.push(item.key);
        uploadErrorKeys.push(item.key);
      }
      completed++;
      onProgress?.({ completed, total: pending.length });
      continue;
    }

    const fingerprint = contentFingerprint(read.base64, read.sizeBytes);
    const driveName = `${item.namePrefix}__${fingerprint}.${item.ext}`;
    const existing = existingByName.get(driveName);
    if (existing) {
      driveFiles[item.key] = {
        fileId: existing.id,
        name: driveName,
        folder: item.folder,
        mimeType: item.mimeType,
        contentHash: fingerprint,
        sourceUri: item.uri,
        ...(item.sourceScanUpdatedAt ? { sourceScanUpdatedAt: item.sourceScanUpdatedAt } : {}),
      };
      reusedCount++;
      completed++;
      onProgress?.({ completed, total: pending.length });
      continue;
    }

    try {
      const meta = await uploadDriveBinaryFile(
        accessToken,
        driveName,
        item.mimeType,
        read.base64,
      );
      driveFiles[item.key] = {
        fileId: meta.id,
        name: driveName,
        folder: item.folder,
        mimeType: item.mimeType,
        contentHash: fingerprint,
        sourceUri: item.uri,
        ...(item.sourceScanUpdatedAt ? { sourceScanUpdatedAt: item.sourceScanUpdatedAt } : {}),
      };
      existingByName.set(driveName, meta);
      uploadedCount++;
    } catch (err) {
      if (err instanceof Error && err.message.includes('expired')) {
        throw err;
      }
      failedCount++;
      failedKeys.push(item.key);
      uploadErrorKeys.push(item.key);
    }

    completed++;
    onProgress?.({ completed, total: pending.length });
  }

  return {
    driveFiles,
    existingByName,
    failedKeys,
    uploadErrorKeys,
    uploadedCount,
    reusedCount,
    skippedTooLargeCount,
    failedCount,
  };
}

const FOLDER_BY_SELECTION_KEY: Record<keyof GoogleDriveSyncSelection, ManagedFolder> = {
  placePhotos: 'place-photos',
  scans: 'scanned-docs',
  snaps: 'snap-vault',
  pdfs: 'pdf-library',
};

function isFolderSelected(folder: ManagedFolder, selection: GoogleDriveSyncSelection): boolean {
  if (folder === 'place-photos') return selection.placePhotos;
  if (folder === 'scanned-docs') return selection.scans;
  if (folder === 'snap-vault') return selection.snaps;
  return selection.pdfs;
}

/**
 * Merges previous `driveFiles` manifest entries into the new manifest so that
 * deselected categories (or items whose upload failed) never lose their previously
 * backed-up Drive file references.
 */
export type CurrentDriveAssetSnapshot = {
  places: SavedPlace[];
  documents: ScannedDocument[];
  snaps: SavedSnap[];
  pdfFiles: SavedPdf[];
  settings?: BackupSettings;
};

function buildCurrentAssetUriMap(snapshot: CurrentDriveAssetSnapshot): {
  uriByKey: Map<string, string>;
  pdfRevById: Map<string, string | undefined>;
} {
  const uriByKey = new Map<string, string>();
  const pdfRevById = new Map<string, string | undefined>();
  for (const place of snapshot.places) {
    if (place.photoUri) uriByKey.set(placePhotoAssetKey(place.id), place.photoUri);
  }
  for (const doc of snapshot.documents) {
    for (const page of doc.pages) {
      if (page.uri) uriByKey.set(scanPageAssetKey(doc.id, page.id), page.uri);
      for (const ann of page.annotations ?? []) {
        if (ann.type === 'stamp' && ann.imageUri) {
          uriByKey.set(scanStampAssetKey(doc.id, page.id, ann.id), ann.imageUri);
        }
      }
    }
  }
  if (snapshot.settings?.savedInkStampUri) {
    uriByKey.set(savedInkStampAssetKey(), snapshot.settings.savedInkStampUri);
  }
  for (const snap of snapshot.snaps) {
    if (snap.imageUri) uriByKey.set(snapAssetKey(snap.id), snap.imageUri);
  }
  for (const pdf of snapshot.pdfFiles) {
    if (pdf.fileUri) uriByKey.set(pdfAssetKey(pdf.id), pdf.fileUri);
    pdfRevById.set(pdf.id, pdf.sourceScanUpdatedAt);
  }
  return { uriByKey, pdfRevById };
}

/**
 * Computes content fingerprints for current local assets (optionally limited to `candidateKeys`)
 * so partial/failed backups can verify unchanged restored files even when their local filename changed.
 */
export async function computeCurrentAssetHashes(
  snapshot: CurrentDriveAssetSnapshot,
  candidateKeys?: Set<string>,
): Promise<Map<string, string>> {
  const { uriByKey } = buildCurrentAssetUriMap(snapshot);
  const hashByKey = new Map<string, string>();
  for (const [key, uri] of uriByKey.entries()) {
    if (candidateKeys && !candidateKeys.has(key)) continue;
    const read = await readLocalFileAsBase64(uri);
    if (read.ok) {
      hashByKey.set(key, contentFingerprint(read.base64, read.sizeBytes));
    }
  }
  return hashByKey;
}

/**
 * Merges previous `driveFiles` manifest entries into the new manifest ONLY when
 * the preserved Drive blob still matches the current asset's verified content hash
 * (or exact `sourceUri` when hashes are unavailable), plus scan revision for linked PDFs.
 * Never attaches a previous image to a replaced or removed item.
 */
export function mergePreservedDriveFiles(
  previousDriveFiles: Record<string, DriveAssetRef>,
  newDriveFiles: Record<string, DriveAssetRef>,
  selection: GoogleDriveSyncSelection,
  failedKeys: Set<string> = new Set(),
  currentSnapshot?: CurrentDriveAssetSnapshot | Map<string, string | undefined>,
  currentContentHashes?: Map<string, string>,
): Record<string, DriveAssetRef> {
  const merged: Record<string, DriveAssetRef> = { ...newDriveFiles };
  const isMap = currentSnapshot instanceof Map;
  const resolved =
    currentSnapshot && !isMap ? buildCurrentAssetUriMap(currentSnapshot) : null;
  const pdfRevById = isMap ? currentSnapshot : resolved?.pdfRevById;
  const uriByKey = resolved?.uriByKey;

  for (const [key, ref] of Object.entries(previousDriveFiles)) {
    if (merged[key]) continue;
    if (!isFolderSelected(ref.folder, selection) || failedKeys.has(key)) {
      let currentUri: string | undefined;
      // If we have the current snapshot, verify the item still exists and matches by contentHash or exact sourceUri
      if (uriByKey) {
        currentUri = uriByKey.get(key);
        if (!currentUri) {
          continue;
        }
        const currentHash = currentContentHashes?.get(key);
        if (ref.contentHash && currentHash) {
          if (ref.contentHash !== currentHash) {
            continue;
          }
        } else if (!ref.sourceUri || ref.sourceUri !== currentUri) {
          continue;
        }
      }
      // For linked scanner PDFs, also require exact sourceScanUpdatedAt revision match
      if (key.startsWith('pdf:scan_pdf_')) {
        const pdfId = key.slice('pdf:'.length);
        const expectedRev = pdfRevById?.get(pdfId);
        if (!expectedRev || !ref.sourceScanUpdatedAt || ref.sourceScanUpdatedAt !== expectedRev) {
          continue;
        }
      }
      // Update sourceUri to the current device's local path so subsequent restores stay consistent
      merged[key] = currentUri ? { ...ref, sourceUri: currentUri } : ref;
    }
  }
  return merged;
}

/**
 * Async wrapper around `mergePreservedDriveFiles` that computes content fingerprints
 * for candidate preserved assets on disk so unchanged files restored onto a new device
 * (with new local filenames) keep their Drive references across partial or failed backups.
 */
export async function resolvePreservedDriveFiles(
  previousDriveFiles: Record<string, DriveAssetRef>,
  newDriveFiles: Record<string, DriveAssetRef>,
  selection: GoogleDriveSyncSelection,
  failedKeys: Set<string>,
  currentSnapshot: CurrentDriveAssetSnapshot,
): Promise<Record<string, DriveAssetRef>> {
  const { uriByKey } = buildCurrentAssetUriMap(currentSnapshot);
  const currentContentHashes = new Map<string, string>();
  let unreadableCount = 0;

  for (const [key, ref] of Object.entries(previousDriveFiles)) {
    if (newDriveFiles[key]) continue;
    if (!isFolderSelected(ref.folder, selection) || failedKeys.has(key)) {
      const currentUri = uriByKey.get(key);
      if (!currentUri || !ref.contentHash) continue;
      const read = await readLocalFileAsBase64(currentUri);
      if (read.ok) {
        currentContentHashes.set(key, contentFingerprint(read.base64, read.sizeBytes));
      } else if (read.reason !== 'too_large' && ref.sourceUri !== currentUri) {
        // Distinguish a transient local read error from a confirmed replacement:
        // do not silently drop a valid Drive reference when verification failed.
        unreadableCount++;
      }
    }
  }

  if (unreadableCount > 0) {
    throw new Error(
      `Could not verify ${unreadableCount} local file${unreadableCount === 1 ? '' : 's'} against your existing Drive backup. Backup aborted so your previous Drive backup stays intact — please retry.`,
    );
  }

  return mergePreservedDriveFiles(
    previousDriveFiles,
    newDriveFiles,
    selection,
    failedKeys,
    currentSnapshot,
    currentContentHashes,
  );
}

/**
 * Deletes obsolete `media__*` files from appDataFolder ONLY for categories that
 * were actively synced in `selection` and are no longer referenced by `activeDriveFiles`.
 * Never touches deselected categories, and should not be called after partial failures.
 */
export async function cleanupOrphanedDriveMedia(
  accessToken: string,
  existingByName: Map<string, DriveBackupMetadata>,
  activeDriveFiles: Record<string, DriveAssetRef>,
  selection: GoogleDriveSyncSelection,
): Promise<number> {
  const activeIds = new Set(Object.values(activeDriveFiles).map((ref) => ref.fileId));
  const enabledPrefixes = (Object.keys(FOLDER_BY_SELECTION_KEY) as (keyof GoogleDriveSyncSelection)[])
    .filter((k) => selection[k])
    .map((k) => `media__${FOLDER_BY_SELECTION_KEY[k]}__`);

  if (enabledPrefixes.length === 0) return 0;

  let deletedCount = 0;

  for (const [name, meta] of existingByName.entries()) {
    if (!enabledPrefixes.some((prefix) => name.startsWith(prefix))) continue;
    if (activeIds.has(meta.id)) continue;
    try {
      const ok = await deleteDriveFileById(accessToken, meta.id);
      if (ok) deletedCount++;
    } catch {
      // Best-effort cleanup; never fail a completed backup.
    }
  }

  return deletedCount;
}

export type MissingBackupRecordsSummary = {
  totalMissing: number;
  missingPlaceIds: string[];
  missingPlacePhotoIds: string[];
  missingDocumentIds: string[];
  missingScanPageCount: number;
  missingSnapIds: string[];
  missingPdfIds: string[];
  summaryText: string;
};

/**
 * Compares a remote Drive backup against the current local library by record IDs,
 * saved place photos, and individual scan page IDs within matching documents so
 * partial restores, stripped place photos, single missing PDFs, or equal-count
 * ID replacements are always detected before overwrite.
 */
export function detectMissingBackupRecords(
  remote: {
    places: SavedPlace[];
    documents: ScannedDocument[];
    snaps: SavedSnap[];
    pdfFiles: SavedPdf[];
    driveFiles?: Record<string, DriveAssetRef>;
  },
  local: {
    places: SavedPlace[];
    documents: ScannedDocument[];
    snaps: SavedSnap[];
    pdfFiles: SavedPdf[];
  },
): MissingBackupRecordsSummary {
  const localPlaceById = new Map(local.places.map((p) => [p.id, p]));
  const localDocById = new Map(local.documents.map((d) => [d.id, d]));
  const localSnapIds = new Set(local.snaps.map((s) => s.id));
  const localPdfIds = new Set(local.pdfFiles.map((p) => p.id));

  const missingPlaceIds: string[] = [];
  const missingPlacePhotoIds: string[] = [];
  for (const rPlace of remote.places) {
    const lPlace = localPlaceById.get(rPlace.id);
    if (!lPlace) {
      missingPlaceIds.push(rPlace.id);
    } else {
      const remoteHasPhoto = Boolean(
        rPlace.photoUri || remote.driveFiles?.[placePhotoAssetKey(rPlace.id)],
      );
      if (remoteHasPhoto && !lPlace.photoUri) {
        missingPlacePhotoIds.push(rPlace.id);
      }
    }
  }

  const missingDocumentIds: string[] = [];
  let missingScanPageCount = 0;
  for (const rDoc of remote.documents) {
    const lDoc = localDocById.get(rDoc.id);
    if (!lDoc) {
      missingDocumentIds.push(rDoc.id);
    } else {
      const localPageIds = new Set(lDoc.pages.map((pg) => pg.id));
      for (const rPage of rDoc.pages) {
        if (!localPageIds.has(rPage.id)) {
          missingScanPageCount++;
        }
      }
    }
  }

  const missingSnapIds = remote.snaps
    .filter((s) => !localSnapIds.has(s.id))
    .map((s) => s.id);

  const missingPdfIds = remote.pdfFiles
    .filter((p) => !localPdfIds.has(p.id))
    .map((p) => p.id);

  const parts: string[] = [];
  if (missingPlaceIds.length > 0) {
    parts.push(`${missingPlaceIds.length} place${missingPlaceIds.length === 1 ? '' : 's'}`);
  }
  if (missingPlacePhotoIds.length > 0) {
    parts.push(
      `${missingPlacePhotoIds.length} place photo${missingPlacePhotoIds.length === 1 ? '' : 's'}`,
    );
  }
  if (missingDocumentIds.length > 0) {
    parts.push(`${missingDocumentIds.length} scan${missingDocumentIds.length === 1 ? '' : 's'}`);
  }
  if (missingScanPageCount > 0) {
    parts.push(
      `${missingScanPageCount} scan page${missingScanPageCount === 1 ? '' : 's'}`,
    );
  }
  if (missingSnapIds.length > 0) {
    parts.push(`${missingSnapIds.length} snap${missingSnapIds.length === 1 ? '' : 's'}`);
  }
  if (missingPdfIds.length > 0) {
    parts.push(`${missingPdfIds.length} PDF${missingPdfIds.length === 1 ? '' : 's'}`);
  }

  const totalMissing =
    missingPlaceIds.length +
    missingPlacePhotoIds.length +
    missingDocumentIds.length +
    missingScanPageCount +
    missingSnapIds.length +
    missingPdfIds.length;

  return {
    totalMissing,
    missingPlaceIds,
    missingPlacePhotoIds,
    missingDocumentIds,
    missingScanPageCount,
    missingSnapIds,
    missingPdfIds,
    summaryText: parts.join(', '),
  };
}

/**
 * Downloads missing local files referenced in `parsed.driveFiles` for the
 * user-selected categories and rewrites item URIs to the restored on-device paths.
 */
export async function restoreSelectedDriveMedia(
  accessToken: string,
  parsed: ParsedSuiteBackup,
  selection: GoogleDriveSyncSelection,
  onProgress?: (progress: DriveMediaProgress) => void,
): Promise<DriveMediaRestoreSummary> {
  const manifest = parsed.driveFiles ?? {};
  const keysToFetch = new Map<string, DriveAssetRef>();

  const maybeQueue = (key: string, currentUri: string | undefined, enabled: boolean): boolean => {
    if (!enabled) return true;
    if (!currentUri) return true; // Removed optional photo must never be resurrected from Drive
    if (isBackupFileAvailable(currentUri)) return true;
    const ref = manifest[key];
    if (!ref) return true;
    // Refuse to attach a Drive blob whose recorded sourceUri does not match the current record's URI
    if (ref.sourceUri && ref.sourceUri !== currentUri) {
      return false;
    }
    keysToFetch.set(key, ref);
    return true;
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
  const skippedLinkedPdfIds = new Set<string>();
  for (const pdf of parsed.pdfFiles) {
    const key = pdfAssetKey(pdf.id);
    if (pdf.id.startsWith('scan_pdf_')) {
      const ref = manifest[key];
      // Refuse to download/attach a linked PDF blob whose bound revision or sourceUri does not match
      if (
        ref &&
        (!pdf.sourceScanUpdatedAt ||
          !ref.sourceScanUpdatedAt ||
          ref.sourceScanUpdatedAt !== pdf.sourceScanUpdatedAt ||
          (ref.sourceUri && ref.sourceUri !== pdf.fileUri))
      ) {
        skippedLinkedPdfIds.add(pdf.id);
        continue;
      }
    }
    maybeQueue(key, pdf.fileUri, selection.pdfs);
  }

  if (keysToFetch.size === 0) {
    if (skippedLinkedPdfIds.size === 0) {
      return { backup: parsed, createdUris: [], downloadedCount: 0, failedCount: 0 };
    }
    return {
      backup: {
        ...parsed,
        pdfFiles: parsed.pdfFiles.filter((p) => !skippedLinkedPdfIds.has(p.id)),
      },
      createdUris: [],
      downloadedCount: 0,
      failedCount: 0,
    };
  }

  const restoredUriByKey = new Map<string, string>();
  const createdUris: string[] = [];
  const total = keysToFetch.size;
  let completed = 0;
  let downloadedCount = 0;
  let failedCount = 0;

  onProgress?.({ completed: 0, total });

  for (const [key, ref] of keysToFetch.entries()) {
    try {
      const bytes = await downloadDriveBinaryFile(accessToken, ref.fileId);
      const localUri = await writeRestoredMediaFile(ref.folder, ref.name, bytes);
      if (localUri) {
        restoredUriByKey.set(key, localUri);
        createdUris.push(localUri);
        downloadedCount++;
      } else {
        failedCount++;
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('expired')) {
        throw err;
      }
      failedCount++;
    }
    completed++;
    onProgress?.({ completed, total });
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

  const pdfFiles = parsed.pdfFiles
    .filter((pdf) => !skippedLinkedPdfIds.has(pdf.id))
    .map((pdf) => {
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
    downloadedCount,
    failedCount,
  };
}

/**
 * Deletes only files that were newly created during the current restore operation
 * and are not referenced by any retained record after conflict resolution.
 * Pre-existing on-device files are never touched.
 */
export function cleanupUnusedRestoredUris(
  createdUris: string[],
  retainedUris: Set<string>,
  deleteFn: (uri: string) => void,
): number {
  let deleted = 0;
  for (const uri of createdUris) {
    if (!retainedUris.has(uri)) {
      deleteFn(uri);
      deleted++;
    }
  }
  return deleted;
}
