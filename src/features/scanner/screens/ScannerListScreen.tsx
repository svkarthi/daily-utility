import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { useMemo, useState } from 'react';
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
import { ListLoadingState } from '@core/components/ListLoadingState';
import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText, Card, Chip, IconBadge, useBottomInset } from '@core/components/ui';
import { useHideOnScroll } from '@core/navigation/ChromeVisibilityContext';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import { radius, spacing, useTheme } from '@core/theme';
import { formatSavedDate } from '../../places/utils/maps';
import ExportPdfSheet from '../components/ExportPdfSheet';
import type { ScannerStackParamList } from '../navigation/types';
import { exportDocumentAsPdf } from '../services/pdfExportService';
import { deleteDocument, toggleDocumentFavorite } from '../store/documentsSlice';
import {
  DOC_CATEGORIES,
  getDocCategoryMeta,
  type DocLayout,
  type PdfExtraOptions,
  type PdfQuality,
  type ScannedDocument,
} from '../types';
import { filterDocuments } from '../utils/docUtils';

export default function ScannerListScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<ScannerStackParamList>>();
  const dispatch = useAppDispatch();
  const { colors, isDark } = useTheme();
  const { showToast } = useToast();
  const bottomInset = useBottomInset();
  const hideOnScroll = useHideOnScroll();

  const docs = useAppSelector((s) => s.documents.items);
  const hydrated = useAppSelector((s) => s.documents.hydrated);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [exportDoc, setExportDoc] = useState<ScannedDocument | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmDeleteIds, setConfirmDeleteIds] = useState<string[] | null>(null);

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

  const handleRunExport = async (
    quality: PdfQuality,
    layout: DocLayout,
    extra?: PdfExtraOptions,
  ) => {
    if (!exportDoc) return;
    setExportBusy(true);
    try {
      await exportDocumentAsPdf(exportDoc, { quality, layout, ...extra });
      setExportDoc(null);
      showToast('PDF ready to share', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PDF export failed', 'error');
    } finally {
      setExportBusy(false);
    }
  };

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleToggleSelectAll = () => {
    const visibleIds = filtered.map((d) => d.id);
    if (selectedIds.length >= visibleIds.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(visibleIds);
    }
  };

  const handleConfirmDelete = () => {
    if (!confirmDeleteIds || confirmDeleteIds.length === 0) return;
    for (const id of confirmDeleteIds) {
      dispatch(deleteDocument(id));
    }
    showToast(
      confirmDeleteIds.length === 1
        ? 'Document deleted'
        : `Deleted ${confirmDeleteIds.length} documents`,
      'info',
    );
    setConfirmDeleteIds(null);
    setSelectedIds([]);
    setSelecting(false);
  };

  const renderDocCard = ({ item }: { item: ScannedDocument }) => {
    const cat = getDocCategoryMeta(item.category);
    const catBg = isDark ? cat.darkTintBg : cat.tintBg;
    const coverUri = item.pages[0]?.uri;
    const isSelected = selectedIds.includes(item.id);

    if (viewMode === 'grid') {
      return (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            if (selecting) {
              toggleSelectId(item.id);
            } else {
              navigation.navigate('DocumentDetail', { documentId: item.id });
            }
          }}
          onLongPress={() => {
            if (!selecting) {
              setSelecting(true);
              setSelectedIds([item.id]);
            }
          }}
          style={({ pressed }) => [styles.gridCell, pressed && styles.pressed]}
        >
          <View
            style={[
              styles.gridCard,
              {
                backgroundColor: colors.card,
                borderColor: isSelected ? colors.primary : colors.border,
                borderWidth: isSelected ? 2 : 1,
              },
            ]}
          >
            <View style={[styles.gridCoverWrap, { backgroundColor: colors.surface }]}>
              {coverUri ? (
                <Image source={{ uri: coverUri }} resizeMode="cover" style={styles.gridCover} />
              ) : (
                <IconBadge icon={cat.icon} color={cat.tint} bg={catBg} size={52} />
              )}
              <View style={styles.gridPagePill}>
                <AppText size={10} bold color="#FFFFFF">
                  {item.pages.length}p
                </AppText>
              </View>
              {selecting ? (
                <View style={styles.gridTopLeftBadge}>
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
                  style={styles.gridTopRightBadge}
                >
                  <MaterialCommunityIcons name="star" size={17} color="#FBBF24" />
                </Pressable>
              ) : null}
            </View>
            <View style={styles.gridBody}>
              <AppText bold size={14} color={colors.primaryDark} numberOfLines={1}>
                {item.title}
              </AppText>
              <View style={styles.metaRow}>
                <View style={[styles.catBadge, { backgroundColor: catBg }]}>
                  <AppText size={10} semibold color={cat.tint} numberOfLines={1}>
                    {cat.label}
                  </AppText>
                </View>
                {item.ocrText ? (
                  <View style={[styles.pageBadge, { backgroundColor: colors.successBg }]}>
                    <AppText size={9} bold color={colors.success}>
                      OCR
                    </AppText>
                  </View>
                ) : null}
              </View>
            </View>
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
            navigation.navigate('DocumentDetail', { documentId: item.id });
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
            styles.docCard,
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
                {!selecting ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${item.title}`}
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
                <AppText size={12} color={colors.muted} numberOfLines={1}>
                  {item.pages.length} {item.pages.length === 1 ? 'page' : 'pages'} · {cat.label} · {formatSavedDate(item.createdAt)}
                </AppText>
              </View>

              <View style={styles.compactRow}>
                <View style={styles.pillGroup}>
                  {item.layout === 'idCard' ? (
                    <View style={[styles.pageBadge, { backgroundColor: colors.primaryBg }]}>
                      <AppText size={10} bold color={colors.primary}>
                        ID Card
                      </AppText>
                    </View>
                  ) : null}
                  {item.ocrText ? (
                    <View style={[styles.pageBadge, { backgroundColor: colors.successBg }]}>
                      <AppText size={10} bold color={colors.success}>
                        OCR
                      </AppText>
                    </View>
                  ) : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setExportDoc(item)}
                  style={({ pressed }) => [
                    styles.exportChip,
                    { backgroundColor: colors.primaryBg },
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialCommunityIcons name="export-variant" size={14} color={colors.primary} />
                  <AppText size={11} bold color={colors.primary}>
                    Export
                  </AppText>
                </Pressable>
              </View>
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
        key={`scanner-${viewMode}`}
        data={filtered}
        numColumns={viewMode === 'grid' ? 2 : 1}
        keyExtractor={(item) => item.id}
        renderItem={renderDocCard}
        columnWrapperStyle={viewMode === 'grid' ? styles.gridRow : undefined}
        contentContainerStyle={[styles.listContent, { paddingBottom: bottomInset + 84 }]}
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            {docs.length > 0 ? (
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
                      placeholder="Search scans..."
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
                      accessibilityLabel={viewMode === 'list' ? 'Switch to grid view' : 'Switch to list view'}
                      onPress={() => setViewMode((prev) => (prev === 'list' ? 'grid' : 'list'))}
                      hitSlop={8}
                      style={[styles.viewToggleBtn, { backgroundColor: colors.surface }]}
                    >
                      <MaterialCommunityIcons
                        name={viewMode === 'list' ? 'view-grid-outline' : 'view-list-outline'}
                        size={18}
                        color={colors.primary}
                      />
                    </Pressable>
                  </View>

                  {Platform.OS !== 'web' ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Import from Gallery"
                      onPress={() => navigation.navigate('ScanEditor', { initialSource: 'library' })}
                      style={({ pressed }) => [
                        styles.galleryIconBtn,
                        { backgroundColor: colors.card, borderColor: colors.border },
                        pressed && styles.pressed,
                      ]}
                    >
                      <MaterialCommunityIcons
                        name="file-image-plus-outline"
                        size={20}
                        color={colors.primary}
                      />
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
                icon={docs.length === 0 ? 'file-document-plus-outline' : 'file-search-outline'}
                color="#0F766E"
                bg={isDark ? '#123A38' : '#CCFBF1'}
                size={58}
              />
              <AppText bold size={17} color={colors.primaryDark} style={styles.centerText}>
                {docs.length === 0 ? 'No scans yet' : 'No matching scans'}
              </AppText>
              <AppText size={13} color={colors.muted} style={styles.centerText}>
                {docs.length === 0
                  ? 'Scan a paper with the camera or import pages from Gallery, then export as PDF.'
                  : 'Try a different title or category filter.'}
              </AppText>
              {docs.length === 0 ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    navigation.navigate('ScanEditor', {
                      initialSource: Platform.OS === 'web' ? 'library' : 'camera',
                    })
                  }
                  style={({ pressed }) => [
                    styles.emptyCta,
                    { backgroundColor: colors.primaryBg },
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialCommunityIcons
                    name={Platform.OS === 'web' ? 'file-image-plus-outline' : 'camera-document'}
                    size={16}
                    color={colors.primary}
                  />
                  <AppText size={13} bold color={colors.primary}>
                    {Platform.OS === 'web' ? 'Import pages' : 'Scan a document'}
                  </AppText>
                </Pressable>
              ) : null}
            </Card>
          )
        }
      />

      {!selecting ? (
        <FloatingActionButton
          label={Platform.OS === 'web' ? 'Import' : 'Scan'}
          icon={Platform.OS === 'web' ? 'file-image-plus-outline' : 'camera-document'}
          onPress={() =>
            navigation.navigate('ScanEditor', {
              initialSource: Platform.OS === 'web' ? 'library' : 'camera',
            })
          }
        />
      ) : null}

      <ExportPdfSheet
        visible={exportDoc !== null}
        doc={exportDoc}
        busy={exportBusy}
        onClose={() => setExportDoc(null)}
        onExport={(quality, layout, extra) => void handleRunExport(quality, layout, extra)}
      />

      <ConfirmSheet
        visible={confirmDeleteIds !== null}
        title={
          confirmDeleteIds && confirmDeleteIds.length > 1
            ? `Delete ${confirmDeleteIds.length} scans?`
            : 'Delete this scan?'
        }
        message="This will permanently remove the selected document(s) and their scanned pages."
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmDeleteIds(null)}
        onConfirm={handleConfirmDelete}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  topSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  galleryIconBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 2,
  },
  pillGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  exportChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  viewToggleBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridRow: {
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  gridCell: {
    flex: 1,
    maxWidth: '50%',
  },
  gridCard: {
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  gridCoverWrap: {
    width: '100%',
    height: 150,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  gridCover: {
    width: '100%',
    height: '100%',
  },
  gridPagePill: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  gridTopRightBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridTopLeftBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridBody: {
    padding: 10,
    gap: 6,
  },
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
  emptyCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.pill,
    marginTop: 4,
  },
  emptyBtn: { marginTop: spacing.sm },
  pressed: { opacity: 0.85 },
});
