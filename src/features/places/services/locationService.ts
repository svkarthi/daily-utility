import * as Location from 'expo-location';
import { Platform } from 'react-native';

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

  // Deduplicate adjacent identical segments (e.g., name === street)
  const unique: string[] = [];
  for (const part of parts) {
    if (!unique.some((u) => u.toLowerCase() === part.toLowerCase())) {
      unique.push(part);
    }
  }
  return unique.join(', ');
}

export async function captureCurrentLocation(): Promise<CapturedLocation> {
  if (Platform.OS === 'web') {
    return captureWebLocation();
  }

  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') {
    throw new Error('Location permission was denied. Enable location access in settings to capture your current spot.');
  }

  let position: Location.LocationObject | null = null;
  try {
    position = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High,
    });
  } catch {
    position = await Location.getLastKnownPositionAsync();
  }

  if (!position) {
    throw new Error('Could not get a GPS fix. Make sure Location Services (GPS) is turned on and try again.');
  }

  const { latitude, longitude, accuracy } = position.coords;
  let address = '';

  try {
    const results = await Location.reverseGeocodeAsync({ latitude, longitude });
    if (results.length > 0) {
      address = formatGeocodedAddress(results[0]);
    }
  } catch {
    // Reverse geocoding can fail offline; coordinates are still fully usable.
  }

  return {
    latitude,
    longitude,
    accuracyMeters: accuracy != null ? Math.round(accuracy) : undefined,
    address,
  };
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
