import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ConfirmSheet } from '@core/components/BottomSheetModal';
import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText, Card, Chip, IconBadge, useBottomInset } from '@core/components/ui';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import { radius, spacing, useTheme } from '@core/theme';
import { formatSavedDate } from '../../places/utils/maps';
import PagePreviewImage from '../components/PagePreviewImage';
import type { ScannerStackParamList } from '../navigation/types';
import { exportDocumentAsPdf } from '../services/pdfExportService';
import { deleteDocument, toggleDocumentFavorite } from '../store/documentsSlice';
import { getDocCategoryMeta } from '../types';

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
  const [exporting, setExporting] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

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

  const handleExportPdf = async () => {
    setExporting(true);
    try {
      await exportDocumentAsPdf(doc);
      showToast('Watermark-free PDF ready', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PDF export failed', 'error');
    } finally {
      setExporting(false);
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
              <AppText size={12} color={colors.muted}>
                {doc.pages.length} {doc.pages.length === 1 ? 'page' : 'pages'} ·{' '}
                {formatSavedDate(doc.createdAt)}
              </AppText>
            </View>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={handleToggleFavorite}
            hitSlop={10}
          >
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
          label={exporting ? 'Generating PDF...' : 'Export & Share PDF (No Watermark)'}
          icon="file-pdf-box"
          onPress={() => void handleExportPdf()}
          disabled={exporting}
        />
      </Card>

      {/* Full Page Viewer */}
      <View style={styles.pagesSection}>
        <AppText size={12} bold color={colors.muted}>
          PAGES ({doc.pages.length})
        </AppText>
        {doc.pages.map((page, index) => (
          <Card key={page.id} style={styles.pageCard}>
            <View style={styles.pageHeader}>
              <AppText semibold size={13} color={colors.primaryDark}>
                Page {index + 1} of {doc.pages.length}
              </AppText>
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
            <PagePreviewImage
              uri={page.uri}
              filter={page.filter}
              rotation={page.rotation}
              height={340}
            />
          </Card>
        ))}
      </View>

      <View style={styles.actionStack}>
        <AppButton
          label="Edit / Add Pages"
          icon="pencil-outline"
          variant="secondary"
          onPress={() => navigation.navigate('ScanEditor', { documentId: doc.id })}
        />
        <AppButton
          label="Delete Document"
          icon="trash-can-outline"
          variant="danger"
          onPress={() => setConfirmDeleteOpen(true)}
        />
      </View>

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
  pagesSection: { gap: spacing.sm },
  pageCard: { gap: spacing.sm },
  pageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  actionStack: { gap: spacing.sm },
});
