import {
  deleteDriveBackupFile,
  downloadSuiteBackupFromDrive,
  DRIVE_BACKUP_FILENAME,
  findDriveBackupFile,
  GOOGLE_DRIVE_SCOPES,
  hasAnyGoogleClientId,
  uploadSuiteBackupToDrive,
} from '../src/core/sync/googleDriveBackup';

describe('googleDriveBackup', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('uses strictly scoped drive.appdata permission and checks client IDs', () => {
    expect(GOOGLE_DRIVE_SCOPES).toContain('https://www.googleapis.com/auth/drive.appdata');
    expect(hasAnyGoogleClientId({ webClientId: '', androidClientId: '', iosClientId: '' })).toBe(
      false,
    );
    expect(
      hasAnyGoogleClientId({ webClientId: '123.apps.googleusercontent.com', androidClientId: '', iosClientId: '' }),
    ).toBe(true);
  });

  it('creates a new multipart backup file in appDataFolder when none exists', async () => {
    const fetchMock = jest
      .fn()
      // 1. findDriveBackupFile -> empty
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ files: [] }),
      })
      // 2. multipart POST -> created
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          id: 'file_new_123',
          name: DRIVE_BACKUP_FILENAME,
          modifiedTime: '2026-12-13T16:00:00.000Z',
        }),
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    const meta = await uploadSuiteBackupToDrive('tok_123', '{"version":3}');
    expect(meta.id).toBe('file_new_123');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toContain('uploadType=multipart');
    expect(fetchMock.mock.calls[1][1].method).toBe('POST');
    expect(fetchMock.mock.calls[1][1].body).toContain('appDataFolder');
  });

  it('updates existing backup via PATCH and downloads/deletes cleanly', async () => {
    const fetchMock = jest
      .fn()
      // upload -> find existing
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ files: [{ id: 'file_existing', name: DRIVE_BACKUP_FILENAME }] }),
      })
      // upload -> PATCH
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: 'file_existing', name: DRIVE_BACKUP_FILENAME }),
      })
      // download -> find existing
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ files: [{ id: 'file_existing', name: DRIVE_BACKUP_FILENAME }] }),
      })
      // download -> alt=media
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => '{"app":"daily-utility","version":3,"places":[]}',
      })
      // delete -> find existing
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ files: [{ id: 'file_existing', name: DRIVE_BACKUP_FILENAME }] }),
      })
      // delete -> DELETE
      .mockResolvedValueOnce({
        ok: true,
        status: 204,
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    const updated = await uploadSuiteBackupToDrive('tok_123', '{"version":3}');
    expect(updated.id).toBe('file_existing');
    expect(fetchMock.mock.calls[1][1].method).toBe('PATCH');

    const downloaded = await downloadSuiteBackupFromDrive('tok_123');
    expect(downloaded).toContain('"daily-utility"');

    const deleted = await deleteDriveBackupFile('tok_123');
    expect(deleted).toBe(true);
  });

  it('throws a clear message on 401 expired token', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 401,
    }) as unknown as typeof fetch;

    await expect(findDriveBackupFile('expired_tok')).rejects.toThrow('expired');
  });
});
