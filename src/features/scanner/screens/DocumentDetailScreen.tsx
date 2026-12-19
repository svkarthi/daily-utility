import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';

import { ActionStrip } from '@core/components/ActionStrip';
import { ConfirmSheet } from '@core/components/BottomSheetModal';
import { ImageLightboxModal } from '@core/components/ImageLightboxModal';
import { ZoomablePreview, type PreviewZoom } from '@core/components/ZoomablePreview';
import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText, Card, Chip, IconBadge, useBottomInset } from '@core/components/ui';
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
import { exportDocumentAsPdf, saveScannedDocToPdfReader } from '../services/pdfExportService';
import {
  deleteDocument,
  setDocumentOcrText,
  toggleDocumentFavorite,
} from '../store/documentsSlice';
import { getDocCategoryMeta, type DocLayout, type PdfExtraOptions, type PdfQuality } from '../types';

export default function DocumentDetailScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<ScannerStackParamList>>();
  const route = useRoute<RouteProp<ScannerStackParamList, 'DocumentDetail'>>();
  const dispatch = useAppDispatch();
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
  const [ocrStatus, setOcrStatus] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [lightboxSelection, setLightboxSelection] = useState<{ index: number; zoom: PreviewZoom } | null>(null);

  if (!doc) {
    return (
      <View style={[styles.missingWrap, { backgroundColor: colors.bg }]}>
        <AppText bold size={16} color={colors.primaryDark}>
          Document not found
        </AppText>
        <AppButton label="Back to Doc Scanner" onPress={() => navigation.goBack()} />
      </View>
    );
  }

  const cat = getDocCategoryMeta(doc.category);
  const catBg = isDark ? cat.darkTintBg : cat.tintBg;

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
          extractedPreview: doc.ocrText?.slice(0, 1200),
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
    setOcrStatus('Starting offline OCR...');
    try {
      const text = await extractTextFromPages(doc.pages, (_pct, status) => setOcrStatus(status));
      if (!text) {
        showToast('No readable text detected on these pages', 'info');
      } else {
        dispatch(setDocumentOcrText({ id: doc.id, ocrText: text }));
        showToast('Text extracted & indexed for search', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'OCR failed', 'error');
    } finally {
      setOcrBusy(false);
      setOcrStatus('');
    }
  };

  const handleCopyOcrText = async () => {
    if (!doc.ocrText) return;
    await Clipboard.setStringAsync(doc.ocrText);
    showToast('Copied extracted text to clipboard', 'success');
  };

  const handleShareOcrText = async () => {
    if (!doc.ocrText) return;
    try {
      await Share.share({ title: doc.title, message: doc.ocrText });
    } catch {
      showToast('Share unavailable', 'info');
    }
  };

  const handleConfirmDelete = () => {
    setConfirmDeleteOpen(false);
    dispatch(deleteDocument(doc.id));
    showToast(`Deleted “${doc.title}”`, 'info');
    navigation.goBack();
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
          <Pressable accessibilityRole="button" onPress={handleToggleFavorite} hitSlop={10}>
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

        <AppButton
          label="Export & Share"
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
              id: 'ocr',
              label: ocrBusy ? 'Reading...' : 'OCR Text',
              icon: 'text-recognition',
              disabled: ocrBusy,
              onPress: () => void handleRunOcr(),
            },
            {
              id: 'edit',
              label: 'Edit',
              icon: 'draw-pen',
              onPress: () => navigation.navigate('ScanEditor', { documentId: doc.id }),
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

      {/* Extracted Text Card (shown only when text exists) */}
      {doc.ocrText ? (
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
                onPress={() => void handleCopyOcrText()}
                style={[styles.copyPill, { backgroundColor: colors.primaryBg }]}
              >
                <MaterialCommunityIcons name="content-copy" size={14} color={colors.primary} />
                <AppText size={12} bold color={colors.primary}>
                  Copy
                </AppText>
              </Pressable>
              <Pressable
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

      {/* Full Page Viewer */}
      <View style={styles.pagesSection}>
        <AppText size={12} bold color={colors.muted}>
          {doc.layout === 'idCard' ? 'ID CARD SIDES' : 'PAGES'} ({doc.pages.length})
        </AppText>
        {doc.pages.map((page, index) => (
          <Card key={page.id} style={styles.pageCard}>
            <View style={styles.pageHeader}>
              <AppText semibold size={13} color={colors.primaryDark}>
                {doc.layout === 'idCard' && index < 2
                  ? index === 0
                    ? 'Front Side'
                    : 'Back Side'
                  : `Page ${index + 1} of ${doc.pages.length}`}
              </AppText>
              <View style={styles.chipRow}>
                {page.annotations && page.annotations.length > 0 ? (
                  <Chip
                    label={`${page.annotations.length} markup`}
                    icon="draw-pen"
                    color={colors.primary}
                    bg={colors.primaryBg}
                  />
                ) : null}
                <Chip
                  label={
                    page.filter === 'document'
                      ? 'Crisp Doc'
                      : page.filter === 'bw'
                        ? 'B&W'
                        : 'Original'
                  }
                />
              </View>
            </View>
            <ZoomablePreview label={`Zoom scanned page ${index + 1}`} onOpen={(zoom) => setLightboxSelection({ index: index, zoom })}>
              <PagePreviewImage
                uri={page.uri}
                filter={page.filter}
                rotation={page.rotation}
                annotations={page.annotations}
                height={340}
              />
            </ZoomablePreview>
            <View style={styles.pageFooter}>
              <Pressable
                onPress={() => void handleQuickSharePageJpg(index)}
                style={[styles.copyPill, { backgroundColor: colors.primaryBg }]}
              >
                <MaterialCommunityIcons name="file-jpg-box" size={14} color={colors.primary} />
                <AppText size={12} bold color={colors.primary}>
                  Share JPG
                </AppText>
              </Pressable>
              <Pressable
                onPress={() => void handleQuickSavePageGallery(index)}
                style={[styles.copyPill, { backgroundColor: colors.surface }]}
              >
                <MaterialCommunityIcons name="image-move" size={14} color={colors.primaryDark} />
                <AppText size={12} semibold color={colors.primaryDark}>
                  Save to Gallery
                </AppText>
              </Pressable>
            </View>
          </Card>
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
        }))}
        renderImage={(pageIndex, size) => {
          const page = doc.pages[pageIndex];
          return (
            <PagePreviewImage {...page} height={size.height} frameWidth={size.width} />
          );
        }}
        onClose={() => setLightboxSelection(null)}
      />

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
  pagesSection: { gap: spacing.sm },
  pageCard: { gap: spacing.sm },
  pageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pageFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  actionStack: { gap: spacing.sm },
});
