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
import { AppButton, AppText, Card, Chip, useBottomInset } from '@core/components/ui';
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
  const bottomInset = useBottomInset();

  const editingId = route.params?.placeId;
  const existing = useAppSelector((s) =>
    editingId ? s.places.items.find((p) => p.id === editingId) : undefined,
  );

  const [name, setName] = useState(existing?.name ?? '');
  const [category, setCategory] = useState<PlaceCategory>(existing?.category ?? 'friends');
  const [person, setPerson] = useState(existing?.person ?? '');
  const [address, setAddress] = useState(existing?.address ?? '');
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [photoUri, setPhotoUri] = useState<string | undefined>(existing?.photoUri);

  const [latitude, setLatitude] = useState<string>(existing ? String(existing.latitude) : '');
  const [longitude, setLongitude] = useState<string>(existing ? String(existing.longitude) : '');
  const [accuracyMeters, setAccuracyMeters] = useState<number | undefined>(
    existing?.accuracyMeters,
  );
  const [showManualCoords, setShowManualCoords] = useState(false);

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

  const parsedLat = Number.parseFloat(latitude);
  const parsedLng = Number.parseFloat(longitude);
  const hasValidCoords =
    Number.isFinite(parsedLat) &&
    Number.isFinite(parsedLng) &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLng >= -180 &&
    parsedLng <= 180;

  const handlePinMoved = useCallback(
    (newLat: number, newLng: number) => {
      setLatitude(newLat.toFixed(6));
      setLongitude(newLng.toFixed(6));
      setPinAdjusted(true);
      showToast('Pin adjusted to exact spot', 'info');
    },
    [showToast],
  );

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
      showToast('Wait for GPS or enter coordinates manually', 'error');
      return;
    }

    if (Platform.OS !== 'web') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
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

    navigation.goBack();
  };

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: colors.bg }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.container,
          { backgroundColor: colors.bg, paddingBottom: bottomInset },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Interactive Map & GPS Lock Card */}
        <Card style={styles.gpsCard}>
          <View style={styles.gpsHeader}>
            <View style={styles.gpsTitleRow}>
              <MaterialCommunityIcons
                name={hasValidCoords ? 'map-marker-check' : 'crosshairs-gps'}
                size={22}
                color={hasValidCoords ? colors.success : colors.primary}
              />
              <AppText bold size={15} color={colors.primaryDark}>
                {locating
                  ? 'Locking GPS...'
                  : hasValidCoords
                    ? 'Location Locked'
                    : 'Waiting for GPS'}
              </AppText>
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() => void fetchLocation(!existing)}
              disabled={locating}
              style={({ pressed }) => [
                styles.refreshBtn,
                { backgroundColor: colors.primaryBg },
                pressed && styles.pressed,
              ]}
            >
              {locating ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <>
                  <MaterialCommunityIcons name="refresh" size={16} color={colors.primary} />
                  <AppText size={12} bold color={colors.primary}>
                    Refresh GPS
                  </AppText>
                </>
              )}
            </Pressable>
          </View>

          {locating && !hasValidCoords ? (
            <View style={styles.skeletonStack}>
              <Skeleton height={180} borderRadius={radius.md} />
              <Skeleton height={34} width="65%" />
            </View>
          ) : null}

          {hasValidCoords ? (
            <>
              <MapPinPreview
                latitude={parsedLat}
                longitude={parsedLng}
                interactive
                height={200}
                onPinMoved={handlePinMoved}
              />
              <View style={[styles.coordsBox, { backgroundColor: colors.surface }]}>
                <AppText size={13} semibold color={colors.text}>
                  {formatCoordinates(parsedLat, parsedLng)}
                </AppText>
                {accuracyMeters !== undefined ? (
                  <AppText size={12} color={colors.success}>
                    ±{accuracyMeters} m
                  </AppText>
                ) : null}
              </View>
              {pinAdjusted ? (
                <Pressable
                  onPress={() => void handleRefreshAddressFromPin()}
                  style={[styles.pinAddrBtn, { backgroundColor: colors.primaryBg }]}
                >
                  <MaterialCommunityIcons name="map-search-outline" size={15} color={colors.primary} />
                  <AppText size={12} bold color={colors.primary}>
                    Update street address for moved pin
                  </AppText>
                </Pressable>
              ) : null}
            </>
          ) : null}

          {locationError ? (
            <View style={[styles.errorBox, { backgroundColor: colors.dangerBg }]}>
              <MaterialCommunityIcons name="alert-circle-outline" size={16} color={colors.danger} />
              <AppText size={12} color={colors.danger} style={styles.flex}>
                {locationError}
              </AppText>
            </View>
          ) : null}

          <Pressable
            onPress={() => setShowManualCoords((prev) => !prev)}
            style={styles.manualToggle}
          >
            <AppText size={12} semibold color={colors.primary}>
              {showManualCoords ? 'Hide manual coordinates' : 'Enter or edit coordinates manually'}
            </AppText>
          </Pressable>

          {showManualCoords ? (
            <View style={styles.coordInputs}>
              <View style={styles.flex}>
                <AppText size={12} semibold color={colors.muted}>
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
                <AppText size={12} semibold color={colors.muted}>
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

        {/* Landmark Photo Attachment */}
        <Card style={styles.photoCard}>
          <View style={styles.gpsHeader}>
            <AppText bold size={15} color={colors.primaryDark}>
              Landmark / Gate Photo (optional)
            </AppText>
            {photoUri ? (
              <Pressable onPress={() => setPhotoUri(undefined)}>
                <AppText size={12} bold color={colors.danger}>
                  Remove
                </AppText>
              </Pressable>
            ) : null}
          </View>

          {photoUri ? (
            <Image source={{ uri: photoUri }} style={styles.photoPreview} />
          ) : (
            <AppText size={12} color={colors.muted}>
              Snap a photo of the gate, building entrance, or parking pillar so you recognize it immediately next time.
            </AppText>
          )}

          <View style={styles.photoBtns}>
            {Platform.OS !== 'web' ? (
              <AppButton
                label="Take Photo"
                icon="camera-outline"
                variant="secondary"
                onPress={() => void handlePickPhoto('camera')}
                style={styles.flex}
              />
            ) : null}
            <AppButton
              label={photoUri ? 'Change Photo' : 'Choose Photo'}
              icon="image-outline"
              variant="secondary"
              onPress={() => void handlePickPhoto('library')}
              style={styles.flex}
            />
          </View>
        </Card>

        {/* Details Form */}
        <Card style={styles.formCard}>
          <View style={styles.field}>
            <AppText size={13} bold color={colors.primaryDark}>
              Place Name *
            </AppText>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="e.g., Ramesh's House, Client Office, Great Dosa Spot"
              placeholderTextColor={colors.muted}
              style={[
                styles.input,
                { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
              ]}
              autoFocus={!existing}
            />
          </View>

          <View style={styles.field}>
            <AppText size={13} bold color={colors.primaryDark}>
              Category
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
            <AppText size={13} bold color={colors.primaryDark}>
              Person / Contact (optional)
            </AppText>
            <TextInput
              value={person}
              onChangeText={setPerson}
              placeholder="Whose place is this? (e.g., Ramesh, Uncle)"
              placeholderTextColor={colors.muted}
              style={[
                styles.input,
                { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
              ]}
            />
          </View>

          <View style={styles.field}>
            <AppText size={13} bold color={colors.primaryDark}>
              Address
            </AppText>
            <TextInput
              value={address}
              onChangeText={setAddress}
              placeholder="Auto-filled from GPS, or type street / area"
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
            <AppText size={13} bold color={colors.primaryDark}>
              Notes / Landmark (optional)
            </AppText>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="e.g., Blue gate, 2nd left after temple, park on right"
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
        </Card>

        <AppButton
          label={existing ? 'Save Changes' : 'Save This Place'}
          icon="content-save-outline"
          onPress={handleSave}
          disabled={locating && !hasValidCoords}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: {
    padding: spacing.md,
    gap: spacing.md,
    flexGrow: 1,
  },
  gpsCard: { gap: spacing.sm },
  gpsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  gpsTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
  },
  skeletonStack: { gap: spacing.sm },
  coordsBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.sm,
    flexWrap: 'wrap',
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
  photoCard: { gap: spacing.sm },
  photoPreview: {
    width: '100%',
    height: 180,
    borderRadius: radius.md,
  },
  photoBtns: { flexDirection: 'row', gap: spacing.sm },
  formCard: { gap: spacing.md },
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
  pressed: { opacity: 0.75 },
});
