import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Image, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';

import { ActionStrip } from '@core/components/ActionStrip';
import { ConfirmSheet } from '@core/components/BottomSheetModal';
import { ImageLightboxModal } from '@core/components/ImageLightboxModal';
import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText, Card, Chip, IconBadge, useBottomInset } from '@core/components/ui';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import { radius, spacing, useTheme } from '@core/theme';
import { formatSavedDate } from '../../places/utils/maps';
import type { SnapsStackParamList } from '../navigation/types';
import { extractTextFromSnap, shareSnapImage } from '../services/snapMediaService';
import { deleteSnap, setSnapOcrText, toggleSnapFavorite } from '../store/snapsSlice';
import { getSnapCollectionMeta } from '../types';

export default function SnapDetailScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<SnapsStackParamList>>();
  const route = useRoute<RouteProp<SnapsStackParamList, 'SnapDetail'>>();
  const dispatch = useAppDispatch();
  const { colors, isDark } = useTheme();
  const { showToast } = useToast();
  const bottomInset = useBottomInset();

  const snap = useAppSelector((s) =>
    s.snaps.items.find((item) => item.id === route.params.snapId),
  );

  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrStatus, setOcrStatus] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  if (!snap) {
    return (
      <View style={[styles.missingWrap, { backgroundColor: colors.bg }]}>
        <AppText bold size={16} color={colors.primaryDark}>
          Screenshot not found
        </AppText>
        <AppButton label="Back to Snap Vault" onPress={() => navigation.goBack()} />
      </View>
    );
  }

  const col = getSnapCollectionMeta(snap.collection);
  const colBg = isDark ? col.darkTintBg : col.tintBg;

  const handleToggleFavorite = () => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    dispatch(toggleSnapFavorite(snap.id));
    showToast(snap.isFavorite ? 'Removed from favorites' : 'Added to favorites ★', 'info');
  };

  const handleRunOcr = async () => {
    setOcrBusy(true);
    setOcrStatus('Reading text...');
    try {
      const text = await extractTextFromSnap(snap.imageUri, (_p, st) => setOcrStatus(st));
      if (!text) {
        showToast('No readable text detected in this screenshot', 'info');
      } else {
        dispatch(setSnapOcrText({ id: snap.id, ocrText: text }));
        showToast('Extracted text & indexed for Universal Search', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'OCR failed', 'error');
    } finally {
      setOcrBusy(false);
      setOcrStatus('');
    }
  };

  const handleCopyOcr = async () => {
    if (!snap.ocrText) return;
    await Clipboard.setStringAsync(snap.ocrText);
    showToast('Copied text to clipboard', 'success');
  };

  const handleShareOcr = async () => {
    if (!snap.ocrText) return;
    try {
      await Share.share({ title: snap.title, message: snap.ocrText });
    } catch {
      showToast('Share unavailable', 'info');
    }
  };

  const handleShare = async () => {
    try {
      await shareSnapImage(snap);
    } catch {
      showToast('Share unavailable', 'info');
    }
  };

  const handleConfirmDelete = () => {
    setConfirmDeleteOpen(false);
    dispatch(deleteSnap(snap.id));
    showToast(`Deleted “${snap.title}”`, 'info');
    navigation.goBack();
  };

  return (
    <ScrollView
      contentContainerStyle={[
        styles.container,
        { backgroundColor: colors.bg, paddingBottom: bottomInset },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Inspect full-screen"
        onPress={() => setLightboxOpen(true)}
        style={[
          styles.photoStage,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <Image source={{ uri: snap.imageUri }} resizeMode="contain" style={styles.photo} />
        <View style={styles.zoomHint}>
          <MaterialCommunityIcons name="magnify-plus-outline" size={14} color="#FFFFFF" />
          <AppText size={11} semibold color="#FFFFFF">
            Tap to zoom
          </AppText>
        </View>
      </Pressable>

      <Card style={styles.headerCard}>
        <View style={styles.topRow}>
          <IconBadge icon={col.icon} color={col.tint} bg={colBg} size={46} />
          <View style={styles.flex}>
            <AppText bold size={19} color={colors.primaryDark}>
              {snap.title}
            </AppText>
            <View style={styles.metaRow}>
              <View style={[styles.colBadge, { backgroundColor: colBg }]}>
                <AppText size={11} semibold color={col.tint}>
                  {col.label}
                </AppText>
              </View>
              <AppText size={12} color={colors.muted}>
                Saved {formatSavedDate(snap.createdAt)}
              </AppText>
            </View>
          </View>
          <Pressable accessibilityRole="button" onPress={handleToggleFavorite} hitSlop={10}>
            <MaterialCommunityIcons
              name={snap.isFavorite ? 'star' : 'star-outline'}
              size={28}
              color={snap.isFavorite ? '#F59E0B' : colors.muted}
            />
          </Pressable>
        </View>

        {snap.tags.length > 0 ? (
          <View style={styles.tagsWrap}>
            {snap.tags.map((t) => (
              <Chip key={t} label={`#${t}`} />
            ))}
          </View>
        ) : null}

        {snap.caption ? (
          <View style={[styles.captionBox, { backgroundColor: colors.surface }]}>
            <AppText size={14} color={colors.text}>
              {snap.caption}
            </AppText>
          </View>
        ) : null}

        <ActionStrip
          items={[
            {
              id: 'share',
              label: 'Share',
              icon: 'share-variant-outline',
              onPress: () => void handleShare(),
            },
            {
              id: 'ocr',
              label: ocrBusy ? 'Reading...' : 'Extract Text',
              icon: 'text-recognition',
              disabled: ocrBusy,
              onPress: () => void handleRunOcr(),
            },
            {
              id: 'edit',
              label: 'Edit',
              icon: 'pencil-outline',
              onPress: () => navigation.navigate('SaveSnap', { snapId: snap.id }),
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
      {snap.ocrText ? (
        <Card style={styles.ocrCard}>
          <View style={styles.rowBetween}>
            <View style={styles.ocrTitleRow}>
              <MaterialCommunityIcons name="text-recognition" size={20} color={colors.primary} />
              <AppText bold size={15} color={colors.primaryDark}>
                Extracted Text
              </AppText>
            </View>
            <View style={styles.metaRow}>
              <Pressable
                onPress={() => void handleCopyOcr()}
                style={[styles.copyPill, { backgroundColor: colors.primaryBg }]}
              >
                <MaterialCommunityIcons name="content-copy" size={14} color={colors.primary} />
                <AppText size={12} bold color={colors.primary}>
                  Copy
                </AppText>
              </Pressable>
              <Pressable
                onPress={() => void handleShareOcr()}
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
              {snap.ocrText}
            </AppText>
          </View>
        </Card>
      ) : null}

      <ImageLightboxModal
        visible={lightboxOpen}
        title={snap.title}
        images={[{ uri: snap.imageUri }]}
        onClose={() => setLightboxOpen(false)}
      />

      <ConfirmSheet
        visible={confirmDeleteOpen}
        title="Delete screenshot / photo?"
        message={`Remove “${snap.title}” permanently from your Snap Vault?`}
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
  photoStage: {
    width: '100%',
    height: 360,
    borderRadius: radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  zoomHint: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  photo: { width: '100%', height: '100%' },
  headerCard: { gap: spacing.sm + 4 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm + 4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' },
  colBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.sm },
  tagsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs + 2 },
  captionBox: { padding: 12, borderRadius: radius.sm },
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
  ocrBox: { padding: 12, borderRadius: radius.sm, maxHeight: 180 },
  actionStack: { gap: spacing.sm },
});
