import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { useMemo, useState } from 'react';
import {
  FlatList,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText, Card, Chip, IconBadge, useBottomInset } from '@core/components/ui';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import { radius, spacing, useTheme } from '@core/theme';
import { formatSavedDate } from '../../places/utils/maps';
import ExportPdfSheet from '../components/ExportPdfSheet';
import type { ScannerStackParamList } from '../navigation/types';
import { exportDocumentAsPdf } from '../services/pdfExportService';
import { isAutoCornerScannerAvailable } from '../services/scanImageService';
import { toggleDocumentFavorite } from '../store/documentsSlice';
import {
  DOC_CATEGORIES,
  getDocCategoryMeta,
  type DocLayout,
  type PdfQuality,
  type ScannedDocument,
} from '../types';
import { filterDocuments } from '../utils/docUtils';

export default function ScannerListScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<ScannerStackParamList>>();
  const dispatch = useAppDispatch();
  const { colors, isDark } = useTheme();
  const { showToast } = useToast();
  const bottomInset = useBottomInset();

  const docs = useAppSelector((s) => s.documents.items);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [exportDoc, setExportDoc] = useState<ScannedDocument | null>(null);
  const [exportBusy, setExportBusy] = useState(false);

  const filtered = useMemo(
    () => filterDocuments(docs, search, categoryFilter, favoritesOnly),
    [docs, search, categoryFilter, favoritesOnly],
  );

  const handleToggleFavorite = (doc: ScannedDocument) => {
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync();
    }
    dispatch(toggleDocumentFavorite(doc.id));
    showToast(doc.isFavorite ? 'Removed from favorites' : 'Added to favorites ★', 'info');
  };

  const handleRunExport = async (quality: PdfQuality, layout: DocLayout) => {
    if (!exportDoc) return;
    setExportBusy(true);
    try {
      await exportDocumentAsPdf(exportDoc, { quality, layout });
      setExportDoc(null);
      showToast('Watermark-free PDF ready', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PDF export failed', 'error');
    } finally {
      setExportBusy(false);
    }
  };

  const renderDocCard = ({ item }: { item: ScannedDocument }) => {
    const cat = getDocCategoryMeta(item.category);
    const catBg = isDark ? cat.darkTintBg : cat.tintBg;
    const coverUri = item.pages[0]?.uri;

    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => navigation.navigate('DocumentDetail', { documentId: item.id })}
        style={({ pressed }) => pressed && styles.pressed}
      >
        <Card style={styles.docCard}>
          <View style={styles.cardTop}>
            {coverUri ? (
              <Image source={{ uri: coverUri }} style={[styles.thumb, { borderColor: colors.border }]} />
            ) : (
              <IconBadge icon={cat.icon} color={cat.tint} bg={catBg} size={50} />
            )}

            <View style={styles.cardInfo}>
              <View style={styles.titleRow}>
                <AppText bold size={16} color={colors.primaryDark} numberOfLines={1} style={styles.flex}>
                  {item.title}
                </AppText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={item.isFavorite ? 'Remove favorite' : 'Mark favorite'}
                  hitSlop={10}
                  onPress={() => handleToggleFavorite(item)}
                >
                  <MaterialCommunityIcons
                    name={item.isFavorite ? 'star' : 'star-outline'}
                    size={22}
                    color={item.isFavorite ? '#F59E0B' : colors.muted}
                  />
                </Pressable>
              </View>

              <View style={styles.metaRow}>
                <View style={[styles.catBadge, { backgroundColor: catBg }]}>
                  <AppText size={11} semibold color={cat.tint}>
                    {cat.label}
                  </AppText>
                </View>
                <View style={[styles.pageBadge, { backgroundColor: colors.surface }]}>
                  <MaterialCommunityIcons name="file-multiple-outline" size={12} color={colors.muted} />
                  <AppText size={11} bold color={colors.text}>
                    {item.pages.length} {item.pages.length === 1 ? 'page' : 'pages'}
                  </AppText>
                </View>
                {item.layout === 'idCard' ? (
                  <View style={[styles.pageBadge, { backgroundColor: colors.primaryBg }]}>
                    <AppText size={10} bold color={colors.primary}>
                      2-in-1 ID
                    </AppText>
                  </View>
                ) : null}
                {item.ocrText ? (
                  <View style={[styles.pageBadge, { backgroundColor: colors.successBg }]}>
                    <AppText size={10} bold color={colors.success}>
                      OCR
                    </AppText>
                  </View>
                ) : null}
              </View>

              {item.notes || item.ocrText ? (
                <AppText size={12} color={colors.muted} numberOfLines={1}>
                  {item.notes || item.ocrText}
                </AppText>
              ) : null}
            </View>
          </View>

          <View style={[styles.cardFooter, { borderTopColor: colors.surface }]}>
            <AppText size={11} color={colors.muted}>
              Scanned {formatSavedDate(item.createdAt)}
            </AppText>

            <View style={styles.quickBtns}>
              <Pressable
                accessibilityRole="button"
                onPress={() => navigation.navigate('ScanEditor', { documentId: item.id })}
                style={({ pressed }) => [
                  styles.smallBtn,
                  { backgroundColor: colors.surface },
                  pressed && styles.pressed,
                ]}
              >
                <MaterialCommunityIcons name="pencil-outline" size={15} color={colors.primaryDark} />
                <AppText size={12} semibold color={colors.primaryDark}>
                  Edit
                </AppText>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() => setExportDoc(item)}
                style={({ pressed }) => [
                  styles.smallBtn,
                  { backgroundColor: colors.primary },
                  pressed && styles.pressed,
                ]}
              >
                <MaterialCommunityIcons name="file-pdf-box" size={16} color="#FFFFFF" />
                <AppText size={12} bold color="#FFFFFF">
                  Export PDF / JPG
                </AppText>
              </Pressable>
            </View>
          </View>
        </Card>
      </Pressable>
    );
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.bg }]}>
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        renderItem={renderDocCard}
        contentContainerStyle={[styles.listContent, { paddingBottom: bottomInset }]}
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <View style={styles.ctaRow}>
              {Platform.OS !== 'web' ? (
                <AppButton
                  label={isAutoCornerScannerAvailable() ? 'Auto Scan (Edges)' : 'Scan Camera'}
                  icon="camera-document"
                  onPress={() => navigation.navigate('ScanEditor', { initialSource: 'camera' })}
                  style={styles.flex}
                />
              ) : null}
              <AppButton
                label={Platform.OS === 'web' ? 'Import Pages' : 'Gallery'}
                icon="file-image-plus-outline"
                variant={Platform.OS === 'web' ? 'primary' : 'secondary'}
                onPress={() => navigation.navigate('ScanEditor', { initialSource: 'library' })}
                style={styles.flex}
              />
            </View>

            <AppButton
              label="ID Card Mode (Front + Back on 1 Page)"
              icon="card-account-details-outline"
              variant="secondary"
              onPress={() =>
                navigation.navigate('ScanEditor', {
                  initialLayout: 'idCard',
                  initialSource: Platform.OS === 'web' ? 'library' : 'camera',
                })
              }
            />

            <View
              style={[
                styles.searchWrap,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <MaterialCommunityIcons name="magnify" size={20} color={colors.muted} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search title, notes, or OCR text inside scans..."
                placeholderTextColor={colors.muted}
                style={[styles.searchInput, { color: colors.text }]}
                returnKeyType="search"
              />
              {search.length > 0 ? (
                <Pressable onPress={() => setSearch('')} hitSlop={8}>
                  <MaterialCommunityIcons name="close-circle" size={18} color={colors.muted} />
                </Pressable>
              ) : null}
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterRow}
            >
              <Chip
                label="All"
                active={categoryFilter === 'all' && !favoritesOnly}
                onPress={() => {
                  setCategoryFilter('all');
                  setFavoritesOnly(false);
                }}
              />
              <Chip
                label="Favorites"
                icon="star"
                active={favoritesOnly}
                onPress={() => setFavoritesOnly((prev) => !prev)}
              />
              {DOC_CATEGORIES.map((cat) => (
                <Chip
                  key={cat.id}
                  label={cat.label}
                  icon={cat.icon}
                  active={categoryFilter === cat.id}
                  onPress={() =>
                    setCategoryFilter((prev) => (prev === cat.id ? 'all' : cat.id))
                  }
                />
              ))}
            </ScrollView>
          </View>
        }
        ListEmptyComponent={
          <Card style={styles.emptyCard}>
            <IconBadge
              icon={docs.length === 0 ? 'file-document-plus-outline' : 'file-search-outline'}
              color="#0F766E"
              bg={isDark ? '#123A38' : '#CCFBF1'}
              size={58}
            />
            <AppText bold size={17} color={colors.primaryDark} style={styles.centerText}>
              {docs.length === 0 ? 'No scanned documents yet' : 'No matching documents'}
            </AppText>
            <AppText size={13} color={colors.muted} style={styles.centerText}>
              {docs.length === 0
                ? 'Scan multi-page paperwork or 2-in-1 ID cards offline, extract searchable text (OCR), sign/redact, and export compressed watermark-free PDFs.'
                : 'Try clearing your search or category filter.'}
            </AppText>
            {docs.length === 0 ? (
              <AppButton
                label="Scan My First Document"
                icon="file-image-plus-outline"
                onPress={() =>
                  navigation.navigate('ScanEditor', {
                    initialSource: Platform.OS === 'web' ? 'library' : 'camera',
                  })
                }
                style={styles.emptyBtn}
              />
            ) : null}
          </Card>
        }
      />

      <ExportPdfSheet
        visible={exportDoc !== null}
        doc={exportDoc}
        busy={exportBusy}
        onClose={() => setExportDoc(null)}
        onExport={(quality, layout) => void handleRunExport(quality, layout)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  listContent: { padding: spacing.md, gap: spacing.md, flexGrow: 1 },
  headerBlock: { gap: spacing.sm + 2, marginBottom: spacing.xs },
  ctaRow: { flexDirection: 'row', gap: spacing.sm },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 11 : 6,
  },
  searchInput: { flex: 1, fontSize: 14 },
  filterRow: { flexDirection: 'row', gap: spacing.xs + 2, paddingVertical: 2 },
  docCard: { gap: spacing.sm },
  cardTop: { flexDirection: 'row', gap: spacing.sm + 2, alignItems: 'center' },
  thumb: {
    width: 52,
    height: 64,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  cardInfo: { flex: 1, gap: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  catBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.sm },
  pageBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.xs + 2,
    borderTopWidth: 1,
    gap: 8,
  },
  quickBtns: { flexDirection: 'row', gap: 8 },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.sm,
  },
  emptyCard: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl,
    marginTop: spacing.md,
  },
  centerText: { textAlign: 'center', maxWidth: 320, lineHeight: 20 },
  emptyBtn: { marginTop: spacing.sm },
  pressed: { opacity: 0.85 },
});
