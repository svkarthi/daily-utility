import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { BottomSheetModal } from '@core/components/BottomSheetModal';
import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText, Chip } from '@core/components/ui';
import { radius, spacing, useTheme } from '@core/theme';
import {
  exportPageAsImage,
  saveDocumentImagesToGallery,
  type ImageExportFormat,
} from '../services/imageExportService';
import {
  PDF_QUALITY_PRESETS,
  type DocLayout,
  type PdfQuality,
  type ScannedDocument,
} from '../types';
import { estimatePdfSizeLabel } from '../utils/docUtils';

type ExportFormat = 'pdf' | ImageExportFormat;

type ExportPdfSheetProps = {
  visible: boolean;
  doc: ScannedDocument | null;
  busy?: boolean;
  onClose: () => void;
  onExport: (quality: PdfQuality, layout: DocLayout) => void;
};

export default function ExportPdfSheet({
  visible,
  doc,
  busy = false,
  onClose,
  onExport,
}: ExportPdfSheetProps) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [quality, setQuality] = useState<PdfQuality>('medium');
  const [layout, setLayout] = useState<DocLayout>(doc?.layout ?? 'standard');
  const [pageIndex, setPageIndex] = useState(0);
  const [imageBusy, setImageBusy] = useState(false);

  useEffect(() => {
    if (visible && doc) {
      setLayout(doc.layout ?? 'standard');
      setPageIndex(0);
    }
  }, [visible, doc]);

  if (!doc) return null;

  const isBusy = busy || imageBusy;
  const isImage = format !== 'pdf';
  const formatLabel = format === 'png' ? 'PNG' : 'JPG';
  const safePageIndex = Math.min(pageIndex, Math.max(0, doc.pages.length - 1));
  const sizeEstimate = estimatePdfSizeLabel(isImage ? 1 : doc.pages.length, quality);

  const handleShareImage = async () => {
    const targetPage = doc.pages[safePageIndex];
    if (!targetPage || format === 'pdf') return;
    setImageBusy(true);
    try {
      await exportPageAsImage(doc.title, targetPage, safePageIndex, {
        format,
        quality,
      });
      onClose();
      showToast(
        Platform.OS === 'web'
          ? `Downloaded Page ${safePageIndex + 1} as ${formatLabel}`
          : `Ready to share Page ${safePageIndex + 1} (${formatLabel})`,
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Image export failed', 'error');
    } finally {
      setImageBusy(false);
    }
  };

  const handleSaveToGallery = async (allPages: boolean) => {
    if (format === 'pdf') return;
    setImageBusy(true);
    try {
      const count = await saveDocumentImagesToGallery(doc, {
        format,
        quality,
        pageIndex: allPages ? undefined : safePageIndex,
      });
      onClose();
      showToast(
        Platform.OS === 'web'
          ? `Downloaded ${count} ${count === 1 ? 'image' : 'images'} (${formatLabel})`
          : `Saved ${count} ${count === 1 ? 'page' : 'pages'} to Gallery (${formatLabel})`,
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save to Gallery', 'error');
    } finally {
      setImageBusy(false);
    }
  };

  return (
    <BottomSheetModal
      visible={visible}
      title="Export & Share Document"
      subtitle={`${doc.title} · ${doc.pages.length} ${doc.pages.length === 1 ? 'page' : 'pages'}`}
      onClose={onClose}
    >
      {/* Format */}
      <View style={styles.section}>
        <AppText size={12} bold color={colors.muted}>
          EXPORT FORMAT
        </AppText>
        <View style={styles.chipRow}>
          <Chip
            label="PDF"
            icon="file-pdf-box"
            active={format === 'pdf'}
            onPress={() => setFormat('pdf')}
          />
          <Chip
            label="JPG Image"
            icon="file-jpg-box"
            active={format === 'jpeg'}
            onPress={() => setFormat('jpeg')}
          />
          <Chip
            label="PNG Image"
            icon="file-png-box"
            active={format === 'png'}
            onPress={() => setFormat('png')}
          />
        </View>
      </View>

      {/* Quality / Compression */}
      <View style={styles.section}>
        <View style={styles.rowBetween}>
          <AppText size={12} bold color={colors.muted}>
            FILE SIZE &amp; QUALITY
          </AppText>
          <AppText size={12} bold color={colors.primary}>
            Est. {sizeEstimate}
            {isImage ? ' / page' : ''}
          </AppText>
        </View>
        <View style={styles.qualityGrid}>
          {(['small', 'medium', 'high'] as PdfQuality[]).map((q) => {
            const preset = PDF_QUALITY_PRESETS[q];
            const selected = quality === q;
            return (
              <Pressable
                key={q}
                onPress={() => setQuality(q)}
                style={[
                  styles.qualityCard,
                  {
                    backgroundColor: selected ? colors.primaryBg : colors.surface,
                    borderColor: selected ? colors.primary : colors.border,
                  },
                ]}
              >
                <AppText bold size={14} color={selected ? colors.primary : colors.primaryDark}>
                  {preset.label}
                </AppText>
                <AppText size={11} color={colors.muted} numberOfLines={2}>
                  {preset.subtitle}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      </View>

      {format === 'pdf' ? (
        <>
          {/* Page Layout */}
          <View style={styles.section}>
            <AppText size={12} bold color={colors.muted}>
              A4 PAGE LAYOUT
            </AppText>
            <View style={styles.chipRow}>
              <Chip
                label="Standard (1 per sheet)"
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

          <AppButton
            label={isBusy ? 'Compressing & Generating PDF...' : 'Generate & Share PDF'}
            icon="file-pdf-box"
            disabled={isBusy}
            onPress={() => onExport(quality, layout)}
          />
        </>
      ) : (
        <>
          {doc.pages.length > 1 ? (
            <View style={styles.section}>
              <AppText size={12} bold color={colors.muted}>
                PAGE TO SHARE
              </AppText>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.pageStrip}
              >
                {doc.pages.map((p, idx) => (
                  <Chip
                    key={p.id}
                    label={`Page ${idx + 1}`}
                    active={safePageIndex === idx}
                    onPress={() => setPageIndex(idx)}
                  />
                ))}
              </ScrollView>
            </View>
          ) : null}

          <View style={styles.actionStack}>
            <AppButton
              label={
                isBusy
                  ? `Preparing ${formatLabel}...`
                  : doc.pages.length > 1
                    ? `Share Page ${safePageIndex + 1} as ${formatLabel}`
                    : `Share as ${formatLabel}`
              }
              icon="share-variant-outline"
              disabled={isBusy}
              onPress={() => void handleShareImage()}
            />
            <AppButton
              label={
                doc.pages.length > 1
                  ? `Save All ${doc.pages.length} Pages to Gallery (${formatLabel})`
                  : `Save to Phone Gallery (${formatLabel})`
              }
              icon="image-move"
              variant="secondary"
              disabled={isBusy}
              onPress={() => void handleSaveToGallery(true)}
            />
          </View>
        </>
      )}
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.xs + 2 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  qualityGrid: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
  },
  qualityCard: {
    flex: 1,
    padding: 10,
    borderRadius: radius.md,
    borderWidth: 1.5,
    gap: 3,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs + 2,
  },
  pageStrip: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
  },
  actionStack: {
    gap: spacing.sm,
  },
});
