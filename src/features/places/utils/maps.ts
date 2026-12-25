import { Alert, Linking, NativeModules, Platform, Share } from 'react-native';

import type { MapAppPreference } from '@core/store/settingsSlice';
import type { PlaceSortMode, SavedPlace } from '../types';

export type LatLng = {
  latitude: number;
  longitude: number;
};

export function formatCoordinates(latitude: number, longitude: number): string {
  return `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
}

/**
 * Great-circle Haversine distance in meters between two WGS84 points.
 */
export function haversineDistanceMeters(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);

  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '';
  if (meters < 1000) {
    return `${Math.round(meters / 10) * 10 || Math.round(meters)} m`;
  }
  const km = meters / 1000;
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}

export function buildGoogleMapsUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${latitude},${longitude}`,
  )}`;
}

export function buildDirectionsUrl(
  latitude: number,
  longitude: number,
  label: string,
  preference: MapAppPreference,
  os: string = Platform.OS,
): string {
  if (preference === 'google' || os === 'web') {
    return `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`;
  }
  if (os === 'ios') {
    return `maps:0,0?q=${encodeURIComponent(label)}@${latitude},${longitude}`;
  }
  return `geo:${latitude},${longitude}?q=${latitude},${longitude}(${encodeURIComponent(label)})`;
}

export async function openNavigation(place: SavedPlace, preference: MapAppPreference): Promise<void> {
  const primaryUrl = buildDirectionsUrl(place.latitude, place.longitude, place.name, preference);
  const fallbackUrl = buildGoogleMapsUrl(place.latitude, place.longitude);

  try {
    const canOpen = await Linking.canOpenURL(primaryUrl);
    await Linking.openURL(canOpen ? primaryUrl : fallbackUrl);
  } catch {
    try {
      await Linking.openURL(fallbackUrl);
    } catch {
      Alert.alert('Unable to open Maps', 'Please make sure Google Maps or a browser is installed.');
    }
  }
}

export function buildShareMessage(place: SavedPlace): string {
  const lines = [
    place.name,
    place.person ? `Person: ${place.person}` : null,
    place.address ? `Address: ${place.address}` : null,
    place.notes ? `Notes: ${place.notes}` : null,
    `Location: ${buildGoogleMapsUrl(place.latitude, place.longitude)}`,
  ].filter(Boolean);
  return lines.join('\n');
}

export function buildWhatsAppShareUrl(place: SavedPlace): string {
  return `https://wa.me/?text=${encodeURIComponent(buildShareMessage(place))}`;
}

export async function shareOnWhatsApp(place: SavedPlace): Promise<void> {
  const url = buildWhatsAppShareUrl(place);
  try {
    await Linking.openURL(url);
  } catch {
    await sharePlace(place);
  }
}

export async function sharePlace(place: SavedPlace): Promise<void> {
  const message = buildShareMessage(place);
  try {
    if (place.photoUri && !place.photoUri.startsWith('data:')) {
      if (Platform.OS === 'android') {
        const richShare = NativeModules?.RichShare as
          | {
              shareFileWithText?: (
                fileUri: string,
                title: string,
                message: string,
                mimeType: string,
              ) => Promise<boolean>;
            }
          | undefined;
        if (typeof richShare?.shareFileWithText === 'function') {
          try {
            await richShare.shareFileWithText(place.photoUri, place.name, message, 'image/*');
            return;
          } catch {
            // Fall through to text share if photo file is missing
          }
        }
      } else if (Platform.OS === 'ios') {
        await Share.share({
          title: place.name,
          message,
          url: place.photoUri,
        });
        return;
      }
    }

    await Share.share({
      title: place.name,
      message,
    });
  } catch {
    Alert.alert('Share unavailable', 'Could not open the share sheet on this device.');
  }
}

export function formatSavedDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function filterPlaces(
  places: SavedPlace[],
  query: string,
  categoryFilter: string,
  favoritesOnly: boolean,
): SavedPlace[] {
  const normalized = query.trim().toLowerCase();
  return places.filter((place) => {
    if (favoritesOnly && !place.isFavorite) return false;
    if (categoryFilter !== 'all' && place.category !== categoryFilter) return false;
    if (!normalized) return true;

    const haystack = [
      place.name,
      place.person ?? '',
      place.address,
      place.notes ?? '',
      place.category,
    ]
      .join(' ')
      .toLowerCase();

    return haystack.includes(normalized);
  });
}

export function sortPlaces(
  places: SavedPlace[],
  mode: PlaceSortMode,
  userCoords?: LatLng | null,
): SavedPlace[] {
  const copy = [...places];
  if (mode === 'nearest' && userCoords) {
    return copy.sort(
      (a, b) =>
        haversineDistanceMeters(userCoords, a) - haversineDistanceMeters(userCoords, b),
    );
  }
  if (mode === 'mostVisited') {
    return copy.sort(
      (a, b) =>
        (b.visitCount ?? 0) - (a.visitCount ?? 0) || b.updatedAt.localeCompare(a.updatedAt),
    );
  }
  if (mode === 'name') {
    return copy.sort((a, b) => a.name.localeCompare(b.name));
  }
  return copy.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
