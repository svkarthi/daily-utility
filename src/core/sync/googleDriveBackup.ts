export const GOOGLE_DRIVE_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/drive.appdata',
];

export const DRIVE_BACKUP_FILENAME = 'daily-utility-backup.json';

export type GoogleClientIds = {
  webClientId: string;
  androidClientId: string;
  iosClientId: string;
};

export type DriveBackupMetadata = {
  id: string;
  name: string;
  modifiedTime?: string;
  size?: string;
};

export function getDefaultGoogleClientIds(): GoogleClientIds {
  return {
    webClientId: (process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '').trim(),
    androidClientId: (process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? '').trim(),
    iosClientId: (process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '').trim(),
  };
}

export function hasAnyGoogleClientId(ids: GoogleClientIds): boolean {
  return Boolean(ids.webClientId || ids.androidClientId || ids.iosClientId);
}

export async function fetchGoogleUserEmail(accessToken: string): Promise<string | null> {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { email?: string };
  return data.email ?? null;
}

export async function findDriveBackupFile(
  accessToken: string,
): Promise<DriveBackupMetadata | null> {
  const q = encodeURIComponent(`name='${DRIVE_BACKUP_FILENAME}' and trashed=false`);
  const url = `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime,size)&pageSize=1`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (res.status === 401) {
    throw new Error('Google session expired. Please sign in with Google again.');
  }
  if (!res.ok) {
    throw new Error(`Google Drive query failed (HTTP ${res.status}). Make sure Google Drive API is enabled.`);
  }

  const data = (await res.json()) as { files?: DriveBackupMetadata[] };
  return data.files && data.files.length > 0 ? data.files[0] : null;
}

export async function uploadSuiteBackupToDrive(
  accessToken: string,
  backupJson: string,
): Promise<DriveBackupMetadata> {
  const existing = await findDriveBackupFile(accessToken);

  if (existing) {
    const patchUrl = `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existing.id)}?uploadType=media&fields=id,name,modifiedTime,size`;
    const res = await fetch(patchUrl, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: backupJson,
    });
    if (!res.ok) {
      throw new Error(`Failed to update Google Drive backup (HTTP ${res.status}).`);
    }
    return (await res.json()) as DriveBackupMetadata;
  }

  // Create new file inside private hidden appDataFolder via multipart upload
  const boundary = `daily_utility_${Date.now()}`;
  const metadata = JSON.stringify({
    name: DRIVE_BACKUP_FILENAME,
    parents: ['appDataFolder'],
    mimeType: 'application/json',
  });

  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    backupJson,
    `--${boundary}--`,
  ].join('\r\n');

  const createUrl =
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size';
  const res = await fetch(createUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (!res.ok) {
    throw new Error(`Failed to create Google Drive backup (HTTP ${res.status}).`);
  }
  return (await res.json()) as DriveBackupMetadata;
}

export async function downloadSuiteBackupFromDrive(accessToken: string): Promise<string> {
  const existing = await findDriveBackupFile(accessToken);
  if (!existing) {
    throw new Error('No Daily Utility backup found in this Google Drive account yet.');
  }

  const downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(existing.id)}?alt=media`;
  const res = await fetch(downloadUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (res.status === 401) {
    throw new Error('Google session expired. Please sign in with Google again.');
  }
  if (!res.ok) {
    throw new Error(`Failed to download Google Drive backup (HTTP ${res.status}).`);
  }

  return await res.text();
}

export async function deleteDriveBackupFile(accessToken: string): Promise<boolean> {
  const existing = await findDriveBackupFile(accessToken);
  if (!existing) return false;

  const delUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(existing.id)}`;
  const res = await fetch(delUrl, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok && res.status !== 204) {
    throw new Error(`Failed to delete Google Drive backup (HTTP ${res.status}).`);
  }
  return true;
}
