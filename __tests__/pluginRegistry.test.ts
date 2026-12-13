import type { RootState } from '../src/core/store';
import {
  collectQuickActions,
  collectRecentActivity,
  runUniversalSearch,
  SUB_APPS,
} from '../src/features/registry';

const mockState: RootState = {
  settings: {
    mapApp: 'google',
    themeMode: 'system',
    cloudSync: {
      supabaseUrl: '',
      supabaseAnonKey: '',
      userEmail: null,
      userId: null,
      accessToken: null,
      lastSyncedAt: null,
    },
    savedSignatureSvg: null,
  },
  places: {
    hydrated: true,
    storageEngine: 'sqlite',
    items: [
      {
        id: 'p1',
        name: "Ramesh's House",
        category: 'friends',
        person: 'Ramesh',
        address: 'Velachery, Chennai',
        notes: 'Green gate',
        latitude: 12.978,
        longitude: 80.221,
        isFavorite: true,
        visitCount: 3,
        createdAt: '2026-12-13T08:00:00.000Z',
        updatedAt: '2026-12-13T09:00:00.000Z',
      },
    ],
  },
  documents: {
    hydrated: true,
    storageEngine: 'sqlite',
    items: [
      {
        id: 'd1',
        title: 'Ramesh Rental Agreement',
        category: 'work',
        layout: 'standard',
        notes: 'Signed copy',
        ocrText: 'Monthly rent agreement Velachery',
        pages: [
          {
            id: 'pg1',
            uri: 'file:///scans/p1.jpg',
            rotation: 0,
            filter: 'document',
            addedAt: '2026-12-13T10:00:00.000Z',
          },
        ],
        isFavorite: false,
        createdAt: '2026-12-13T10:00:00.000Z',
        updatedAt: '2026-12-13T10:00:00.000Z',
      },
    ],
  },
};

describe('Sub-app plugin registry', () => {
  it('exposes badges, quick actions, recent activity, and cross-app universal search', () => {
    const placesPlugin = SUB_APPS.find((p) => p.id === 'places');
    const scannerPlugin = SUB_APPS.find((p) => p.id === 'scanner');
    expect(placesPlugin?.getSummaryBadge?.(mockState)).toBe('1 place · 1 ★');
    expect(scannerPlugin?.getSummaryBadge?.(mockState)).toBe('1 doc · 1 page');

    const actions = collectQuickActions();
    expect(actions.some((a) => a.id === 'places-save-now')).toBe(true);
    expect(actions.some((a) => a.id === 'scanner-new')).toBe(true);

    const recent = collectRecentActivity(mockState, 5);
    expect(recent).toHaveLength(2);
    expect(recent[0].pluginId).toBe('scanner');

    // Cross-app search finds both the saved place AND the scanned document for "Ramesh"!
    const hits = runUniversalSearch(mockState, 'ramesh');
    expect(hits).toHaveLength(2);
    expect(hits.map((h) => h.pluginId).sort()).toEqual(['places', 'scanner']);

    expect(runUniversalSearch(mockState, '   ')).toHaveLength(0);
  });
});
