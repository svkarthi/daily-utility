import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import { ConfirmSheet } from '@core/components/BottomSheetModal';
import { BulkSelectBar } from '@core/components/BulkSelectBar';
import { FloatingActionButton } from '@core/components/FloatingActionButton';
import { ListLoadingState } from '@core/components/ListLoadingState';
import { useToast } from '@core/components/ToastProvider';
import { AppText, Card, Chip, IconBadge, useBottomInset } from '@core/components/ui';
import { useHideOnScroll } from '@core/navigation/ChromeVisibilityContext';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import { radius, spacing, useTheme } from '@core/theme';
import type { SnapsStackParamList } from '../navigation/types';
import {
  fetchRecentDeviceScreenshots,
  hasScreenshotsPermission,
  requestScreenshotsPermission,
  type DeviceScreenshotAsset,
} from '../services/recentScreenshotsService';
import { deleteSnap, toggleSnapFavorite } from '../store/snapsSlice';
import { getSnapCollectionMeta, SNAP_COLLECTIONS, type SavedSnap } from '../types';
import { collectPopularTags, filterSnaps } from '../utils/snapUtils';

export default function SnapsGridScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<SnapsStackParamList>>();
  const dispatch = useAppDispatch();
  const { colors, isDark } = useTheme();
  const { showToast } = useToast();
  const bottomInset = useBottomInset();
  const hideOnScroll = useHideOnScroll();
  const { width } = useWindowDimensions();

  const numColumns = width >= 960 ? 4 : width >= 640 ? 3 : 2;
  const gridGap = spacing.sm + 2;
  const gridTileWidth = Math.max(
    120,
    (width - spacing.md * 2 - gridGap * (numColumns - 1)) / numColumns,
  );
  const snaps = useAppSelector((s) => s.snaps.items);
  const hydrated = useAppSelector((s) => s.snaps.hydrated);

  const [search, setSearch] = useState('');
  const [collectionFilter, setCollectionFilter] = useState<string>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [recentPermission, setRecentPermission] = useState(false);
  const [recentScreenshots, setRecentScreenshots] = useState<DeviceScreenshotAsset[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmDeleteIds, setConfirmDeleteIds] = useState<string[] | null>(null);

  const loadRecentScreenshots = useCallback(async () => {
    if (Platform.OS === 'web') return;
    const ok = await hasScreenshotsPermission();
    setRecentPermission(ok);
    if (ok) {
      const assets = await fetchRecentDeviceScreenshots(12);
      setRecentScreenshots(assets);
    }
  }, []);

  useEffect(() => {
    void loadRecentScreenshots();
  }, [loadRecentScreenshots]);

  const handleEnableRecentStrip = async () => {
    const ok = await requestScreenshotsPermission();
    setRecentPermission(ok);
    if (ok) {
      const assets = await fetchRecentDeviceScreenshots(12);
      setRecentScreenshots(assets);
      showToast(`Loaded ${assets.length} recent screenshots`, 'success');
    } else {
      showToast('Allow photo access to show recent screenshots', 'info');
    }
  };

  const popularTags = useMemo(() => collectPopularTags(snaps, 8), [snaps]);

  const filtered = useMemo(
    () => filterSnaps(snaps, search, collectionFilter, favoritesOnly, activeTag),
    [snaps, search, collectionFilter, favoritesOnly, activeTag],
  );

  const handleToggleFavorite = (snap: SavedSnap) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    dispatch(toggleSnapFavorite(snap.id));
    showToast(snap.isFavorite ? 'Removed from favorites' : 'Added to favorites ★', 'info');
  };

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleToggleSelectAll = () => {
    const visibleIds = filtered.map((s) => s.id);
    if (selectedIds.length >= visibleIds.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(visibleIds);
    }
  };

  const handleConfirmDelete = () => {
    if (!confirmDeleteIds || confirmDeleteIds.length === 0) return;
    for (const id of confirmDeleteIds) {
      dispatch(deleteSnap(id));
    }
    showToast(
      confirmDeleteIds.length === 1
        ? 'Snap deleted'
        : `Deleted ${confirmDeleteIds.length} snaps`,
      'info',
    );
    setConfirmDeleteIds(null);
    setSelectedIds([]);
    setSelecting(false);
  };

  const renderTile = ({ item }: { item: SavedSnap }) => {
    const col = getSnapCollectionMeta(item.collection);
    const colBg = isDark ? col.darkTintBg : col.tintBg;
    const isSelected = selectedIds.includes(item.id);

    if (viewMode === 'list') {
      return (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            if (selecting) {
              toggleSelectId(item.id);
            } else {
              navigation.navigate('SnapDetail', { snapId: item.id });
            }
          }}
          onLongPress={() => {
            if (!selecting) {
              setSelecting(true);
              setSelectedIds([item.id]);
            }
          }}
          style={({ pressed }) => [styles.listRowWrap, pressed && styles.pressed]}
        >
          <View
            style={[
              styles.listRowCard,
              {
                backgroundColor: colors.card,
                borderColor: isSelected ? colors.primary : colors.border,
                borderWidth: isSelected ? 2 : 1,
              },
            ]}
          >
            {selecting ? (
              <MaterialCommunityIcons
                name={isSelected ? 'checkbox-marked' : 'checkbox-blank-outline'}
                size={22}
                color={isSelected ? colors.primary : colors.muted}
              />
            ) : null}
            <Image source={{ uri: item.imageUri }} resizeMode="cover" style={styles.listThumb} />
            <View style={styles.listRowInfo}>
              <AppText bold size={15} color={colors.primaryDark} numberOfLines={1}>
                {item.title}
              </AppText>
              <View style={styles.metaRow}>
                <View style={[styles.colBadge, { backgroundColor: colBg }]}>
                  <AppText size={10} semibold color={col.tint} numberOfLines={1}>
                    {col.label}
                  </AppText>
                </View>
                {item.ocrText ? (
                  <View style={[styles.colBadge, { backgroundColor: colors.successBg }]}>
                    <AppText size={10} bold color={colors.success}>
                      OCR
                    </AppText>
                  </View>
                ) : null}
              </View>
              {item.tags.length > 0 || item.caption ? (
                <AppText size={12} color={colors.muted} numberOfLines={1}>
                  {item.tags.length > 0 ? item.tags.map((t) => `#${t}`).join(' ') : item.caption}
                </AppText>
              ) : null}
            </View>
            {!selecting ? (
              <View style={styles.listRowActions}>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => handleToggleFavorite(item)}
                >
                  <MaterialCommunityIcons
                    name={item.isFavorite ? 'star' : 'star-outline'}
                    size={20}
                    color={item.isFavorite ? '#F59E0B' : colors.muted}
                  />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${item.title}`}
                  hitSlop={8}
                  onPress={() => setConfirmDeleteIds([item.id])}
                >
                  <MaterialCommunityIcons name="trash-can-outline" size={19} color={colors.danger} />
                </Pressable>
              </View>
            ) : null}
          </View>
        </Pressable>
      );
    }

    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          if (selecting) {
            toggleSelectId(item.id);
          } else {
            navigation.navigate('SnapDetail', { snapId: item.id });
          }
        }}
        onLongPress={() => {
          if (!selecting) {
            setSelecting(true);
            setSelectedIds([item.id]);
          }
        }}
        style={({ pressed }) => [
          styles.gridCell,
          { maxWidth: gridTileWidth },
          pressed && styles.pressed,
        ]}
      >
        <View
          style={[
            styles.tileCard,
            {
              backgroundColor: colors.card,
              borderColor: isSelected ? colors.primary : colors.border,
              borderWidth: isSelected ? 2 : 1,
            },
          ]}
        >
          <View style={[styles.imageWrap, { backgroundColor: colors.surface }]}>
            <Image source={{ uri: item.imageUri }} resizeMode="cover" style={styles.image} />

            {selecting ? (
              <View style={styles.favBadge}>
                <MaterialCommunityIcons
                  name={isSelected ? 'checkbox-marked' : 'checkbox-blank-outline'}
                  size={20}
                  color={isSelected ? '#A78BFA' : '#FFFFFF'}
                />
              </View>
            ) : item.isFavorite ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${item.title} from favorites`}
                hitSlop={7}
                onPress={() => handleToggleFavorite(item)}
                style={styles.favBadge}
              >
                <MaterialCommunityIcons name="star" size={17} color="#FBBF24" />
              </Pressable>
            ) : null}

            {item.ocrText ? (
              <View style={styles.ocrPill}>
                <AppText size={9} bold color="#FFFFFF">
                  OCR
                </AppText>
              </View>
            ) : null}
          </View>

          <View style={styles.tileBody}>
            <AppText bold size={14} color={colors.primaryDark} numberOfLines={1}>
              {item.title}
            </AppText>
            <View style={styles.metaRow}>
              <View style={[styles.colBadge, { backgroundColor: colBg }]}>
                <AppText size={10} semibold color={col.tint} numberOfLines={1}>
                  {col.label}
                </AppText>
              </View>
            </View>
            {item.tags.length > 0 ? (
              <AppText size={11} color={colors.muted} numberOfLines={1}>
                {item.tags.map((t) => `#${t}`).join(' ')}
              </AppText>
            ) : item.caption ? (
              <AppText size={11} color={colors.muted} numberOfLines={1}>
                {item.caption}
              </AppText>
            ) : null}
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.bg }]}>
      <FlatList
        {...hideOnScroll}
        key={`snaps-${viewMode}-${viewMode === 'list' ? 1 : numColumns}`}
        data={filtered}
        numColumns={viewMode === 'list' ? 1 : numColumns}
        keyExtractor={(item) => item.id}
        renderItem={renderTile}
        columnWrapperStyle={viewMode === 'grid' ? styles.columnWrap : undefined}
        contentContainerStyle={[styles.listContent, { paddingBottom: bottomInset + 84 }]}
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            {/* Live Recent Device Screenshots Strip (Android / iOS) */}
            {Platform.OS !== 'web' ? (
              recentPermission ? (
                recentScreenshots.length > 0 ? (
                  <View style={styles.recentBlock}>
                    <View style={styles.recentHeader}>
                      <AppText size={11} bold color={colors.muted}>
                        RECENT SCREENSHOTS
                      </AppText>
                      <Pressable onPress={() => void loadRecentScreenshots()} hitSlop={8}>
                        <MaterialCommunityIcons name="refresh" size={16} color={colors.primary} />
                      </Pressable>
                    </View>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.recentStrip}
                    >
                      {recentScreenshots.map((asset) => (
                        <Pressable
                          key={asset.id}
                          onPress={() => navigation.navigate('SaveSnap', { uri: asset.uri })}
                          style={({ pressed }) => [
                            styles.recentItem,
                            { borderColor: colors.border, backgroundColor: colors.surface },
                            pressed && styles.pressed,
                          ]}
                        >
                          <Image source={{ uri: asset.uri }} style={styles.recentImg} />
                          <View style={styles.recentPlus}>
                            <MaterialCommunityIcons name="plus" size={14} color="#FFFFFF" />
                          </View>
                        </Pressable>
                      ))}
                    </ScrollView>
                  </View>
                ) : null
              ) : (
                <Pressable
                  onPress={() => void handleEnableRecentStrip()}
                  style={[
                    styles.connectStrip,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <MaterialCommunityIcons name="cellphone-screenshot" size={18} color={colors.primary} />
                  <AppText size={12} semibold color={colors.primaryDark} style={styles.flex}>
                    Recent Screenshots
                  </AppText>
                  <AppText size={12} bold color={colors.primary}>
                    Show
                  </AppText>
                </Pressable>
              )
            ) : null}

            {snaps.length > 0 ? (
              <>
                <View style={styles.topSearchRow}>
                  <View
                    style={[
                      styles.searchWrap,
                      styles.flex,
                      { backgroundColor: colors.card, borderColor: colors.border },
                    ]}
                  >
                    <MaterialCommunityIcons name="magnify" size={20} color={colors.muted} />
                    <TextInput
                      value={search}
                      onChangeText={setSearch}
                      placeholder="Search snaps..."
                      placeholderTextColor={colors.muted}
                      style={[styles.searchInput, { color: colors.text }]}
                      returnKeyType="search"
                    />
                    {search.length > 0 ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Clear search"
                        onPress={() => setSearch('')}
                        hitSlop={8}
                      >
                        <MaterialCommunityIcons name="close-circle" size={18} color={colors.muted} />
                      </Pressable>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={viewMode === 'grid' ? 'Switch to list view' : 'Switch to grid view'}
                      onPress={() => setViewMode((prev) => (prev === 'grid' ? 'list' : 'grid'))}
                      hitSlop={8}
                      style={[styles.viewToggleBtn, { backgroundColor: colors.surface }]}
                    >
                      <MaterialCommunityIcons
                        name={viewMode === 'grid' ? 'view-list-outline' : 'view-grid-outline'}
                        size={18}
                        color={colors.primary}
                      />
                    </Pressable>
                  </View>

                  {Platform.OS !== 'web' ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Camera"
                      onPress={() => navigation.navigate('SaveSnap', { initialSource: 'camera' })}
                      style={({ pressed }) => [
                        styles.cameraIconBtn,
                        { backgroundColor: colors.card, borderColor: colors.border },
                        pressed && styles.pressed,
                      ]}
                    >
                      <MaterialCommunityIcons name="camera-outline" size={20} color={colors.primary} />
                    </Pressable>
                  ) : null}
                </View>

                {/* Collections */}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.filterRow}
                >
                  <Chip
                    label="All"
                    active={collectionFilter === 'all' && !favoritesOnly && !activeTag}
                    onPress={() => {
                      setCollectionFilter('all');
                      setFavoritesOnly(false);
                      setActiveTag(null);
                    }}
                  />
                  <Chip
                    label="Favorites"
                    icon="star"
                    active={favoritesOnly}
                    onPress={() => setFavoritesOnly((prev) => !prev)}
                  />
                  {SNAP_COLLECTIONS.map((col) => (
                    <Chip
                      key={col.id}
                      label={col.label}
                      icon={col.icon}
                      active={collectionFilter === col.id}
                      onPress={() =>
                        setCollectionFilter((prev) => (prev === col.id ? 'all' : col.id))
                      }
                    />
                  ))}
                </ScrollView>

                {/* Popular Tags */}
                {popularTags.length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.filterRow}
                  >
                    {popularTags.map((tag) => (
                      <Chip
                        key={tag}
                        label={`#${tag}`}
                        active={activeTag === tag}
                        onPress={() => setActiveTag((prev) => (prev === tag ? null : tag))}
                      />
                    ))}
                  </ScrollView>
                ) : null}

                <BulkSelectBar
                  totalCount={filtered.length}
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
            ) : null}
          </View>
        }
        ListEmptyComponent={
          !hydrated ? (
            <ListLoadingState />
          ) : (
            <Card style={styles.emptyCard}>
              <IconBadge
                icon={snaps.length === 0 ? 'image-multiple-outline' : 'image-search-outline'}
                color="#7C3AED"
                bg={isDark ? '#322059' : '#EDE9FE'}
                size={58}
              />
              <AppText bold size={17} color={colors.primaryDark} style={styles.centerText}>
                {snaps.length === 0 ? 'No snaps yet' : 'No matching snaps'}
              </AppText>
              <AppText size={13} color={colors.muted} style={styles.centerText}>
                {snaps.length === 0
                  ? 'Save screenshots and photos with searchable text, tags and collections.'
                  : 'Try a different title, collection or tag.'}
              </AppText>
              {snaps.length === 0 ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    navigation.navigate('SaveSnap', {
                      initialSource: Platform.OS === 'web' ? 'library' : 'camera',
                    })
                  }
                  style={({ pressed }) => [
                    styles.emptyCameraPill,
                    { backgroundColor: colors.primaryBg },
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialCommunityIcons
                    name={Platform.OS === 'web' ? 'image-plus-outline' : 'camera-outline'}
                    size={16}
                    color={colors.primary}
                  />
                  <AppText size={13} bold color={colors.primary}>
                    {Platform.OS === 'web' ? 'Add photos' : 'Camera'}
                  </AppText>
                </Pressable>
              ) : null}
            </Card>
          )
        }
      />

      {!selecting ? (
        <FloatingActionButton
          label="Add"
          icon="image-plus-outline"
          onPress={() => navigation.navigate('SaveSnap', { initialSource: 'library' })}
        />
      ) : null}

      <ConfirmSheet
        visible={confirmDeleteIds !== null}
        title={
          confirmDeleteIds && confirmDeleteIds.length > 1
            ? `Delete ${confirmDeleteIds.length} snaps?`
            : 'Delete this snap?'
        }
        message="This will permanently remove the selected screenshot(s) from Snap Vault."
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmDeleteIds(null)}
        onConfirm={handleConfirmDelete}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  viewToggleBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listRowWrap: {
    marginBottom: spacing.sm,
  },
  listRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: radius.lg,
  },
  listThumb: {
    width: 60,
    height: 60,
    borderRadius: radius.md,
  },
  listRowInfo: {
    flex: 1,
    gap: 4,
  },
  listRowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  screen: { flex: 1 },
  flex: { flex: 1 },
  listContent: { padding: spacing.md, gap: spacing.sm + 2, flexGrow: 1 },
  columnWrap: { gap: spacing.sm + 2 },
  headerBlock: { gap: spacing.sm + 2, marginBottom: spacing.xs },
  ctaRow: { flexDirection: 'row', gap: spacing.sm },
  topSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cameraIconBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    minHeight: 44,
    paddingVertical: 4,
  },
  searchInput: { flex: 1, fontSize: 14 },
  filterRow: { flexDirection: 'row', gap: spacing.xs + 2, paddingVertical: 2 },
  gridCell: { flex: 1 },
  tileCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  imageWrap: {
    width: '100%',
    aspectRatio: 1,
    position: 'relative',
  },
  image: { width: '100%', height: '100%' },
  favBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ocrPill: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    backgroundColor: 'rgba(21, 128, 61, 0.88)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  tileBody: { padding: 10, gap: 4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  colBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  emptyCard: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl,
    marginTop: spacing.md,
  },
  centerText: { textAlign: 'center', maxWidth: 320, lineHeight: 20 },
  emptyBtn: { marginTop: spacing.sm },
  emptyCameraPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
    marginTop: 4,
  },
  pressed: { opacity: 0.86 },
  recentBlock: { gap: 6 },
  recentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  recentStrip: { gap: spacing.sm, paddingVertical: 2 },
  recentItem: {
    width: 68,
    height: 92,
    borderRadius: radius.md,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  recentImg: { width: '100%', height: '100%' },
  recentPlus: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  connectStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
  },
});
