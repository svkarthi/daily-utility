import type { SavedPlace } from '../src/features/places/types';
import {
  buildDirectionsUrl,
  buildGoogleMapsUrl,
  buildShareMessage,
  buildWhatsAppShareUrl,
  filterPlaces,
  formatCoordinates,
  formatDistance,
  haversineDistanceMeters,
  sortPlaces,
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
    visitCount: 2,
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
    visitCount: 9,
    createdAt: '2026-12-12T06:00:00.000Z',
    updatedAt: '2026-12-12T06:00:00.000Z',
  },
];

describe('maps utils', () => {
  it('formats coordinates and distances accurately', () => {
    expect(formatCoordinates(13.085, 80.2101)).toBe('13.085000, 80.210100');
    expect(formatDistance(145)).toBe('150 m');
    expect(formatDistance(1420)).toBe('1.4 km');
    expect(formatDistance(18400)).toBe('18 km');

    const dist = haversineDistanceMeters(
      { latitude: 13.085, longitude: 80.2101 },
      { latitude: 12.9896, longitude: 80.2485 },
    );
    expect(dist).toBeGreaterThan(10_000);
    expect(dist).toBeLessThan(12_500);
  });

  it('builds Google Maps, platform directions, and WhatsApp URLs', () => {
    expect(buildGoogleMapsUrl(13.085, 80.2101)).toContain('google.com/maps/search');
    expect(buildGoogleMapsUrl(13.085, 80.2101)).not.toContain('(');
    expect(buildDirectionsUrl(13.085, 80.2101, 'Home', 'google', 'android')).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=13.085,80.2101',
    );
    expect(buildDirectionsUrl(13.085, 80.2101, 'Home', 'system', 'android')).toBe(
      'geo:13.085,80.2101?q=13.085,80.2101(Home)',
    );
    expect(buildDirectionsUrl(13.085, 80.2101, 'Home', 'system', 'ios')).toBe(
      'maps:0,0?q=Home@13.085,80.2101',
    );
    expect(buildWhatsAppShareUrl(samplePlaces[0])).toContain('https://wa.me/?text=');
  });

  it('builds share message and filters/sorts places', () => {
    const msg = buildShareMessage(samplePlaces[0]);
    expect(msg).toContain("Ramesh's House");
    expect(msg).toContain('Person: Ramesh');

    expect(filterPlaces(samplePlaces, 'blue gate', 'all', false)).toHaveLength(1);
    expect(filterPlaces(samplePlaces, '', 'all', true)).toHaveLength(1);

    const byMostVisited = sortPlaces(samplePlaces, 'mostVisited');
    expect(byMostVisited[0].id).toBe('2');

    const byNearestToTaramani = sortPlaces(samplePlaces, 'nearest', {
      latitude: 12.99,
      longitude: 80.25,
    });
    expect(byNearestToTaramani[0].id).toBe('2');
  });
});
