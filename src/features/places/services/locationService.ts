import * as Location from 'expo-location';
import { Platform } from 'react-native';

import type { LatLng } from '../utils/maps';

export type CapturedLocation = {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  address: string;
};

export function formatGeocodedAddress(geo: Location.LocationGeocodedAddress): string {
  const parts = [
    geo.name,
    geo.streetNumber && geo.street ? `${geo.streetNumber} ${geo.street}` : geo.street,
    geo.district,
    geo.city ?? geo.subregion,
    geo.region,
    geo.postalCode,
  ].filter((p): p is string => Boolean(p && p.trim().length > 0));

  const unique: string[] = [];
  for (const part of parts) {
    if (!unique.some((u) => u.toLowerCase() === part.toLowerCase())) {
      unique.push(part);
    }
  }
  return unique.join(', ');
}

export async function reverseGeocodeCoords(latitude: number, longitude: number): Promise<string> {
  if (Platform.OS === 'web') {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}`,
        { headers: { Accept: 'application/json' } },
      );
      if (res.ok) {
        const data = (await res.json()) as { display_name?: string };
        return data.display_name ?? '';
      }
    } catch {
      return '';
    }
    return '';
  }

  try {
    const results = await withTimeout(
      Location.reverseGeocodeAsync({ latitude, longitude }),
      3000,
    );
    if (results.length > 0) {
      return formatGeocodedAddress(results[0]);
    }
  } catch {
    // Reverse geocoding can fail or time out offline; coordinates remain usable.
  }
  return '';
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Location request timed out')), ms);
    if (typeof timer === 'object' && 'unref' in timer && typeof timer.unref === 'function') {
      timer.unref();
    }
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export async function captureCurrentLocation(): Promise<CapturedLocation> {
  if (Platform.OS === 'web') {
    const pos = await captureWebLocation();
    const address = await reverseGeocodeCoords(pos.latitude, pos.longitude);
    return { ...pos, address };
  }

  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') {
    throw new Error(
      'Location permission was denied. Enable location access in settings to capture your current spot.',
    );
  }

  let position: Location.LocationObject | null = null;
  try {
    position = await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      4500,
    );
  } catch {
    try {
      position = await withTimeout(
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        3000,
      );
    } catch {
      try {
        position = await withTimeout(Location.getLastKnownPositionAsync(), 2000);
      } catch {
        position = null;
      }
    }
  }

  if (!position) {
    throw new Error(
      'Could not get a GPS fix. Turn on Location Services or enter coordinates manually.',
    );
  }

  const { latitude, longitude, accuracy } = position.coords;
  const address = await reverseGeocodeCoords(latitude, longitude);

  return {
    latitude,
    longitude,
    accuracyMeters: accuracy != null ? Math.round(accuracy) : undefined,
    address,
  };
}

/**
 * Silently reads the user's current coordinates ONLY if permission is already granted.
 * Used for live "Distance from me" badges without interrupting the user with permission dialogs.
 */
export async function getSilentCurrentCoords(): Promise<LatLng | null> {
  if (Platform.OS === 'web') {
    return null;
  }
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status !== 'granted') return null;
    const pos =
      (await Location.getLastKnownPositionAsync()) ??
      (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    if (!pos) return null;
    return { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
  } catch {
    return null;
  }
}

function captureWebLocation(): Promise<CapturedLocation> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Browser geolocation is not available. You can enter coordinates manually.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyMeters: pos.coords.accuracy ? Math.round(pos.coords.accuracy) : undefined,
          address: '',
        });
      },
      (err) => {
        reject(new Error(err.message || 'Could not get browser location.'));
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  });
}
