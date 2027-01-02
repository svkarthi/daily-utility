import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { BottomSheetModal } from '@core/components/BottomSheetModal';
import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText, Chip } from '@core/components/ui';
import { radius, spacing, useTheme } from '@core/theme';
import {
  isNativeOcrBoxesAvailable,
  recognizeTextBlocks,
} from '../services/imageTransformService';
import { renderPageForExport } from '../services/pageRenderService';
import {
  detectPiiCandidates,
  piiCandidatesToRedactions,
  type PiiCandidate,
} from '../services/piiRedactionService';
import type { OcrTextBox, PageAnnotation, ScannedPage } from '../types';
import { hasSensitiveMarkup } from '../utils/imageGeometry';

type AutoRedactModalProps = {
  visible: boolean;
  page: ScannedPage | undefined;
  onApplyRedactions: (newRedactions: PageAnnotation[]) => void;
  onClose: () => void;
};

export default function AutoRedactModal({
  visible,
  page,
  onApplyRedactions,
  onClose,
}: AutoRedactModalProps) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const [boxes, setBoxes] = useState<OcrTextBox[]>([]);
  const [customKeywordsRaw, setCustomKeywordsRaw] = useState('');
  const [candidates, setCandidates] = useState<PiiCandidate[]>([]);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [scanning, setScanning] = useState(false);
  const [scannedOnce, setScannedOnce] = useState(false);
  const sessionRef = useRef(0);
  const requestRef = useRef(0);
  const scanningRef = useRef(false);
  const customKeywordsRef = useRef(customKeywordsRaw);
  customKeywordsRef.current = customKeywordsRaw;

  const supported = isNativeOcrBoxesAvailable();

  const recomputeCandidates = (
    textBoxes: OcrTextBox[],
    kwRaw: string,
    preserveSelections = false,
  ) => {
    const kws = kwRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const found = detectPiiCandidates(textBoxes, kws);
    setCandidates(found);
    setSelectedIds((prev) => {
      const nextSel: Record<string, boolean> = {};
      found.forEach((c) => {
        nextSel[c.id] = preserveSelections && c.id in prev ? prev[c.id] : true;
      });
      return nextSel;
    });
  };

  const runScan = async (keywordsOverride?: string) => {
    if (!page || scanningRef.current) return;
    const sid = sessionRef.current;
    const req = ++requestRef.current;
    scanningRef.current = true;
    setScanning(true);
    try {
      let sourceUri = page.uri;
      // Safety invariant: burn rotation and existing sensitive redactions BEFORE OCR so
      // returned boxes share the page's displayed/annotated coordinate space.
      const needsRender =
        hasSensitiveMarkup(page.annotations) ||
        Boolean(page.rotation && page.rotation % 360 !== 0);
      if (needsRender) {
        const rendered = await renderPageForExport(
          { ...page, filter: 'original' },
          { format: 'jpeg', quality: 'high' },
        );
        sourceUri = rendered.uri;
      }
      const detected = await recognizeTextBlocks(sourceUri);
      if (sessionRef.current !== sid || requestRef.current !== req) return;
      setBoxes(detected);
      setScannedOnce(true);
      const effectiveKeywords =
        keywordsOverride !== undefined ? keywordsOverride : customKeywordsRef.current;
      recomputeCandidates(detected, effectiveKeywords, false);
    } catch (err) {
      if (sessionRef.current !== sid || requestRef.current !== req) return;
      showToast(err instanceof Error ? err.message : 'Offline PII scan failed', 'error');
    } finally {
      if (sessionRef.current === sid && requestRef.current === req) {
        scanningRef.current = false;
        setScanning(false);
      }
    }
  };

  useEffect(() => {
    sessionRef.current += 1;
    requestRef.current += 1;
    scanningRef.current = false;
    setScanning(false);
    if (visible && page) {
      setBoxes([]);
      setCandidates([]);
      setSelectedIds({});
      setScannedOnce(false);
      customKeywordsRef.current = '';
      setCustomKeywordsRaw('');
      if (supported) {
        void runScan('');
      }
    }
  }, [visible, page?.id]);

  if (!page) return null;

  const selectedCandidates = candidates.filter((c) => selectedIds[c.id]);

  const toggleCandidate = (id: string) => {
    setSelectedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleConfirm = () => {
    if (selectedCandidates.length === 0) {
      onClose();
      return;
    }
    const redactions = piiCandidatesToRedactions(selectedCandidates);
    onApplyRedactions(redactions);
    onClose();
  };

  return (
    <BottomSheetModal
      visible={visible}
      title="Offline Auto-Redact (PII)"
      subtitle="Detects phones, emails, PAN, IDs, account numbers & keywords on-device. Review before redacting."
      onClose={onClose}
    >
      {!supported ? (
        <View style={[styles.warnBanner, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <MaterialCommunityIcons name="alert-circle-outline" size={16} color="#F59E0B" />
          <AppText size={12} color={colors.muted} style={styles.flex}>
            Offline OCR Auto-Redact requires the native Android app build.
          </AppText>
        </View>
      ) : null}

      <View style={styles.kwRow}>
        <TextInput
          value={customKeywordsRaw}
          onChangeText={(val) => {
            customKeywordsRef.current = val;
            setCustomKeywordsRaw(val);
            if (boxes.length > 0) recomputeCandidates(boxes, val, true);
          }}
          placeholder="Custom keywords (comma-separated)"
          placeholderTextColor={colors.muted}
          style={[
            styles.kwInput,
            { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
          ]}
        />
        <Chip
          label={scanning ? 'Scanning…' : 'Rescan'}
          icon="shield-search"
          active={false}
          onPress={() => {
            if (!supported || scanning) return;
            void runScan();
          }}
        />
      </View>

      <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
        {scanning ? (
          <View style={styles.emptyBox}>
            <MaterialCommunityIcons name="shield-lock-outline" size={28} color={colors.primary} />
            <AppText size={13} color={colors.muted}>
              Scanning page offline for sensitive details…
            </AppText>
          </View>
        ) : candidates.length === 0 ? (
          <View style={styles.emptyBox}>
            <MaterialCommunityIcons name="check-circle-outline" size={28} color={colors.muted} />
            <AppText size={13} color={colors.muted}>
              {scannedOnce
                ? 'No sensitive PII patterns detected. Add custom keywords above if needed.'
                : 'Tap Rescan to detect sensitive details on this page.'}
            </AppText>
          </View>
        ) : (
          candidates.map((c) => {
            const checked = Boolean(selectedIds[c.id]);
            return (
              <Pressable
                key={c.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                onPress={() => toggleCandidate(c.id)}
                style={[
                  styles.itemRow,
                  {
                    backgroundColor: checked ? colors.primaryBg : colors.surface,
                    borderColor: checked ? colors.primary : colors.border,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name={checked ? 'checkbox-marked' : 'checkbox-blank-outline'}
                  size={20}
                  color={checked ? colors.primary : colors.muted}
                />
                <View style={styles.flex}>
                  <AppText size={11} bold color={colors.primary}>
                    {c.label}
                  </AppText>
                  <AppText size={13} color={colors.text} numberOfLines={1}>
                    {c.text}
                  </AppText>
                </View>
              </Pressable>
            );
          })
        )}
      </ScrollView>

      <View style={styles.actionRow}>
        <AppButton label="Cancel" variant="secondary" onPress={onClose} style={styles.flex} />
        <AppButton
          label={`Redact Selected (${selectedCandidates.length})`}
          icon="shield-check-outline"
          disabled={scanning || selectedCandidates.length === 0}
          onPress={handleConfirm}
          style={styles.flex}
        />
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  kwRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  kwInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
  },
  list: { maxHeight: 240 },
  listContent: { gap: spacing.xs },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.lg,
    gap: 8,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  flex: { flex: 1 },
});
