import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { useMemo, useState } from 'react';
import {
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { AppButton, AppText, Card, Chip, IconBadge, useBottomInset } from '@core/components/ui';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import { colors, radius, spacing } from '@core/theme';
import type { PlacesStackParamList } from '../navigation/types';
import { toggleFavorite } from '../store/placesSlice';
import { getCategoryMeta, PLACE_CATEGORIES, type SavedPlace } from '../types';
import { filterPlaces, formatCoordinates, formatSavedDate, openNavigation, sharePlace } from '../utils/maps';

export default function PlacesListScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<PlacesStackParamList>>();
  const dispatch = useAppDispatch();
  const bottomInset = useBottomInset();

  const places = useAppSelector((s) => s.places.items);
  const mapApp = useAppSelector((s) => s.settings.mapApp);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  const filtered = useMemo(
    () => filterPlaces(places, search, categoryFilter, favoritesOnly),
    [places, search, categoryFilter, favoritesOnly],
  );

  const handleToggleFavorite = (id: string) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    dispatch(toggleFavorite(id));
  };

  const renderPlaceCard = ({ item }: { item: SavedPlace }) => {
    const cat = getCategoryMeta(item.category);
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => navigation.navigate('PlaceDetail', { placeId: item.id })}
        style={({ pressed }) => pressed && styles.pressed}
      >
        <Card style={styles.placeCard}>
          <View style={styles.cardTop}>
            <IconBadge icon={cat.icon} color={cat.tint} bg={cat.tintBg} size={42} />
            <View style={styles.cardInfo}>
              <View style={styles.titleRow}>
                <AppText bold size={16} color={colors.primaryDark} numberOfLines={1} style={styles.flex}>
                  {item.name}
                </AppText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={item.isFavorite ? 'Remove from favorites' : 'Mark as favorite'}
                  hitSlop={10}
                  onPress={() => handleToggleFavorite(item.id)}
                >
                  <MaterialCommunityIcons
                    name={item.isFavorite ? 'star' : 'star-outline'}
                    size={22}
                    color={item.isFavorite ? '#F59E0B' : colors.muted}
                  />
                </Pressable>
              </View>

              <View style={styles.metaRow}>
                <View style={[styles.catBadge, { backgroundColor: cat.tintBg }]}>
                  <AppText size={11} semibold color={cat.tint}>
                    {cat.label}
                  </AppText>
                </View>
                {item.person ? (
                  <View style={styles.personTag}>
                    <MaterialCommunityIcons name="account-outline" size={13} color={colors.muted} />
                    <AppText size={12} color={colors.muted} numberOfLines={1}>
                      {item.person}
                    </AppText>
                  </View>
                ) : null}
              </View>
            </View>
          </View>

          <AppText size={13} color={colors.text} numberOfLines={2}>
            {item.address || formatCoordinates(item.latitude, item.longitude)}
          </AppText>

          {item.notes ? (
            <AppText size={12} color={colors.muted} numberOfLines={2} style={styles.notes}>
              “{item.notes}”
            </AppText>
          ) : null}

          <View style={styles.cardFooter}>
            <AppText size={11} color={colors.muted}>
              Saved {formatSavedDate(item.createdAt)}
            </AppText>

            <View style={styles.quickBtns}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Share ${item.name}`}
                onPress={() => void sharePlace(item)}
                style={({ pressed }) => [styles.smallBtn, styles.shareBtn, pressed && styles.pressed]}
              >
                <MaterialCommunityIcons name="share-variant-outline" size={16} color={colors.primaryDark} />
                <AppText size={12} semibold color={colors.primaryDark}>
                  Share
                </AppText>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Navigate to ${item.name}`}
                onPress={() => void openNavigation(item, mapApp)}
                style={({ pressed }) => [styles.smallBtn, styles.navBtn, pressed && styles.pressed]}
              >
                <MaterialCommunityIcons name="navigation-variant-outline" size={16} color="#FFFFFF" />
                <AppText size={12} bold color="#FFFFFF">
                  Navigate
                </AppText>
              </Pressable>
            </View>
          </View>
        </Card>
      </Pressable>
    );
  };

  return (
    <View style={styles.screen}>
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        renderItem={renderPlaceCard}
        contentContainerStyle={[styles.listContent, { paddingBottom: bottomInset }]}
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <AppButton
              label="Save Current Location"
              icon="crosshairs-gps"
              onPress={() => navigation.navigate('SavePlace', {})}
            />

            <View style={styles.searchWrap}>
              <MaterialCommunityIcons name="magnify" size={20} color={colors.muted} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search by place, person, address or notes..."
                placeholderTextColor={colors.muted}
                style={styles.searchInput}
                returnKeyType="search"
              />
              {search.length > 0 ? (
                <Pressable onPress={() => setSearch('')} hitSlop={8}>
                  <MaterialCommunityIcons name="close-circle" size={18} color={colors.muted} />
                </Pressable>
              ) : null}
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}
            >
              <Chip
                label="All"
                active={categoryFilter === 'all' && !favoritesOnly}
                onPress={() => {
                  setCategoryFilter('all');
                  setFavoritesOnly(false);
                }}
              />
              <Chip
                label="Favorites"
                icon="star"
                active={favoritesOnly}
                onPress={() => setFavoritesOnly((prev) => !prev)}
              />
              {PLACE_CATEGORIES.map((cat) => (
                <Chip
                  key={cat.id}
                  label={cat.label}
                  icon={cat.icon}
                  active={categoryFilter === cat.id}
                  onPress={() =>
                    setCategoryFilter((prev) => (prev === cat.id ? 'all' : cat.id))
                  }
                />
              ))}
            </ScrollView>
          </View>
        }
        ListEmptyComponent={
          <Card style={styles.emptyCard}>
            <IconBadge
              icon={places.length === 0 ? 'map-marker-plus-outline' : 'map-search-outline'}
              color={colors.primary}
              bg={colors.primaryBg}
              size={56}
            />
            <AppText bold size={17} color={colors.primaryDark} style={styles.centerText}>
              {places.length === 0 ? 'No saved places yet' : 'No matching places'}
            </AppText>
            <AppText size={13} color={colors.muted} style={styles.centerText}>
              {places.length === 0
                ? 'Next time you visit a friend, shop, or client, tap "Save Current Location" so you never need to ask for their pin again.'
                : 'Try clearing your search or category filter.'}
            </AppText>
            {places.length === 0 ? (
              <AppButton
                label="Pin My First Location"
                icon="crosshairs-gps"
                onPress={() => navigation.navigate('SavePlace', {})}
                style={styles.emptyBtn}
              />
            ) : null}
          </Card>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  listContent: { padding: spacing.md, gap: spacing.md, flexGrow: 1 },
  headerBlock: { gap: spacing.sm + 2, marginBottom: spacing.xs },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 11 : 6,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.text,
  },
  filterRow: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
    paddingVertical: 2,
  },
  placeCard: { gap: spacing.sm },
  cardTop: { flexDirection: 'row', gap: spacing.sm + 2, alignItems: 'center' },
  cardInfo: { flex: 1, gap: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  catBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  personTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  notes: { fontStyle: 'italic' },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.surface,
    gap: 8,
  },
  quickBtns: { flexDirection: 'row', gap: 8 },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.sm,
  },
  shareBtn: { backgroundColor: colors.surface },
  navBtn: { backgroundColor: colors.primary },
  emptyCard: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl,
    marginTop: spacing.md,
  },
  centerText: { textAlign: 'center', maxWidth: 320, lineHeight: 20 },
  emptyBtn: { marginTop: spacing.sm },
  pressed: { opacity: 0.85 },
});
