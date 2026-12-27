import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { AppButton, AppText } from '@core/components/ui';
import { radius, spacing, useTheme } from '@core/theme';
import { formatCoordinates } from '../utils/maps';

type MapPinPreviewProps = {
  latitude: number;
  longitude: number;
  interactive?: boolean;
  height?: number;
  onPinMoved?: (latitude: number, longitude: number) => void;
  onRecenterGps?: () => void;
};

type MapLayer = 'street' | 'satellite';

function buildLeafletHtml(
  lat: number,
  lng: number,
  interactive: boolean,
  isDark: boolean,
  initialLayer: MapLayer,
  cartoKey?: string,
): string {
  const streetUrl = cartoKey
    ? isDark
      ? `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=${cartoKey}`
      : `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${cartoKey}`
    : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  const streetSubdomains = cartoKey ? 'abcd' : '';
  const streetAttribution = cartoKey
    ? '&copy; OpenStreetMap, &copy; CARTO'
    : '&copy; OpenStreetMap contributors';

  const satUrl =
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
  const satAttribution = '&copy; Esri World Imagery';

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <style>
    html, body, #map {
      margin: 0; padding: 0; width: 100%; height: 100%;
      background: ${isDark ? '#0B1220' : '#E2E8F0'};
      touch-action: none;
    }
    .leaflet-control-attribution { font-size: 9px !important; opacity: 0.7; }
    .static-dot {
      width: 22px; height: 22px; border-radius: 50%;
      background: #7C3AED; border: 3px solid #FFFFFF;
      box-shadow: 0 3px 10px rgba(15,23,42,0.45);
    }
    .center-pin-wrap {
      position: fixed;
      top: 50%; left: 50%;
      transform: translate(-50%, -100%);
      z-index: 650;
      pointer-events: none;
      display: flex;
      flex-direction: column;
      align-items: center;
      transition: transform 0.14s ease-out;
    }
    .center-pin-wrap.lifted {
      transform: translate(-50%, -118%) scale(1.06);
    }
    .center-pin-shadow {
      position: fixed;
      top: 50%; left: 50%;
      width: 14px; height: 6px;
      border-radius: 50%;
      background: rgba(15, 23, 42, 0.35);
      transform: translate(-50%, -50%);
      z-index: 640;
      pointer-events: none;
      transition: transform 0.14s ease-out, opacity 0.14s ease-out;
    }
    .center-pin-shadow.lifted {
      transform: translate(-50%, -50%) scale(1.35);
      opacity: 0.22;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  ${
    interactive
      ? `<div id="pinShadow" class="center-pin-shadow"></div>
         <div id="pinWrap" class="center-pin-wrap">
           <svg width="38" height="46" viewBox="0 0 38 46" fill="none">
             <path d="M19 2C9.611 2 2 9.611 2 19C2 31.25 19 44 19 44C19 44 36 31.25 36 19C36 9.611 28.389 2 19 2Z" fill="#7C3AED" stroke="#FFFFFF" stroke-width="3"/>
             <circle cx="19" cy="18.5" r="6" fill="#FFFFFF"/>
           </svg>
         </div>`
      : ''
  }
  <script>
    window.__SET_PIN__ = function () {};
    window.__SET_LAYER__ = function () {};

    var mapInitialized = false;
    function showOfflineFallback() {
      if (mapInitialized) return;
      mapInitialized = true;
      var mapEl = document.getElementById('map');
      var pinWrapEl = document.getElementById('pinWrap');
      var pinShadowEl = document.getElementById('pinShadow');
      if (pinWrapEl) pinWrapEl.style.display = 'none';
      if (pinShadowEl) pinShadowEl.style.display = 'none';
      if (mapEl) {
        mapEl.innerHTML = '<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;padding:20px;text-align:center;font-family:-apple-system,BlinkMacSystemFont,Roboto,sans-serif;color:${isDark ? '#CBD5E1' : '#475569'};gap:8px;"><div style="width:42px;height:42px;border-radius:21px;background:${isDark ? 'rgba(124,58,237,0.22)' : '#EDE9FE'};display:flex;align-items:center;justify-content:center;"><svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z" fill="#7C3AED"/></svg></div><div style="font-size:13px;font-weight:600;color:${isDark ? '#F8FAFC' : '#1E1038'};">Offline Map Preview</div><div style="font-size:11px;line-height:1.4;max-width:240px;">Map tiles need internet. Your GPS coordinates still save and navigate offline.</div></div>';
      }
    }

    function initLeafletMap() {
      if (mapInitialized || typeof L === 'undefined') {
        if (typeof L === 'undefined') showOfflineFallback();
        return;
      }
      mapInitialized = true;
    var interactive = ${interactive ? 'true' : 'false'};
    var map = L.map('map', {
      zoomControl: true,
      dragging: interactive,
      scrollWheelZoom: interactive,
      doubleClickZoom: interactive,
      touchZoom: interactive
    }).setView([${lat}, ${lng}], 17);

    var streetLayer = L.tileLayer('${streetUrl}', {
      maxZoom: 19,
      ${streetSubdomains ? `subdomains: '${streetSubdomains}',` : ''}
      attribution: '${streetAttribution}'
    });

    var satLayer = L.tileLayer('${satUrl}', {
      maxZoom: 19,
      attribution: '${satAttribution}'
    });

    var activeLayer = '${initialLayer}' === 'satellite' ? satLayer : streetLayer;
    activeLayer.addTo(map);

    var staticMarker = null;
    if (!interactive) {
      var dotIcon = L.divIcon({
        className: '',
        html: '<div class="static-dot"></div>',
        iconSize: [22, 22],
        iconAnchor: [11, 11]
      });
      staticMarker = L.marker([${lat}, ${lng}], { draggable: false, icon: dotIcon }).addTo(map);
    }

    var pinWrap = document.getElementById('pinWrap');
    var pinShadow = document.getElementById('pinShadow');
    var suppressNextEmit = false;

    function postMsg(payload) {
      var msg = JSON.stringify(payload);
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(msg);
      } else if (window.parent && window.parent !== window) {
        window.parent.postMessage(msg, '*');
      }
    }

    if (interactive) {
      map.on('movestart', function () {
        if (pinWrap) pinWrap.classList.add('lifted');
        if (pinShadow) pinShadow.classList.add('lifted');
      });
      map.on('moveend', function () {
        if (pinWrap) pinWrap.classList.remove('lifted');
        if (pinShadow) pinShadow.classList.remove('lifted');
        if (suppressNextEmit) {
          suppressNextEmit = false;
          return;
        }
        var c = map.getCenter();
        postMsg({ type: 'PIN_MOVED', lat: c.lat, lng: c.lng });
      });
      map.on('click', function (e) {
        map.panTo(e.latlng, { animate: true });
      });
    }

    window.__SET_PIN__ = function (newLat, newLng, zoom) {
      suppressNextEmit = true;
      if (typeof zoom === 'number') {
        map.setView([newLat, newLng], zoom, { animate: true });
      } else {
        map.panTo([newLat, newLng], { animate: true });
      }
      if (staticMarker) {
        staticMarker.setLatLng([newLat, newLng]);
      }
    };

    window.__SET_LAYER__ = function (layerName) {
      var target = layerName === 'satellite' ? satLayer : streetLayer;
      if (activeLayer !== target) {
        map.removeLayer(activeLayer);
        target.addTo(map);
        activeLayer = target;
      }
    };

    window.addEventListener('message', function (ev) {
      try {
        var data = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
        if (!data) return;
        if (data.type === 'SET_PIN' && typeof data.lat === 'number' && typeof data.lng === 'number') {
          window.__SET_PIN__(data.lat, data.lng, data.zoom);
        } else if (data.type === 'SET_LAYER' && data.layer) {
          window.__SET_LAYER__(data.layer);
        }
      } catch (_) {}
    });
    }

    var fallbackTimer = setTimeout(showOfflineFallback, 4000);
    var cssLink = document.createElement('link');
    cssLink.rel = 'stylesheet';
    cssLink.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(cssLink);

    var leafletScript = document.createElement('script');
    leafletScript.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    leafletScript.async = true;
    leafletScript.onload = function () {
      clearTimeout(fallbackTimer);
      initLeafletMap();
    };
    leafletScript.onerror = function () {
      clearTimeout(fallbackTimer);
      showOfflineFallback();
    };
    document.body.appendChild(leafletScript);
  </script>
</body>
</html>`;
}

type SearchResult = {
  display_name: string;
  lat: string;
  lon: string;
};

function InteractiveMapCanvas({
  latitude,
  longitude,
  interactive,
  layer,
  onPinMoved,
}: {
  latitude: number;
  longitude: number;
  interactive: boolean;
  layer: MapLayer;
  onPinMoved?: (lat: number, lng: number) => void;
}) {
  const { isDark } = useTheme();
  const cartoKey = (process.env.EXPO_PUBLIC_CARTO_API_KEY ?? '').trim();

  const webViewRef = useRef<{ injectJavaScript: (js: string) => void } | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const lastEmittedRef = useRef<{ lat: number; lng: number } | null>(null);

  // Capture initial snapshot once so dragging/panning never reloads the WebView.
  const initialCoordsRef = useRef({ lat: latitude, lng: longitude });
  const initialLayerRef = useRef<MapLayer>(layer);

  const html = useMemo(
    () =>
      buildLeafletHtml(
        Number(initialCoordsRef.current.lat.toFixed(6)),
        Number(initialCoordsRef.current.lng.toFixed(6)),
        interactive,
        isDark,
        initialLayerRef.current,
        cartoKey || undefined,
      ),
    [interactive, isDark, cartoKey],
  );

  // Push external coordinate updates (GPS refresh, search result, manual input) smoothly.
  useEffect(() => {
    const last = lastEmittedRef.current;
    if (
      last &&
      Math.abs(last.lat - latitude) < 0.000005 &&
      Math.abs(last.lng - longitude) < 0.000005
    ) {
      return;
    }
    if (Platform.OS === 'web') {
      iframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ type: 'SET_PIN', lat: latitude, lng: longitude }),
        '*',
      );
    } else {
      webViewRef.current?.injectJavaScript(
        `window.__SET_PIN__ && window.__SET_PIN__(${latitude}, ${longitude}); true;`,
      );
    }
  }, [latitude, longitude]);

  // Switch Street / Satellite layer smoothly without reloading the map.
  useEffect(() => {
    if (Platform.OS === 'web') {
      iframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ type: 'SET_LAYER', layer }),
        '*',
      );
    } else {
      webViewRef.current?.injectJavaScript(
        `window.__SET_LAYER__ && window.__SET_LAYER__('${layer}'); true;`,
      );
    }
  }, [layer]);

  const handleIncoming = useCallback(
    (raw: unknown) => {
      if (!onPinMoved) return;
      try {
        const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (
          data &&
          typeof data === 'object' &&
          'type' in data &&
          (data as { type?: string }).type === 'PIN_MOVED'
        ) {
          const { lat, lng } = data as { lat?: number; lng?: number };
          if (typeof lat === 'number' && typeof lng === 'number') {
            lastEmittedRef.current = { lat, lng };
            onPinMoved(lat, lng);
          }
        }
      } catch {
        // Ignore unrelated postMessage payloads.
      }
    },
    [onPinMoved],
  );

  useEffect(() => {
    if (Platform.OS !== 'web' || !interactive || !onPinMoved) return;
    const listener = (ev: MessageEvent) => {
      if (ev.source && iframeRef.current?.contentWindow && ev.source !== iframeRef.current.contentWindow) {
        return;
      }
      handleIncoming(ev.data);
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, [interactive, onPinMoved, handleIncoming]);

  if (Platform.OS === 'web') {
    return (
      <iframe
        ref={iframeRef}
        title="Interactive Location Map"
        srcDoc={html}
        style={{ width: '100%', height: '100%', border: 'none' }}
      />
    );
  }

  return (
    <WebView
      ref={(node) => {
        webViewRef.current = node;
      }}
      originWhitelist={['*']}
      source={{ html, baseUrl: 'https://dailyutility.local/' }}
      style={styles.webview}
      scrollEnabled={false}
      nestedScrollEnabled
      mixedContentMode="never"
      onShouldStartLoadWithRequest={(req) =>
        req.url === 'about:blank' || req.url.startsWith('https://dailyutility.local')
      }
      onMessage={(event) => handleIncoming(event.nativeEvent.data)}
    />
  );
}

export default function MapPinPreview({
  latitude,
  longitude,
  interactive = false,
  height = 220,
  onPinMoved,
  onRecenterGps,
}: MapPinPreviewProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [layer, setLayer] = useState<MapLayer>('street');
  const [fullScreenOpen, setFullScreenOpen] = useState(false);

  // Full-screen picker draft coordinates & search state
  const [draftCoords, setDraftCoords] = useState({ lat: latitude, lng: longitude });
  const pendingGpsRecenterRef = useRef(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);

  useEffect(() => {
    if (fullScreenOpen && pendingGpsRecenterRef.current) {
      pendingGpsRecenterRef.current = false;
      setDraftCoords({ lat: latitude, lng: longitude });
    }
  }, [fullScreenOpen, latitude, longitude]);

  const openFullScreen = () => {
    setDraftCoords({ lat: latitude, lng: longitude });
    setSearchQuery('');
    setSearchResults([]);
    setSearchError(null);
    setFullScreenOpen(true);
  };

  const handleSearchAddress = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    setSearchError(null);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) throw new Error('Search unavailable');
      const items = (await res.json()) as SearchResult[];
      setSearchResults(items);
      if (items.length === 0) {
        setSearchError('No places found — try a nearby street or landmark');
      }
    } catch {
      setSearchError('Search requires internet connection');
    } finally {
      setSearching(false);
    }
  };

  const handleSelectResult = (item: SearchResult) => {
    const lat = Number.parseFloat(item.lat);
    const lng = Number.parseFloat(item.lon);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      setDraftCoords({ lat, lng });
      setSearchResults([]);
      setSearchQuery(item.display_name.split(',')[0] ?? '');
    }
  };

  const handleConfirmFullScreen = () => {
    onPinMoved?.(draftCoords.lat, draftCoords.lng);
    setFullScreenOpen(false);
  };

  return (
    <>
      <View style={[styles.wrap, { height, borderColor: colors.border, backgroundColor: colors.surface }]}>
        <InteractiveMapCanvas
          latitude={latitude}
          longitude={longitude}
          interactive={interactive}
          layer={layer}
          onPinMoved={onPinMoved}
        />

        {interactive ? (
          <>
            {/* Top-right floating controls: Satellite toggle & Full-screen map editor */}
            <View style={styles.topControls}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={layer === 'street' ? 'Switch to Satellite view' : 'Switch to Street view'}
                onPress={() => setLayer((prev) => (prev === 'street' ? 'satellite' : 'street'))}
                style={({ pressed }) => [
                  styles.mapPillBtn,
                  { backgroundColor: colors.card, borderColor: colors.border },
                  pressed && styles.pressed,
                ]}
              >
                <MaterialCommunityIcons
                  name={layer === 'street' ? 'satellite-variant' : 'map-outline'}
                  size={15}
                  color={colors.primary}
                />
                <AppText size={11} bold color={colors.text}>
                  {layer === 'street' ? 'Satellite' : 'Map'}
                </AppText>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open full-screen map editor"
                onPress={openFullScreen}
                style={({ pressed }) => [
                  styles.mapPillBtn,
                  { backgroundColor: colors.primary, borderColor: colors.primary },
                  pressed && styles.pressed,
                ]}
              >
                <MaterialCommunityIcons name="fullscreen" size={16} color="#FFFFFF" />
                <AppText size={11} bold color="#FFFFFF">
                  Adjust
                </AppText>
              </Pressable>
            </View>

            <View
              pointerEvents="none"
              style={[
                styles.hintPill,
                { backgroundColor: colors.isDark ? 'rgba(15,23,42,0.88)' : 'rgba(15,23,42,0.78)' },
              ]}
            >
              <AppText size={11} semibold color="#FFFFFF" numberOfLines={1}>
                Drag map to move pin · Tap Adjust
              </AppText>
            </View>
          </>
        ) : null}
      </View>

      {/* Full-Screen Google Maps–Style Location Picker Modal */}
      {interactive ? (
        <Modal
          visible={fullScreenOpen}
          animationType="slide"
          onRequestClose={() => setFullScreenOpen(false)}
        >
          <StatusBar style={colors.isDark ? 'light' : 'dark'} />
          <View style={[styles.modalRoot, { backgroundColor: colors.bg }]}>
            <InteractiveMapCanvas
              latitude={draftCoords.lat}
              longitude={draftCoords.lng}
              interactive
              layer={layer}
              onPinMoved={(lat, lng) => setDraftCoords({ lat, lng })}
            />

            {/* Floating Top Search + Close Bar */}
            <View style={[styles.modalTopBar, { top: Math.max(insets.top, 12) + 8 }]}>
              <View
                style={[
                  styles.searchBox,
                  { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close full-screen map"
                  onPress={() => setFullScreenOpen(false)}
                  hitSlop={8}
                >
                  <MaterialCommunityIcons name="arrow-left" size={22} color={colors.text} />
                </Pressable>
                <TextInput
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  onSubmitEditing={() => void handleSearchAddress()}
                  placeholder="Search area, street or landmark..."
                  placeholderTextColor={colors.muted}
                  returnKeyType="search"
                  style={[styles.searchInput, { color: colors.text }]}
                />
                {searching ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : searchQuery.length > 0 ? (
                  <Pressable
                    onPress={() => {
                      setSearchQuery('');
                      setSearchResults([]);
                      setSearchError(null);
                    }}
                    hitSlop={8}
                  >
                    <MaterialCommunityIcons name="close-circle" size={18} color={colors.muted} />
                  </Pressable>
                ) : (
                  <Pressable onPress={() => void handleSearchAddress()} hitSlop={8}>
                    <MaterialCommunityIcons name="magnify" size={20} color={colors.primary} />
                  </Pressable>
                )}
              </View>

              {searchError ? (
                <View style={[styles.searchDropdown, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <AppText size={12} color={colors.muted} style={styles.searchMsg}>
                    {searchError}
                  </AppText>
                </View>
              ) : null}

              {searchResults.length > 0 ? (
                <View style={[styles.searchDropdown, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  {searchResults.map((item, idx) => (
                    <Pressable
                      key={`${item.lat}_${item.lon}_${idx}`}
                      onPress={() => handleSelectResult(item)}
                      style={({ pressed }) => [
                        styles.resultRow,
                        idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                        pressed && styles.pressed,
                      ]}
                    >
                      <MaterialCommunityIcons name="map-marker-outline" size={18} color={colors.primary} />
                      <AppText size={13} color={colors.text} numberOfLines={2} style={styles.flex}>
                        {item.display_name}
                      </AppText>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>

            {/* Floating Right Controls: Satellite + GPS Recenter */}
            <View style={[styles.modalRightControls, { bottom: Math.max(insets.bottom, 16) + 124 }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Toggle satellite layer"
                onPress={() => setLayer((prev) => (prev === 'street' ? 'satellite' : 'street'))}
                style={({ pressed }) => [
                  styles.roundBtn,
                  { backgroundColor: colors.card, borderColor: colors.border },
                  pressed && styles.pressed,
                ]}
              >
                <MaterialCommunityIcons
                  name={layer === 'street' ? 'satellite-variant' : 'map-outline'}
                  size={22}
                  color={colors.primary}
                />
              </Pressable>

              {onRecenterGps ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Re-center to current GPS"
                  onPress={() => {
                    pendingGpsRecenterRef.current = true;
                    onRecenterGps();
                    setDraftCoords({ lat: latitude, lng: longitude });
                  }}
                  style={({ pressed }) => [
                    styles.roundBtn,
                    { backgroundColor: colors.card, borderColor: colors.border },
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialCommunityIcons name="crosshairs-gps" size={22} color={colors.primary} />
                </Pressable>
              ) : null}
            </View>

            {/* Bottom Confirm Bar */}
            <View
              style={[
                styles.modalBottomCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  paddingBottom: Math.max(insets.bottom, 16),
                },
              ]}
            >
              <View style={styles.confirmMeta}>
                <MaterialCommunityIcons name="map-marker" size={18} color={colors.primary} />
                <AppText size={13} semibold color={colors.text}>
                  {formatCoordinates(draftCoords.lat, draftCoords.lng)}
                </AppText>
              </View>
              <AppButton
                label="Confirm"
                icon="check"
                onPress={handleConfirmFullScreen}
              />
            </View>
          </View>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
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
  topControls: {
    position: 'absolute',
    top: 8,
    right: 8,
    flexDirection: 'row',
    gap: 6,
  },
  mapPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    shadowColor: '#000000',
    shadowOpacity: 0.16,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  hintPill: {
    position: 'absolute',
    bottom: 8,
    alignSelf: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  pressed: { opacity: 0.8 },
  modalRoot: {
    flex: 1,
    position: 'relative',
  },
  modalTopBar: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    gap: 6,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 12 : 8,
    borderRadius: radius.pill,
    borderWidth: 1,
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
  },
  searchDropdown: {
    borderRadius: radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOpacity: 0.16,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  searchMsg: {
    padding: 12,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  modalRightControls: {
    position: 'absolute',
    right: spacing.md,
    gap: 10,
  },
  roundBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  modalBottomCard: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.md,
    paddingTop: 14,
    gap: 10,
    borderTopWidth: 1,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    shadowColor: '#000000',
    shadowOpacity: 0.16,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -4 },
    elevation: 8,
  },
  confirmMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
});
