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

import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText, Card, Chip, IconBadge, useBottomInset } from '@core/components/ui';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import { radius, spacing, useTheme } from '@core/theme';
import type { SnapsStackParamList } from '../navigation/types';
import {
  fetchRecentDeviceScreenshots,
  hasScreenshotsPermission,
  requestScreenshotsPermission,
  type DeviceScreenshotAsset,
} from '../services/recentScreenshotsService';
import { toggleSnapFavorite } from '../store/snapsSlice';
import { getSnapCollectionMeta, SNAP_COLLECTIONS, type SavedSnap } from '../types';
import { collectPopularTags, filterSnaps } from '../utils/snapUtils';

export default function SnapsGridScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<SnapsStackParamList>>();
  const dispatch = useAppDispatch();
  const { colors, isDark } = useTheme();
  const { showToast } = useToast();
  const bottomInset = useBottomInset();
  const { width } = useWindowDimensions();

  const numColumns = width >= 960 ? 4 : width >= 640 ? 3 : 2;
  const snaps = useAppSelector((s) => s.snaps.items);

  const [search, setSearch] = useState('');
  const [collectionFilter, setCollectionFilter] = useState<string>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [recentPermission, setRecentPermission] = useState(false);
  const [recentScreenshots, setRecentScreenshots] = useState<DeviceScreenshotAsset[]>([]);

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

  const renderTile = ({ item }: { item: SavedSnap }) => {
    const col = getSnapCollectionMeta(item.collection);
    const colBg = isDark ? col.darkTintBg : col.tintBg;

    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => navigation.navigate('SnapDetail', { snapId: item.id })}
        style={({ pressed }) => [styles.gridCell, pressed && styles.pressed]}
      >
        <View
          style={[
            styles.tileCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View style={[styles.imageWrap, { backgroundColor: colors.surface }]}>
            <Image source={{ uri: item.imageUri }} resizeMode="cover" style={styles.image} />

            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => handleToggleFavorite(item)}
              style={styles.favBadge}
            >
              <MaterialCommunityIcons
                name={item.isFavorite ? 'star' : 'star-outline'}
                size={18}
                color={item.isFavorite ? '#FBBF24' : '#FFFFFF'}
              />
            </Pressable>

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
        key={`snaps-cols-${numColumns}`}
        data={filtered}
        numColumns={numColumns}
        keyExtractor={(item) => item.id}
        renderItem={renderTile}
        columnWrapperStyle={styles.columnWrap}
        contentContainerStyle={[styles.listContent, { paddingBottom: bottomInset }]}
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <View style={styles.ctaRow}>
              <AppButton
                label="Import Screenshots"
                icon="image-plus-outline"
                onPress={() => navigation.navigate('SaveSnap', { initialSource: 'library' })}
                style={styles.flex}
              />
              {Platform.OS !== 'web' ? (
                <AppButton
                  label="Camera"
                  icon="camera-outline"
                  variant="secondary"
                  onPress={() => navigation.navigate('SaveSnap', { initialSource: 'camera' })}
                />
              ) : null}
            </View>

            {/* Live Recent Device Screenshots Strip (Android / iOS) */}
            {Platform.OS !== 'web' ? (
              recentPermission ? (
                recentScreenshots.length > 0 ? (
                  <View style={styles.recentBlock}>
                    <View style={styles.recentHeader}>
                      <AppText size={11} bold color={colors.muted}>
                        RECENT PHONE SCREENSHOTS (TAP TO SAVE)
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
                    Show recent phone screenshots here for 1-tap saving
                  </AppText>
                  <AppText size={12} bold color={colors.primary}>
                    Enable
                  </AppText>
                </Pressable>
              )
            ) : null}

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
                placeholder="Search title, #tags, caption, or text inside screenshots..."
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
          </View>
        }
        ListEmptyComponent={
          <Card style={styles.emptyCard}>
            <IconBadge
              icon={snaps.length === 0 ? 'image-multiple-outline' : 'image-search-outline'}
              color="#7C3AED"
              bg={isDark ? '#322059' : '#EDE9FE'}
              size={58}
            />
            <AppText bold size={17} color={colors.primaryDark} style={styles.centerText}>
              {snaps.length === 0 ? 'No saved screenshots or photos yet' : 'No matching snaps'}
            </AppText>
            <AppText size={13} color={colors.muted} style={styles.centerText}>
              {snaps.length === 0
                ? 'Save important UPI proofs, Wi-Fi passwords, flight tickets, recipes, or inspiration screenshots in organized folders with offline OCR search.'
                : 'Try clearing your search, collection, or tag filter.'}
            </AppText>
            {snaps.length === 0 ? (
              <AppButton
                label="Save My First Screenshot"
                icon="image-plus-outline"
                onPress={() => navigation.navigate('SaveSnap', { initialSource: 'library' })}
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
  screen: { flex: 1 },
  flex: { flex: 1 },
  listContent: { padding: spacing.md, gap: spacing.sm + 2, flexGrow: 1 },
  columnWrap: { gap: spacing.sm + 2 },
  headerBlock: { gap: spacing.sm + 2, marginBottom: spacing.xs },
  ctaRow: { flexDirection: 'row', gap: spacing.sm },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 11 : 6,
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
    width: 30,
    height: 30,
    borderRadius: 15,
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
