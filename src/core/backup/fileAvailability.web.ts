export function isBackupFileAvailable(uri: string): boolean {
  // Browser items are stored inline as data: URLs, so any non-empty URI is usable.
  return Boolean(uri);
}
