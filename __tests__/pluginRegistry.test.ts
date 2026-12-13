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
};

describe('Sub-app plugin registry', () => {
  it('exposes quick actions, summary badges, recent activity, and universal search', () => {
    const placesPlugin = SUB_APPS.find((p) => p.id === 'places');
    expect(placesPlugin?.getSummaryBadge?.(mockState)).toBe('1 place · 1 ★');

    const actions = collectQuickActions();
    expect(actions.some((a) => a.id === 'places-save-now')).toBe(true);

    const recent = collectRecentActivity(mockState, 5);
    expect(recent).toHaveLength(1);
    expect(recent[0].title).toBe("Ramesh's House");

    const hits = runUniversalSearch(mockState, 'green gate');
    expect(hits).toHaveLength(1);
    expect(hits[0].pluginTitle).toBe('Saved Places');

    expect(runUniversalSearch(mockState, '   ')).toHaveLength(0);
  });
});
