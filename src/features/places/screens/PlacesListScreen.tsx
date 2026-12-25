import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { ConfirmSheet } from '@core/components/BottomSheetModal';
import { BulkSelectBar } from '@core/components/BulkSelectBar';
import { FloatingActionButton } from '@core/components/FloatingActionButton';
import { useToast } from '@core/components/ToastProvider';
import { AppText, Card, Chip, IconBadge, useBottomInset } from '@core/components/ui';
import { useHideOnScroll } from '@core/navigation/ChromeVisibilityContext';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import { radius, spacing, useTheme } from '@core/theme';
import type { PlacesStackParamList } from '../navigation/types';
import { captureCurrentLocation, getSilentCurrentCoords } from '../services/locationService';
import { deletePlace, recordVisit, toggleFavorite } from '../store/placesSlice';
import {
  getCategoryMeta,
  PLACE_CATEGORIES,
  type PlaceSortMode,
  type SavedPlace,
} from '../types';
import {
  filterPlaces,
  formatCoordinates,
  formatDistance,
  formatSavedDate,
  haversineDistanceMeters,
  openNavigation,
  sharePlace,
  sortPlaces,
  type LatLng,
} from '../utils/maps';

const SORT_OPTIONS: { id: PlaceSortMode; label: string; icon: 'clock-outline' | 'map-marker-distance' | 'fire' | 'sort-alphabetical-ascending' }[] = [
  { id: 'recent', label: 'Recent', icon: 'clock-outline' },
  { id: 'nearest', label: 'Nearest', icon: 'map-marker-distance' },
  { id: 'mostVisited', label: 'Most Visited', icon: 'fire' },
  { id: 'name', label: 'A–Z', icon: 'sort-alphabetical-ascending' },
];

export default function PlacesListScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<PlacesStackParamList>>();
  const dispatch = useAppDispatch();
  const { colors, isDark } = useTheme();
  const { showToast } = useToast();
  const bottomInset = useBottomInset();
  const hideOnScroll = useHideOnScroll();

  const places = useAppSelector((s) => s.places.items);
  const mapApp = useAppSelector((s) => s.settings.mapApp);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sortMode, setSortMode] = useState<PlaceSortMode>('recent');
  const [userCoords, setUserCoords] = useState<LatLng | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmDeleteIds, setConfirmDeleteIds] = useState<string[] | null>(null);

  useEffect(() => {
    void getSilentCurrentCoords().then((coords) => {
      if (coords) setUserCoords(coords);
    });
  }, []);

  const handleSelectSort = async (mode: PlaceSortMode) => {
    setSortMode(mode);
    if (mode === 'nearest' && !userCoords) {
      try {
        const loc = await captureCurrentLocation();
        setUserCoords({ latitude: loc.latitude, longitude: loc.longitude });
        showToast('Sorted by nearest to you', 'info');
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Enable location to sort by nearest',
          'error',
        );
      }
    }
  };

  const filteredAndSorted = useMemo(() => {
    const filtered = filterPlaces(places, search, categoryFilter, favoritesOnly);
    return sortPlaces(filtered, sortMode, userCoords);
  }, [places, search, categoryFilter, favoritesOnly, sortMode, userCoords]);

  const handleToggleFavorite = (place: SavedPlace) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    dispatch(toggleFavorite(place.id));
    showToast(place.isFavorite ? 'Removed from favorites' : 'Added to favorites ★', 'info');
  };

  const handleNavigate = (place: SavedPlace) => {
    dispatch(recordVisit(place.id));
    void openNavigation(place, mapApp);
  };

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleToggleSelectAll = () => {
    const visibleIds = filteredAndSorted.map((p) => p.id);
    if (selectedIds.length >= visibleIds.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(visibleIds);
    }
  };

  const handleConfirmDelete = () => {
    if (!confirmDeleteIds || confirmDeleteIds.length === 0) return;
    for (const id of confirmDeleteIds) {
      dispatch(deletePlace(id));
    }
    showToast(
      confirmDeleteIds.length === 1
        ? 'Place deleted'
        : `Deleted ${confirmDeleteIds.length} places`,
      'info',
    );
    setConfirmDeleteIds(null);
    setSelectedIds([]);
    setSelecting(false);
  };

  const renderPlaceCard = ({ item }: { item: SavedPlace }) => {
    const cat = getCategoryMeta(item.category);
    const catBg = isDark ? cat.darkTintBg : cat.tintBg;
    const distanceText = userCoords
      ? formatDistance(haversineDistanceMeters(userCoords, item))
      : null;
    const isSelected = selectedIds.includes(item.id);

    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          if (selecting) {
            toggleSelectId(item.id);
          } else {
            navigation.navigate('PlaceDetail', { placeId: item.id });
          }
        }}
        onLongPress={() => {
          if (!selecting) {
            setSelecting(true);
            setSelectedIds([item.id]);
          }
        }}
        style={({ pressed }) => pressed && styles.pressed}
      >
        <Card
          style={[
            styles.placeCard,
            isSelected && { borderColor: colors.primary, borderWidth: 2 },
          ]}
        >
          <View style={styles.cardTop}>
            {selecting ? (
              <MaterialCommunityIcons
                name={isSelected ? 'checkbox-marked' : 'checkbox-blank-outline'}
                size={24}
                color={isSelected ? colors.primary : colors.muted}
              />
            ) : null}
            {item.photoUri ? (
              <Image source={{ uri: item.photoUri }} style={styles.thumb} />
            ) : (
              <IconBadge icon={cat.icon} color={cat.tint} bg={catBg} size={46} />
            )}

            <View style={styles.cardInfo}>
              <View style={styles.titleRow}>
                <AppText bold size={16} color={colors.primaryDark} numberOfLines={1} style={styles.flex}>
                  {item.name}
                </AppText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={item.isFavorite ? 'Remove from favorites' : 'Mark as favorite'}
                  hitSlop={10}
                  onPress={() => handleToggleFavorite(item)}
                >
                  <MaterialCommunityIcons
                    name={item.isFavorite ? 'star' : 'star-outline'}
                    size={22}
                    color={item.isFavorite ? '#F59E0B' : colors.muted}
                  />
                </Pressable>
                {!selecting ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${item.name}`}
                    hitSlop={10}
                    onPress={() => setConfirmDeleteIds([item.id])}
                  >
                    <MaterialCommunityIcons
                      name="trash-can-outline"
                      size={20}
                      color={colors.danger}
                    />
                  </Pressable>
                ) : null}
              </View>

              <View style={styles.metaRow}>
                <View style={[styles.catBadge, { backgroundColor: catBg }]}>
                  <AppText size={11} semibold color={cat.tint}>
                    {cat.label}
                  </AppText>
                </View>
                {distanceText ? (
                  <View style={[styles.distBadge, { backgroundColor: colors.surface }]}>
                    <MaterialCommunityIcons name="map-marker-distance" size={12} color={colors.primary} />
                    <AppText size={11} bold color={colors.primary}>
                      {distanceText}
                    </AppText>
                  </View>
                ) : null}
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

          <View style={[styles.cardFooter, { borderTopColor: colors.surface }]}>
            <AppText size={11} color={colors.muted}>
              Saved {formatSavedDate(item.createdAt)}
              {item.visitCount > 0 ? ` · ${item.visitCount} ${item.visitCount === 1 ? 'visit' : 'visits'}` : ''}
            </AppText>

            <View style={styles.quickBtns}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Share ${item.name}`}
                onPress={() => void sharePlace(item)}
                style={({ pressed }) => [
                  styles.smallBtn,
                  { backgroundColor: colors.surface },
                  pressed && styles.pressed,
                ]}
              >
                <MaterialCommunityIcons name="share-variant-outline" size={15} color={colors.primaryDark} />
                <AppText size={12} semibold color={colors.primaryDark}>
                  Share
                </AppText>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Navigate to ${item.name}`}
                onPress={() => handleNavigate(item)}
                style={({ pressed }) => [
                  styles.smallBtn,
                  { backgroundColor: colors.primary },
                  pressed && styles.pressed,
                ]}
              >
                <MaterialCommunityIcons name="navigation-variant-outline" size={15} color="#FFFFFF" />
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
    <View style={[styles.screen, { backgroundColor: colors.bg }]}>
      <FlatList
        {...hideOnScroll}
        data={filteredAndSorted}
        keyExtractor={(item) => item.id}
        renderItem={renderPlaceCard}
        contentContainerStyle={[styles.listContent, { paddingBottom: bottomInset + 84 }]}
        ListHeaderComponent={
          places.length > 0 ? (
            <View style={styles.headerBlock}>
              <>
                <View
                  style={[
                    styles.searchWrap,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <MaterialCommunityIcons name="magnify" size={20} color={colors.muted} />
                  <TextInput
                    value={search}
                    onChangeText={setSearch}
                    placeholder="Search places..."
                    placeholderTextColor={colors.muted}
                    style={[styles.searchInput, { color: colors.text }]}
                    returnKeyType="search"
                  />
                  {search.length > 0 ? (
                    <Pressable onPress={() => setSearch('')} hitSlop={8}>
                      <MaterialCommunityIcons name="close-circle" size={18} color={colors.muted} />
                    </Pressable>
                  ) : null}
                </View>

                {/* Category Filters */}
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

                {/* Sort Row */}
                {places.length > 1 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.sortRow}
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <Chip
                        key={opt.id}
                        label={opt.label}
                        icon={opt.icon}
                        active={sortMode === opt.id}
                        onPress={() => void handleSelectSort(opt.id)}
                      />
                    ))}
                  </ScrollView>
                ) : null}

                <BulkSelectBar
                  totalCount={filteredAndSorted.length}
                  selectedCount={selectedIds.length}
                  selecting={selecting}
                  onEnterSelect={() => {
                    setSelecting(true);
                    setSelectedIds([]);
                  }}
                  onToggleSelectAll={handleToggleSelectAll}
                  onDeleteSelected={() => setConfirmDeleteIds(selectedIds)}
                  onCancelSelect={() => {
                    setSelecting(false);
                    setSelectedIds([]);
                  }}
                />
              </>
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <Card style={styles.emptyCard}>
            <IconBadge
              icon={places.length === 0 ? 'map-marker-plus-outline' : 'map-search-outline'}
              color={colors.primary}
              bg={colors.primaryBg}
              size={58}
            />
            <AppText bold size={17} color={colors.primaryDark} style={styles.centerText}>
              {places.length === 0 ? 'No saved places yet' : 'No matching places'}
            </AppText>
          </Card>
        }
      />

      {!selecting ? (
        <FloatingActionButton
          label="Pin Spot"
          icon="crosshairs-gps"
          onPress={() => navigation.navigate('SavePlace', {})}
        />
      ) : null}

      <ConfirmSheet
        visible={confirmDeleteIds !== null}
        title={
          confirmDeleteIds && confirmDeleteIds.length > 1
            ? `Delete ${confirmDeleteIds.length} places?`
            : 'Delete this place?'
        }
        message="This will permanently remove the selected place(s) from this device."
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmDeleteIds(null)}
        onConfirm={handleConfirmDelete}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  listContent: { padding: spacing.md, gap: spacing.md, flexGrow: 1 },
  headerBlock: { gap: spacing.sm + 2, marginBottom: spacing.xs },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 11 : 6,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
  },
  filterRow: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
    paddingVertical: 2,
  },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  sortLabel: { marginRight: 2 },
  placeCard: { gap: spacing.sm, overflow: 'hidden' },
  cardTop: { flexDirection: 'row', gap: spacing.sm + 2, alignItems: 'center' },
  thumb: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
  },
  cardInfo: { flex: 1, gap: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flex: { flex: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  catBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  distBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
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
    paddingTop: spacing.xs + 2,
    borderTopWidth: 1,
    gap: 8,
    flexWrap: 'wrap',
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
