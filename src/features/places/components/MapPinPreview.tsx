import { useEffect, useMemo } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { AppText } from '@core/components/ui';
import { radius, useTheme } from '@core/theme';

type MapPinPreviewProps = {
  latitude: number;
  longitude: number;
  interactive?: boolean;
  height?: number;
  onPinMoved?: (latitude: number, longitude: number) => void;
};

function buildLeafletHtml(
  lat: number,
  lng: number,
  interactive: boolean,
  isDark: boolean,
  cartoKey?: string,
): string {
  let tileUrl: string;
  let attribution: string;
  const subdomains = cartoKey ? 'abcd' : undefined;

  if (cartoKey) {
    // CARTO basemaps require an API key since 25 Sep 2026 (free up to 5M tiles/month).
    tileUrl = isDark
      ? `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=${cartoKey}`
      : `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${cartoKey}`;
    attribution =
      '&copy; <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, &copy; <a href="https://carto.com/attributions">CARTO</a>';
  } else {
    // Keyless fallback — no signup required.
    tileUrl = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
    attribution =
      '&copy; <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  }

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: ${isDark ? '#0B1220' : '#E2E8F0'}; }
    .leaflet-control-attribution { font-size: 9px !important; opacity: 0.7; }
    .pin-dot {
      width: 22px; height: 22px; border-radius: 50%;
      background: #2563EB; border: 3px solid #FFFFFF;
      box-shadow: 0 3px 10px rgba(15,23,42,0.45);
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    var interactive = ${interactive ? 'true' : 'false'};
    var map = L.map('map', {
      zoomControl: interactive,
      dragging: interactive,
      scrollWheelZoom: interactive,
      doubleClickZoom: interactive,
      touchZoom: interactive
    }).setView([${lat}, ${lng}], 17);

    L.tileLayer('${tileUrl}', {
      maxZoom: 19,
      ${subdomains ? `subdomains: '${subdomains}',` : ''}
      attribution: '${attribution}'
    }).addTo(map);

    var icon = L.divIcon({
      className: '',
      html: '<div class="pin-dot"></div>',
      iconSize: [22, 22],
      iconAnchor: [11, 11]
    });

    var marker = L.marker([${lat}, ${lng}], { draggable: interactive, icon: icon }).addTo(map);

    function emit(latlng) {
      var msg = JSON.stringify({ type: 'PIN_MOVED', lat: latlng.lat, lng: latlng.lng });
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(msg);
      } else if (window.parent && window.parent !== window) {
        window.parent.postMessage(msg, '*');
      }
    }

    if (interactive) {
      marker.on('dragend', function () {
        emit(marker.getLatLng());
      });
      map.on('click', function (e) {
        marker.setLatLng(e.latlng);
        emit(e.latlng);
      });
    }
  </script>
</body>
</html>`;
}

export default function MapPinPreview({
  latitude,
  longitude,
  interactive = false,
  height = 200,
  onPinMoved,
}: MapPinPreviewProps) {
  const { colors, isDark } = useTheme();

  // Free CARTO basemap key (request at carto.com/basemaps/apikey). OSM fallback when unset.
  const cartoKey = (process.env.EXPO_PUBLIC_CARTO_API_KEY ?? '').trim();

  // Memoize initial coordinates snapshot so dragging doesn't tear down & reload the map.
  const roundedLat = Number(latitude.toFixed(6));
  const roundedLng = Number(longitude.toFixed(6));

  const html = useMemo(
    () => buildLeafletHtml(roundedLat, roundedLng, interactive, isDark, cartoKey || undefined),
    // Rebuild map HTML when coordinates shift significantly (e.g., GPS refresh) or theme flips.
    [Math.round(roundedLat * 10000), Math.round(roundedLng * 10000), interactive, isDark, cartoKey],
  );

  useEffect(() => {
    if (Platform.OS !== 'web' || !interactive || !onPinMoved) return;
    const handler = (event: MessageEvent) => {
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data?.type === 'PIN_MOVED' && typeof data.lat === 'number' && typeof data.lng === 'number') {
          onPinMoved(data.lat, data.lng);
        }
      } catch {
        // Ignore unrelated postMessage events.
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [interactive, onPinMoved]);

  return (
    <View style={[styles.wrap, { height, borderColor: colors.border, backgroundColor: colors.surface }]}>
      {Platform.OS === 'web' ? (
        <iframe
          title="Location Map Preview"
          srcDoc={html}
          style={{ width: '100%', height: '100%', border: 'none' }}
        />
      ) : (
        <WebView
          originWhitelist={['*']}
          source={{ html }}
          style={styles.webview}
          scrollEnabled={false}
          onMessage={(event) => {
            if (!onPinMoved) return;
            try {
              const data = JSON.parse(event.nativeEvent.data) as {
                type?: string;
                lat?: number;
                lng?: number;
              };
              if (data.type === 'PIN_MOVED' && typeof data.lat === 'number' && typeof data.lng === 'number') {
                onPinMoved(data.lat, data.lng);
              }
            } catch {
              // Ignore malformed message.
            }
          }}
        />
      )}

      {interactive ? (
        <View
          pointerEvents="none"
          style={[styles.hintPill, { backgroundColor: colors.isDark ? 'rgba(15,23,42,0.88)' : 'rgba(15,23,42,0.78)' }]}
        >
          <AppText size={11} semibold color="#FFFFFF">
            Tap map or drag pin to fine-tune exact gate
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    position: 'relative',
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  hintPill: {
    position: 'absolute',
    bottom: 8,
    alignSelf: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
});
