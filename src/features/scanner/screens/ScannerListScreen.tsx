import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText, Card, Chip, IconBadge, useBottomInset } from '@core/components/ui';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import { radius, spacing, useTheme } from '@core/theme';
import { formatSavedDate } from '../../places/utils/maps';
import type { ScannerStackParamList } from '../navigation/types';
import { exportDocumentAsPdf } from '../services/pdfExportService';
import { isAutoCornerScannerAvailable } from '../services/scanImageService';
import { toggleDocumentFavorite } from '../store/documentsSlice';
import { DOC_CATEGORIES, getDocCategoryMeta, type ScannedDocument } from '../types';
import { filterDocuments } from '../utils/docUtils';

export default function ScannerListScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<ScannerStackParamList>>();
  const dispatch = useAppDispatch();
  const { colors, isDark } = useTheme();
  const { showToast } = useToast();
  const bottomInset = useBottomInset();

  const docs = useAppSelector((s) => s.documents.items);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);

  const filtered = useMemo(
    () => filterDocuments(docs, search, categoryFilter, favoritesOnly),
    [docs, search, categoryFilter, favoritesOnly],
  );

  const handleToggleFavorite = (doc: ScannedDocument) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    dispatch(toggleDocumentFavorite(doc.id));
    showToast(doc.isFavorite ? 'Removed from favorites' : 'Added to favorites ★', 'info');
  };

  const handleQuickPdf = async (doc: ScannedDocument) => {
    setExportingId(doc.id);
    try {
      await exportDocumentAsPdf(doc);
      showToast('Watermark-free PDF ready', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PDF export failed', 'error');
    } finally {
      setExportingId(null);
    }
  };

  const renderDocCard = ({ item }: { item: ScannedDocument }) => {
    const cat = getDocCategoryMeta(item.category);
    const catBg = isDark ? cat.darkTintBg : cat.tintBg;
    const coverUri = item.pages[0]?.uri;
    const isExporting = exportingId === item.id;

    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => navigation.navigate('DocumentDetail', { documentId: item.id })}
        style={({ pressed }) => pressed && styles.pressed}
      >
        <Card style={styles.docCard}>
          <View style={styles.cardTop}>
            {coverUri ? (
              <Image source={{ uri: coverUri }} style={[styles.thumb, { borderColor: colors.border }]} />
            ) : (
              <IconBadge icon={cat.icon} color={cat.tint} bg={catBg} size={50} />
            )}

            <View style={styles.cardInfo}>
              <View style={styles.titleRow}>
                <AppText bold size={16} color={colors.primaryDark} numberOfLines={1} style={styles.flex}>
                  {item.title}
                </AppText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={item.isFavorite ? 'Remove favorite' : 'Mark favorite'}
                  hitSlop={10}
                  onPress={() => handleToggleFavorite(item)}
                >
                  <MaterialCommunityIcons
                    name={item.isFavorite ? 'star' : 'star-outline'}
                    size={22}
                    color={item.isFavorite ? '#F59E0B' : colors.muted}
                  />
                </Pressable>
              </View>

              <View style={styles.metaRow}>
                <View style={[styles.catBadge, { backgroundColor: catBg }]}>
                  <AppText size={11} semibold color={cat.tint}>
                    {cat.label}
                  </AppText>
                </View>
                <View style={[styles.pageBadge, { backgroundColor: colors.surface }]}>
                  <MaterialCommunityIcons name="file-multiple-outline" size={12} color={colors.muted} />
                  <AppText size={11} bold color={colors.text}>
                    {item.pages.length} {item.pages.length === 1 ? 'page' : 'pages'}
                  </AppText>
                </View>
              </View>

              {item.notes ? (
                <AppText size={12} color={colors.muted} numberOfLines={1}>
                  {item.notes}
                </AppText>
              ) : null}
            </View>
          </View>

          <View style={[styles.cardFooter, { borderTopColor: colors.surface }]}>
            <AppText size={11} color={colors.muted}>
              Scanned {formatSavedDate(item.createdAt)}
            </AppText>

            <View style={styles.quickBtns}>
              <Pressable
                accessibilityRole="button"
                onPress={() => navigation.navigate('ScanEditor', { documentId: item.id })}
                style={({ pressed }) => [
                  styles.smallBtn,
                  { backgroundColor: colors.surface },
                  pressed && styles.pressed,
                ]}
              >
                <MaterialCommunityIcons name="pencil-outline" size={15} color={colors.primaryDark} />
                <AppText size={12} semibold color={colors.primaryDark}>
                  Edit
                </AppText>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                disabled={isExporting}
                onPress={() => void handleQuickPdf(item)}
                style={({ pressed }) => [
                  styles.smallBtn,
                  { backgroundColor: colors.primary },
                  pressed && styles.pressed,
                ]}
              >
                {isExporting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <MaterialCommunityIcons name="file-pdf-box" size={16} color="#FFFFFF" />
                    <AppText size={12} bold color="#FFFFFF">
                      Export PDF
                    </AppText>
                  </>
                )}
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
        data={filtered}
        keyExtractor={(item) => item.id}
        renderItem={renderDocCard}
        contentContainerStyle={[styles.listContent, { paddingBottom: bottomInset }]}
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <View style={styles.ctaRow}>
              {Platform.OS !== 'web' ? (
                <AppButton
                  label={isAutoCornerScannerAvailable() ? 'Auto Scan (Edges)' : 'Scan Camera'}
                  icon="camera-document"
                  onPress={() => navigation.navigate('ScanEditor', { initialSource: 'camera' })}
                  style={styles.flex}
                />
              ) : null}
              <AppButton
                label={Platform.OS === 'web' ? 'Scan / Import Document Pages' : 'Import Gallery'}
                icon="file-image-plus-outline"
                variant={Platform.OS === 'web' ? 'primary' : 'secondary'}
                onPress={() => navigation.navigate('ScanEditor', { initialSource: 'library' })}
                style={styles.flex}
              />
            </View>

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
                placeholder="Search scanned docs by title, notes, category..."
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
              {DOC_CATEGORIES.map((cat) => (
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
              icon={docs.length === 0 ? 'file-document-plus-outline' : 'file-search-outline'}
              color="#0F766E"
              bg={isDark ? '#123A38' : '#CCFBF1'}
              size={58}
            />
            <AppText bold size={17} color={colors.primaryDark} style={styles.centerText}>
              {docs.length === 0 ? 'No scanned documents yet' : 'No matching documents'}
            </AppText>
            <AppText size={13} color={colors.muted} style={styles.centerText}>
              {docs.length === 0
                ? 'Scan receipts, IDs, bills, or multi-page paperwork offline and export crisp watermark-free PDFs in 1 tap.'
                : 'Try clearing your search or category filter.'}
            </AppText>
            {docs.length === 0 ? (
              <AppButton
                label="Scan My First Document"
                icon="file-image-plus-outline"
                onPress={() =>
                  navigation.navigate('ScanEditor', {
                    initialSource: Platform.OS === 'web' ? 'library' : 'camera',
                  })
                }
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
  listContent: { padding: spacing.md, gap: spacing.md, flexGrow: 1 },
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
  docCard: { gap: spacing.sm },
  cardTop: { flexDirection: 'row', gap: spacing.sm + 2, alignItems: 'center' },
  thumb: {
    width: 52,
    height: 64,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  cardInfo: { flex: 1, gap: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  catBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.sm },
  pageBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.xs + 2,
    borderTopWidth: 1,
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
