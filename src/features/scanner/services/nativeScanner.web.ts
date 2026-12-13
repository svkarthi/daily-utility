export type AutoScanOutcome =
  | { kind: 'unavailable' }
  | { kind: 'cancelled' }
  | { kind: 'scanned'; uris: string[] };

export function isAutoCornerScannerAvailable(): boolean {
  return false;
}

export async function scanWithAutoCornerDetection(_maxPages?: number): Promise<AutoScanOutcome> {
  return { kind: 'unavailable' };
}
