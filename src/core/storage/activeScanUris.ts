import { deleteManagedFile } from './fileCleanup';

const retainedByOwner = new Map<string, Set<string>>();

/**
 * Registers local scan URIs that are actively referenced by an open editor session
 * (including its Undo/Redo stack and Before/After compare baseline) so background
 * disk cleanup does not delete files that the user can still restore.
 */
export function retainActiveScanUris(ownerId: string, uris: Iterable<string>): void {
  const set = new Set<string>();
  for (const uri of uris) {
    if (uri) set.add(uri);
  }
  if (set.size === 0) {
    retainedByOwner.delete(ownerId);
  } else {
    retainedByOwner.set(ownerId, set);
  }
}

export function releaseActiveScanUris(ownerId: string): void {
  retainedByOwner.delete(ownerId);
}

export function isActiveScanUriRetained(uri: string): boolean {
  for (const set of retainedByOwner.values()) {
    if (set.has(uri)) return true;
  }
  return false;
}

type MinimalScanPage = {
  uri: string;
  annotations?: { type: string; imageUri?: string }[];
};

export function collectPageManagedUris(pages: MinimalScanPage[]): string[] {
  const uris: string[] = [];
  for (const page of pages) {
    if (page.uri) uris.push(page.uri);
    for (const ann of page.annotations ?? []) {
      if (ann.type === 'stamp' && ann.imageUri) {
        uris.push(ann.imageUri);
      }
    }
  }
  return uris;
}

export function cleanupUnreferencedScanUris(
  state: {
    documents: {
      items: { pages: MinimalScanPage[] }[];
      copiedPage?: MinimalScanPage | null;
    };
    settings?: { savedInkStampUri?: string | null };
  },
  candidates: string[],
): void {
  if (!candidates.length) return;
  const unused = new Set(candidates.filter(Boolean));
  for (const doc of state.documents.items) {
    for (const uri of collectPageManagedUris(doc.pages)) unused.delete(uri);
  }
  const clipboard = state.documents.copiedPage;
  if (clipboard) {
    for (const uri of collectPageManagedUris([clipboard])) unused.delete(uri);
  }
  const savedStamp = state.settings?.savedInkStampUri;
  if (savedStamp) unused.delete(savedStamp);
  for (const uri of unused) {
    if (!isActiveScanUriRetained(uri)) {
      deleteManagedFile(uri);
    }
  }
}
