import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { useStore } from 'react-redux';
import type { RootState } from '@core/store';
import { Platform, Pressable, ScrollView, Share, StyleSheet, TextInput, View } from 'react-native';

import { ActionStrip } from '@core/components/ActionStrip';
import { BottomSheetModal, ConfirmSheet } from '@core/components/BottomSheetModal';
import { ImageLightboxModal } from '@core/components/ImageLightboxModal';
import { ZoomablePreview, type PreviewZoom } from '@core/components/ZoomablePreview';
import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText, Card, IconBadge, useBottomInset } from '@core/components/ui';
import type { RootStackParamList } from '@core/navigation/types';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import { radius, spacing, useTheme } from '@core/theme';
import { addPdfFile } from '../../pdfreader/store/pdfFilesSlice';
import { formatSavedDate } from '../../places/utils/maps';
import ExportPdfSheet from '../components/ExportPdfSheet';
import PagePreviewImage from '../components/PagePreviewImage';
import type { ScannerStackParamList } from '../navigation/types';
import { extractTextFromPages } from '../services/ocrService';
import { exportPageAsImage, saveDocumentImagesToGallery } from '../services/imageExportService';
import { pageNeedsLegacyMarkupReview } from '../services/pageRenderService';
import { exportDocumentAsPdf, saveScannedDocToPdfReader } from '../services/pdfExportService';
import {
  copyPageToClipboard,
  deleteDocument,
  duplicateDocument,
  renameDocument,
  setDocumentOcrText,
  toggleDocumentFavorite,
} from '../store/documentsSlice';
import {
  getDocCategoryMeta,
  getDocumentContentRevision,
  type DocLayout,
  type PdfExtraOptions,
  type PdfQuality,
} from '../types';
import { getSafeDocumentOcrText } from '../utils/docUtils';

export default function DocumentDetailScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<ScannerStackParamList>>();
  const route = useRoute<RouteProp<ScannerStackParamList, 'DocumentDetail'>>();
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const { colors, isDark } = useTheme();
  const { showToast } = useToast();
  const bottomInset = useBottomInset();

  const doc = useAppSelector((s) =>
    s.documents.items.find((d) => d.id === route.params.documentId),
  );
  const [exportSheetOpen, setExportSheetOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [openingPdfReader, setOpeningPdfReader] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [lightboxSelection, setLightboxSelection] = useState<{ index: number; zoom: PreviewZoom } | null>(null);

  if (!doc) {
    return (
      <View style={[styles.missingWrap, { backgroundColor: colors.bg }]}>
        <AppText bold size={16} color={colors.primaryDark}>
          Document not found
        </AppText>
        <AppButton label="Back to Doc Scanner" onPress={() => navigation.popTo('ScannerList')} />
      </View>
    );
  }

  const cat = getDocCategoryMeta(doc.category);
  const catBg = isDark ? cat.darkTintBg : cat.tintBg;
  const safeOcrText = getSafeDocumentOcrText(doc);

  const handleToggleFavorite = () => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    dispatch(toggleDocumentFavorite(doc.id));
    showToast(doc.isFavorite ? 'Removed from favorites' : 'Added to favorites ★', 'info');
  };

  const handleOpenInPdfReader = async () => {
    setOpeningPdfReader(true);
    try {
      const created = await saveScannedDocToPdfReader(doc);
      const id = `scan_pdf_${doc.id}`;
      dispatch(
        addPdfFile({
          ...created,
          id,
          sourceScanUpdatedAt: getDocumentContentRevision(doc),
          extractedPreview: safeOcrText?.slice(0, 1200),
        }),
      );
      showToast('Opened in PDF Reader', 'success');
      const rootNav = navigation.getParent<NativeStackNavigationProp<RootStackParamList>>();
      rootNav?.navigate('PdfReader', {
        screen: 'PdfViewer',
        params: { pdfId: id },
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not open in PDF Reader', 'error');
    } finally {
      setOpeningPdfReader(false);
    }
  };

  const handleRunExport = async (
    quality: PdfQuality,
    layout: DocLayout,
    extra?: PdfExtraOptions,
  ) => {
    setExporting(true);
    try {
      await exportDocumentAsPdf(doc, { quality, layout, ...extra });
      setExportSheetOpen(false);
      showToast('PDF ready to share', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PDF export failed', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleQuickSharePageJpg = async (index: number) => {
    const page = doc.pages[index];
    if (!page) return;
    try {
      await exportPageAsImage(doc.title, page, index, { format: 'jpeg', quality: 'high' });
      if (Platform.OS === 'web') {
        showToast(`Downloaded Page ${index + 1} as JPG`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not share image', 'error');
    }
  };

  const handleQuickSavePageGallery = async (index: number) => {
    try {
      await saveDocumentImagesToGallery(doc, {
        format: 'jpeg',
        quality: 'high',
        pageIndex: index,
      });
      showToast(
        Platform.OS === 'web'
          ? `Downloaded Page ${index + 1} as JPG`
          : `Saved Page ${index + 1} to Gallery`,
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save to Gallery', 'error');
    }
  };

  const handleRunOcr = async () => {
    setOcrBusy(true);
    try {
      const text = await extractTextFromPages(doc.pages);
      if (store.getState().documents.items.find((item) => item.id === doc.id) !== doc) {
        showToast('Document changed. Run OCR again to refresh the text.', 'info');
        return;
      }
      if (!text) {
        const hadOld = Boolean(doc.ocrText?.trim());
        if (hadOld) {
          dispatch(setDocumentOcrText({ id: doc.id, ocrText: '' }));
        }
        showToast(
          hadOld
            ? 'No readable text detected — cleared previous extracted text'
            : 'No readable text detected on these pages',
          'info',
        );
      } else {
        dispatch(setDocumentOcrText({ id: doc.id, ocrText: text }));
        showToast('Text extracted & indexed for search', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'OCR failed', 'error');
    } finally {
      setOcrBusy(false);
    }
  };

  const handleCopyOcrText = async () => {
    if (!safeOcrText) return;
    await Clipboard.setStringAsync(safeOcrText);
    showToast('Copied extracted text to clipboard', 'success');
  };

  const handleShareOcrText = async () => {
    if (!safeOcrText) return;
    try {
      await Share.share({ title: doc.title, message: safeOcrText });
    } catch {
      showToast('Share unavailable', 'info');
    }
  };

  const handleConfirmDelete = () => {
    setConfirmDeleteOpen(false);
    dispatch(deleteDocument(doc.id));
    showToast(`Deleted “${doc.title}”`, 'info');
    navigation.popTo('ScannerList');
  };

  const handleOpenRename = () => {
    setRenameDraft(doc.title);
    setRenameOpen(true);
  };

  const handleConfirmRename = () => {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      showToast('Enter a document name', 'error');
      return;
    }
    dispatch(renameDocument({ id: doc.id, title: trimmed }));
    setRenameOpen(false);
    showToast(`Renamed to “${trimmed}”`, 'success');
  };

  const handleDuplicateDoc = () => {
    const newId = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    dispatch(duplicateDocument({ id: doc.id, newId }));
    showToast(`Duplicated “${doc.title}”`, 'success');
    navigation.replace('DocumentDetail', { documentId: newId });
  };

  const handleCopyPage = (index: number) => {
    const page = doc.pages[index];
    if (!page) return;
    dispatch(copyPageToClipboard(page));
    showToast(`Copied Page ${index + 1} — open any scan to Paste`, 'success');
  };

  return (
    <ScrollView
      contentContainerStyle={[
        styles.container,
        { backgroundColor: colors.bg, paddingBottom: bottomInset },
      ]}
    >
      <Card style={styles.headerCard}>
        <View style={styles.topRow}>
          <IconBadge icon={cat.icon} color={cat.tint} bg={catBg} size={50} />
          <View style={styles.flex}>
            <AppText bold size={20} color={colors.primaryDark}>
              {doc.title}
            </AppText>
            <View style={styles.metaRow}>
              <View style={[styles.catBadge, { backgroundColor: catBg }]}>
                <AppText size={12} semibold color={cat.tint}>
                  {cat.label}
                </AppText>
              </View>
              {doc.layout === 'idCard' ? (
                <View style={[styles.catBadge, { backgroundColor: colors.primaryBg }]}>
                  <AppText size={11} bold color={colors.primary}>
                    ID Card 2-in-1
                  </AppText>
                </View>
              ) : null}
              <AppText size={12} color={colors.muted}>
                {doc.pages.length} {doc.pages.length === 1 ? 'page' : 'pages'} ·{' '}
                {formatSavedDate(doc.createdAt)}
              </AppText>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={doc.isFavorite ? 'Remove favorite' : 'Add favorite'}
            onPress={handleToggleFavorite}
            hitSlop={10}
          >
            <MaterialCommunityIcons
              name={doc.isFavorite ? 'star' : 'star-outline'}
              size={28}
              color={doc.isFavorite ? '#F59E0B' : colors.muted}
            />
          </Pressable>
        </View>

        {doc.notes ? (
          <View style={[styles.notesBox, { backgroundColor: colors.surface }]}>
            <MaterialCommunityIcons name="note-text-outline" size={16} color={colors.primary} />
            <AppText size={13} color={colors.text} style={styles.flex}>
              {doc.notes}
            </AppText>
          </View>
        ) : null}

        {doc.pages.some(pageNeedsLegacyMarkupReview) ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => navigation.navigate('ScanEditor', { documentId: doc.id })}
            style={[styles.notesBox, { backgroundColor: colors.surface }]}
          >
            <MaterialCommunityIcons name="alert-outline" size={16} color="#D97706" />
            <AppText size={12} color={colors.text} style={styles.flex}>
              Older markup detected — tap Edit → Markup to confirm redaction placement before exporting.
            </AppText>
          </Pressable>
        ) : null}

        <AppButton
          label="Export"
          icon="export-variant"
          onPress={() => setExportSheetOpen(true)}
        />

        <ActionStrip
          items={[
            {
              id: 'pdf-reader',
              label: openingPdfReader ? 'Opening...' : 'PDF Reader',
              icon: 'file-pdf-box',
              disabled: openingPdfReader,
              onPress: () => void handleOpenInPdfReader(),
            },
            {
              id: 'edit',
              label: 'Edit',
              icon: 'draw-pen',
              onPress: () => navigation.navigate('ScanEditor', { documentId: doc.id }),
            },
            {
              id: 'rename',
              label: 'Rename',
              icon: 'pencil-outline',
              onPress: handleOpenRename,
            },
          ]}
        />

        <ActionStrip
          items={[
            {
              id: 'ocr',
              label: ocrBusy ? 'Reading...' : 'Extract',
              icon: 'text-recognition',
              disabled: ocrBusy,
              onPress: () => void handleRunOcr(),
            },
            {
              id: 'duplicate',
              label: 'Duplicate',
              icon: 'content-duplicate',
              onPress: handleDuplicateDoc,
            },
            {
              id: 'delete',
              label: 'Delete',
              icon: 'trash-can-outline',
              danger: true,
              onPress: () => setConfirmDeleteOpen(true),
            },
          ]}
        />
      </Card>

      {/* Extracted Text Card (suppressed when stale or unreviewed on redacted pages) */}
      {doc.ocrText && !safeOcrText ? (
        <Card style={styles.ocrCard}>
          <View style={styles.ocrTitleRow}>
            <MaterialCommunityIcons name="alert-outline" size={20} color="#D97706" />
            <AppText bold size={14} color={colors.primaryDark}>
              Extracted Text Hidden
            </AppText>
          </View>
          <AppText size={12} color={colors.muted}>
            Pages were edited or redacted after OCR ran. Tap Extract to refresh text from the updated pages, or open Edit to review.
          </AppText>
        </Card>
      ) : safeOcrText ? (
        <Card style={styles.ocrCard}>
          <View style={styles.rowBetween}>
            <View style={styles.ocrTitleRow}>
              <MaterialCommunityIcons name="text-recognition" size={20} color={colors.primary} />
              <AppText bold size={15} color={colors.primaryDark}>
                Extracted Text
              </AppText>
            </View>
            <View style={styles.chipRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Copy extracted text"
                onPress={() => void handleCopyOcrText()}
                style={[styles.copyPill, { backgroundColor: colors.primaryBg }]}
              >
                <MaterialCommunityIcons name="content-copy" size={14} color={colors.primary} />
                <AppText size={12} bold color={colors.primary}>
                  Copy
                </AppText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Share extracted text"
                onPress={() => void handleShareOcrText()}
                style={[styles.copyPill, { backgroundColor: colors.surface }]}
              >
                <MaterialCommunityIcons
                  name="share-variant-outline"
                  size={14}
                  color={colors.primaryDark}
                />
                <AppText size={12} semibold color={colors.primaryDark}>
                  Share
                </AppText>
              </Pressable>
            </View>
          </View>
          <View style={[styles.ocrBox, { backgroundColor: colors.surface }]}>
            <AppText size={13} color={colors.text} selectable>
              {doc.ocrText}
            </AppText>
          </View>
        </Card>
      ) : null}

      {/* Full Page Viewer (Dark Studio Stage matching Scan Editor) */}
      <View style={styles.pagesSection}>
        <AppText size={12} bold color={colors.muted}>
          {doc.layout === 'idCard' ? 'ID CARD SIDES' : 'PAGES'} ({doc.pages.length})
        </AppText>
        {doc.pages.map((page, index) => (
          <View key={page.id} style={styles.pageStudioCard}>
            <View style={styles.pageStageWrap}>
              <ZoomablePreview
                label={`Zoom scanned page ${index + 1}`}
                onOpen={(zoom) => setLightboxSelection({ index, zoom })}
              >
                <PagePreviewImage
                  uri={page.uri}
                  filter={page.filter}
                  rotation={page.rotation}
                  annotations={page.annotations}
                  height={340}
                />
              </ZoomablePreview>

              {/* Floating Top-Left Page Pill */}
              <View pointerEvents="none" style={styles.stageTopLeftBadge}>
                <AppText size={11} bold color="#FFFFFF">
                  {doc.layout === 'idCard' && index < 2
                    ? index === 0
                      ? 'Front Side'
                      : 'Back Side'
                    : `Page ${index + 1} of ${doc.pages.length}`}
                </AppText>
              </View>

              {/* Floating Top-Right Filter / Markup Pills */}
              <View pointerEvents="none" style={styles.stageTopRightRow}>
                {page.annotations && page.annotations.length > 0 ? (
                  <View style={styles.stageAccentPill}>
                    <MaterialCommunityIcons name="draw-pen" size={11} color="#E9D5FF" />
                    <AppText size={10} bold color="#E9D5FF">
                      {page.annotations.length}
                    </AppText>
                  </View>
                ) : null}
                <View style={styles.stageFilterPill}>
                  <AppText size={10} semibold color="#E2E8F0">
                    {page.filter === 'document'
                      ? 'Enhance'
                      : page.filter === 'bw'
                        ? 'B&W'
                        : 'Original'}
                  </AppText>
                </View>
              </View>
            </View>

            <View style={styles.pageFooter}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Copy page ${index + 1}`}
                onPress={() => handleCopyPage(index)}
                style={({ pressed }) => [styles.studioSecondaryPill, pressed && styles.pressed]}
              >
                <MaterialCommunityIcons name="content-copy" size={15} color="#CBD5E1" />
                <AppText size={12} semibold color="#CBD5E1">
                  Copy
                </AppText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Share page ${index + 1} as JPG`}
                onPress={() => void handleQuickSharePageJpg(index)}
                style={({ pressed }) => [styles.studioActionPill, pressed && styles.pressed]}
              >
                <MaterialCommunityIcons name="file-jpg-box" size={15} color="#E9D5FF" />
                <AppText size={12} bold color="#FFFFFF">
                  Share
                </AppText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleQuickSavePageGallery(index)}
                style={({ pressed }) => [styles.studioSecondaryPill, pressed && styles.pressed]}
              >
                <MaterialCommunityIcons name="image-move" size={15} color="#CBD5E1" />
                <AppText size={12} semibold color="#CBD5E1">
                  Gallery
                </AppText>
              </Pressable>
            </View>
          </View>
        ))}
      </View>

      <ExportPdfSheet
        visible={exportSheetOpen}
        doc={doc}
        busy={exporting}
        onClose={() => setExportSheetOpen(false)}
        onExport={(quality, layout, extra) => void handleRunExport(quality, layout, extra)}
      />

      <ImageLightboxModal
        keepZoomBetweenImages
        visible={lightboxSelection !== null}
        title={doc.title}
        initialIndex={lightboxSelection?.index}
        initialZoom={lightboxSelection?.zoom}
        images={doc.pages.map((p, i) => ({
          uri: p.uri,
          label: `Page ${i + 1} of ${doc.pages.length}`,
          rotation: p.rotation,
        }))}
        renderImage={(pageIndex, size) => {
          const page = doc.pages[pageIndex];
          return (
            <PagePreviewImage {...page} height={size.height} frameWidth={size.width} />
          );
        }}
        onClose={() => setLightboxSelection(null)}
      />

      <BottomSheetModal
        visible={renameOpen}
        title="Rename Document"
        onClose={() => setRenameOpen(false)}
      >
        <TextInput
          value={renameDraft}
          onChangeText={setRenameDraft}
          placeholder="Document name"
          placeholderTextColor={colors.muted}
          autoFocus
          selectTextOnFocus
          onSubmitEditing={handleConfirmRename}
          style={[
            styles.renameInput,
            {
              backgroundColor: colors.inputBg,
              borderColor: colors.border,
              color: colors.text,
            },
          ]}
        />
        <AppButton label="Save" icon="check" onPress={handleConfirmRename} />
      </BottomSheetModal>

      <ConfirmSheet
        visible={confirmDeleteOpen}
        title="Delete scanned document?"
        message={`Remove “${doc.title}” (${doc.pages.length} ${doc.pages.length === 1 ? 'page' : 'pages'}) from this device?`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={handleConfirmDelete}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: spacing.md, gap: spacing.md, flexGrow: 1 },
  missingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.md,
  },
  flex: { flex: 1 },
  headerCard: { gap: spacing.md },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + 4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' },
  catBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.sm },
  notesBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: radius.sm,
  },
  ocrCard: { gap: spacing.sm },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ocrTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  copyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  ocrBox: {
    padding: 12,
    borderRadius: radius.sm,
    maxHeight: 180,
  },
  pagesSection: { gap: spacing.sm + 2 },
  pageStudioCard: {
    backgroundColor: '#130F21',
    borderRadius: radius.lg + 2,
    padding: spacing.sm + 2,
    gap: spacing.sm + 2,
    overflow: 'hidden',
  },
  pageStageWrap: { position: 'relative' },
  stageTopLeftBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.74)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  stageTopRightRow: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stageAccentPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(124, 58, 237, 0.82)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  stageFilterPill: {
    backgroundColor: 'rgba(15, 23, 42, 0.74)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pageFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  studioActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: '#7C3AED',
  },
  studioSecondaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  pressed: { opacity: 0.78 },
  renameInput: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontWeight: '600',
  },
});
