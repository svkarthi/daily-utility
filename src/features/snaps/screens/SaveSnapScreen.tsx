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
import { AppButton, AppText, Card, Chip, useStickyFooterPadding } from '@core/components/ui';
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
  const stickyFooterPadding = useStickyFooterPadding();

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
    existing?.collection ?? 'personal',
  );
  const [caption, setCaption] = useState(existing?.caption ?? '');
  const [tagText, setTagText] = useState(existing ? formatTagInput(existing.tags) : '');
  const [ocrText, setOcrText] = useState(existing?.ocrText ?? '');
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrStatus, setOcrStatus] = useState('');
  const [showMoreDetails, setShowMoreDetails] = useState(
    Boolean(existing?.tags?.length || existing?.caption?.trim()),
  );

  const launchedRef = useRef(false);
  const ocrSessionRef = useRef(0);

  const handlePick = useCallback(
    async (source: SnapMediaSource) => {
      try {
        const uris = await pickSnapImages(source, !existing);
        if (uris.length > 0) {
          // Replacing the image invalidates any previous OCR text & cancels in-flight OCR
          ocrSessionRef.current += 1;
          setOcrText('');
          setOcrBusy(false);
          setOcrStatus('');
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
    const sid = (ocrSessionRef.current += 1);
    setOcrBusy(true);
    setOcrStatus('Reading screenshot text...');
    try {
      const text = await extractTextFromSnap(primaryUri, (_p, st) => {
        if (ocrSessionRef.current === sid) setOcrStatus(st);
      });
      if (ocrSessionRef.current !== sid) return;
      if (!text) {
        setOcrText('');
        showToast('No readable text detected in this image', 'info');
      } else {
        setOcrText(text);
        showToast('Extracted text offline (OCR)', 'success');
      }
    } catch (err) {
      if (ocrSessionRef.current !== sid) return;
      showToast(err instanceof Error ? err.message : 'OCR failed', 'error');
    } finally {
      if (ocrSessionRef.current === sid) {
        setOcrBusy(false);
        setOcrStatus('');
      }
    }
  };

  const handleSave = async () => {
    if (imageUris.length === 0) {
      showToast('Pick at least one screenshot or photo first', 'error');
      return;
    }

    let persistedUris: string[];
    try {
      persistedUris = await Promise.all(
        imageUris.map((u) => persistSnapToVaultIfNeeded(u)),
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Could not save image to Snap Vault. Check available storage space and try again.',
        'error',
      );
      return;
    }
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

    navigation.popTo('SnapsGrid');
  };

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: colors.bg }]}
      behavior="padding"
    >
      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.container,
          { backgroundColor: colors.bg },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Sleek Top Inline Title Bar */}
        <View
          style={[
            styles.titleBar,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <MaterialCommunityIcons name="image-edit-outline" size={20} color={colors.primary} />
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="Untitled snap"
            placeholderTextColor={colors.muted}
            style={[styles.titleInput, { color: colors.text }]}
          />
          {title.length > 0 ? (
            <Pressable onPress={() => setTitle('')} hitSlop={8}>
              <MaterialCommunityIcons name="close-circle" size={17} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>

        {/* Dark Studio Media Stage */}
        <View style={styles.studioStage}>
          {imageUris.length === 1 ? (
            <View style={styles.stageCanvasWrap}>
              <ZoomablePreview
                label="Open screenshot or photo to zoom"
                onOpen={(zoom) => setPhotoZoomSelection({ index: 0, zoom })}
                style={styles.heroFrame}
              >
                <Image source={{ uri: imageUris[0] }} resizeMode="contain" resizeMethod="resize" style={styles.heroImg} />
              </ZoomablePreview>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear image"
                onPress={() => setImageUris([])}
                hitSlop={8}
                style={({ pressed }) => [styles.stageDeleteBtn, pressed && styles.pressed]}
              >
                <MaterialCommunityIcons name="trash-can-outline" size={18} color="#FCA5A5" />
              </Pressable>
            </View>
          ) : imageUris.length > 1 ? (
            <>
              <View style={styles.stageHeaderRow}>
                <View style={styles.stageCountBadge}>
                  <AppText size={11} bold color="#FFFFFF">
                    {imageUris.length} Images Selected
                  </AppText>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear images"
                  onPress={() => setImageUris([])}
                  hitSlop={8}
                  style={({ pressed }) => [styles.stageClearPill, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="trash-can-outline" size={15} color="#FCA5A5" />
                  <AppText size={11} bold color="#FCA5A5">
                    Clear
                  </AppText>
                </Pressable>
              </View>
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
                    <Image source={{ uri }} resizeMethod="resize" style={styles.multiThumb} />
                  </ZoomablePreview>
                ))}
              </ScrollView>
            </>
          ) : (
            <View style={styles.emptyStage}>
              <View style={styles.emptyIconRing}>
                <MaterialCommunityIcons name="image-plus-outline" size={32} color="#C4B5FD" />
              </View>
              <AppText bold size={16} color="#FFFFFF">
                Add Screenshot or Photo
              </AppText>
              <View style={styles.emptyActionRow}>
                <AppButton
                  label="Gallery"
                  icon="image-multiple-outline"
                  onPress={() => void handlePick('library')}
                  style={styles.flex}
                />
                {Platform.OS !== 'web' ? (
                  <AppButton
                    label="Camera"
                    icon="camera-outline"
                    variant="secondary"
                    onPress={() => void handlePick('camera')}
                    style={styles.flex}
                  />
                ) : null}
              </View>
            </View>
          )}
        </View>

        {/* Symmetrical Studio Tool Dock */}
        {imageUris.length > 0 ? (
          <Card style={styles.dockCard}>
            <View style={styles.dockRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => void handlePick('library')}
                style={({ pressed }) => [styles.dockItem, pressed && styles.pressed]}
              >
                <View style={[styles.dockIconWrap, { backgroundColor: colors.primaryBg }]}>
                  <MaterialCommunityIcons
                    name="image-multiple-outline"
                    size={20}
                    color={colors.primary}
                  />
                </View>
                <AppText size={11} semibold color={colors.text} numberOfLines={1}>
                  Gallery
                </AppText>
              </Pressable>

              {Platform.OS !== 'web' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handlePick('camera')}
                  style={({ pressed }) => [styles.dockItem, pressed && styles.pressed]}
                >
                  <View style={[styles.dockIconWrap, { backgroundColor: colors.surface }]}>
                    <MaterialCommunityIcons name="camera-outline" size={20} color={colors.primaryDark} />
                  </View>
                  <AppText size={11} semibold color={colors.text} numberOfLines={1}>
                    Camera
                  </AppText>
                </Pressable>
              ) : null}

              {imageUris.length === 1 ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={ocrBusy}
                  onPress={() => void handleRunOcr()}
                  style={({ pressed }) => [styles.dockItem, pressed && styles.pressed]}
                >
                  <View style={[styles.dockIconWrap, { backgroundColor: colors.surface }]}>
                    <MaterialCommunityIcons
                      name="text-recognition"
                      size={20}
                      color={ocrText ? colors.success : colors.primaryDark}
                    />
                  </View>
                  <AppText size={11} semibold color={colors.text} numberOfLines={1}>
                    {ocrBusy ? ocrStatus || 'Reading…' : 'Extract'}
                  </AppText>
                </Pressable>
              ) : null}
            </View>
          </Card>
        ) : null}

        {/* Extracted Text Card (when OCR text exists) */}
        {ocrText ? (
          <Card style={styles.formCard}>
            <View style={styles.rowBetween}>
              <View style={styles.ocrHeadingRow}>
                <MaterialCommunityIcons name="text-recognition" size={18} color={colors.primary} />
                <AppText size={13} bold color={colors.primaryDark}>
                  Extracted Text
                </AppText>
              </View>
              <Pressable onPress={() => setOcrText('')} hitSlop={8}>
                <AppText size={12} semibold color={colors.muted}>
                  Clear
                </AppText>
              </Pressable>
            </View>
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
          </Card>
        ) : null}

        {/* Compact Collection & Optional Details Card */}
        <Card style={styles.formCard}>
          <View style={styles.field}>
            <AppText size={11} bold color={colors.muted}>
              CATEGORY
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

          <Pressable
            accessibilityRole="button"
            onPress={() => setShowMoreDetails((prev) => !prev)}
            style={({ pressed }) => [
              styles.moreToggle,
              { backgroundColor: colors.surface, borderColor: colors.border },
              pressed && styles.pressed,
            ]}
          >
            <MaterialCommunityIcons
              name={showMoreDetails ? 'minus-circle-outline' : 'plus-circle-outline'}
              size={18}
              color={colors.primary}
            />
            <AppText size={13} semibold color={colors.primary} style={styles.flex}>
              {showMoreDetails ? 'Hide tags & notes' : 'Add tags or notes'}
            </AppText>
            <MaterialCommunityIcons
              name={showMoreDetails ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={colors.muted}
            />
          </Pressable>

          {showMoreDetails ? (
            <>
              <View style={styles.field}>
                <AppText size={12} bold color={colors.primaryDark}>
                  Tags
                </AppText>
                <TextInput
                  value={tagText}
                  onChangeText={setTagText}
                  placeholder="e.g. receipt, travel, ticket"
                  placeholderTextColor={colors.muted}
                  autoCapitalize="none"
                  style={[
                    styles.input,
                    { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
                  ]}
                />
              </View>

              <View style={styles.field}>
                <AppText size={12} bold color={colors.primaryDark}>
                  Notes
                </AppText>
                <TextInput
                  value={caption}
                  onChangeText={setCaption}
                  placeholder="Optional note or context"
                  placeholderTextColor={colors.muted}
                  multiline
                  numberOfLines={2}
                  style={[
                    styles.input,
                    styles.multiline,
                    { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
                  ]}
                />
              </View>
            </>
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
            paddingBottom: stickyFooterPadding,
          },
        ]}
      >
        <AppButton
          label={!existing && imageUris.length > 1 ? `Save (${imageUris.length})` : 'Save'}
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
  container: { padding: spacing.md, gap: spacing.sm + 4, flexGrow: 1 },
  titleBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 9,
    minHeight: 46,
  },
  titleInput: { flex: 1, fontSize: 15, fontWeight: '600' },
  studioStage: {
    backgroundColor: '#130F21',
    borderRadius: radius.lg + 2,
    padding: spacing.sm + 2,
    gap: spacing.sm + 2,
    overflow: 'hidden',
  },
  stageCanvasWrap: { position: 'relative' },
  stageDeleteBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stageHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stageCountBadge: {
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  stageClearPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  heroFrame: {
    width: '100%',
    height: 290,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: '#0B0815',
  },
  heroImg: { width: '100%', height: '100%' },
  multiStrip: { gap: spacing.sm },
  multiThumb: {
    width: 112,
    height: 144,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  emptyStage: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.md,
    gap: spacing.sm + 2,
  },
  emptyIconRing: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(124, 58, 237, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyActionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    width: '100%',
    marginTop: spacing.xs,
  },
  dockCard: { paddingVertical: spacing.sm + 2, paddingHorizontal: spacing.sm },
  dockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    gap: 4,
  },
  dockItem: {
    flex: 1,
    alignItems: 'center',
    gap: 5,
    paddingVertical: 2,
  },
  dockIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ocrHeadingRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  formCard: { gap: spacing.sm + 4 },
  field: { gap: 6 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs + 2 },
  moreToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
  },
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
  pressed: { opacity: 0.78 },
});
