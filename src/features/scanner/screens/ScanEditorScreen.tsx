import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { type ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { useToast } from '@core/components/ToastProvider';
import { ImageLightboxModal } from '@core/components/ImageLightboxModal';
import { ZoomablePreview, type PreviewZoom } from '@core/components/ZoomablePreview';
import { AppButton, AppText, Card, Chip, useStickyFooterPadding } from '@core/components/ui';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import { setSavedSignatureSvg } from '@core/store/settingsSlice';
import { radius, spacing, useTheme } from '@core/theme';
import AdjustPageModal from '../components/AdjustPageModal';
import CropStraightenModal from '../components/CropStraightenModal';
import ExportPdfSheet from '../components/ExportPdfSheet';
import PageMarkupModal from '../components/PageMarkupModal';
import PagePreviewImage from '../components/PagePreviewImage';
import type { ScannerStackParamList } from '../navigation/types';
import { extractTextFromPages } from '../services/ocrService';
import { pageNeedsLegacyMarkupReview } from '../services/pageRenderService';
import { exportDocumentAsPdf } from '../services/pdfExportService';
import {
  captureScanPages,
  isAutoCornerScannerAvailable,
  rotateNativeImage90,
  type ScanSource,
} from '../services/scanImageService';
import {
  addDocument,
  cloneScannedPage,
  copyPageToClipboard,
  updateDocument,
} from '../store/documentsSlice';
import {
  DOC_CATEGORIES,
  SCAN_FILTERS,
  type DocCategory,
  type DocLayout,
  type PageAnnotation,
  type PdfExtraOptions,
  type PdfQuality,
  type ScanFilter,
  type ScannedDocument,
  type ScannedPage,
} from '../types';
import { getSafeDocumentOcrText, movePage, nextRotation } from '../utils/docUtils';
import { hasSensitiveMarkup, rotateAnnotations90Cw } from '../utils/imageGeometry';

function defaultScanTitle(layout: DocLayout): string {
  const today = new Date().toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return layout === 'idCard' ? `ID Card — ${today}` : `Scan — ${today}`;
}

export default function ScanEditorScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<ScannerStackParamList>>();
  const route = useRoute<RouteProp<ScannerStackParamList, 'ScanEditor'>>();
  const dispatch = useAppDispatch();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const stickyFooterPadding = useStickyFooterPadding();

  const editingId = route.params?.documentId;
  const initialSource = route.params?.initialSource;
  const initialLayout = route.params?.initialLayout;
  const existing = useAppSelector((s) =>
    editingId ? s.documents.items.find((d) => d.id === editingId) : undefined,
  );
  const savedSignatureSvg = useAppSelector((s) => s.settings.savedSignatureSvg);
  const copiedPage = useAppSelector((s) => s.documents.copiedPage);
  const titleInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const [title, setTitle] = useState(existing?.title ?? '');
  const [layout, setLayout] = useState<DocLayout>(
    existing?.layout ?? initialLayout ?? 'standard',
  );
  const [category, setCategory] = useState<DocCategory>(
    existing?.category ?? 'personal',
  );
  const notes = existing?.notes ?? '';
  const [ocrText, setOcrText] = useState(existing?.ocrText ?? '');
  const [ocrStale, setOcrStale] = useState(
    () => Boolean(existing?.ocrText?.trim() && !getSafeDocumentOcrText(existing)),
  );
  const [pages, updatePages] = useState<ScannedPage[]>(existing?.pages ?? []);
  // Invalidate pending extraction synchronously, including edits batched by React.
  const ocrRevision = useRef(0);
  const setPages = useCallback((next: React.SetStateAction<ScannedPage[]>) => {
    ocrRevision.current += 1;
    updatePages(next);
  }, []);
  const [selectedIdx, setSelectedIdx] = useState(0);

  const [previewZoom, setPreviewZoom] = useState<PreviewZoom | null>(null);
  const [markupOpen, setMarkupOpen] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [ocrRunning, setOcrRunning] = useState(false);
  const [ocrStatus, setOcrStatus] = useState('');
  const [exportSheetDoc, setExportSheetDoc] = useState<ScannedDocument | null>(null);
  const [busy, setBusy] = useState(false);

  const launchedInitial = useRef(false);

  const handleAddPages = useCallback(
    async (source: ScanSource) => {
      try {
        const { pages: added, usedAutoCornerDetection } = await captureScanPages(source);
        if (added.length > 0) {
          setPages((prev) => {
            const next = [...prev, ...added];
            setSelectedIdx(next.length - 1);
            return next;
          });
          showToast(
            usedAutoCornerDetection
              ? `Auto-cropped ${added.length} ${added.length === 1 ? 'page' : 'pages'}`
              : `Added ${added.length} ${added.length === 1 ? 'page' : 'pages'}`,
            'success',
          );
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not capture page', 'error');
      }
    },
    [showToast],
  );

  useEffect(() => {
    if (!existing && initialSource && !launchedInitial.current) {
      launchedInitial.current = true;
      void handleAddPages(initialSource);
    }
  }, [existing, initialSource, handleAddPages]);

  const activePage = pages[selectedIdx] ?? pages[0];

  const handleSetFilter = (filter: ScanFilter) => {
    if (!activePage) return;
    setPages((prev) =>
      prev.map((p, idx) => (idx === selectedIdx ? { ...p, filter } : p)),
    );
  };

  const handleApplyFilterAll = () => {
    if (!activePage) return;
    setPages((prev) => prev.map((p) => ({ ...p, filter: activePage.filter })));
    showToast(`Applied "${activePage.filter}" filter to all pages`, 'info');
  };

  const handleRotate = async () => {
    if (!activePage) return;
    const rotatedUri = await rotateNativeImage90(activePage.uri);
    setPages((prev) =>
      prev.map((p, idx) => {
        if (idx !== selectedIdx) return p;
        const rotatedAnns = rotateAnnotations90Cw(p.annotations);
        if (rotatedUri) {
          return { ...p, uri: rotatedUri, rotation: 0, annotations: rotatedAnns };
        }
        return { ...p, rotation: nextRotation(p.rotation), annotations: rotatedAnns };
      }),
    );
    showToast('Rotated 90°', 'info');
  };

  const handleRetakePage = async () => {
    if (!activePage) return;
    try {
      const source: ScanSource = Platform.OS === 'web' ? 'library' : 'camera';
      const { pages: captured } = await captureScanPages(source, { maxPages: 1 });
      if (captured.length === 0) return;
      const replacement = captured[0];
      const hadMarkup = Boolean(activePage.annotations?.length);
      setPages((prev) =>
        prev.map((p, idx) =>
          idx === selectedIdx
            ? {
                ...p,
                id: replacement.id,
                uri: replacement.uri,
                rotation: 0,
                annotations: undefined,
                annotationSpace: undefined,
              }
            : p,
        ),
      );
      if (ocrText.trim()) setOcrStale(true);
      showToast(hadMarkup ? 'Page retaken (previous markup cleared)' : 'Page retaken', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not retake page', 'error');
    }
  };

  const handleApplyCroppedUri = (newUri: string) => {
    const hadMarkup = Boolean(activePage?.annotations?.length);
    setPages((prev) =>
      prev.map((p, idx) =>
        idx === selectedIdx
          ? {
              ...p,
              uri: newUri,
              rotation: 0,
              annotations: undefined,
              annotationSpace: undefined,
            }
          : p,
      ),
    );
    if (ocrText.trim()) setOcrStale(true);
    showToast(
      hadMarkup ? 'Cropped & straightened — re-apply markup if needed' : 'Cropped & straightened',
      'success',
    );
  };

  const handleApplyAdjustedUri = (newUri: string) => {
    // Brightness & contrast preserve exact page geometry, so keep rotation & markup intact
    setPages((prev) =>
      prev.map((p, idx) => (idx === selectedIdx ? { ...p, uri: newUri } : p)),
    );
    showToast('Adjustments applied', 'success');
  };

  const handleDuplicatePage = () => {
    if (!activePage) return;
    const copy = cloneScannedPage(activePage);
    const insertAt = Math.min(pages.length, selectedIdx + 1);
    setPages((prev) => {
      const next = [...prev];
      next.splice(insertAt, 0, copy);
      return next;
    });
    setSelectedIdx(insertAt);
    showToast('Page duplicated', 'success');
  };

  const handleCopyPage = () => {
    if (!activePage) return;
    dispatch(copyPageToClipboard(activePage));
    showToast('Page copied — tap Paste to insert', 'success');
  };

  const handlePastePage = () => {
    if (!copiedPage) {
      showToast('Copy a page first before pasting', 'info');
      return;
    }
    const pasted = cloneScannedPage(copiedPage);
    const insertAt = pages.length === 0 ? 0 : Math.min(pages.length, selectedIdx + 1);
    setPages((prev) => {
      const next = [...prev];
      next.splice(insertAt, 0, pasted);
      return next;
    });
    setSelectedIdx(insertAt);
    showToast('Page pasted', 'success');
  };

  const handleApplyAnnotations = (annotations: PageAnnotation[]) => {
    setPages((prev) =>
      prev.map((p, idx) =>
        idx === selectedIdx
          ? {
              ...p,
              annotations,
              annotationSpace: annotations.length > 0 ? 'image' : undefined,
            }
          : p,
      ),
    );
    if (hasSensitiveMarkup(annotations) && ocrText.trim()) {
      setOcrStale(true);
    }
    showToast(
      annotations.length > 0
        ? `Applied ${annotations.length} markup item${annotations.length === 1 ? '' : 's'}`
        : 'Markup cleared',
      'success',
    );
  };

  const handleMove = (direction: 'left' | 'right') => {
    const target = direction === 'left' ? selectedIdx - 1 : selectedIdx + 1;
    if (target < 0 || target >= pages.length) return;
    setPages((prev) => movePage(prev, selectedIdx, direction));
    setSelectedIdx(target);
  };

  const handleRemovePage = () => {
    if (!activePage) return;
    const nextPages = pages.filter((_, idx) => idx !== selectedIdx);
    setPages(nextPages);
    setSelectedIdx(Math.max(0, Math.min(selectedIdx, nextPages.length - 1)));
    if (ocrText.trim()) setOcrStale(true);
    showToast('Page removed', 'info');
  };

  const handleRunOcr = async () => {
    if (pages.length === 0) return;
    const revision = ++ocrRevision.current;
    setOcrRunning(true);
    setOcrStatus('Starting OCR...');
    try {
      const text = await extractTextFromPages(pages, (_pct, status) => {
        if (ocrRevision.current === revision) setOcrStatus(status);
      });
      if (ocrRevision.current !== revision) {
        showToast('Scan changed. Run OCR again to extract the current text.', 'info');
        return;
      }
      if (!text) {
        const hadOldText = Boolean(ocrText.trim());
        setOcrText('');
        setOcrStale(false);
        showToast(
          hadOldText
            ? 'No readable text detected — cleared previous extracted text'
            : 'No readable text detected on these pages',
          'info',
        );
      } else {
        setOcrText(text);
        setOcrStale(false);
        showToast('Extracted text offline (OCR)', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'OCR failed', 'error');
    } finally {
      setOcrRunning(false);
      setOcrStatus('');
    }
  };

  const persistCurrentDocument = (): ScannedDocument => {
    const finalTitle = title.trim() || defaultScanTitle(layout);
    const now = new Date().toISOString();
    const docId = existing?.id ?? `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }

    if (existing) {
      dispatch(
        updateDocument({
          id: existing.id,
          title: finalTitle,
          category,
          layout,
          notes,
          ocrText,
          ocrStale: ocrText.trim() ? ocrStale : false,
          pages,
        }),
      );
    } else {
      dispatch(
        addDocument({
          id: docId,
          title: finalTitle,
          category,
          layout,
          notes,
          ocrText,
          ocrStale: ocrText.trim() ? ocrStale : false,
          pages,
        }),
      );
    }

    return {
      id: docId,
      title: finalTitle,
      category,
      layout,
      notes: notes.trim() || undefined,
      ocrText: ocrText.trim() || undefined,
      ocrStale: ocrText.trim() ? ocrStale : undefined,
      pages,
      isFavorite: existing?.isFavorite ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
  };

  const handleSaveOnly = () => {
    if (pages.length === 0) {
      showToast('Add at least one scanned page first', 'error');
      return;
    }
    const saved = persistCurrentDocument();
    showToast(existing ? 'Document updated' : `Saved “${saved.title}”`, 'success');
    navigation.popTo('ScannerList');
  };

  const handleSaveAndOpenExport = () => {
    if (pages.length === 0) {
      showToast('Add at least one scanned page first', 'error');
      return;
    }
    const saved = persistCurrentDocument();
    setExportSheetDoc(saved);
  };

  const handleExportConfirm = async (
    quality: PdfQuality,
    chosenLayout: DocLayout,
    extra?: PdfExtraOptions,
  ) => {
    if (!exportSheetDoc) return;
    setBusy(true);
    try {
      await exportDocumentAsPdf(exportSheetDoc, { quality, layout: chosenLayout, ...extra });
      setExportSheetDoc(null);
      showToast('Saved & exported PDF', 'success');
      navigation.popTo('ScannerList');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PDF export failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const activeMarkupCount = activePage?.annotations?.length ?? 0;

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: colors.bg }]}
      behavior="padding"
    >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.container,
          { backgroundColor: colors.bg, paddingBottom: spacing.lg },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Sleek Top Inline Title Bar (Adobe Scan style) */}
        <View
          style={[
            styles.titleBar,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <MaterialCommunityIcons name="file-document-edit-outline" size={20} color={colors.primary} />
          <TextInput
            ref={titleInputRef}
            value={title}
            onChangeText={setTitle}
            placeholder="Untitled scan"
            placeholderTextColor={colors.muted}
            style={[styles.titleInput, { color: colors.text }]}
          />
          {title.length > 0 ? (
            <Pressable onPress={() => setTitle('')} hitSlop={8}>
              <MaterialCommunityIcons name="close-circle" size={17} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>

        {/* Dark Studio Preview Stage */}
        <View style={styles.studioStage}>
          {activePage ? (
            <>
              <View style={styles.stageCanvasWrap}>
                <ZoomablePreview label="Zoom scanned page" onOpen={setPreviewZoom}>
                  <PagePreviewImage
                    uri={activePage.uri}
                    filter={activePage.filter}
                    rotation={activePage.rotation}
                    annotations={activePage.annotations}
                    height={320}
                  />
                </ZoomablePreview>

                {/* Floating Page Counter Pill (Top-Left) */}
                <View pointerEvents="none" style={styles.stagePageBadge}>
                  <AppText size={11} bold color="#FFFFFF">
                    {layout === 'idCard' && pages.length <= 2
                      ? selectedIdx === 0
                        ? 'Front Side'
                        : 'Back Side'
                      : `${selectedIdx + 1} / ${pages.length}`}
                  </AppText>
                </View>

                {/* Floating Delete Page Icon (Top-Right) */}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Delete Page"
                  onPress={handleRemovePage}
                  hitSlop={8}
                  style={({ pressed }) => [styles.stageDeleteBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="trash-can-outline" size={18} color="#FCA5A5" />
                </Pressable>
              </View>

              {/* Inline Studio Filter Bar (toggled from Filters tool) */}
              {filtersOpen ? (
                <View style={styles.studioFilterRow}>
                  <View style={styles.chipWrap}>
                    {SCAN_FILTERS.map((f) => {
                      const active = activePage.filter === f.id;
                      return (
                        <Pressable
                          key={f.id}
                          accessibilityRole="button"
                          onPress={() => handleSetFilter(f.id)}
                          style={({ pressed }) => [
                            styles.studioChip,
                            active ? styles.studioChipActive : styles.studioChipIdle,
                            pressed && styles.pressed,
                          ]}
                        >
                          <MaterialCommunityIcons
                            name={f.icon}
                            size={14}
                            color={active ? '#FFFFFF' : '#CBD5E1'}
                          />
                          <AppText size={12} semibold color={active ? '#FFFFFF' : '#CBD5E1'}>
                            {f.label}
                          </AppText>
                        </Pressable>
                      );
                    })}
                  </View>
                  {pages.length > 1 ? (
                    <Pressable onPress={handleApplyFilterAll} hitSlop={6}>
                      <AppText size={11} bold color="#C4B5FD">
                        Apply to all pages
                      </AppText>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}

              {/* Legacy markup alignment notice for pre-v2.3 marked pages */}
              {pageNeedsLegacyMarkupReview(activePage) ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setMarkupOpen(true)}
                  style={styles.legacyNotice}
                >
                  <MaterialCommunityIcons name="alert-outline" size={15} color="#FDE68A" />
                  <AppText size={11} semibold color="#FEF3C7" style={styles.flex}>
                    Older markup found — tap Markup to verify placement before exporting.
                  </AppText>
                </Pressable>
              ) : null}

              {/* Adobe-style Horizontal Dark Scanner Toolbar */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.studioToolbar}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Retake page"
                  onPress={() => void handleRetakePage()}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="camera-retake-outline" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Retake
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Crop and straighten page"
                  onPress={() => setCropOpen(true)}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="crop" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Crop
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Rotate page"
                  onPress={() => void handleRotate()}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="rotate-right" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Rotate
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Extract and edit text with OCR"
                  disabled={ocrRunning}
                  onPress={() => void handleRunOcr()}
                  style={({ pressed }) => [
                    styles.toolBtn,
                    Boolean(ocrText) && styles.toolBtnActive,
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialCommunityIcons
                    name="square-edit-outline"
                    size={22}
                    color={ocrText ? '#FFFFFF' : '#E2E8F0'}
                  />
                  <AppText
                    size={11}
                    semibold
                    color={ocrText ? '#FFFFFF' : '#CBD5E1'}
                    numberOfLines={1}
                  >
                    {ocrRunning ? ocrStatus || 'Reading…' : 'Edit text'}
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Filters"
                  onPress={() => setFiltersOpen((v) => !v)}
                  style={({ pressed }) => [
                    styles.toolBtn,
                    (filtersOpen || activePage.filter !== 'original') && styles.toolBtnActive,
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialCommunityIcons
                    name="checkbox-multiple-blank-circle-outline"
                    size={22}
                    color={filtersOpen || activePage.filter !== 'original' ? '#FFFFFF' : '#E2E8F0'}
                  />
                  <AppText
                    size={11}
                    semibold
                    color={filtersOpen || activePage.filter !== 'original' ? '#FFFFFF' : '#CBD5E1'}
                    numberOfLines={1}
                  >
                    Filters
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Adjust brightness and contrast"
                  onPress={() => setAdjustOpen(true)}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="brightness-6" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Adjust
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    activeMarkupCount > 0
                      ? `Sign or redact, ${activeMarkupCount} markup added`
                      : 'Sign or redact'
                  }
                  onPress={() => setMarkupOpen(true)}
                  style={({ pressed }) => [
                    styles.toolBtn,
                    activeMarkupCount > 0 && styles.toolBtnActive,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.toolIconBadgeWrap}>
                    <MaterialCommunityIcons
                      name="gesture"
                      size={22}
                      color={activeMarkupCount > 0 ? '#FFFFFF' : '#E2E8F0'}
                    />
                    {activeMarkupCount > 0 ? (
                      <View style={[styles.dockCountBadge, { backgroundColor: '#130F21' }]}>
                        <AppText size={9} bold color="#FFFFFF">
                          {activeMarkupCount}
                        </AppText>
                      </View>
                    ) : null}
                  </View>
                  <AppText
                    size={11}
                    semibold
                    color={activeMarkupCount > 0 ? '#FFFFFF' : '#CBD5E1'}
                    numberOfLines={1}
                  >
                    Markup
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Rename document"
                  onPress={() => {
                    scrollRef.current?.scrollTo({ y: 0, animated: true });
                    titleInputRef.current?.focus();
                  }}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="pencil-outline" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Rename
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Duplicate page"
                  onPress={handleDuplicatePage}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="content-duplicate" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Duplicate
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Copy page"
                  onPress={handleCopyPage}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="content-copy" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Copy
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Paste page"
                  disabled={!copiedPage}
                  onPress={handlePastePage}
                  style={({ pressed }) => [
                    styles.toolBtn,
                    copiedPage ? styles.toolBtnActive : styles.dockDisabled,
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialCommunityIcons
                    name="content-paste"
                    size={22}
                    color={copiedPage ? '#FFFFFF' : '#E2E8F0'}
                  />
                  <AppText
                    size={11}
                    semibold
                    color={copiedPage ? '#FFFFFF' : '#CBD5E1'}
                    numberOfLines={1}
                  >
                    Paste
                  </AppText>
                </Pressable>

                {pages.length > 1 ? (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Move page left"
                      disabled={selectedIdx === 0}
                      onPress={() => handleMove('left')}
                      style={({ pressed }) => [
                        styles.toolBtn,
                        selectedIdx === 0 && styles.dockDisabled,
                        pressed && styles.pressed,
                      ]}
                    >
                      <MaterialCommunityIcons name="arrow-left" size={22} color="#E2E8F0" />
                      <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                        Left
                      </AppText>
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Move page right"
                      disabled={selectedIdx >= pages.length - 1}
                      onPress={() => handleMove('right')}
                      style={({ pressed }) => [
                        styles.toolBtn,
                        selectedIdx >= pages.length - 1 && styles.dockDisabled,
                        pressed && styles.pressed,
                      ]}
                    >
                      <MaterialCommunityIcons name="arrow-right" size={22} color="#E2E8F0" />
                      <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                        Right
                      </AppText>
                    </Pressable>
                  </>
                ) : null}
              </ScrollView>

              {/* Studio Filmstrip + Quick Add Tiles */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.thumbStrip}
              >
                {pages.map((p, idx) => (
                  <Pressable
                    key={p.id}
                    onPress={() => setSelectedIdx(idx)}
                    style={[
                      styles.thumbItem,
                      {
                        borderColor: idx === selectedIdx ? '#A78BFA' : 'rgba(255,255,255,0.18)',
                        borderWidth: idx === selectedIdx ? 2 : 1,
                      },
                    ]}
                  >
                    <Image source={{ uri: p.uri }} style={styles.thumbImg} />
                    <View style={[styles.thumbNum, { backgroundColor: colors.primary }]}>
                      <AppText size={10} bold color="#FFFFFF">
                        {layout === 'idCard' && idx < 2 ? (idx === 0 ? 'F' : 'B') : idx + 1}
                      </AppText>
                    </View>
                  </Pressable>
                ))}

                {Platform.OS !== 'web' ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void handleAddPages('camera')}
                    style={({ pressed }) => [styles.filmAddTile, pressed && styles.pressed]}
                  >
                    <MaterialCommunityIcons name="camera-plus-outline" size={20} color="#E9D5FF" />
                    <AppText size={10} bold color="#E9D5FF">
                      {isAutoCornerScannerAvailable() ? 'Scan' : 'Camera'}
                    </AppText>
                  </Pressable>
                ) : null}

                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleAddPages('library')}
                  style={({ pressed }) => [styles.filmAddTile, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="image-plus" size={20} color="#E9D5FF" />
                  <AppText size={10} bold color="#E9D5FF">
                    Gallery
                  </AppText>
                </Pressable>
              </ScrollView>
            </>
          ) : (
            <View style={styles.emptyStage}>
              <View style={styles.emptyIconRing}>
                <MaterialCommunityIcons
                  name={layout === 'idCard' ? 'card-account-details-outline' : 'line-scan'}
                  size={34}
                  color="#C4B5FD"
                />
              </View>
              <AppText bold size={16} color="#FFFFFF">
                {layout === 'idCard' ? 'Scan Front & Back' : 'Ready to Scan'}
              </AppText>
              <View style={styles.emptyActionRow}>
                {Platform.OS !== 'web' ? (
                  <AppButton
                    label={isAutoCornerScannerAvailable() ? 'Scan' : 'Camera'}
                    icon="camera-plus-outline"
                    onPress={() => void handleAddPages('camera')}
                    style={styles.flex}
                  />
                ) : null}
                <AppButton
                  label="Gallery"
                  icon="image-multiple-outline"
                  variant="secondary"
                  onPress={() => void handleAddPages('library')}
                  style={styles.flex}
                />
                {copiedPage ? (
                  <AppButton
                    label="Paste"
                    icon="content-paste"
                    variant="secondary"
                    onPress={handlePastePage}
                    style={styles.flex}
                  />
                ) : null}
              </View>
            </View>
          )}
        </View>

        {/* Compact Category, Layout & Extracted Text Card */}
        <Card style={styles.metaCard}>
          <View style={styles.metaBlock}>
            <AppText size={11} bold color={colors.muted} style={styles.kicker}>
              CATEGORY
            </AppText>
            <View style={styles.chipWrap}>
              {DOC_CATEGORIES.map((cat) => (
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

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          <View style={styles.metaBlock}>
            <AppText size={11} bold color={colors.muted} style={styles.kicker}>
              LAYOUT
            </AppText>
            <View style={styles.chipWrap}>
              <Chip
                label="Standard"
                icon="file-document-outline"
                active={layout === 'standard'}
                onPress={() => setLayout('standard')}
              />
              <Chip
                label="ID Card"
                icon="card-account-details-outline"
                active={layout === 'idCard'}
                onPress={() => setLayout('idCard')}
              />
            </View>
          </View>

          {ocrText ? (
            <>
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              <View style={styles.metaBlock}>
                <AppText size={11} bold color={colors.muted} style={styles.kicker}>
                  EXTRACTED TEXT
                </AppText>
                {ocrStale ? (
                  <View style={[styles.staleOcrBanner, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    <MaterialCommunityIcons name="alert-outline" size={15} color="#D97706" />
                    <AppText size={11} color={colors.muted} style={styles.flex}>
                      This draft is hidden from search and exports. Run OCR again or review it below.
                    </AppText>
                  </View>
                ) : null}
                <TextInput
                  value={ocrText}
                  onChangeText={(val) => {
                    ocrRevision.current += 1;
                    setOcrText(val);
                  }}
                  multiline
                  numberOfLines={3}
                  style={[
                    styles.input,
                    styles.multiline,
                    {
                      backgroundColor: colors.inputBg,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                />
                {ocrStale ? (
                  <AppButton
                    label="Confirm reviewed text"
                    variant="secondary"
                    disabled={ocrRunning}
                    onPress={() => setOcrStale(false)}
                  />
                ) : null}
              </View>
            </>
          ) : null}
        </Card>
      </ScrollView>

      {/* Sticky Bottom Studio Action Bar — always 1 tap away */}
      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: colors.card,
            borderTopColor: colors.border,
            paddingBottom: stickyFooterPadding,
          },
        ]}
      >
        <AppButton
          label="Export"
          icon="export-variant"
          variant="secondary"
          onPress={handleSaveAndOpenExport}
          disabled={busy || pages.length === 0}
          style={styles.flex}
        />
        <AppButton
          label="Save"
          icon="content-save-outline"
          onPress={handleSaveOnly}
          disabled={busy || pages.length === 0}
          style={styles.flex}
        />
      </View>

      {previewZoom && pages.length > 0 && (
        <ImageLightboxModal
          keepZoomBetweenImages
          visible
          title="Scanned pages"
          images={pages.map((page) => ({ uri: page.uri, rotation: page.rotation }))}
          initialIndex={selectedIdx}
          renderImage={(pageIndex, size) => (
            <PagePreviewImage {...pages[pageIndex]} height={size.height} frameWidth={size.width} />
          )}
          initialZoom={previewZoom}
          onClose={() => setPreviewZoom(null)}
        />
      )}

      <PageMarkupModal
        visible={markupOpen}
        page={activePage}
        savedSignatureSvg={savedSignatureSvg}
        onSaveSignatureTemplate={(svg) => {
          dispatch(setSavedSignatureSvg(svg));
          showToast('Signature saved for reuse', 'success');
        }}
        onApplyAnnotations={handleApplyAnnotations}
        onClose={() => setMarkupOpen(false)}
      />

      <CropStraightenModal
        visible={cropOpen}
        page={activePage}
        onApplyUri={handleApplyCroppedUri}
        onClose={() => setCropOpen(false)}
      />

      <AdjustPageModal
        visible={adjustOpen}
        page={activePage}
        onApplyUri={handleApplyAdjustedUri}
        onClose={() => setAdjustOpen(false)}
      />

      <ExportPdfSheet
        visible={exportSheetDoc !== null}
        doc={exportSheetDoc}
        busy={busy}
        onClose={() => {
          setExportSheetDoc(null);
        }}
        onExport={(quality, chosenLayout, extra) =>
          void handleExportConfirm(quality, chosenLayout, extra)
        }
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: spacing.md, gap: 12, flexGrow: 1 },
  pressed: { opacity: 0.78 },
  titleBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 12 : 8,
  },
  titleInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
  },
  studioStage: {
    backgroundColor: '#130F21',
    borderRadius: radius.xl,
    padding: 12,
    gap: 12,
  },
  stageCanvasWrap: {
    position: 'relative',
  },
  stagePageBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(15, 11, 28, 0.78)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  stageDeleteBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(15, 11, 28, 0.78)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  studioFilterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  studioChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  studioChipActive: {
    backgroundColor: '#7C3AED',
  },
  studioChipIdle: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  legacyNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.md,
    backgroundColor: 'rgba(217, 119, 6, 0.24)',
    borderWidth: 1,
    borderColor: 'rgba(251, 191, 36, 0.45)',
  },
  staleOcrBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  studioToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  toolBtn: {
    minWidth: 60,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  toolBtnActive: {
    backgroundColor: '#7C3AED',
  },
  toolIconBadgeWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbStrip: { gap: 8, paddingTop: 2 },
  thumbItem: {
    width: 54,
    height: 70,
    borderRadius: radius.sm,
    overflow: 'hidden',
    position: 'relative',
  },
  thumbImg: { width: '100%', height: '100%' },
  thumbNum: {
    position: 'absolute',
    bottom: 3,
    right: 3,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  filmAddTile: {
    width: 54,
    height: 70,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(216, 180, 254, 0.45)',
    backgroundColor: 'rgba(124, 58, 237, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  emptyStage: {
    paddingVertical: 32,
    paddingHorizontal: 12,
    alignItems: 'center',
    gap: 14,
  },
  emptyIconRing: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(124, 58, 237, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyActionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    width: '100%',
    marginTop: 4,
  },
  dockCard: {
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  dockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    gap: 4,
  },
  dockItem: {
    flex: 1,
    alignItems: 'center',
    gap: 5,
  },
  dockDisabled: {
    opacity: 0.35,
  },
  dockIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  dockCountBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaCard: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 12,
  },
  metaBlock: {
    gap: 8,
  },
  kicker: {
    letterSpacing: 0.9,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs + 2 },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
  stickyFooter: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    borderTopWidth: 1,
  },
});
