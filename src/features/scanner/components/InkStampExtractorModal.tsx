import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';

import { BottomSheetModal } from '@core/components/BottomSheetModal';
import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText, Chip } from '@core/components/ui';
import { radius, spacing, useTheme } from '@core/theme';
import {
  extractInkStamp,
  isNativeExtractInkStampAvailable,
} from '../services/imageTransformService';

type ThresholdPreset = {
  label: string;
  value: number;
};

const THRESHOLD_PRESETS: ThresholdPreset[] = [
  { label: 'Light Ink', value: 0.85 },
  { label: 'Balanced', value: 0.78 },
  { label: 'Strong Clean', value: 0.66 },
];

type InkStampExtractorModalProps = {
  visible: boolean;
  initialStampUri?: string | null;
  onSaveStamp: (transparentPngUri: string) => void;
  onClose: () => void;
};

export default function InkStampExtractorModal({
  visible,
  initialStampUri,
  onSaveStamp,
  onClose,
}: InkStampExtractorModalProps) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const [sourceUri, setSourceUri] = useState<string | null>(null);
  const [extractedUri, setExtractedUri] = useState<string | null>(initialStampUri ?? null);
  const [threshold, setThreshold] = useState(0.78);
  const [busy, setBusy] = useState(false);
  const sessionRef = useRef(0);

  useEffect(() => {
    sessionRef.current += 1;
    if (visible) {
      setSourceUri(null);
      setExtractedUri(initialStampUri ?? null);
      setThreshold(0.78);
      setBusy(false);
    }
  }, [visible, initialStampUri]);

  const supported = isNativeExtractInkStampAvailable();
  const extractReqRef = useRef(0);

  const runExtraction = async (uri: string, thresh: number) => {
    const sid = sessionRef.current;
    const req = ++extractReqRef.current;
    setBusy(true);
    try {
      const outUri = await extractInkStamp(uri, thresh);
      if (sessionRef.current !== sid || extractReqRef.current !== req) return;
      setExtractedUri(outUri);
    } catch (err) {
      if (sessionRef.current !== sid || extractReqRef.current !== req) return;
      showToast(
        err instanceof Error ? err.message : 'Could not extract ink signature or stamp',
        'error',
      );
    } finally {
      if (sessionRef.current === sid && extractReqRef.current === req) {
        setBusy(false);
      }
    }
  };

  const handlePickPhoto = async (source: 'camera' | 'library') => {
    if (busy) return;
    const sid = sessionRef.current;
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (sessionRef.current !== sid) return;
        if (!perm.granted) {
          showToast('Camera permission is required to photograph a signature or stamp', 'error');
          return;
        }
        const res = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          quality: 0.95,
        });
        if (sessionRef.current !== sid || res.canceled || !res.assets?.[0]?.uri) return;
        const picked = res.assets[0].uri;
        setSourceUri(picked);
        await runExtraction(picked, threshold);
      } else {
        const res = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 0.95,
        });
        if (sessionRef.current !== sid || res.canceled || !res.assets?.[0]?.uri) return;
        const picked = res.assets[0].uri;
        setSourceUri(picked);
        await runExtraction(picked, threshold);
      }
    } catch (err) {
      if (sessionRef.current !== sid) return;
      showToast(err instanceof Error ? err.message : 'Could not pick image', 'error');
    }
  };

  const handleThresholdChange = (val: number) => {
    if (busy) return;
    setThreshold(val);
    if (sourceUri) {
      void runExtraction(sourceUri, val);
    }
  };

  return (
    <BottomSheetModal
      visible={visible}
      title="Real Ink Signature & Stamp"
      subtitle="Photograph a pen signature or rubber stamp on white paper to extract a transparent PNG 100% offline."
      onClose={onClose}
    >
      {!supported ? (
        <View style={[styles.warnBanner, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <MaterialCommunityIcons name="alert-circle-outline" size={16} color="#F59E0B" />
          <AppText size={12} color={colors.muted} style={styles.flex}>
            Offline ink extraction requires the native Android app build.
          </AppText>
        </View>
      ) : null}

      <View style={styles.pickRow}>
        {Platform.OS !== 'web' ? (
          <AppButton
            label="Camera"
            icon="camera-outline"
            variant="secondary"
            disabled={busy || !supported}
            onPress={() => void handlePickPhoto('camera')}
            style={styles.flex}
          />
        ) : null}
        <AppButton
          label="Pick Photo"
          icon="image-outline"
          variant="secondary"
          disabled={busy || !supported}
          onPress={() => void handlePickPhoto('library')}
          style={styles.flex}
        />
      </View>

      {sourceUri ? (
        <View style={styles.chipRow}>
          <AppText size={11} bold color={colors.muted}>
            CLEANUP:
          </AppText>
          {THRESHOLD_PRESETS.map((p) => (
            <Chip
              key={p.label}
              label={p.label}
              active={threshold === p.value}
              onPress={() => handleThresholdChange(p.value)}
            />
          ))}
        </View>
      ) : null}

      {/* Transparent PNG Preview Box */}
      <View style={[styles.previewBox, { borderColor: colors.border }]}>
        {extractedUri ? (
          <Image source={{ uri: extractedUri }} resizeMode="contain" style={styles.previewImg} />
        ) : (
          <View style={styles.emptyPreview}>
            <MaterialCommunityIcons name="stamper" size={32} color={colors.muted} />
            <AppText size={12} color={colors.muted}>
              {busy ? 'Extracting transparent ink…' : 'Pick or capture a signature or stamp photo'}
            </AppText>
          </View>
        )}
      </View>

      <View style={styles.actionRow}>
        <AppButton label="Cancel" variant="secondary" onPress={onClose} style={styles.flex} />
        <AppButton
          label={busy ? 'Extracting…' : 'Save & Use'}
          icon="check"
          disabled={busy || !extractedUri}
          onPress={() => {
            if (!extractedUri) return;
            onSaveStamp(extractedUri);
            onClose();
          }}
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
  pickRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
  },
  previewBox: {
    width: '100%',
    height: 168,
    borderRadius: radius.md,
    borderWidth: 1,
    backgroundColor: '#E2E8F0',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.sm,
  },
  previewImg: {
    width: '100%',
    height: '100%',
  },
  emptyPreview: {
    alignItems: 'center',
    gap: 6,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  flex: { flex: 1 },
});
