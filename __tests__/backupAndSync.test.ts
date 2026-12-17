import { parseSuiteBackup, serializeSuiteBackup } from '../src/core/backup/suiteBackup';
import settingsReducer, {
  clearPendingDeletedPlaceIds,
  recordDeletedPlaceId,
  setAppLock,
} from '../src/core/store/settingsSlice';
import { mergePlacesLastWriteWins, signInWithEmail, signUpWithEmail, syncPlacesWithCloud } from '../src/core/sync/supabaseSync';
import type { SavedPlace } from '../src/features/places/types';
import { parsePlacesBackup, serializePlacesBackup } from '../src/features/places/utils/backup';
import type { ScannedDocument } from '../src/features/scanner/types';
import type { SavedSnap } from '../src/features/snaps/types';

const basePlace: SavedPlace = {
  id: 'p1',
  name: 'Office Gate',
  category: 'work',
  address: 'OMR, Chennai',
  latitude: 12.92,
  longitude: 80.23,
  isFavorite: true,
  visitCount: 4,
  createdAt: '2026-12-10T10:00:00.000Z',
  updatedAt: '2026-12-11T10:00:00.000Z',
};

const baseDoc: ScannedDocument = {
  id: 'd1',
  title: 'PAN Card',
  category: 'ids',
  layout: 'idCard',
  ocrText: 'ABCDE1234F',
  pages: [
    {
      id: 'pg1',
      uri: 'file:///scanned-docs/p1.jpg',
      rotation: 0,
      filter: 'original',
      addedAt: '2026-12-10T10:00:00.000Z',
    },
  ],
  isFavorite: true,
  createdAt: '2026-12-10T10:00:00.000Z',
  updatedAt: '2026-12-11T10:00:00.000Z',
};

const baseSnap: SavedSnap = {
  id: 's1',
  title: 'UPI Rent Receipt',
  collection: 'payments',
  imageUri: 'file:///snap-vault/s1.jpg',
  tags: ['rent', 'upi'],
  ocrText: 'UTR 112233',
  isFavorite: false,
  createdAt: '2026-12-10T10:00:00.000Z',
  updatedAt: '2026-12-11T10:00:00.000Z',
};

describe('JSON backup export & restore (v2 legacy & v3 full suite)', () => {
  it('round-trips v2 places-only backups and skips corrupted entries', () => {
    const json = serializePlacesBackup([basePlace]);
    const parsed = parsePlacesBackup(json);
    expect(parsed.places).toHaveLength(1);
    expect(parsed.skippedCount).toBe(0);

    // v3 suite parser also accepts v2 places-only backups
    const suiteFromV2 = parseSuiteBackup(json);
    expect(suiteFromV2.places).toHaveLength(1);
    expect(suiteFromV2.documents).toHaveLength(0);
    expect(suiteFromV2.snaps).toHaveLength(0);
  });

  it('round-trips full v3 suite backups across places, documents, and snaps', () => {
    const json = serializeSuiteBackup({
      places: [basePlace],
      documents: [baseDoc],
      snaps: [baseSnap],
    });
    const parsed = parseSuiteBackup(json);
    expect(parsed.places).toHaveLength(1);
    expect(parsed.documents).toHaveLength(1);
    expect(parsed.documents[0].layout).toBe('idCard');
    expect(parsed.snaps).toHaveLength(1);
    expect(parsed.snaps[0].tags).toEqual(['rent', 'upi']);
    expect(parsed.skippedCount).toBe(0);
  });

  it('throws readable errors on invalid JSON', () => {
    expect(() => parseSuiteBackup('{broken')).toThrow('Invalid JSON');
    expect(() => parseSuiteBackup('{"foo":1}')).toThrow('at least one of');
  });
});

describe('Supabase Last-Write-Wins merge & delete tombstones', () => {
  it('pushes newer local items, pulls newer remote items, and suppresses deleted tombstones', () => {
    const localOnly: SavedPlace = { ...basePlace, id: 'local-only', name: 'Local Spot' };
    const localOlder: SavedPlace = {
      ...basePlace,
      id: 'shared',
      name: 'Old Local Name',
      photoUri: 'file:///place-photos/photo.jpg',
      updatedAt: '2026-12-11T09:00:00.000Z',
    };
    const remoteNewer: SavedPlace = {
      ...basePlace,
      id: 'shared',
      name: 'Updated Remote Name',
      updatedAt: '2026-12-12T12:00:00.000Z',
    };
    const remoteOnly: SavedPlace = {
      ...basePlace,
      id: 'remote-only',
      name: 'Saved On Tablet',
    };
    const remoteDeletedLocally: SavedPlace = {
      ...basePlace,
      id: 'deleted-here',
      name: 'Should Not Resurrect',
    };

    const result = mergePlacesLastWriteWins(
      [localOnly, localOlder],
      [remoteNewer, remoteOnly, remoteDeletedLocally],
      ['deleted-here'],
    );

    expect(result.toPush.map((p) => p.id)).toEqual(['local-only']);
    expect(result.pulledCount).toBe(2);
    expect(result.merged.map((p) => p.id).sort()).toEqual([
      'local-only',
      'remote-only',
      'shared',
    ]);

    const mergedShared = result.merged.find((p) => p.id === 'shared');
    expect(mergedShared?.name).toBe('Updated Remote Name');
    expect(mergedShared?.photoUri).toBe('file:///place-photos/photo.jpg');
  });
});

describe('Settings security & tombstone reducers', () => {
  it('toggles biometric/PIN app lock and records/clears deleted tombstones', () => {
    let state = settingsReducer(undefined, setAppLock({ lockEnabled: true, fallbackPin: '2580' }));
    expect(state.security.lockEnabled).toBe(true);
    expect(state.security.fallbackPin).toBe('2580');

    state = settingsReducer(state, recordDeletedPlaceId('p1'));
    state = settingsReducer(state, recordDeletedPlaceId('p1'));
    expect(state.cloudSync.pendingDeletedPlaceIds).toEqual(['p1']);

    state = settingsReducer(state, clearPendingDeletedPlaceIds());
    expect(state.cloudSync.pendingDeletedPlaceIds).toEqual([]);
  });
});

describe('Supabase request flow', () => {
  const config = { url: 'https://project.example', anonKey: 'test-public-key-long-enough' };
  const session = { accessToken: 'fake-access-token', userId: 'test user', email: 'user@example.com' };
  const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
  const request = jest.fn();
  const response = (status: number, data?: unknown) =>
    ({ status, ok: status >= 200 && status < 300, json: async () => data });

  beforeEach(() => {
    request.mockReset();
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: request });
  });
  afterEach(() => {
    if (originalFetch) Object.defineProperty(globalThis, 'fetch', originalFetch);
    else Reflect.deleteProperty(globalThis, 'fetch');
  });

  it('distinguishes sign-up confirmation, a valid session, and authentication failures', async () => {
    request.mockResolvedValueOnce(response(200, { user: { id: session.userId } }));
    await expect(signUpWithEmail(config, ' user@example.com ', 'fake-password'))
      .resolves.toEqual({ confirmationRequired: true });
    expect(request).toHaveBeenCalledWith(`${config.url}/auth/v1/signup`, expect.objectContaining({
      method: 'POST', body: JSON.stringify({ email: session.email, password: 'fake-password' }),
    }));
    const auth = { access_token: session.accessToken, user: { id: session.userId } };
    request.mockResolvedValueOnce(response(200, auth)).mockResolvedValueOnce(response(200, auth));
    await expect(signInWithEmail(config, session.email, 'fake-password')).resolves.toEqual(session);
    await expect(signUpWithEmail(config, session.email, 'fake-password')).resolves.toEqual(session);
    request.mockResolvedValueOnce(response(400, { error_description: 'Invalid credentials' }))
      .mockResolvedValueOnce(response(422, { msg: 'Account already exists' }));
    await expect(signInWithEmail(config, session.email, 'bad-password')).rejects.toThrow('Invalid credentials');
    await expect(signUpWithEmail(config, session.email, 'fake-password')).rejects.toThrow('Account already exists');
    await expect(signInWithEmail({ ...config, url: '' }, session.email, '')).rejects.toThrow('Project URL');
  });

  it('deletes tombstones, maps cloud rows, and pushes only newer local records', async () => {
    const row = {
      id: 'remote', user_id: session.userId, name: 'Shared spot', category: 'work', person: null,
      address: 'Remote address', notes: null, latitude: 13, longitude: 80, accuracy_meters: null,
      is_favorite: true, visit_count: 0, last_visited_at: null,
      created_at: basePlace.createdAt, updated_at: basePlace.updatedAt,
    };
    request.mockResolvedValueOnce(response(204))
      .mockResolvedValueOnce(response(200, [row, { ...row, id: 'deleted' }]))
      .mockResolvedValueOnce(response(201));
    const result = await syncPlacesWithCloud(config, session, [basePlace], ['deleted']);
    expect(result).toMatchObject({ pushed: 1, pulled: 1, deleted: 1 });
    expect(result.mergedPlaces).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'remote', name: 'Shared spot', isFavorite: true, syncedAt: result.syncedAt }),
    ]));
    expect(result.mergedPlaces.map((p) => p.id).sort()).toEqual(['p1', 'remote']);
    const [deleteUrl, options] = request.mock.calls[0];
    expect(decodeURIComponent(deleteUrl)).toContain('user_id=eq.test user&id=in.("deleted")');
    expect(options).toMatchObject({ method: 'DELETE', headers: { Authorization: `Bearer ${session.accessToken}` } });
    const [, push] = request.mock.calls[2];
    expect(push.headers.Prefer).toBe('resolution=merge-duplicates');
    expect(JSON.parse(push.body)).toMatchObject([{ id: basePlace.id, user_id: session.userId, visit_count: 4 }]);
  });

  it('keeps locally deleted records hidden during a failed cloud delete and reports failed pulls and pushes', async () => {
    request.mockResolvedValueOnce(response(403))
      .mockResolvedValueOnce(response(200, [{ id: 'deleted', created_at: basePlace.createdAt }]));
    await expect(syncPlacesWithCloud(config, session, [], ['deleted'])).resolves.toMatchObject({
      pushed: 0, pulled: 0, deleted: 0, mergedPlaces: [],
    });
    request.mockResolvedValueOnce(response(503));
    await expect(syncPlacesWithCloud(config, session, [])).rejects.toThrow('pull failed (HTTP 503)');
    request.mockResolvedValueOnce(response(200, [])).mockResolvedValueOnce(response(409));
    await expect(syncPlacesWithCloud(config, session, [basePlace])).rejects.toThrow('push failed (HTTP 409)');
    await expect(syncPlacesWithCloud({ url: '', anonKey: '' }, session, [])).rejects.toThrow('not configured');
  });
});
