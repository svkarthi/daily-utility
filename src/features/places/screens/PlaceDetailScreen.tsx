import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { AppButton, AppText, Card, IconBadge, useBottomInset } from '@core/components/ui';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import { colors, radius, spacing } from '@core/theme';
import type { PlacesStackParamList } from '../navigation/types';
import { deletePlace, toggleFavorite } from '../store/placesSlice';
import { getCategoryMeta } from '../types';
import { formatCoordinates, formatSavedDate, openNavigation, sharePlace } from '../utils/maps';

export default function PlaceDetailScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<PlacesStackParamList>>();
  const route = useRoute<RouteProp<PlacesStackParamList, 'PlaceDetail'>>();
  const dispatch = useAppDispatch();
  const bottomInset = useBottomInset();

  const place = useAppSelector((s) => s.places.items.find((p) => p.id === route.params.placeId));
  const mapApp = useAppSelector((s) => s.settings.mapApp);

  if (!place) {
    return (
      <View style={styles.missingWrap}>
        <AppText bold size={16} color={colors.primaryDark}>
          Place not found
        </AppText>
        <AppButton label="Back to Saved Places" onPress={() => navigation.goBack()} />
      </View>
    );
  }

  const cat = getCategoryMeta(place.category);

  const handleToggleFavorite = () => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    dispatch(toggleFavorite(place.id));
  };

  const handleDelete = () => {
    const performDelete = () => {
      dispatch(deletePlace(place.id));
      navigation.goBack();
    };

    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`Delete "${place.name}"?`)) {
        performDelete();
      }
      return;
    }

    Alert.alert('Delete saved place?', `Remove "${place.name}" from your saved places?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: performDelete },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={[styles.container, { paddingBottom: bottomInset }]}>
      <Card style={styles.headerCard}>
        <View style={styles.topRow}>
          <IconBadge icon={cat.icon} color={cat.tint} bg={cat.tintBg} size={52} />
          <View style={styles.flex}>
            <AppText bold size={20} color={colors.primaryDark}>
              {place.name}
            </AppText>
            <View style={styles.badgeRow}>
              <View style={[styles.catBadge, { backgroundColor: cat.tintBg }]}>
                <AppText size={12} semibold color={cat.tint}>
                  {cat.label}
                </AppText>
              </View>
              <AppText size={12} color={colors.muted}>
                Saved {formatSavedDate(place.createdAt)}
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

        <AppButton
          label="Navigate in Maps"
          icon="navigation-variant-outline"
          onPress={() => void openNavigation(place, mapApp)}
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

      <View style={styles.actionStack}>
        <AppButton
          label="Share Location Link"
          icon="share-variant-outline"
          variant="secondary"
          onPress={() => void sharePlace(place)}
        />
        <AppButton
          label="Edit Details"
          icon="pencil-outline"
          variant="secondary"
          onPress={() => navigation.navigate('SavePlace', { placeId: place.id })}
        />
        <AppButton
          label="Delete Place"
          icon="trash-can-outline"
          variant="danger"
          onPress={handleDelete}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: spacing.md,
    gap: spacing.md,
    backgroundColor: colors.bg,
    flexGrow: 1,
  },
  missingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.md,
    backgroundColor: colors.bg,
  },
  flex: { flex: 1 },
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
  actionStack: { gap: spacing.sm },
});
