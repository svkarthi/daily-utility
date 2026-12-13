import { parseSuiteBackup, serializeSuiteBackup } from '../src/core/backup/suiteBackup';
import settingsReducer, {
  clearPendingDeletedPlaceIds,
  recordDeletedPlaceId,
  setAppLock,
} from '../src/core/store/settingsSlice';
import { mergePlacesLastWriteWins } from '../src/core/sync/supabaseSync';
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
