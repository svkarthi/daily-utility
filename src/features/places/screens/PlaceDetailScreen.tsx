import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ActionStrip } from '@core/components/ActionStrip';
import { ConfirmSheet } from '@core/components/BottomSheetModal';
import { ImageLightboxModal } from '@core/components/ImageLightboxModal';
import { ZoomablePreview, type PreviewZoom } from '@core/components/ZoomablePreview';
import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText, Card, IconBadge, useBottomInset } from '@core/components/ui';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import { radius, spacing, useTheme } from '@core/theme';
import MapPinPreview from '../components/MapPinPreview';
import type { PlacesStackParamList } from '../navigation/types';
import { deletePlace, recordVisit, toggleFavorite } from '../store/placesSlice';
import { getCategoryMeta } from '../types';
import {
  formatCoordinates,
  formatSavedDate,
  openNavigation,
  shareOnWhatsApp,
  sharePlace,
} from '../utils/maps';

export default function PlaceDetailScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<PlacesStackParamList>>();
  const route = useRoute<RouteProp<PlacesStackParamList, 'PlaceDetail'>>();
  const dispatch = useAppDispatch();
  const { colors, isDark } = useTheme();
  const { showToast } = useToast();
  const bottomInset = useBottomInset();

  const place = useAppSelector((s) => s.places.items.find((p) => p.id === route.params.placeId));
  const mapApp = useAppSelector((s) => s.settings.mapApp);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [lightboxZoom, setLightboxZoom] = useState<PreviewZoom | null>(null);

  if (!place) {
    return (
      <View style={[styles.missingWrap, { backgroundColor: colors.bg }]}>
        <AppText bold size={16} color={colors.primaryDark}>
          Place not found
        </AppText>
        <AppButton label="Back to Saved Places" onPress={() => navigation.goBack()} />
      </View>
    );
  }

  const cat = getCategoryMeta(place.category);
  const catBg = isDark ? cat.darkTintBg : cat.tintBg;

  const handleToggleFavorite = () => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    dispatch(toggleFavorite(place.id));
    showToast(place.isFavorite ? 'Removed from favorites' : 'Added to favorites ★', 'info');
  };

  const handleNavigate = () => {
    dispatch(recordVisit(place.id));
    void openNavigation(place, mapApp);
  };

  const handleCopyCoords = async () => {
    const coords = formatCoordinates(place.latitude, place.longitude);
    await Clipboard.setStringAsync(coords);
    showToast(`Copied ${coords}`, 'success');
  };

  const handleConfirmDelete = () => {
    setConfirmDeleteOpen(false);
    dispatch(deletePlace(place.id));
    showToast(`Deleted “${place.name}”`, 'info');
    navigation.goBack();
  };

  return (
    <ScrollView
      contentContainerStyle={[
        styles.container,
        { backgroundColor: colors.bg, paddingBottom: bottomInset },
      ]}
    >
      {place.photoUri ? (
        <ZoomablePreview label="Open landmark photo to zoom" onOpen={setLightboxZoom}>
          <Image source={{ uri: place.photoUri }} resizeMethod="scale" style={styles.heroPhoto} />
        </ZoomablePreview>
      ) : null}

      <Card style={styles.headerCard}>
        <View style={styles.topRow}>
          <IconBadge icon={cat.icon} color={cat.tint} bg={catBg} size={52} />
          <View style={styles.flex}>
            <AppText bold size={20} color={colors.primaryDark}>
              {place.name}
            </AppText>
            <View style={styles.badgeRow}>
              <View style={[styles.catBadge, { backgroundColor: catBg }]}>
                <AppText size={12} semibold color={cat.tint}>
                  {cat.label}
                </AppText>
              </View>
              <AppText size={12} color={colors.muted}>
                Saved {formatSavedDate(place.createdAt)}
                {place.visitCount > 0 ? ` · ${place.visitCount} visits` : ''}
              </AppText>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={place.isFavorite ? 'Remove favorite' : 'Add favorite'}
            onPress={handleToggleFavorite}
            hitSlop={10}
          >
            <MaterialCommunityIcons
              name={place.isFavorite ? 'star' : 'star-outline'}
              size={28}
              color={place.isFavorite ? '#F59E0B' : colors.muted}
            />
          </Pressable>
        </View>

        <MapPinPreview latitude={place.latitude} longitude={place.longitude} height={190} />

        <AppButton
          label="Navigate"
          icon="navigation-variant-outline"
          onPress={handleNavigate}
        />

        <ActionStrip
          items={[
            {
              id: 'whatsapp',
              label: 'WhatsApp',
              icon: 'whatsapp',
              onPress: () => void shareOnWhatsApp(place),
            },
            {
              id: 'share',
              label: 'Share',
              icon: 'share-variant-outline',
              onPress: () => void sharePlace(place),
            },
            {
              id: 'edit',
              label: 'Edit',
              icon: 'pencil-outline',
              onPress: () => navigation.navigate('SavePlace', { placeId: place.id }),
            },
            {
              id: 'delete',
              label: 'Delete',
              icon: 'trash-can-outline',
              danger: true,
              onPress: () => setConfirmDeleteOpen(true),
            },
          ]}
        />
      </Card>

      <Card style={styles.infoCard}>
        {place.person ? (
          <View style={styles.infoRow}>
            <MaterialCommunityIcons name="account-outline" size={20} color={colors.primary} />
            <View style={styles.flex}>
              <AppText size={11} semibold color={colors.muted}>
                PERSON / CONTACT
              </AppText>
              <AppText size={15} color={colors.text}>
                {place.person}
              </AppText>
            </View>
          </View>
        ) : null}

        <View style={styles.infoRow}>
          <MaterialCommunityIcons name="map-marker-outline" size={20} color={colors.primary} />
          <View style={styles.flex}>
            <AppText size={11} semibold color={colors.muted}>
              ADDRESS
            </AppText>
            <AppText size={15} color={colors.text}>
              {place.address || 'No street address saved'}
            </AppText>
          </View>
        </View>

        <View style={styles.infoRow}>
          <MaterialCommunityIcons name="crosshairs-gps" size={20} color={colors.primary} />
          <View style={styles.flex}>
            <AppText size={11} semibold color={colors.muted}>
              GPS COORDINATES
            </AppText>
            <AppText size={14} semibold color={colors.text}>
              {formatCoordinates(place.latitude, place.longitude)}
            </AppText>
            {place.accuracyMeters !== undefined ? (
              <AppText size={12} color={colors.muted}>
                Captured within ±{place.accuracyMeters} meters
              </AppText>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Copy coordinates"
            onPress={() => void handleCopyCoords()}
            style={({ pressed }) => [
              styles.copyBtn,
              { backgroundColor: colors.surface },
              pressed && styles.pressed,
            ]}
          >
            <MaterialCommunityIcons name="content-copy" size={16} color={colors.primaryDark} />
            <AppText size={12} semibold color={colors.primaryDark}>
              Copy
            </AppText>
          </Pressable>
        </View>

        {place.notes ? (
          <View style={styles.infoRow}>
            <MaterialCommunityIcons name="note-text-outline" size={20} color={colors.primary} />
            <View style={styles.flex}>
              <AppText size={11} semibold color={colors.muted}>
                NOTES & LANDMARK
              </AppText>
              <AppText size={15} color={colors.text}>
                {place.notes}
              </AppText>
            </View>
          </View>
        ) : null}
      </Card>

      {place.photoUri ? (
        <ImageLightboxModal
          visible={lightboxZoom !== null}
          title={place.name}
          images={[{ uri: place.photoUri, label: 'Landmark / Gate Photo' }]}
          initialZoom={lightboxZoom ?? undefined}
        onClose={() => setLightboxZoom(null)}
        />
      ) : null}

      <ConfirmSheet
        visible={confirmDeleteOpen}
        title="Delete saved place?"
        message={`Remove “${place.name}” permanently from your saved places?`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={handleConfirmDelete}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: spacing.md,
    gap: spacing.md,
    flexGrow: 1,
  },
  missingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.md,
  },
  flex: { flex: 1 },
  heroPhoto: {
    width: '100%',
    height: 210,
    borderRadius: radius.lg,
  },
  headerCard: { gap: spacing.md },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + 4 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' },
  catBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  infoCard: { gap: spacing.md },
  infoRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm + 4 },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
  },
  actionStack: { gap: spacing.sm },
  shareRow: { flexDirection: 'row', gap: spacing.sm },
  pressed: { opacity: 0.75 },
});
