import { mergePlacesLastWriteWins } from '../src/core/sync/supabaseSync';
import type { SavedPlace } from '../src/features/places/types';
import { parsePlacesBackup, serializePlacesBackup } from '../src/features/places/utils/backup';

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

describe('JSON backup export & restore', () => {
  it('round-trips valid places and skips corrupted entries', () => {
    const json = serializePlacesBackup([basePlace]);
    const parsed = parsePlacesBackup(json);
    expect(parsed.places).toHaveLength(1);
    expect(parsed.skippedCount).toBe(0);
    expect(parsed.places[0].name).toBe('Office Gate');

    const mixed = JSON.stringify({
      places: [basePlace, { name: 'Bad Coords', latitude: 999, longitude: 0 }, { name: '' }],
    });
    const res = parsePlacesBackup(mixed);
    expect(res.places).toHaveLength(1);
    expect(res.skippedCount).toBe(2);
  });

  it('throws readable errors on invalid JSON', () => {
    expect(() => parsePlacesBackup('{broken')).toThrow('Invalid JSON');
    expect(() => parsePlacesBackup('{"foo":1}')).toThrow('"places" array');
  });
});

describe('Supabase Last-Write-Wins merge', () => {
  it('pushes newer local items, pulls newer remote items, and preserves local photoUri', () => {
    const localOnly: SavedPlace = { ...basePlace, id: 'local-only', name: 'Local Spot' };
    const localOlder: SavedPlace = {
      ...basePlace,
      id: 'shared',
      name: 'Old Local Name',
      photoUri: 'file:///local/photo.jpg',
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

    const result = mergePlacesLastWriteWins(
      [localOnly, localOlder],
      [remoteNewer, remoteOnly],
    );

    expect(result.toPush.map((p) => p.id)).toEqual(['local-only']);
    expect(result.pulledCount).toBe(2);
    expect(result.merged).toHaveLength(3);

    const mergedShared = result.merged.find((p) => p.id === 'shared');
    expect(mergedShared?.name).toBe('Updated Remote Name');
    expect(mergedShared?.photoUri).toBe('file:///local/photo.jpg');
  });
});
