import { selectCurrentPdfs } from '../store/currentPdfs';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { BottomSheetModal, ConfirmSheet } from '@core/components/BottomSheetModal';
import { BulkSelectBar } from '@core/components/BulkSelectBar';
import { FloatingActionButton } from '@core/components/FloatingActionButton';
import { ListLoadingState } from '@core/components/ListLoadingState';
import { useToast } from '@core/components/ToastProvider';
import {
  AppButton,
  AppText,
  Card,
  Chip,
  IconBadge,
  useBottomInset,
} from '@core/components/ui';
import { useHideOnScroll } from '@core/navigation/ChromeVisibilityContext';
import { deleteManagedFile } from '@core/storage/fileCleanup';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import { radius, spacing, useTheme } from '@core/theme';
import { formatSavedDate } from '../../places/utils/maps';
import { saveScannedDocToPdfReader } from '../../scanner/services/pdfExportService';
import {
  getDocumentContentRevision,
  type ScannedDocument,
} from '../../scanner/types';
import { getSafeDocumentOcrText } from '../../scanner/utils/docUtils';
import type { PdfReaderStackParamList } from '../navigation/types';
import {
  findMatchingPdfByContent,
  mergePdfDocuments,
  pickPdfDocuments,
  printPdfFile,
  sharePdfFile,
} from '../services/pdfFileService';
import {
  addPdfFile,
  deletePdfFile,
  findMatchingPdf,
  recordPdfOpened,
  togglePdfFavorite,
  updatePdfMeta,
} from '../store/pdfFilesSlice';
import {
  getPdfCategoryMeta,
  PDF_CATEGORIES,
  type PdfCategory,
  type PdfSortMode,
  type SavedPdf,
} from '../types';
import {
  filterAndSortPdfs,
  formatFileSize,
  getReadingProgress,
} from '../utils/pdfUtils';

export default function PdfLibraryScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<PdfReaderStackParamList>>();
  const route = useRoute<RouteProp<PdfReaderStackParamList, 'PdfLibrary'>>();
  const dispatch = useAppDispatch();
  const { colors, isDark } = useTheme();
  const { showToast } = useToast();
  const bottomInset = useBottomInset();
  const hideOnScroll = useHideOnScroll();

  const pdfs = useAppSelector(selectCurrentPdfs);
  const pdfsHydrated = useAppSelector((s) => s.pdfFiles.hydrated);
  const scannedDocs = useAppSelector((s) => s.documents.items);
  const docsHydrated = useAppSelector((s) => s.documents.hydrated);
  const hydrated = pdfsHydrated && docsHydrated;
  const [openingScanId, setOpeningScanId] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<PdfCategory | 'all' | 'favorites'>(
    'all',
  );
  const [sortBy, setSortBy] = useState<PdfSortMode>('recent');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [importing, setImporting] = useState(false);

  // Merge sheet state
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeSelection, setMergeSelection] = useState<string[]>([]);
  const [mergeTitle, setMergeTitle] = useState('');
  const [merging, setMerging] = useState(false);

  // Edit / actions sheet state
  const [editingPdf, setEditingPdf] = useState<SavedPdf | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState<PdfCategory>('other');
  const [deleteTarget, setDeleteTarget] = useState<SavedPdf | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteIds, setBulkDeleteIds] = useState<string[] | null>(null);

  const autoImportedRef = useRef(false);
  const pdfsRef = useRef(pdfs);
  pdfsRef.current = pdfs;

  const handleImport = useCallback(async () => {
    setImporting(true);
    try {
      const picked = await pickPdfDocuments();
      if (picked.length === 0) return;

      let firstId: string | null = null;
      let existingCount = 0;
      const knownPdfs: SavedPdf[] = [...pdfsRef.current];
      for (const item of picked) {
        const existing = await findMatchingPdfByContent(knownPdfs, item);
        if (existing) {
          existingCount += 1;
          if (!firstId) firstId = existing.id;
          // Remove redundant copy created by picker persistence when matching an existing PDF
          if (item.fileUri !== existing.fileUri) {
            deleteManagedFile(item.fileUri);
          }
          dispatch(recordPdfOpened(existing.id));
        } else {
          const id = `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          if (!firstId) firstId = id;
          dispatch(addPdfFile({ ...item, id }));
          const now = new Date().toISOString();
          knownPdfs.unshift({
            id,
            title: item.title,
            fileName: item.fileName,
            fileUri: item.fileUri,
            fileSizeBytes: item.fileSizeBytes,
            pageCount: item.pageCount ?? 0,
            lastPage: 1,
            category: item.category,
            bookmarks: [],
            annotations: [],
            isFavorite: false,
            lastOpenedAt: now,
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      if (Platform.OS !== 'web') {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }

      if (picked.length === 1 && firstId) {
        showToast(
          existingCount === 1
            ? `Opened existing “${picked[0].title}”`
            : `Imported “${picked[0].title}”`,
          existingCount === 1 ? 'info' : 'success',
        );
        navigation.navigate('PdfViewer', { pdfId: firstId });
      } else {
        const addedCount = picked.length - existingCount;
        showToast(
          existingCount > 0
            ? `Imported ${addedCount} new · ${existingCount} already in library`
            : `Imported ${picked.length} PDF files`,
          'success',
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not import PDF', 'error');
    } finally {
      setImporting(false);
    }
  }, [dispatch, navigation, showToast]);

  useEffect(() => {
    if (route.params?.autoImport && !autoImportedRef.current) {
      autoImportedRef.current = true;
      void handleImport();
    }
  }, [route.params?.autoImport, handleImport]);

  const filteredPdfs = useMemo(
    () =>
      filterAndSortPdfs(pdfs, {
        query,
        category: selectedCategory,
        sortBy,
      }),
    [pdfs, query, selectedCategory, sortBy],
  );

  const starredCount = useMemo(() => pdfs.filter((p) => p.isFavorite).length, [pdfs]);

  const toggleMergePick = (id: string) => {
    setMergeSelection((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleRunMerge = async () => {
    const selected = mergeSelection
      .map((id) => pdfs.find((p) => p.id === id))
      .filter((p): p is SavedPdf => Boolean(p));
    if (selected.length < 2) {
      showToast('Select at least 2 PDFs to merge', 'error');
      return;
    }
    setMerging(true);
    try {
      const merged = await mergePdfDocuments(selected, mergeTitle);
      const id = `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      dispatch(addPdfFile({ ...merged, id, allowDuplicate: true }));
      setMergeOpen(false);
      setMergeSelection([]);
      setMergeTitle('');
      showToast(`Merged ${selected.length} PDFs (${merged.pageCount} pages)`, 'success');
      navigation.navigate('PdfViewer', { pdfId: id });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Merge failed', 'error');
    } finally {
      setMerging(false);
    }
  };

  const openEditSheet = (pdf: SavedPdf) => {
    setEditingPdf(pdf);
    setEditTitle(pdf.title);
    setEditCategory(pdf.category);
  };

  const handleSaveEdit = () => {
    if (!editingPdf) return;
    dispatch(
      updatePdfMeta({
        id: editingPdf.id,
        title: editTitle.trim() || editingPdf.title,
        category: editCategory,
      }),
    );
    setEditingPdf(null);
    showToast('PDF details updated', 'success');
  };

  const handleShare = async (pdf: SavedPdf) => {
    try {
      await sharePdfFile(pdf);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Share failed', 'error');
    }
  };

  const handleOpenScannedDoc = async (doc: ScannedDocument) => {
    const id = `scan_pdf_${doc.id}`;
    const safeOcr = getSafeDocumentOcrText(doc);
    const existingPdf = pdfs.find((p) => p.id === id);
    if (existingPdf) {
      navigation.navigate('PdfViewer', { pdfId: existingPdf.id });
      return;
    }

    setOpeningScanId(doc.id);
    try {
      const created = await saveScannedDocToPdfReader(doc);
      dispatch(
        addPdfFile({
          ...created,
          id,
          sourceScanUpdatedAt: getDocumentContentRevision(doc),
          extractedPreview: safeOcr?.slice(0, 1200),
        }),
      );
      navigation.navigate('PdfViewer', { pdfId: id });
    } catch (err) {
      // Never fall back to opening an outdated linked PDF if regeneration fails
      showToast(err instanceof Error ? err.message : 'Could not open scan as PDF', 'error');
    } finally {
      setOpeningScanId(null);
    }
  };

  const handlePrint = async (pdf: SavedPdf) => {
    try {
      await printPdfFile(pdf);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Print failed', 'error');
    }
  };

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleToggleSelectAll = () => {
    const visibleIds = filteredPdfs.map((p) => p.id);
    if (selectedIds.length >= visibleIds.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(visibleIds);
    }
  };

  const handleConfirmBulkDelete = () => {
    if (!bulkDeleteIds || bulkDeleteIds.length === 0) return;
    for (const id of bulkDeleteIds) {
      dispatch(deletePdfFile(id));
    }
    showToast(
      bulkDeleteIds.length === 1
        ? 'PDF deleted'
        : `Deleted ${bulkDeleteIds.length} PDFs`,
      'info',
    );
    setBulkDeleteIds(null);
    setSelectedIds([]);
    setSelecting(false);
  };

  const renderPdfItem = ({ item: pdf }: { item: SavedPdf }) => {
    const cat = getPdfCategoryMeta(pdf.category);
    const catBg = isDark ? cat.darkTintBg : cat.tintBg;
    const progress = getReadingProgress(pdf);
    const isSelected = selectedIds.includes(pdf.id);

    if (viewMode === 'grid') {
      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open ${pdf.title}`}
          onPress={() => {
            if (selecting) {
              toggleSelectId(pdf.id);
            } else {
              navigation.navigate('PdfViewer', { pdfId: pdf.id });
            }
          }}
          onLongPress={() => {
            if (!selecting) {
              setSelecting(true);
              setSelectedIds([pdf.id]);
            }
          }}
          style={({ pressed }) => [styles.pdfGridCell, pressed && styles.pressed]}
        >
          <Card
            style={[
              styles.pdfGridCard,
              isSelected && { borderColor: colors.primary, borderWidth: 2 },
            ]}
          >
            <View
              style={[
                styles.pdfGridCover,
                { backgroundColor: isDark ? '#3B0F19' : '#FEF2F2' },
              ]}
            >
              <MaterialCommunityIcons name="file-pdf-box" size={44} color="#DC2626" />
              {selecting ? (
                <View style={styles.pdfGridTopLeft}>
                  <MaterialCommunityIcons
                    name={isSelected ? 'checkbox-marked' : 'checkbox-blank-outline'}
                    size={20}
                    color={isSelected ? colors.primary : colors.muted}
                  />
                </View>
              ) : (
                <>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      pdf.isFavorite ? `Remove ${pdf.title} from favorites` : `Favorite ${pdf.title}`
                    }
                    hitSlop={8}
                    onPress={() => {
                      if (Platform.OS !== 'web') void Haptics.selectionAsync();
                      dispatch(togglePdfFavorite(pdf.id));
                    }}
                    style={styles.pdfGridTopRight}
                  >
                    <MaterialCommunityIcons
                      name={pdf.isFavorite ? 'star' : 'star-outline'}
                      size={18}
                      color={pdf.isFavorite ? '#F59E0B' : colors.muted}
                    />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${pdf.title}`}
                    hitSlop={8}
                    onPress={() => setDeleteTarget(pdf)}
                    style={styles.pdfGridTopLeft}
                  >
                    <MaterialCommunityIcons
                      name="trash-can-outline"
                      size={17}
                      color={colors.danger}
                    />
                  </Pressable>
                </>
              )}
            </View>
            <View style={styles.pdfGridBody}>
              <AppText bold size={14} color={colors.primaryDark} numberOfLines={2}>
                {pdf.title}
              </AppText>
              <View style={styles.metaRow}>
                <View style={[styles.catBadge, { backgroundColor: catBg }]}>
                  <AppText size={10} bold color={cat.tint} numberOfLines={1}>
                    {cat.label}
                  </AppText>
                </View>
              </View>
              {pdf.pageCount > 0 ? (
                <View style={styles.progressWrap}>
                  <View style={[styles.progressTrack, { backgroundColor: colors.surface }]}>
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${progress}%`,
                          backgroundColor: progress >= 100 ? '#10B981' : '#DC2626',
                        },
                      ]}
                    />
                  </View>
                  <AppText size={10} semibold color={colors.muted}>
                    p.{pdf.lastPage}/{pdf.pageCount}
                  </AppText>
                </View>
              ) : null}
            </View>
          </Card>
        </Pressable>
      );
    }

    return (
      <Card
        style={[
          styles.pdfCard,
          styles.pdfListItem,
          isSelected && { borderColor: colors.primary, borderWidth: 2 },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open ${pdf.title}`}
          onPress={() => {
            if (selecting) {
              toggleSelectId(pdf.id);
            } else {
              navigation.navigate('PdfViewer', { pdfId: pdf.id });
            }
          }}
          onLongPress={() => {
            if (!selecting) {
              setSelecting(true);
              setSelectedIds([pdf.id]);
            }
          }}
          style={styles.pdfRow}
        >
          {selecting ? (
            <MaterialCommunityIcons
              name={isSelected ? 'checkbox-marked' : 'checkbox-blank-outline'}
              size={24}
              color={isSelected ? colors.primary : colors.muted}
            />
          ) : null}
          <IconBadge
            icon="file-pdf-box"
            color="#DC2626"
            bg={isDark ? '#450A0A' : '#FEE2E2'}
            size={44}
          />
          <View style={styles.flex}>
            <View style={styles.titleRow}>
              <AppText
                bold
                size={15}
                color={colors.primaryDark}
                numberOfLines={1}
                style={styles.flex}
              >
                {pdf.title}
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  pdf.isFavorite ? `Remove ${pdf.title} from favorites` : `Favorite ${pdf.title}`
                }
                hitSlop={10}
                onPress={() => {
                  if (Platform.OS !== 'web') void Haptics.selectionAsync();
                  dispatch(togglePdfFavorite(pdf.id));
                }}
              >
                <MaterialCommunityIcons
                  name={pdf.isFavorite ? 'star' : 'star-outline'}
                  size={20}
                  color={pdf.isFavorite ? '#F59E0B' : colors.muted}
                />
              </Pressable>
            </View>

            <View style={styles.metaRow}>
              <View style={[styles.catBadge, { backgroundColor: catBg }]}>
                <AppText size={10} bold color={cat.tint}>
                  {cat.label}
                </AppText>
              </View>
              <AppText size={11} color={colors.muted}>
                {formatFileSize(pdf.fileSizeBytes)} · {formatSavedDate(pdf.lastOpenedAt)}
              </AppText>
            </View>

            {pdf.pageCount > 0 ? (
              <View style={styles.progressWrap}>
                <View style={[styles.progressTrack, { backgroundColor: colors.surface }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${progress}%`,
                        backgroundColor: progress >= 100 ? '#10B981' : '#DC2626',
                      },
                    ]}
                  />
                </View>
                <AppText size={10} semibold color={colors.muted}>
                  p.{pdf.lastPage}/{pdf.pageCount}
                </AppText>
              </View>
            ) : null}
          </View>
        </Pressable>

        <View style={[styles.cardFooter, { borderTopColor: colors.border }]}>
          <View style={styles.badgeGroup}>
            {pdf.bookmarks.length > 0 ? (
              <View style={[styles.miniPill, { backgroundColor: colors.surface }]}>
                <MaterialCommunityIcons name="bookmark" size={12} color="#F59E0B" />
                <AppText size={11} color={colors.muted}>
                  {pdf.bookmarks.length}
                </AppText>
              </View>
            ) : null}
            {pdf.annotations.length > 0 ? (
              <View style={[styles.miniPill, { backgroundColor: colors.surface }]}>
                <MaterialCommunityIcons name="note-text-outline" size={12} color={colors.primary} />
                <AppText size={11} color={colors.muted}>
                  {pdf.annotations.length}
                </AppText>
              </View>
            ) : null}
          </View>
          <View style={styles.iconActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Share ${pdf.title}`}
              hitSlop={8}
              onPress={() => void handleShare(pdf)}
            >
              <MaterialCommunityIcons name="share-variant-outline" size={18} color={colors.muted} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Print ${pdf.title}`}
              hitSlop={8}
              onPress={() => void handlePrint(pdf)}
            >
              <MaterialCommunityIcons name="printer-outline" size={18} color={colors.muted} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Edit ${pdf.title}`}
              hitSlop={8}
              onPress={() => openEditSheet(pdf)}
            >
              <MaterialCommunityIcons name="pencil-outline" size={18} color={colors.muted} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Delete ${pdf.title}`}
              hitSlop={8}
              onPress={() => setDeleteTarget(pdf)}
            >
              <MaterialCommunityIcons name="trash-can-outline" size={18} color={colors.danger} />
            </Pressable>
          </View>
        </View>
      </Card>
    );
  };

  const listHeader = pdfs.length > 0 ? (
    <View style={styles.headerBlock}>
          {/* Search Bar + Merge Action */}
          <View style={styles.topSearchRow}>
            <View
              style={[
                styles.searchBar,
                styles.flex,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <MaterialCommunityIcons name="magnify" size={20} color={colors.muted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search PDFs..."
                placeholderTextColor={colors.muted}
                style={[styles.searchInput, { color: colors.text }]}
              />
              {query ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  onPress={() => setQuery('')}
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

            {pdfs.length >= 2 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Merge PDFs"
                onPress={() => {
                  setMergeSelection([]);
                  setMergeTitle('');
                  setMergeOpen(true);
                }}
                style={({ pressed }) => [
                  styles.mergeIconBtn,
                  { backgroundColor: colors.card, borderColor: colors.border },
                  pressed && styles.pressed,
                ]}
              >
                <MaterialCommunityIcons name="call-merge" size={20} color={colors.primary} />
              </Pressable>
            ) : null}
          </View>

          {/* Category Filter Strip */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipStrip}
          >
            <Chip
              label={`All (${pdfs.length})`}
              active={selectedCategory === 'all'}
              onPress={() => setSelectedCategory('all')}
            />
            <Chip
              label={`Starred (${starredCount})`}
              icon="star"
              active={selectedCategory === 'favorites'}
              onPress={() => setSelectedCategory('favorites')}
            />
            {PDF_CATEGORIES.map((cat) => (
              <Chip
                key={cat.id}
                label={cat.label}
                icon={cat.icon}
                active={selectedCategory === cat.id}
                onPress={() => setSelectedCategory(cat.id)}
              />
            ))}
          </ScrollView>

          {/* Sort Row */}
          {pdfs.length > 1 ? (
            <View style={styles.sortRow}>
              <AppText size={12} bold color={colors.muted}>
                SORT
              </AppText>
              <View style={styles.sortPills}>
                {(
                  [
                    { id: 'recent', label: 'Recent' },
                    { id: 'name', label: 'A–Z' },
                    { id: 'size', label: 'Size' },
                    { id: 'progress', label: 'Progress' },
                  ] as { id: PdfSortMode; label: string }[]
                ).map((opt) => (
                  <Pressable
                    key={opt.id}
                    onPress={() => setSortBy(opt.id)}
                    style={[
                      styles.sortPill,
                      {
                        backgroundColor: sortBy === opt.id ? colors.primaryBg : colors.surface,
                      },
                    ]}
                  >
                    <AppText
                      size={11}
                      bold={sortBy === opt.id}
                      color={sortBy === opt.id ? colors.primary : colors.muted}
                    >
                      {opt.label}
                    </AppText>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}

          <BulkSelectBar
            totalCount={filteredPdfs.length}
            selectedCount={selectedIds.length}
            selecting={selecting}
            onEnterSelect={() => {
              setSelecting(true);
              setSelectedIds([]);
            }}
            onToggleSelectAll={handleToggleSelectAll}
            onDeleteSelected={() => setBulkDeleteIds(selectedIds)}
            onCancelSelect={() => {
              setSelecting(false);
              setSelectedIds([]);
            }}
          />
    </View>
  ) : null;

  return (
    <View style={[styles.flex, { backgroundColor: colors.bg }]}>
      <FlatList
        {...hideOnScroll}
        key={`pdfs-${viewMode}`}
        data={filteredPdfs}
        keyExtractor={(item) => item.id}
        renderItem={renderPdfItem}
        numColumns={viewMode === 'grid' ? 2 : 1}
        columnWrapperStyle={viewMode === 'grid' ? styles.pdfGridRow : undefined}
        contentContainerStyle={[
          styles.container,
          { backgroundColor: colors.bg, paddingBottom: bottomInset + 84 },
        ]}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={listHeader ?? undefined}
        ListFooterComponent={
          hydrated && scannedDocs.length > 0 && !selecting ? (
          <View style={styles.scansSection}>
            <AppText size={12} bold color={colors.muted}>
              FROM DOC SCANNER ({scannedDocs.length})
            </AppText>
            <View style={styles.listStack}>
              {scannedDocs.map((doc) => {
                const busy = openingScanId === doc.id;
                return (
                  <Card key={doc.id} style={styles.pdfCard}>
                    <Pressable
                      disabled={busy}
                      onPress={() => void handleOpenScannedDoc(doc)}
                      style={styles.pdfRow}
                    >
                      <IconBadge
                        icon="file-document-outline"
                        color="#0F766E"
                        bg={isDark ? '#123A38' : '#CCFBF1'}
                        size={40}
                      />
                      <View style={styles.flex}>
                        <AppText bold size={14} color={colors.primaryDark} numberOfLines={1}>
                          {doc.title}
                        </AppText>
                        <AppText size={11} color={colors.muted}>
                          {busy
                            ? 'Opening as PDF...'
                            : `${doc.pages.length} ${doc.pages.length === 1 ? 'page' : 'pages'} · Doc Scanner`}
                        </AppText>
                      </View>
                      <MaterialCommunityIcons
                        name="chevron-right"
                        size={20}
                        color={colors.muted}
                      />
                    </Pressable>
                  </Card>
                );
              })}
            </View>
          </View>
          ) : undefined
        }
        ListEmptyComponent={
          !hydrated ? (
            <ListLoadingState />
          ) : filteredPdfs.length === 0 && scannedDocs.length === 0 ? (
            <Card style={styles.emptyCard}>
              <IconBadge
                icon={pdfs.length === 0 ? 'file-pdf-box' : 'file-search-outline'}
                color="#DC2626"
                bg={isDark ? '#450A0A' : '#FEE2E2'}
                size={58}
              />
              <AppText bold size={17} color={colors.primaryDark} style={styles.centered}>
                {pdfs.length === 0 ? 'No PDFs yet' : 'No matching PDFs'}
              </AppText>
              <AppText size={13} color={colors.muted} style={styles.centered}>
                {pdfs.length === 0
                  ? 'Import PDFs from your device to read, search, annotate and sign them offline.'
                  : 'Try another title, category or filter.'}
              </AppText>
              {pdfs.length === 0 ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={importing}
                  onPress={() => void handleImport()}
                  style={({ pressed }) => [
                    styles.emptyCta,
                    { backgroundColor: colors.primaryBg },
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialCommunityIcons
                    name="file-pdf-box"
                    size={16}
                    color={colors.primary}
                  />
                  <AppText size={13} bold color={colors.primary}>
                    {importing ? 'Importing...' : 'Import PDF'}
                  </AppText>
                </Pressable>
              ) : null}
            </Card>
          ) : undefined
        }
      />

      {/* Merge PDFs Sheet */}
      <BottomSheetModal
        visible={mergeOpen}
        title="Merge PDFs"
        subtitle="Select 2 or more PDFs in order."
        onClose={() => setMergeOpen(false)}
      >
        <TextInput
          value={mergeTitle}
          onChangeText={setMergeTitle}
          placeholder="Merged title"
          placeholderTextColor={colors.muted}
          style={[
            styles.input,
            { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
          ]}
        />
        <ScrollView style={styles.mergeList} contentContainerStyle={styles.mergeListContent}>
          {pdfs.map((p) => {
            const idx = mergeSelection.indexOf(p.id);
            const selected = idx >= 0;
            return (
              <Pressable
                key={p.id}
                onPress={() => toggleMergePick(p.id)}
                style={[
                  styles.mergeRow,
                  {
                    backgroundColor: selected ? colors.primaryBg : colors.surface,
                    borderColor: selected ? colors.primary : colors.border,
                  },
                ]}
              >
                <View
                  style={[
                    styles.mergeOrderBadge,
                    { backgroundColor: selected ? colors.primary : colors.border },
                  ]}
                >
                  <AppText size={11} bold color="#FFFFFF">
                    {selected ? idx + 1 : '+'}
                  </AppText>
                </View>
                <View style={styles.flex}>
                  <AppText semibold size={13} color={colors.primaryDark} numberOfLines={1}>
                    {p.title}
                  </AppText>
                  <AppText size={11} color={colors.muted}>
                    {p.pageCount > 0
                      ? `${p.pageCount} ${p.pageCount === 1 ? 'page' : 'pages'} · `
                      : ''}
                    {formatFileSize(p.fileSizeBytes)}
                  </AppText>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
        <AppButton
          label={
            merging
              ? 'Merging PDFs...'
              : `Merge ${mergeSelection.length} Selected PDFs`
          }
          icon="call-merge"
          disabled={merging || mergeSelection.length < 2}
          onPress={() => void handleRunMerge()}
        />
      </BottomSheetModal>

      {/* Edit PDF Metadata Sheet */}
      <BottomSheetModal
        visible={editingPdf !== null}
        title="Edit PDF Details"
        onClose={() => setEditingPdf(null)}
      >
        <View style={styles.field}>
          <AppText size={12} bold color={colors.muted}>
            TITLE
          </AppText>
          <TextInput
            value={editTitle}
            onChangeText={setEditTitle}
            style={[
              styles.input,
              { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
            ]}
          />
        </View>
        <View style={styles.field}>
          <AppText size={12} bold color={colors.muted}>
            CATEGORY
          </AppText>
          <View style={styles.chipWrap}>
            {PDF_CATEGORIES.map((c) => (
              <Chip
                key={c.id}
                label={c.label}
                icon={c.icon}
                active={editCategory === c.id}
                onPress={() => setEditCategory(c.id)}
              />
            ))}
          </View>
        </View>
        <AppButton label="Save" icon="check" onPress={handleSaveEdit} />
      </BottomSheetModal>

      {/* Delete Confirm */}
      <ConfirmSheet
        visible={deleteTarget !== null}
        title="Delete PDF from library?"
        message={`Remove “${deleteTarget?.title ?? ''}” along with its bookmarks and notes from Daily Utility?`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            dispatch(deletePdfFile(deleteTarget.id));
            showToast(`Deleted “${deleteTarget.title}”`, 'info');
          }
          setDeleteTarget(null);
        }}
      />

      <ConfirmSheet
        visible={bulkDeleteIds !== null}
        title={`Delete ${bulkDeleteIds?.length ?? 0} PDFs?`}
        message="This will permanently remove the selected PDFs along with their bookmarks and notes."
        confirmLabel="Delete"
        destructive
        onCancel={() => setBulkDeleteIds(null)}
        onConfirm={handleConfirmBulkDelete}
      />

      {!selecting ? (
        <FloatingActionButton
          label={importing ? 'Opening...' : 'Open'}
          icon="file-plus-outline"
          disabled={importing}
          onPress={() => void handleImport()}
        />
      ) : null}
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
  pdfGridRow: {
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  pdfGridCell: {
    flex: 1,
    maxWidth: '50%',
  },
  pdfGridCard: {
    flex: 1,
    padding: 0,
    overflow: 'hidden',
  },
  pdfGridCover: {
    height: 96,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  pdfGridTopRight: {
    position: 'absolute',
    top: 8,
    right: 8,
    padding: 4,
  },
  pdfGridTopLeft: {
    position: 'absolute',
    top: 8,
    left: 8,
    padding: 4,
  },
  pdfGridBody: {
    padding: 10,
    gap: 6,
  },
  pressed: { opacity: 0.85 },
  container: { padding: spacing.md, flexGrow: 1 },
  headerBlock: { gap: spacing.sm + 2, marginBottom: spacing.md },
  flex: { flex: 1 },
  hero: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.sm + 4,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + 4 },
  heroActions: { flexDirection: 'row', gap: spacing.sm },
  topSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  mergeIconBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBar: {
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
  chipStrip: { gap: spacing.xs + 2, paddingVertical: 2 },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sortPills: { flexDirection: 'row', gap: 6 },
  sortPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  emptyCard: {
    alignItems: 'center',
    gap: spacing.sm + 2,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.md,
  },
  centered: { textAlign: 'center', maxWidth: 320, lineHeight: 20 },
  emptyCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.pill,
    marginTop: 4,
  },
  listStack: { gap: spacing.sm + 2 },
  scansSection: { gap: spacing.sm, marginTop: spacing.md },
  pdfCard: { padding: spacing.sm + 4, gap: spacing.xs + 4 },
  pdfListItem: { marginBottom: spacing.sm + 2 },
  pdfRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 3,
    flexWrap: 'wrap',
  },
  catBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: radius.sm },
  progressWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
  },
  progressTrack: {
    flex: 1,
    height: 5,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: radius.pill },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: spacing.xs + 2,
  },
  badgeGroup: { flexDirection: 'row', gap: 6 },
  miniPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  iconActions: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  field: { gap: 6 },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs + 2 },
  mergeList: { maxHeight: 240 },
  mergeListContent: { gap: spacing.xs + 2 },
  mergeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  mergeOrderBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
