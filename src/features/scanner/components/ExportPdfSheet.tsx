import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { BottomSheetModal } from '@core/components/BottomSheetModal';
import { AppButton, AppText, Chip } from '@core/components/ui';
import { radius, spacing, useTheme } from '@core/theme';
import {
  PDF_QUALITY_PRESETS,
  type DocLayout,
  type PdfQuality,
  type ScannedDocument,
} from '../types';
import { estimatePdfSizeLabel } from '../utils/docUtils';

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
  const [quality, setQuality] = useState<PdfQuality>('medium');
  const [layout, setLayout] = useState<DocLayout>(doc?.layout ?? 'standard');

  useEffect(() => {
    if (visible && doc) {
      setLayout(doc.layout ?? 'standard');
    }
  }, [visible, doc]);

  if (!doc) return null;

  const sizeEstimate = estimatePdfSizeLabel(doc.pages.length, quality);

  return (
    <BottomSheetModal
      visible={visible}
      title="Export Watermark-Free PDF"
      subtitle={`${doc.title} · ${doc.pages.length} ${doc.pages.length === 1 ? 'page' : 'pages'}`}
      onClose={onClose}
    >
      {/* Quality / Compression */}
      <View style={styles.section}>
        <View style={styles.rowBetween}>
          <AppText size={12} bold color={colors.muted}>
            FILE SIZE & QUALITY
          </AppText>
          <AppText size={12} bold color={colors.primary}>
            Est. {sizeEstimate}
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
        label={busy ? 'Compressing & Generating PDF...' : 'Generate & Share PDF'}
        icon="file-pdf-box"
        disabled={busy}
        onPress={() => onExport(quality, layout)}
      />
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
});
