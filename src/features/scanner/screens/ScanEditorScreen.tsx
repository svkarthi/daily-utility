import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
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
import { AppButton, AppText, Card, Chip, useBottomInset } from '@core/components/ui';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import { setSavedSignatureSvg } from '@core/store/settingsSlice';
import { radius, spacing, useTheme } from '@core/theme';
import ExportPdfSheet from '../components/ExportPdfSheet';
import PageMarkupModal from '../components/PageMarkupModal';
import PagePreviewImage from '../components/PagePreviewImage';
import type { ScannerStackParamList } from '../navigation/types';
import { extractTextFromPages } from '../services/ocrService';
import { exportDocumentAsPdf } from '../services/pdfExportService';
import {
  captureScanPages,
  isAutoCornerScannerAvailable,
  rotateNativeImage90,
  type ScanSource,
} from '../services/scanImageService';
import { addDocument, updateDocument } from '../store/documentsSlice';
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
import { movePage, nextRotation } from '../utils/docUtils';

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
  const bottomInset = useBottomInset();

  const editingId = route.params?.documentId;
  const initialSource = route.params?.initialSource;
  const initialLayout = route.params?.initialLayout;
  const existing = useAppSelector((s) =>
    editingId ? s.documents.items.find((d) => d.id === editingId) : undefined,
  );
  const savedSignatureSvg = useAppSelector((s) => s.settings.savedSignatureSvg);

  const [title, setTitle] = useState(existing?.title ?? '');
  const [layout, setLayout] = useState<DocLayout>(
    existing?.layout ?? initialLayout ?? 'standard',
  );
  const [category, setCategory] = useState<DocCategory>(
    existing?.category ?? (initialLayout === 'idCard' ? 'ids' : 'receipts'),
  );
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [ocrText, setOcrText] = useState(existing?.ocrText ?? '');
  const [pages, setPages] = useState<ScannedPage[]>(existing?.pages ?? []);
  const [selectedIdx, setSelectedIdx] = useState(0);

  const [previewZoom, setPreviewZoom] = useState<PreviewZoom | null>(null);
  const [markupOpen, setMarkupOpen] = useState(false);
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
        if (rotatedUri) {
          return { ...p, uri: rotatedUri, rotation: 0 };
        }
        return { ...p, rotation: nextRotation(p.rotation) };
      }),
    );
    showToast('Rotated 90°', 'info');
  };

  const handleApplyAnnotations = (annotations: PageAnnotation[]) => {
    setPages((prev) =>
      prev.map((p, idx) => (idx === selectedIdx ? { ...p, annotations } : p)),
    );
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
    setPages((prev) => {
      const next = prev.filter((_, idx) => idx !== selectedIdx);
      setSelectedIdx(Math.max(0, Math.min(selectedIdx, next.length - 1)));
      return next;
    });
    showToast('Page removed', 'info');
  };

  const handleRunOcr = async () => {
    if (pages.length === 0) return;
    setOcrRunning(true);
    setOcrStatus('Starting OCR...');
    try {
      const text = await extractTextFromPages(pages, (_pct, status) => setOcrStatus(status));
      if (!text) {
        showToast('No readable text detected on these pages', 'info');
      } else {
        setOcrText(text);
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
    navigation.goBack();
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
      navigation.goBack();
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
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.container,
          { backgroundColor: colors.bg, paddingBottom: bottomInset },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Pages Workspace */}
        <Card style={styles.workspaceCard}>
          <View style={styles.rowBetween}>
            <AppText bold size={15} color={colors.primaryDark}>
              {layout === 'idCard' ? 'ID Card Sides' : 'Scanned Pages'} ({pages.length})
            </AppText>
            {activePage ? (
              <AppText size={12} semibold color={colors.muted}>
                {layout === 'idCard' && pages.length <= 2
                  ? selectedIdx === 0
                    ? 'Front Side'
                    : 'Back Side'
                  : `Page ${selectedIdx + 1} of ${pages.length}`}
              </AppText>
            ) : null}
          </View>

          {activePage ? (
            <>
              <ZoomablePreview label="Zoom scanned page" onOpen={setPreviewZoom}>
                <PagePreviewImage
                  uri={activePage.uri}
                  filter={activePage.filter}
                  rotation={activePage.rotation}
                  annotations={activePage.annotations}
                  height={270}
                />
              </ZoomablePreview>

              {/* Per-page Filter Chips */}
              <View style={styles.filterBlock}>
                <View style={styles.rowBetween}>
                  <AppText size={12} bold color={colors.muted}>
                    ENHANCE FILTER
                  </AppText>
                  {pages.length > 1 ? (
                    <Pressable onPress={handleApplyFilterAll}>
                      <AppText size={12} semibold color={colors.primary}>
                        Apply to all pages
                      </AppText>
                    </Pressable>
                  ) : null}
                </View>
                <View style={styles.chipWrap}>
                  {SCAN_FILTERS.map((f) => (
                    <Chip
                      key={f.id}
                      label={f.label}
                      icon={f.icon}
                      active={activePage.filter === f.id}
                      onPress={() => handleSetFilter(f.id)}
                    />
                  ))}
                </View>
              </View>

              {/* Page Transform, Sign/Redact & Reorder Toolbar */}
              <View style={styles.toolRow}>
                <Pressable
                  onPress={() => setMarkupOpen(true)}
                  style={[styles.toolBtn, { backgroundColor: colors.primaryBg }]}
                >
                  <MaterialCommunityIcons name="draw-pen" size={16} color={colors.primary} />
                  <AppText size={12} bold color={colors.primary}>
                    Sign/Redact{activeMarkupCount > 0 ? ` (${activeMarkupCount})` : ''}
                  </AppText>
                </Pressable>

                <Pressable
                  onPress={() => void handleRotate()}
                  style={[styles.toolBtn, { backgroundColor: colors.surface }]}
                >
                  <MaterialCommunityIcons name="rotate-right" size={16} color={colors.primaryDark} />
                  <AppText size={12} semibold color={colors.primaryDark}>
                    Rotate
                  </AppText>
                </Pressable>

                <Pressable
                  disabled={selectedIdx === 0}
                  onPress={() => handleMove('left')}
                  style={[
                    styles.toolBtn,
                    { backgroundColor: colors.surface, opacity: selectedIdx === 0 ? 0.4 : 1 },
                  ]}
                >
                  <MaterialCommunityIcons name="arrow-left" size={16} color={colors.primaryDark} />
                </Pressable>

                <Pressable
                  disabled={selectedIdx >= pages.length - 1}
                  onPress={() => handleMove('right')}
                  style={[
                    styles.toolBtn,
                    {
                      backgroundColor: colors.surface,
                      opacity: selectedIdx >= pages.length - 1 ? 0.4 : 1,
                    },
                  ]}
                >
                  <MaterialCommunityIcons name="arrow-right" size={16} color={colors.primaryDark} />
                </Pressable>
              </View>

              {/* Delete page — given its own row so it's easy to tap and won't be missed */}
              <Pressable
                onPress={handleRemovePage}
                style={[
                  styles.deleteRow,
                  { backgroundColor: colors.dangerBg },
                ]}
              >
                <MaterialCommunityIcons name="trash-can-outline" size={18} color={colors.danger} />
                <AppText size={12} semibold color={colors.danger}>
                  Delete Page
                </AppText>
              </Pressable>

              {/* Multi-Page Thumbnail Strip */}
              {pages.length > 1 ? (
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
                          borderColor: idx === selectedIdx ? colors.primary : colors.border,
                          borderWidth: idx === selectedIdx ? 2 : 1,
                        },
                      ]}
                    >
                      <Image source={{ uri: p.uri }} style={styles.thumbImg} />
                      <View style={[styles.thumbNum, { backgroundColor: colors.heroBg }]}>
                        <AppText size={10} bold color="#FFFFFF">
                          {layout === 'idCard' && idx < 2 ? (idx === 0 ? 'F' : 'B') : idx + 1}
                        </AppText>
                      </View>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : null}
            </>
          ) : (
            <View
              style={[
                styles.emptyDrop,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <MaterialCommunityIcons
                name={layout === 'idCard' ? 'card-account-details-outline' : 'file-document-plus-outline'}
                size={34}
                color={colors.primary}
              />
              <AppText semibold size={14} color={colors.primaryDark}>
                {layout === 'idCard'
                  ? 'Scan Front & Back of your ID card'
                  : 'Add one or more pages to scan'}
              </AppText>
              <AppText size={12} color={colors.muted}>
                {layout === 'idCard'
                  ? 'Both sides will be placed cleanly on a single A4 PDF sheet.'
                  : 'Use Camera for auto edge detection or Gallery for multi-page imports.'}
              </AppText>
            </View>
          )}

          <View style={styles.addPageRow}>
            {Platform.OS !== 'web' ? (
              <AppButton
                label={isAutoCornerScannerAvailable() ? 'Auto Scan Pages' : 'Add Camera Page'}
                icon="camera-plus-outline"
                variant="secondary"
                onPress={() => void handleAddPages('camera')}
                style={styles.flex}
              />
            ) : null}
            <AppButton
              label="Add From Gallery"
              icon="image-multiple-outline"
              variant="secondary"
              onPress={() => void handleAddPages('library')}
              style={styles.flex}
            />
          </View>
        </Card>

        {/* Document Metadata, Layout & On-Device OCR */}
        <Card style={styles.formCard}>
          <View style={styles.field}>
            <AppText size={13} bold color={colors.primaryDark}>
              PDF Page Layout
            </AppText>
            <View style={styles.chipWrap}>
              <Chip
                label="Standard (1 per page)"
                icon="file-document-outline"
                active={layout === 'standard'}
                onPress={() => setLayout('standard')}
              />
              <Chip
                label="ID Card (Front + Back on 1)"
                icon="card-account-details-outline"
                active={layout === 'idCard'}
                onPress={() => setLayout('idCard')}
              />
            </View>
          </View>

          <View style={styles.field}>
            <AppText size={13} bold color={colors.primaryDark}>
              Title
            </AppText>
            <TextInput
              value={title}
              onChangeText={setTitle}
              style={[
                styles.input,
                { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
              ]}
            />
          </View>

          <View style={styles.field}>
            <AppText size={13} bold color={colors.primaryDark}>
              Category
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

          <View style={styles.field}>
            <View style={styles.rowBetween}>
              <AppText size={13} bold color={colors.primaryDark}>
                Extracted Text
              </AppText>
              <Pressable
                disabled={ocrRunning || pages.length === 0}
                onPress={() => void handleRunOcr()}
              >
                <AppText size={12} bold color={colors.primary}>
                  {ocrRunning ? ocrStatus || 'Reading...' : 'Extract'}
                </AppText>
              </Pressable>
            </View>
            {ocrText ? (
              <TextInput
                value={ocrText}
                onChangeText={setOcrText}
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
            ) : null}
          </View>
        </Card>

        <View style={styles.saveStack}>
          <AppButton
            label={existing ? 'Save Changes' : 'Save Document'}
            icon="content-save-outline"
            onPress={handleSaveOnly}
            disabled={busy || pages.length === 0}
          />
          <AppButton
            label="Save & Export"
            icon="export-variant"
            variant="secondary"
            onPress={handleSaveAndOpenExport}
            disabled={busy || pages.length === 0}
          />
        </View>
      </ScrollView>

      {previewZoom && pages.length > 0 && (
        <ImageLightboxModal
          keepZoomBetweenImages
          visible
          title="Scanned pages"
          images={pages.map((page) => ({ uri: page.uri }))}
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

      <ExportPdfSheet
        visible={exportSheetDoc !== null}
        doc={exportSheetDoc}
        busy={busy}
        onClose={() => {
          setExportSheetDoc(null);
          navigation.goBack();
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
  container: { padding: spacing.md, gap: spacing.md, flexGrow: 1 },
  workspaceCard: { gap: spacing.sm + 4 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  filterBlock: { gap: 6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs + 2 },
  toolRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs + 2,
  },
  toolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.sm,
  },
  deleteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: radius.sm,
    marginTop: spacing.xs,
  },
  thumbStrip: { gap: spacing.sm, paddingVertical: 4 },
  thumbItem: {
    width: 58,
    height: 74,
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
  emptyDrop: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: radius.md,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    gap: 6,
  },
  addPageRow: { flexDirection: 'row', gap: spacing.sm },
  formCard: { gap: spacing.md },
  field: { gap: 6 },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
  saveStack: { gap: spacing.sm },
});
