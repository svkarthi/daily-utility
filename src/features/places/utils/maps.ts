import { Alert, Linking, Platform, Share } from 'react-native';

import type { MapAppPreference } from '@core/store/settingsSlice';
import type { SavedPlace } from '../types';

export function formatCoordinates(latitude: number, longitude: number): string {
  return `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
}

export function buildGoogleMapsUrl(latitude: number, longitude: number, label?: string): string {
  const query = label ? `${latitude},${longitude} (${label})` : `${latitude},${longitude}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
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
  const fallbackUrl = buildGoogleMapsUrl(place.latitude, place.longitude, place.name);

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
    `Location: ${buildGoogleMapsUrl(place.latitude, place.longitude, place.name)}`,
  ].filter(Boolean);
  return lines.join('\n');
}

export async function sharePlace(place: SavedPlace): Promise<void> {
  try {
    await Share.share({
      title: place.name,
      message: buildShareMessage(place),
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
