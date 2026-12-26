import type { SubAppPlugin } from '@core/plugins/types';
import { getCategoryMeta } from './types';
import { filterPlaces, formatCoordinates } from './utils/maps';

export const placesPlugin: SubAppPlugin = {
  id: 'places',
  icon: 'map-marker-star-outline',
  tint: '#2563EB',
  tintBg: '#DBEAFE',
  darkTintBg: '#1E3A5F',
  title: 'Saved Places',
  shortTitle: 'Places',
  itemUnit: { one: 'place', many: 'places' },
  description: 'Pin your current GPS spot with map preview, photos & 1-tap navigation',
  route: 'Places',

  getCount(state) {
    return state.places.items.length;
  },

  getSummaryBadge(state) {
    const count = state.places.items.length;
    if (count === 0) return 'Tap to pin a spot';
    const favs = state.places.items.filter((p) => p.isFavorite).length;
    return `${count} ${count === 1 ? 'place' : 'places'}${favs > 0 ? ` · ${favs} ★` : ''}`;
  },

  getQuickActions() {
    return [
      {
        id: 'places-save-now',
        label: 'Save Current Location',
        icon: 'crosshairs-gps',
        primary: true,
        target: { route: 'Places', params: { screen: 'SavePlace', params: {} } },
      },
      {
        id: 'places-browse',
        label: 'My Saved Places',
        icon: 'map-marker-multiple-outline',
        primary: false,
        target: { route: 'Places', params: { screen: 'PlacesList' } },
      },
    ];
  },

  getRecentActivity(state, limit) {
    return [...state.places.items]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit)
      .map((place) => {
        const cat = getCategoryMeta(place.category);
        return {
          id: `place-${place.id}`,
          pluginId: 'places',
          pluginTitle: 'Saved Places',
          title: place.name,
          subtitle: place.address || formatCoordinates(place.latitude, place.longitude),
          icon: cat.icon,
          tint: cat.tint,
          tintBg: cat.tintBg,
          darkTintBg: cat.darkTintBg,
          thumbnailUri: place.photoUri,
          timestamp: place.updatedAt,
          target: {
            route: 'Places',
            params: { screen: 'PlaceDetail', params: { placeId: place.id } },
          },
        };
      });
  },

  search(state, query) {
    return filterPlaces(state.places.items, query, 'all', false)
      .slice(0, 8)
      .map((place) => {
        const cat = getCategoryMeta(place.category);
        return {
          id: `place-${place.id}`,
          pluginId: 'places',
          pluginTitle: 'Saved Places',
          title: place.name,
          subtitle: [place.person, place.address || formatCoordinates(place.latitude, place.longitude)]
            .filter(Boolean)
            .join(' · '),
          icon: cat.icon,
          tint: cat.tint,
          tintBg: cat.tintBg,
          darkTintBg: cat.darkTintBg,
          thumbnailUri: place.photoUri,
          target: {
            route: 'Places',
            params: { screen: 'PlaceDetail', params: { placeId: place.id } },
          },
        };
      });
  },
};
