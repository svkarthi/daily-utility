import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { Skeleton } from '@core/components/Skeleton';
import { useToast } from '@core/components/ToastProvider';
import { ImageLightboxModal } from '@core/components/ImageLightboxModal';
import { ZoomablePreview, type PreviewZoom } from '@core/components/ZoomablePreview';
import { AppButton, AppText, Card, Chip, useStickyFooterPadding } from '@core/components/ui';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import { radius, spacing, useTheme } from '@core/theme';
import MapPinPreview from '../components/MapPinPreview';
import type { PlacesStackParamList } from '../navigation/types';
import { captureCurrentLocation, reverseGeocodeCoords } from '../services/locationService';
import { pickPlacePhoto, type PhotoSource } from '../services/photoService';
import { addPlace, updatePlace } from '../store/placesSlice';
import { PLACE_CATEGORIES, type PlaceCategory } from '../types';
import { formatCoordinates } from '../utils/maps';

export default function SavePlaceScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<PlacesStackParamList>>();
  const route = useRoute<RouteProp<PlacesStackParamList, 'SavePlace'>>();
  const dispatch = useAppDispatch();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const stickyFooterPadding = useStickyFooterPadding();

  const editingId = route.params?.placeId;
  const existing = useAppSelector((s) =>
    editingId ? s.places.items.find((p) => p.id === editingId) : undefined,
  );

  const [name, setName] = useState(existing?.name ?? '');
  const [category, setCategory] = useState<PlaceCategory>(existing?.category ?? 'personal');
  const [person, setPerson] = useState(existing?.person ?? '');
  const [address, setAddress] = useState(existing?.address ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [photoZoom, setPhotoZoom] = useState<PreviewZoom | null>(null);
  const [photoUri, setPhotoUri] = useState<string | undefined>(existing?.photoUri);

  const [latitude, setLatitude] = useState<string>(existing ? String(existing.latitude) : '');
  const [longitude, setLongitude] = useState<string>(existing ? String(existing.longitude) : '');
  const [accuracyMeters, setAccuracyMeters] = useState<number | undefined>(
    existing?.accuracyMeters,
  );
  const [showManualCoords, setShowManualCoords] = useState(false);
  const [showMoreDetails, setShowMoreDetails] = useState(
    Boolean(existing?.person?.trim() || existing?.notes?.trim()),
  );

  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [pinAdjusted, setPinAdjusted] = useState(false);

  const fetchLocation = useCallback(async (overwriteAddress: boolean) => {
    setLocating(true);
    setLocationError(null);
    setPinAdjusted(false);
    try {
      const result = await captureCurrentLocation();
      setLatitude(result.latitude.toFixed(6));
      setLongitude(result.longitude.toFixed(6));
      setAccuracyMeters(result.accuracyMeters);
      if (overwriteAddress && result.address) {
        setAddress(result.address);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to capture GPS location.';
      setLocationError(msg);
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    if (!existing) {
      void fetchLocation(true);
    }
  }, [existing, fetchLocation]);

  const parseStrictCoordinate = (raw: string): number => {
    const trimmed = raw.trim();
    if (!trimmed) return Number.NaN;
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) return Number.NaN;
    return Number(trimmed);
  };

  const parsedLat = parseStrictCoordinate(latitude);
  const parsedLng = parseStrictCoordinate(longitude);
  const hasValidCoords =
    Number.isFinite(parsedLat) &&
    Number.isFinite(parsedLng) &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLng >= -180 &&
    parsedLng <= 180;

  const handlePinMoved = useCallback((newLat: number, newLng: number) => {
    setLatitude(newLat.toFixed(6));
    setLongitude(newLng.toFixed(6));
    setPinAdjusted(true);
  }, []);

  const handleRefreshAddressFromPin = async () => {
    if (!hasValidCoords) return;
    const addr = await reverseGeocodeCoords(parsedLat, parsedLng);
    if (addr) {
      setAddress(addr);
      setPinAdjusted(false);
      showToast('Address updated from pin', 'success');
    } else {
      showToast('Could not resolve address (offline?)', 'info');
    }
  };

  const handlePickPhoto = async (source: PhotoSource) => {
    try {
      const uri = await pickPlacePhoto(source);
      if (uri) {
        setPhotoUri(uri);
        showToast('Photo attached', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not attach photo', 'error');
    }
  };

  const handleSave = () => {
    if (!name.trim()) {
      showToast('Enter a recognizable place name first', 'error');
      return;
    }

    if (!hasValidCoords) {
      const hasManualInput = Boolean(latitude.trim() || longitude.trim());
      showToast(
        hasManualInput
          ? 'Enter valid decimal coordinates (use . for decimals, e.g. 13.0827)'
          : 'Wait for GPS or enter coordinates manually',
        'error',
      );
      return;
    }

    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }

    if (existing) {
      dispatch(
        updatePlace({
          id: existing.id,
          name,
          category,
          person,
          address,
          notes,
          photoUri,
          latitude: parsedLat,
          longitude: parsedLng,
          accuracyMeters,
        }),
      );
      showToast('Place updated', 'success');
    } else {
      dispatch(
        addPlace({
          name,
          category,
          person,
          address,
          notes,
          photoUri,
          latitude: parsedLat,
          longitude: parsedLng,
          accuracyMeters,
        }),
      );
      showToast(`Saved “${name.trim()}”`, 'success');
    }

    navigation.popTo('PlacesList');
  };

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: colors.bg }]}
      behavior="padding"
    >
      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.container,
          { backgroundColor: colors.bg, paddingBottom: spacing.lg },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Sleek Top Inline Place Name Bar (always visible above keyboard) */}
        <View
          style={[
            styles.titleBar,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <MaterialCommunityIcons name="map-marker-outline" size={20} color={colors.primary} />
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Place name *"
            placeholderTextColor={colors.muted}
            style={[styles.titleInput, { color: colors.text }]}
          />
          {name.length > 0 ? (
            <Pressable onPress={() => setName('')} hitSlop={8}>
              <MaterialCommunityIcons name="close-circle" size={17} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>

        {/* Interactive Map & GPS Lock Card */}
        <Card style={styles.gpsCard}>
          <View style={styles.gpsHeader}>
            <View style={styles.gpsTitleRow}>
              <MaterialCommunityIcons
                name={hasValidCoords ? 'map-marker-check' : 'crosshairs-gps'}
                size={19}
                color={hasValidCoords ? colors.success : colors.primary}
              />
              <AppText bold size={14} color={colors.primaryDark}>
                {locating
                  ? 'Locking GPS...'
                  : hasValidCoords
                    ? 'Location Locked'
                    : 'Waiting for GPS'}
              </AppText>
              {hasValidCoords && accuracyMeters !== undefined ? (
                <View style={[styles.accPill, { backgroundColor: colors.successBg }]}>
                  <AppText size={10} bold color={colors.success}>
                    ±{accuracyMeters} m
                  </AppText>
                </View>
              ) : null}
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Refresh GPS"
              onPress={() => void fetchLocation(!existing)}
              disabled={locating}
              style={({ pressed }) => [
                styles.refreshIconBtn,
                { backgroundColor: colors.primaryBg },
                pressed && styles.pressed,
              ]}
            >
              {locating ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <MaterialCommunityIcons name="crosshairs-gps" size={18} color={colors.primary} />
              )}
            </Pressable>
          </View>

          {locating && !hasValidCoords ? (
            <View style={styles.skeletonStack}>
              <Skeleton height={180} borderRadius={radius.md} />
              <Skeleton height={30} width="60%" />
            </View>
          ) : null}

          {hasValidCoords ? (
            <>
              <MapPinPreview
                latitude={parsedLat}
                longitude={parsedLng}
                interactive
                height={230}
                onPinMoved={handlePinMoved}
                onRecenterGps={() => void fetchLocation(false)}
              />
              <View style={[styles.coordsBox, { backgroundColor: colors.surface }]}>
                <AppText size={12} semibold color={colors.text}>
                  {formatCoordinates(parsedLat, parsedLng)}
                </AppText>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setShowManualCoords((prev) => !prev)}
                  hitSlop={8}
                >
                  <AppText size={11} bold color={colors.primary}>
                    {showManualCoords ? 'Done' : 'Edit'}
                  </AppText>
                </Pressable>
              </View>
              {pinAdjusted ? (
                <Pressable
                  onPress={() => void handleRefreshAddressFromPin()}
                  style={[styles.pinAddrBtn, { backgroundColor: colors.primaryBg }]}
                >
                  <MaterialCommunityIcons name="map-search-outline" size={15} color={colors.primary} />
                  <AppText size={12} bold color={colors.primary}>
                    Update address for moved pin
                  </AppText>
                </Pressable>
              ) : null}
            </>
          ) : (
            <Pressable
              onPress={() => setShowManualCoords((prev) => !prev)}
              style={styles.manualToggle}
            >
              <AppText size={12} semibold color={colors.primary}>
                {showManualCoords ? 'Hide manual coordinates' : 'Enter coordinates manually'}
              </AppText>
            </Pressable>
          )}

          {locationError ? (
            <View style={[styles.errorBox, { backgroundColor: colors.dangerBg }]}>
              <MaterialCommunityIcons name="alert-circle-outline" size={16} color={colors.danger} />
              <AppText size={12} color={colors.danger} style={styles.flex}>
                {locationError}
              </AppText>
            </View>
          ) : null}

          {showManualCoords ? (
            <View style={styles.coordInputs}>
              <View style={styles.flex}>
                <AppText size={11} semibold color={colors.muted}>
                  Latitude
                </AppText>
                <TextInput
                  value={latitude}
                  onChangeText={setLatitude}
                  placeholder="13.082680"
                  placeholderTextColor={colors.muted}
                  keyboardType="numbers-and-punctuation"
                  style={[
                    styles.input,
                    { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
                  ]}
                />
              </View>
              <View style={styles.flex}>
                <AppText size={11} semibold color={colors.muted}>
                  Longitude
                </AppText>
                <TextInput
                  value={longitude}
                  onChangeText={setLongitude}
                  placeholder="80.270718"
                  placeholderTextColor={colors.muted}
                  keyboardType="numbers-and-punctuation"
                  style={[
                    styles.input,
                    { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
                  ]}
                />
              </View>
            </View>
          ) : null}
        </Card>

        {/* Attached Landmark Photo Preview (shown cleanly only when attached) */}
        {photoUri ? (
          <View style={styles.photoStage}>
            <ZoomablePreview label="Open landmark photo to zoom" onOpen={setPhotoZoom}>
              <Image source={{ uri: photoUri }} resizeMethod="resize" style={styles.photoPreview} />
            </ZoomablePreview>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Remove photo"
              onPress={() => setPhotoUri(undefined)}
              hitSlop={8}
              style={({ pressed }) => [styles.photoRemoveBtn, pressed && styles.pressed]}
            >
              <MaterialCommunityIcons name="trash-can-outline" size={17} color="#FCA5A5" />
            </Pressable>
          </View>
        ) : null}

        {/* Compact Category, Photo & Extra Details Card */}
        <Card style={styles.formCard}>
          <View style={styles.field}>
            <AppText size={11} bold color={colors.muted}>
              CATEGORY
            </AppText>
            <View style={styles.chipWrap}>
              {PLACE_CATEGORIES.map((cat) => (
                <Chip
                  key={cat.id}
                  label={cat.label}
                  icon={cat.icon}
                  active={category === cat.id}
                  onPress={() => setCategory(cat.id)}
                />
              ))}
            </View>
          </View>

          <View style={styles.field}>
            <AppText size={11} bold color={colors.muted}>
              ATTACHMENTS & DETAILS
            </AppText>
            <View style={styles.quickActionRow}>
              {Platform.OS !== 'web' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handlePickPhoto('camera')}
                  style={({ pressed }) => [
                    styles.quickPill,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialCommunityIcons name="camera-outline" size={16} color={colors.primary} />
                  <AppText size={12} semibold color={colors.primaryDark}>
                    Camera
                  </AppText>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                onPress={() => void handlePickPhoto('library')}
                style={({ pressed }) => [
                  styles.quickPill,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                  pressed && styles.pressed,
                ]}
              >
                <MaterialCommunityIcons name="image-outline" size={16} color={colors.primary} />
                <AppText size={12} semibold color={colors.primaryDark}>
                  Gallery
                </AppText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowMoreDetails((prev) => !prev)}
                style={({ pressed }) => [
                  styles.quickPill,
                  {
                    backgroundColor: showMoreDetails ? colors.primaryBg : colors.surface,
                    borderColor: showMoreDetails ? colors.primary : colors.border,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <MaterialCommunityIcons
                  name={showMoreDetails ? 'chevron-up' : 'plus-circle-outline'}
                  size={16}
                  color={colors.primary}
                />
                <AppText size={12} semibold color={colors.primary}>
                  Details
                </AppText>
              </Pressable>
            </View>
          </View>

          {showMoreDetails ? (
            <>
              <View style={styles.field}>
                <AppText size={12} bold color={colors.primaryDark}>
                  Person
                </AppText>
                <TextInput
                  value={person}
                  onChangeText={setPerson}
                  placeholder="Contact or landmark name"
                  placeholderTextColor={colors.muted}
                  style={[
                    styles.input,
                    { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
                  ]}
                />
              </View>

              <View style={styles.field}>
                <AppText size={12} bold color={colors.primaryDark}>
                  Address
                </AppText>
                <TextInput
                  value={address}
                  onChangeText={setAddress}
                  placeholder="Street address"
                  placeholderTextColor={colors.muted}
                  style={[
                    styles.input,
                    styles.multiline,
                    { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
                  ]}
                  multiline
                  numberOfLines={2}
                />
              </View>

              <View style={styles.field}>
                <AppText size={12} bold color={colors.primaryDark}>
                  Notes
                </AppText>
                <TextInput
                  value={notes}
                  onChangeText={setNotes}
                  placeholder="Gate code, floor, parking info..."
                  placeholderTextColor={colors.muted}
                  style={[
                    styles.input,
                    styles.multiline,
                    { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
                  ]}
                  multiline
                  numberOfLines={3}
                />
              </View>
            </>
          ) : null}
        </Card>
      </ScrollView>

      {/* Sticky Bottom Save Bar */}
      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: colors.card,
            borderTopColor: colors.border,
            paddingBottom: stickyFooterPadding,
          },
        ]}
      >
        <AppButton
          label="Save"
          icon="content-save-outline"
          onPress={handleSave}
          disabled={locating && !hasValidCoords}
        />
      </View>
      {photoUri && photoZoom && (
        <ImageLightboxModal
          visible
          title="Landmark photo"
          images={[{ uri: photoUri }]}
          initialZoom={photoZoom}
          onClose={() => setPhotoZoom(null)}
        />
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: {
    padding: spacing.md,
    gap: spacing.sm + 4,
    flexGrow: 1,
  },
  titleBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 9,
    minHeight: 46,
  },
  titleInput: { flex: 1, fontSize: 15, fontWeight: '600' },
  gpsCard: { gap: spacing.sm },
  gpsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  gpsTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, flexWrap: 'wrap' },
  accPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  refreshIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skeletonStack: { gap: spacing.sm },
  coordsBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
    gap: 6,
  },
  pinAddrBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    padding: 10,
    borderRadius: radius.sm,
  },
  manualToggle: { alignSelf: 'flex-start', paddingVertical: 2 },
  coordInputs: { flexDirection: 'row', gap: spacing.sm },
  photoStage: {
    backgroundColor: '#130F21',
    borderRadius: radius.lg,
    padding: 6,
    position: 'relative',
    overflow: 'hidden',
  },
  photoPreview: {
    width: '100%',
    height: 185,
    borderRadius: radius.md,
  },
  photoRemoveBtn: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  formCard: { gap: spacing.sm + 4 },
  quickActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs + 2,
  },
  quickPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  field: { gap: 6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs + 2 },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  multiline: {
    minHeight: 68,
    textAlignVertical: 'top',
  },
  stickyFooter: {
    borderTopWidth: 1,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm + 2,
  },
  pressed: { opacity: 0.75 },
});
