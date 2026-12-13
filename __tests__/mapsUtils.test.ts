import type { SavedPlace } from '../src/features/places/types';
import {
  buildDirectionsUrl,
  buildGoogleMapsUrl,
  buildShareMessage,
  filterPlaces,
  formatCoordinates,
} from '../src/features/places/utils/maps';

const samplePlaces: SavedPlace[] = [
  {
    id: '1',
    name: "Ramesh's House",
    category: 'friends',
    person: 'Ramesh',
    address: 'Anna Nagar, Chennai',
    notes: 'Blue gate near park',
    latitude: 13.085,
    longitude: 80.2101,
    isFavorite: true,
    createdAt: '2026-12-13T06:00:00.000Z',
    updatedAt: '2026-12-13T06:00:00.000Z',
  },
  {
    id: '2',
    name: 'Tidel Park Parking',
    category: 'parking',
    address: 'Taramani, Chennai',
    notes: 'Basement B2 pillar 14',
    latitude: 12.9896,
    longitude: 80.2485,
    isFavorite: false,
    createdAt: '2026-12-12T06:00:00.000Z',
    updatedAt: '2026-12-12T06:00:00.000Z',
  },
];

describe('maps utils', () => {
  it('formats coordinates to 6 decimal places', () => {
    expect(formatCoordinates(13.085, 80.2101)).toBe('13.085000, 80.210100');
  });

  it('builds Google Maps and platform directions URLs', () => {
    expect(buildGoogleMapsUrl(13.085, 80.2101, 'Home')).toContain('google.com/maps/search');
    expect(buildDirectionsUrl(13.085, 80.2101, 'Home', 'google', 'android')).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=13.085,80.2101',
    );
    expect(buildDirectionsUrl(13.085, 80.2101, 'Home', 'system', 'android')).toBe(
      'geo:13.085,80.2101?q=13.085,80.2101(Home)',
    );
    expect(buildDirectionsUrl(13.085, 80.2101, 'Home', 'system', 'ios')).toBe(
      'maps:0,0?q=Home@13.085,80.2101',
    );
  });

  it('builds a readable share message with Google Maps link', () => {
    const msg = buildShareMessage(samplePlaces[0]);
    expect(msg).toContain("Ramesh's House");
    expect(msg).toContain('Person: Ramesh');
    expect(msg).toContain('Notes: Blue gate near park');
    expect(msg).toContain('https://www.google.com/maps/search/');
  });

  it('filters places by query, category, and favorites', () => {
    expect(filterPlaces(samplePlaces, 'blue gate', 'all', false)).toHaveLength(1);
    expect(filterPlaces(samplePlaces, 'pillar', 'parking', false)).toHaveLength(1);
    expect(filterPlaces(samplePlaces, '', 'all', true)).toHaveLength(1);
    expect(filterPlaces(samplePlaces, '', 'parking', true)).toHaveLength(0);
  });
});
