import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { BottomSheetModal } from '@core/components/BottomSheetModal';
import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText, Chip } from '@core/components/ui';
import { radius, spacing, useTheme } from '@core/theme';
import { exportDocumentAsDocx } from '../services/docxExportService';
import {
  saveDocumentDocxToFolder,
  saveDocumentImagesToFolder,
  saveDocumentPdfToFolder,
} from '../services/folderExportService';
import {
  exportPageAsImage,
  saveDocumentImagesToGallery,
  type ImageExportFormat,
} from '../services/imageExportService';
import {
  PDF_QUALITY_PRESETS,
  type DocLayout,
  type ExactPrintPreset,
  type PdfExtraOptions,
  type PdfPageSize,
  type PdfQuality,
  type ScannedDocument,
} from '../types';
import { estimatePdfSizeLabel } from '../utils/docUtils';

type ExportFormat = 'pdf' | 'docx' | ImageExportFormat;
type StampPreset = 'none' | 'kyc' | 'attested' | 'confidential' | 'custom';

const STAMP_LABELS: Record<Exclude<StampPreset, 'none' | 'custom'>, string> = {
  kyc: 'FOR KYC ONLY',
  attested: 'SELF ATTESTED',
  confidential: 'CONFIDENTIAL',
};

type ExportPdfSheetProps = {
  visible: boolean;
  doc: ScannedDocument | null;
  busy?: boolean;
  onBeforeExport?: () => ScannedDocument | void;
  onClose: () => void;
  onExport: (quality: PdfQuality, layout: DocLayout, extra?: PdfExtraOptions) => void;
};

export default function ExportPdfSheet({
  visible,
  doc,
  busy = false,
  onBeforeExport,
  onClose,
  onExport,
}: ExportPdfSheetProps) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [quality, setQuality] = useState<PdfQuality>('medium');
  const [layout, setLayout] = useState<DocLayout>(doc?.layout ?? 'standard');
  const [pageSize, setPageSize] = useState<PdfPageSize>('a4');
  const [exactPrint, setExactPrint] = useState<ExactPrintPreset>('none');
  const [showPageNumbers, setShowPageNumbers] = useState(false);
  const [stampPreset, setStampPreset] = useState<StampPreset>('none');
  const [customStamp, setCustomStamp] = useState('');
  const [lockPdf, setLockPdf] = useState(false);
  const [pdfPassword, setPdfPassword] = useState('');
  const [pageIndex, setPageIndex] = useState(0);
  const [imageBusy, setImageBusy] = useState(false);

  useEffect(() => {
    if (visible && doc) {
      setFormat('pdf');
      setLayout(doc.layout ?? 'standard');
      setPageSize('a4');
      setPageIndex(0);
      setExactPrint('none');
      setShowPageNumbers(false);
      setStampPreset('none');
      setCustomStamp('');
      setLockPdf(false);
      setPdfPassword('');
    } else if (!visible) {
      // Clear plaintext password as soon as the sheet closes
      setLockPdf(false);
      setPdfPassword('');
    }
  }, [visible, doc?.id]);

  if (!doc) return null;

  const resolveActiveDoc = (): ScannedDocument => onBeforeExport?.() ?? doc;

  const isBusy = busy || imageBusy;
  const isImage = format === 'jpeg' || format === 'png';
  const formatLabel = format === 'png' ? 'PNG' : 'JPG';
  const safePageIndex = Math.min(pageIndex, Math.max(0, doc.pages.length - 1));
  const sizeEstimate = estimatePdfSizeLabel(isImage ? 1 : doc.pages.length, quality);
  const exactPrintActive = exactPrint !== 'none';
  const customStampInvalid = stampPreset === 'custom' && !customStamp.trim();
  const pdfExportDisabled = isBusy || (lockPdf && !pdfPassword.trim()) || customStampInvalid;

  const handleExportDocx = async () => {
    setImageBusy(true);
    try {
      const targetDoc = resolveActiveDoc();
      await exportDocumentAsDocx(targetDoc);
      onClose();
      showToast(
        Platform.OS === 'web' ? 'Downloaded Word (.docx)' : 'Word (.docx) ready to share',
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Word export failed', 'error');
    } finally {
      setImageBusy(false);
    }
  };

  const handleShareImage = async () => {
    if (format !== 'jpeg' && format !== 'png') return;
    setImageBusy(true);
    try {
      const targetDoc = resolveActiveDoc();
      const targetPage =
        targetDoc.pages[Math.min(safePageIndex, Math.max(0, targetDoc.pages.length - 1))];
      if (!targetPage) return;
      await exportPageAsImage(targetDoc.title, targetPage, safePageIndex, {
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
    if (format !== 'jpeg' && format !== 'png') return;
    setImageBusy(true);
    try {
      const targetDoc = resolveActiveDoc();
      const count = await saveDocumentImagesToGallery(targetDoc, {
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

  const buildPdfExtra = (): PdfExtraOptions => {
    const watermarkText =
      stampPreset === 'none'
        ? undefined
        : stampPreset === 'custom'
          ? customStamp.trim() || undefined
          : STAMP_LABELS[stampPreset];
    const effectivePageSize: PdfPageSize =
      exactPrint !== 'none' && pageSize === 'fit' ? 'a4' : pageSize;
    return {
      pageSize: effectivePageSize,
      exactPrint: exactPrint === 'none' ? undefined : exactPrint,
      showPageNumbers,
      watermarkText,
      password: lockPdf ? pdfPassword.trim() || undefined : undefined,
    };
  };

  const handleSaveToFolder = async () => {
    setImageBusy(true);
    try {
      const targetDoc = resolveActiveDoc();
      let res;
      if (format === 'pdf') {
        res = await saveDocumentPdfToFolder(targetDoc, {
          quality,
          layout,
          ...buildPdfExtra(),
        });
      } else if (format === 'docx') {
        res = await saveDocumentDocxToFolder(targetDoc);
      } else {
        res = await saveDocumentImagesToFolder(targetDoc, {
          format,
          quality,
        });
      }
      if (res.cancelled) return;
      onClose();
      showToast(
        `Saved ${res.savedCount === 1 ? 'file' : `${res.savedCount} files`} to ${res.folderName}`,
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save to folder', 'error');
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
            label="Word"
            icon="file-word-box"
            active={format === 'docx'}
            onPress={() => setFormat('docx')}
          />
          <Chip
            label="JPG"
            icon="file-jpg-box"
            active={format === 'jpeg'}
            onPress={() => setFormat('jpeg')}
          />
          <Chip
            label="PNG"
            icon="file-png-box"
            active={format === 'png'}
            onPress={() => setFormat('png')}
          />
        </View>
      </View>

      {/* Quality / Compression (for PDF & Image) */}
      {format !== 'docx' ? (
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
      ) : null}

      {format === 'docx' ? (
        <View style={styles.actionRow}>
          <AppButton
            label={isBusy ? 'Exporting...' : 'Export'}
            icon="file-word-box"
            disabled={isBusy}
            onPress={() => void handleExportDocx()}
            style={styles.flex}
          />
          <AppButton
            label="Folder"
            icon="folder-download-outline"
            variant="secondary"
            disabled={isBusy}
            onPress={() => void handleSaveToFolder()}
            style={styles.flex}
          />
        </View>
      ) : format === 'pdf' ? (
        <>
          {/* Page Layout & Size */}
          <View style={styles.section}>
            <AppText size={12} bold color={colors.muted}>
              PAGE LAYOUT &amp; SIZE
            </AppText>
            <View style={styles.chipRow}>
              {!exactPrintActive ? (
                <>
                  <Chip
                    label="Standard"
                    icon="file-document-outline"
                    active={layout === 'standard'}
                    onPress={() => setLayout('standard')}
                  />
                  <Chip
                    label="ID Card 2-in-1"
                    icon="card-account-details-outline"
                    active={layout === 'idCard'}
                    onPress={() => setLayout('idCard')}
                  />
                </>
              ) : null}
              <Chip
                label="A4"
                active={pageSize === 'a4' || (exactPrintActive && pageSize === 'fit')}
                onPress={() => setPageSize('a4')}
              />
              <Chip
                label="Letter"
                active={pageSize === 'letter'}
                onPress={() => setPageSize('letter')}
              />
              {!exactPrintActive ? (
                <Chip
                  label="Auto-Fit"
                  active={pageSize === 'fit'}
                  onPress={() => setPageSize('fit')}
                />
              ) : null}
              <Chip
                label="Page #"
                icon="format-list-numbered"
                active={showPageNumbers}
                onPress={() => setShowPageNumbers((v) => !v)}
              />
              <Chip
                label="Lock"
                icon="lock-outline"
                active={lockPdf}
                onPress={() =>
                  setLockPdf((v) => {
                    if (v) setPdfPassword('');
                    return !v;
                  })
                }
              />
            </View>
            {exactPrintActive ? (
              <AppText size={11} color={colors.muted}>
                Exact Size Print uses fixed A4 or Letter paper to preserve true 1:1 mm dimensions.
              </AppText>
            ) : null}
            {lockPdf ? (
              <TextInput
                value={pdfPassword}
                onChangeText={setPdfPassword}
                placeholder="PDF password"
                placeholderTextColor={colors.muted}
                secureTextEntry
                style={[
                  styles.stampInput,
                  {
                    backgroundColor: colors.inputBg,
                    borderColor: colors.border,
                    color: colors.text,
                  },
                ]}
              />
            ) : null}
          </View>

          {/* Exact Size Print Sheet (True-Scale ID Card & Passport Photos) */}
          <View style={styles.section}>
            <AppText size={12} bold color={colors.muted}>
              EXACT SIZE PRINT
            </AppText>
            <View style={styles.chipRow}>
              <Chip
                label="Off"
                active={exactPrint === 'none'}
                onPress={() => setExactPrint('none')}
              />
              <Chip
                label="ID Card (CR80)"
                icon="card-account-details-outline"
                active={exactPrint === 'idCardCr80'}
                onPress={() => setExactPrint('idCardCr80')}
              />
              <Chip
                label="Passport 4-up"
                icon="account-box-multiple-outline"
                active={exactPrint === 'passport4Eu'}
                onPress={() => setExactPrint('passport4Eu')}
              />
              <Chip
                label="Passport 8-up"
                icon="grid"
                active={exactPrint === 'passport8Eu'}
                onPress={() => setExactPrint('passport8Eu')}
              />
              <Chip
                label="US 2×2 in (4-up)"
                icon="account-box-outline"
                active={exactPrint === 'passport4Us'}
                onPress={() => setExactPrint('passport4Us')}
              />
            </View>
          </View>

          {/* Anti-Theft Stamp / Watermark */}
          <View style={styles.section}>
            <AppText size={12} bold color={colors.muted}>
              ANTI-THEFT STAMP
            </AppText>
            <View style={styles.chipRow}>
              <Chip
                label="None"
                active={stampPreset === 'none'}
                onPress={() => setStampPreset('none')}
              />
              <Chip
                label="For KYC Only"
                active={stampPreset === 'kyc'}
                onPress={() => setStampPreset('kyc')}
              />
              <Chip
                label="Self Attested"
                active={stampPreset === 'attested'}
                onPress={() => setStampPreset('attested')}
              />
              <Chip
                label="Confidential"
                active={stampPreset === 'confidential'}
                onPress={() => setStampPreset('confidential')}
              />
              <Chip
                label="Custom"
                icon="pencil-outline"
                active={stampPreset === 'custom'}
                onPress={() => setStampPreset('custom')}
              />
            </View>
            {stampPreset === 'custom' ? (
              <TextInput
                value={customStamp}
                onChangeText={setCustomStamp}
                placeholder="Stamp text"
                placeholderTextColor={colors.muted}
                style={[
                  styles.stampInput,
                  {
                    backgroundColor: colors.inputBg,
                    borderColor: colors.border,
                    color: colors.text,
                  },
                ]}
              />
            ) : null}
          </View>

          <View style={styles.actionRow}>
            <AppButton
              label={isBusy ? 'Exporting...' : 'Export'}
              icon={lockPdf && pdfPassword.trim() ? 'lock-check-outline' : 'file-pdf-box'}
              disabled={pdfExportDisabled}
              onPress={() => onExport(quality, layout, buildPdfExtra())}
              style={styles.flex}
            />
            <AppButton
              label="Folder"
              icon="folder-download-outline"
              variant="secondary"
              disabled={pdfExportDisabled}
              onPress={() => void handleSaveToFolder()}
              style={styles.flex}
            />
          </View>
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
              label={isBusy ? 'Preparing...' : 'Share'}
              icon="share-variant-outline"
              disabled={isBusy}
              onPress={() => void handleShareImage()}
            />
            <View style={styles.actionRow}>
              <AppButton
                label="Gallery"
                icon="image-move"
                variant="secondary"
                disabled={isBusy}
                onPress={() => void handleSaveToGallery(true)}
                style={styles.flex}
              />
              <AppButton
                label="Folder"
                icon="folder-download-outline"
                variant="secondary"
                disabled={isBusy}
                onPress={() => void handleSaveToFolder()}
                style={styles.flex}
              />
            </View>
          </View>
        </>
      )}
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md, marginBottom: spacing.sm },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  qualityGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  qualityCard: {
    flex: 1,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1.5,
    gap: spacing.xs,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  pageStrip: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  actionStack: {
    gap: spacing.md,
    paddingTop: spacing.sm,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  flex: { flex: 1 },
  stampInput: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    marginTop: spacing.xs,
  },
});
