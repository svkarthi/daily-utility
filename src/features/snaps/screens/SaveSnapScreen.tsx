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
import { radius, spacing, useTheme } from '@core/theme';
import type { SnapsStackParamList } from '../navigation/types';
import {
  extractTextFromSnap,
  persistSnapToVaultIfNeeded,
  pickSnapImages,
  type SnapMediaSource,
} from '../services/snapMediaService';
import { addManySnaps, addSnap, updateSnap } from '../store/snapsSlice';
import { SNAP_COLLECTIONS, type SnapCollection } from '../types';
import {
  formatTagInput,
  parseIncomingDeepLinkUris,
  parseTagInput,
} from '../utils/snapUtils';

function defaultSnapTitle(collection: SnapCollection): string {
  const date = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const label = SNAP_COLLECTIONS.find((c) => c.id === collection)?.label ?? 'Snap';
  return `${label} — ${date}`;
}

export default function SaveSnapScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<SnapsStackParamList>>();
  const route = useRoute<RouteProp<SnapsStackParamList, 'SaveSnap'>>();
  const dispatch = useAppDispatch();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const bottomInset = useBottomInset();

  const editingId = route.params?.snapId;
  const initialSource = route.params?.initialSource;
  const incomingUris = parseIncomingDeepLinkUris(route.params?.uri, route.params?.uris);
  const existing = useAppSelector((s) =>
    editingId ? s.snaps.items.find((item) => item.id === editingId) : undefined,
  );

  const [photoZoomSelection, setPhotoZoomSelection] = useState<{ index: number; zoom: PreviewZoom } | null>(null);
  const [imageUris, setImageUris] = useState<string[]>(
    existing ? [existing.imageUri] : incomingUris,
  );
  const [title, setTitle] = useState(existing?.title ?? '');
  const [collection, setCollection] = useState<SnapCollection>(
    existing?.collection ?? 'payments',
  );
  const [caption, setCaption] = useState(existing?.caption ?? '');
  const [tagText, setTagText] = useState(existing ? formatTagInput(existing.tags) : '');
  const [ocrText, setOcrText] = useState(existing?.ocrText ?? '');
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrStatus, setOcrStatus] = useState('');

  const launchedRef = useRef(false);

  const handlePick = useCallback(
    async (source: SnapMediaSource) => {
      try {
        const uris = await pickSnapImages(source, !existing);
        if (uris.length > 0) {
          setImageUris(existing ? [uris[0]] : uris);
          showToast(
            uris.length > 1
              ? `Selected ${uris.length} screenshots/photos`
              : 'Image selected',
            'success',
          );
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not select image', 'error');
      }
    },
    [existing, showToast],
  );

  useEffect(() => {
    if (!existing && incomingUris.length > 0) {
      setImageUris(incomingUris);
      launchedRef.current = true;
    } else if (!existing && initialSource && !launchedRef.current) {
      launchedRef.current = true;
      void handlePick(initialSource);
    }
  }, [existing, initialSource, route.params?.uri, route.params?.uris, handlePick]);

  const handleRunOcr = async () => {
    const primaryUri = imageUris[0];
    if (!primaryUri) return;
    setOcrBusy(true);
    setOcrStatus('Reading screenshot text...');
    try {
      const text = await extractTextFromSnap(primaryUri, (_p, st) => setOcrStatus(st));
      if (!text) {
        showToast('No readable text detected in this image', 'info');
      } else {
        setOcrText(text);
        showToast('Extracted text offline (OCR)', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'OCR failed', 'error');
    } finally {
      setOcrBusy(false);
      setOcrStatus('');
    }
  };

  const handleSave = async () => {
    if (imageUris.length === 0) {
      showToast('Pick at least one screenshot or photo first', 'error');
      return;
    }

    const persistedUris = await Promise.all(
      imageUris.map((u) => persistSnapToVaultIfNeeded(u)),
    );
    const baseTitle = title.trim() || defaultSnapTitle(collection);
    const parsedTags = parseTagInput(tagText);

    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }

    if (existing) {
      dispatch(
        updateSnap({
          id: existing.id,
          title: baseTitle,
          collection,
          imageUri: persistedUris[0],
          caption,
          tags: parsedTags,
          ocrText,
        }),
      );
      showToast('Snap updated', 'success');
    } else if (persistedUris.length > 1) {
      dispatch(
        addManySnaps(
          persistedUris.map((uri, idx) => ({
            title: `${baseTitle} (${idx + 1})`,
            collection,
            imageUri: uri,
            caption,
            tags: parsedTags,
          })),
        ),
      );
      showToast(`Saved ${persistedUris.length} screenshots to Snap Vault`, 'success');
    } else {
      dispatch(
        addSnap({
          title: baseTitle,
          collection,
          imageUri: persistedUris[0],
          caption,
          tags: parsedTags,
          ocrText,
        }),
      );
      showToast(`Saved “${baseTitle}”`, 'success');
    }

    navigation.goBack();
  };

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: colors.bg }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.container,
          { backgroundColor: colors.bg },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <Card style={styles.previewCard}>
          <View style={styles.rowBetween}>
            <AppText bold size={15} color={colors.primaryDark}>
              {imageUris.length > 1
                ? `Selected Images (${imageUris.length})`
                : 'Screenshot / Photo'}
            </AppText>
            {imageUris.length > 0 ? (
              <Pressable onPress={() => setImageUris([])}>
                <AppText size={12} bold color={colors.danger}>
                  Clear
                </AppText>
              </Pressable>
            ) : null}
          </View>

          {imageUris.length === 1 ? (
            <ZoomablePreview
              label="Open screenshot or photo to zoom"
              onOpen={(zoom) => setPhotoZoomSelection({ index: 0, zoom })}
              style={[
                styles.heroFrame,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <Image source={{ uri: imageUris[0] }} resizeMode="contain" style={styles.heroImg} />
            </ZoomablePreview>
          ) : imageUris.length > 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.multiStrip}
            >
              {imageUris.map((uri, idx) => (
                <ZoomablePreview
                  key={`${uri}-${idx}`}
                  label={`Zoom image ${idx + 1}`}
                  onOpen={(zoom) => setPhotoZoomSelection({ index: idx, zoom })}
                  compact
                >
                  <Image source={{ uri }} style={[styles.multiThumb, { borderColor: colors.border }]} />
                </ZoomablePreview>
              ))}
            </ScrollView>
          ) : (
            <View
              style={[
                styles.emptyDrop,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <MaterialCommunityIcons name="image-plus-outline" size={34} color={colors.primary} />
              <AppText semibold size={14} color={colors.primaryDark}>
                Add screenshot or photo
              </AppText>
            </View>
          )}

          <View style={styles.pickBtns}>
            <AppButton
              label={imageUris.length > 0 ? 'Change / Pick Gallery' : 'Pick From Gallery'}
              icon="image-multiple-outline"
              variant="secondary"
              onPress={() => void handlePick('library')}
              style={styles.flex}
            />
            {Platform.OS !== 'web' ? (
              <AppButton
                label="Camera"
                icon="camera-outline"
                variant="secondary"
                onPress={() => void handlePick('camera')}
              />
            ) : null}
          </View>
        </Card>

        <Card style={styles.formCard}>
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
              Collection
            </AppText>
            <View style={styles.chipWrap}>
              {SNAP_COLLECTIONS.map((col) => (
                <Chip
                  key={col.id}
                  label={col.label}
                  icon={col.icon}
                  active={collection === col.id}
                  onPress={() => setCollection(col.id)}
                />
              ))}
            </View>
          </View>

          <View style={styles.field}>
            <AppText size={13} bold color={colors.primaryDark}>
              Tags
            </AppText>
            <TextInput
              value={tagText}
              onChangeText={setTagText}
              autoCapitalize="none"
              style={[
                styles.input,
                { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
              ]}
            />
          </View>

          <View style={styles.field}>
            <AppText size={13} bold color={colors.primaryDark}>
              Notes
            </AppText>
            <TextInput
              value={caption}
              onChangeText={setCaption}
              multiline
              numberOfLines={2}
              style={[
                styles.input,
                styles.multiline,
                { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
              ]}
            />
          </View>

          {imageUris.length === 1 ? (
            <View style={styles.field}>
              <View style={styles.rowBetween}>
                <AppText size={13} bold color={colors.primaryDark}>
                  Extracted Text
                </AppText>
                <Pressable disabled={ocrBusy} onPress={() => void handleRunOcr()}>
                  <AppText size={12} bold color={colors.primary}>
                    {ocrBusy ? ocrStatus || 'Reading...' : 'Extract'}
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
          ) : null}
        </Card>
      </ScrollView>
      {photoZoomSelection !== null && (
        <ImageLightboxModal
          visible
          title="Screenshots and photos"
          images={imageUris.map((uri) => ({ uri }))}
          initialIndex={photoZoomSelection.index}
          initialZoom={photoZoomSelection.zoom}
          onClose={() => setPhotoZoomSelection(null)}
        />
      )}

      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: colors.card,
            borderTopColor: colors.border,
            paddingBottom: bottomInset,
          },
        ]}
      >
        <AppButton
          label={
            existing
              ? 'Save Changes'
              : imageUris.length > 1
                ? `Save All ${imageUris.length} Snaps`
                : 'Save to Snap Vault'
          }
          icon="content-save-outline"
          disabled={imageUris.length === 0}
          onPress={() => void handleSave()}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: spacing.md, gap: spacing.md, flexGrow: 1 },
  previewCard: { gap: spacing.sm + 2 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroFrame: {
    width: '100%',
    height: 260,
    borderRadius: radius.md,
    borderWidth: 1,
    overflow: 'hidden',
  },
  heroImg: { width: '100%', height: '100%' },
  multiStrip: { gap: spacing.sm },
  multiThumb: {
    width: 110,
    height: 140,
    borderRadius: radius.md,
    borderWidth: 1,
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
  pickBtns: { flexDirection: 'row', gap: spacing.sm },
  formCard: { gap: spacing.md },
  field: { gap: 6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs + 2 },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  multiline: { minHeight: 70, textAlignVertical: 'top' },
  stickyFooter: {
    borderTopWidth: 1,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm + 2,
  },
});
