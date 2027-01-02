import { selectCurrentPdfs } from '../store/currentPdfs';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { BottomSheetModal } from '@core/components/BottomSheetModal';
import { useToast } from '@core/components/ToastProvider';
import { AppButton, AppText, Chip, useBottomInset } from '@core/components/ui';
import { deleteManagedFile } from '@core/storage/fileCleanup';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import { setSavedInkStampUri, setSavedSignatureSvg } from '@core/store/settingsSlice';
import { radius, spacing, useTheme } from '@core/theme';
import InkStampExtractorModal from '../../scanner/components/InkStampExtractorModal';
import SignaturePadModal from '../../scanner/components/SignaturePadModal';
import PdfJsCanvasViewer, {
  type PdfOutlineItem,
  type PdfViewerHandle,
} from '../components/PdfJsCanvasViewer';
import type { PdfReaderStackParamList } from '../navigation/types';
import {
  extractPdfPageRange,
  findMatchingPdfByContent,
  persistExternalPdfUri,
  printPdfFile,
  readPdfAsBase64,
  sharePdfFile,
  signOrStampExistingPdf,
} from '../services/pdfFileService';
import {
  addPdfAnnotation,
  addPdfBookmark,
  addPdfFile,
  findMatchingPdf,
  recordPdfOpened,
  removePdfAnnotation,
  removePdfBookmark,
  updatePdfMeta,
} from '../store/pdfFilesSlice';
import {
  ANNOTATION_COLORS,
  type PdfReadingTheme,
  type PdfViewMode,
} from '../types';
import { parsePageRange } from '../utils/pdfUtils';

export default function PdfViewerScreen() {
  const route = useRoute<RouteProp<PdfReaderStackParamList, 'PdfViewer'>>();
  const { pdfId, uri, name } = route.params ?? {};

  // An external open can resolve to the same library ID as the previous request.
  // Give each incoming file its own loading state and viewer.
  return (
    <PdfViewer
      key={JSON.stringify(pdfId ? [pdfId] : [uri, name])}
      pdfId={pdfId}
      uri={uri}
      name={name}
    />
  );
}

function PdfViewer({ pdfId, uri, name }: PdfReaderStackParamList['PdfViewer']) {
  const navigation = useNavigation<NativeStackNavigationProp<PdfReaderStackParamList>>();
  const dispatch = useAppDispatch();
  const { colors, isDark } = useTheme();
  const { showToast } = useToast();
  const bottomInset = useBottomInset();

  const [importedId, setImportedId] = useState<string>();
  const resolvedId = pdfId ?? importedId;
  const pdf = useAppSelector((s) =>
    resolvedId ? selectCurrentPdfs(s).find((p) => p.id === resolvedId) : undefined,
  );

  const viewerRef = useRef<PdfViewerHandle | null>(null);

  const [base64, setBase64] = useState<string>('');
  const [loadingFile, setLoadingFile] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [currentPage, setCurrentPage] = useState(pdf?.lastPage ?? 1);
  const [totalPages, setTotalPages] = useState(pdf?.pageCount ?? 0);
  const [zoom, setZoom] = useState(1.0);
  // Default to original document colors ('light') even when app UI is in Dark Mode so
  // color scans, photos, and IDs never open inverted; users can opt into 'dark' for text books.
  const [readingTheme, setReadingTheme] = useState<PdfReadingTheme>('light');
  const [viewMode, setViewMode] = useState<PdfViewMode>('continuous');
  const [outline, setOutline] = useState<PdfOutlineItem[]>([]);

  // Search bar state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchStatus, setSearchStatus] = useState<{ total: number; index: number }>({
    total: 0,
    index: 0,
  });

  // Sheets
  const [contentsOpen, setContentsOpen] = useState(false);
  const [contentsTab, setContentsTab] = useState<'outline' | 'bookmarks' | 'goto'>('outline');
  const [gotoInput, setGotoInput] = useState('');

  const [bookmarkOpen, setBookmarkOpen] = useState(false);
  const [bookmarkLabel, setBookmarkLabel] = useState('');

  const [notesOpen, setNotesOpen] = useState(false);
  const [noteKind, setNoteKind] = useState<'note' | 'highlight'>('note');
  const [noteText, setNoteText] = useState('');
  const [noteColor, setNoteColor] = useState<string>(ANNOTATION_COLORS[0].hex);

  const [toolsOpen, setToolsOpen] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitRange, setSplitRange] = useState('');
  const [splitTitle, setSplitTitle] = useState('');
  const [splitting, setSplitting] = useState(false);

  const [signPadOpen, setSignPadOpen] = useState(false);
  const [inkStampOpen, setInkStampOpen] = useState(false);
  const [signingBusy, setSigningBusy] = useState(false);
  const savedSignatureSvg = useAppSelector((s) => s.settings.savedSignatureSvg);
  const savedInkStampUri = useAppSelector((s) => s.settings.savedInkStampUri ?? null);

  const [passwordOpen, setPasswordOpen] = useState(false);
  const [passwordIncorrect, setPasswordIncorrect] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');

  const pdfHydrated = useAppSelector((s) => s.pdfFiles.hydrated);
  const allPdfs = useAppSelector(selectCurrentPdfs);
  const allPdfsRef = useRef(allPdfs);
  allPdfsRef.current = allPdfs;
  const pageTextIntentRef = useRef<'copy' | 'highlight' | null>(null);
  // Import external Android "Open With" URI only after SQLite hydration completes
  // so repeated cold opens match the existing library entry and restore its lastPage.
  useEffect(() => {
    if (pdfId || !uri || !pdfHydrated) return;

    let cancelled = false;
    (async () => {
      try {
        const directMatch = findMatchingPdf(allPdfsRef.current, { fileUri: uri });
        if (directMatch) {
          setImportedId(directMatch.id);
          return;
        }
        const imported = await persistExternalPdfUri(uri, name);
        const shouldDeleteTempCopy = (fileUri: string) =>
          fileUri !== uri || fileUri.includes('/pdf-library/open_');
        if (cancelled) {
          if (shouldDeleteTempCopy(imported.fileUri)) deleteManagedFile(imported.fileUri);
          return;
        }
        const existing = await findMatchingPdfByContent(allPdfsRef.current, imported);
        if (cancelled) {
          if (shouldDeleteTempCopy(imported.fileUri)) deleteManagedFile(imported.fileUri);
          return;
        }
        if (existing) {
          // Clean up any redundant copy created by either JS import or the native Open With receiver
          if (imported.fileUri !== existing.fileUri && shouldDeleteTempCopy(imported.fileUri)) {
            deleteManagedFile(imported.fileUri);
          }
          setImportedId(existing.id);
        } else {
          const id = `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          dispatch(addPdfFile({ ...imported, id }));
          setImportedId(id);
        }
      } catch (err) {
        if (uri.includes('/pdf-library/open_')) {
          deleteManagedFile(uri);
        }
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Could not open PDF file.');
          setLoadingFile(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfId, uri, name, pdfHydrated, dispatch]);

  // Load PDF bytes as base64 once resolved
  useEffect(() => {
    if (!pdf?.fileUri) return;
    let cancelled = false;
    dispatch(recordPdfOpened(pdf.id));
    setCurrentPage(pdf.lastPage || 1);
    setTotalPages(pdf.pageCount || 0);
    setLoadError(null);
    setLoadingFile(true);

    readPdfAsBase64(pdf.fileUri)
      .then((b64) => {
        if (!b64) throw new Error('This PDF file is empty.');
        if (!cancelled) {
          setBase64(b64);
          setLoadingFile(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Could not read PDF file.');
          setLoadingFile(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pdf?.id, pdf?.fileUri, dispatch]);

  const currentBookmark = pdf?.bookmarks.find((b) => b.page === currentPage);
  const currentNotesCount = pdf?.annotations.length ?? 0;

  useLayoutEffect(() => {
    navigation.setOptions({
      title: pdf?.title ?? 'Reading PDF',
      headerRight: () => (
        <View style={styles.headerIcons}>
          <Pressable
            hitSlop={10}
            onPress={() => setSearchOpen((v) => !v)}
            accessibilityLabel="Search inside PDF"
          >
            <MaterialCommunityIcons
              name={searchOpen ? 'magnify-close' : 'magnify'}
              size={22}
              color={colors.heroText}
            />
          </Pressable>
          <Pressable
            hitSlop={10}
            onPress={() => {
              setBookmarkLabel(currentBookmark?.label ?? `Page ${currentPage}`);
              setBookmarkOpen(true);
            }}
            accessibilityLabel="Bookmark page"
          >
            <MaterialCommunityIcons
              name={currentBookmark ? 'bookmark' : 'bookmark-outline'}
              size={22}
              color={currentBookmark ? '#FBBF24' : colors.heroText}
            />
          </Pressable>
          <Pressable
            hitSlop={10}
            onPress={() => setToolsOpen(true)}
            accessibilityLabel="Reading settings and PDF tools"
          >
            <MaterialCommunityIcons name="tune-variant" size={22} color={colors.heroText} />
          </Pressable>
        </View>
      ),
    });
  }, [
    navigation,
    pdf?.title,
    colors.heroText,
    searchOpen,
    currentBookmark,
    currentPage,
    outline.length,
  ]);

  const handleLoaded = (info: {
    totalPages: number;
    page: number;
    outline: PdfOutlineItem[];
    extractedPreview?: string;
  }) => {
    setTotalPages(info.totalPages);
    setCurrentPage(info.page);
    setOutline(info.outline);
    if (pdf) {
      dispatch(
        updatePdfMeta({
          id: pdf.id,
          pageCount: info.totalPages,
          lastPage: info.page,
          extractedPreview: pdf.sourceScanUpdatedAt
            ? pdf.extractedPreview
            : info.extractedPreview ?? pdf.extractedPreview,
        }),
      );
    }
  };

  const handlePageChanged = (page: number, total: number) => {
    setCurrentPage(page);
    if (total > 0) setTotalPages(total);
    if (pdf) {
      dispatch(updatePdfMeta({ id: pdf.id, lastPage: page, pageCount: total || pdf.pageCount }));
    }
  };

  const handlePageText = async (page: number, text: string) => {
    const intent = pageTextIntentRef.current;
    pageTextIntentRef.current = null;
    if (!text) {
      showToast(`No selectable text found on Page ${page} (may be a scanned image)`, 'info');
      return;
    }
    if (intent === 'copy') {
      await Clipboard.setStringAsync(text);
      showToast(`Copied text from Page ${page}`, 'success');
    } else if (intent === 'highlight') {
      setNoteKind('highlight');
      setNoteText(text.slice(0, 280));
      setNotesOpen(true);
    }
  };

  const handleSaveBookmark = () => {
    if (!pdf) return;
    if (Platform.OS !== 'web') void Haptics.selectionAsync();
    dispatch(
      addPdfBookmark({
        id: pdf.id,
        page: currentPage,
        label: bookmarkLabel.trim() || `Page ${currentPage}`,
      }),
    );
    setBookmarkOpen(false);
    showToast(`Bookmarked Page ${currentPage}`, 'success');
  };

  const handleAddNote = () => {
    if (!pdf || !noteText.trim()) return;
    dispatch(
      addPdfAnnotation({
        id: pdf.id,
        page: currentPage,
        kind: noteKind,
        text: noteText,
        color: noteColor,
      }),
    );
    setNoteText('');
    showToast(noteKind === 'highlight' ? 'Highlight saved' : 'Note saved', 'success');
  };

  const handleApplyInkStampToPdf = async (stampUri: string) => {
    if (!pdf) return;
    setInkStampOpen(false);
    setSigningBusy(true);
    try {
      const created = await signOrStampExistingPdf(pdf, {
        page1Based: currentPage,
        signatureImageUri: stampUri,
      });
      // Only overwrite the saved stamp reference after stamping actually succeeds.
      dispatch(setSavedInkStampUri(stampUri));
      const id = `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      dispatch(addPdfFile({ ...created, id, allowDuplicate: true }));
      showToast(`Stamped Page ${currentPage} — saved new PDF`, 'success');
      navigation.replace('PdfViewer', { pdfId: id });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not stamp PDF', 'error');
    } finally {
      setSigningBusy(false);
    }
  };

  const handleApplySignatureToPdf = async (svgMarkup: string) => {
    if (!pdf) return;
    setSignPadOpen(false);
    setSigningBusy(true);
    try {
      dispatch(setSavedSignatureSvg(svgMarkup));
      const created = await signOrStampExistingPdf(pdf, {
        page1Based: currentPage,
        signatureSvg: svgMarkup,
      });
      const id = `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      dispatch(addPdfFile({ ...created, id, allowDuplicate: true }));
      showToast(`Signed Page ${currentPage} — saved new PDF`, 'success');
      navigation.replace('PdfViewer', { pdfId: id });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not sign PDF', 'error');
    } finally {
      setSigningBusy(false);
    }
  };

  const handleSplitPdf = async () => {
    if (!pdf) return;
    const pages = parsePageRange(splitRange, totalPages || pdf.pageCount || 1);
    if (pages.length === 0) {
      showToast('Enter a valid range like 1-3 or 2, 5', 'error');
      return;
    }
    setSplitting(true);
    try {
      const created = await extractPdfPageRange(
        pdf,
        pages,
        splitTitle.trim() || `${pdf.title} (p.${splitRange.trim()})`,
      );
      const id = `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      dispatch(addPdfFile({ ...created, id, allowDuplicate: true }));
      setSplitOpen(false);
      setToolsOpen(false);
      setSplitRange('');
      setSplitTitle('');
      showToast(`Extracted ${pages.length} pages into new PDF`, 'success');
      navigation.replace('PdfViewer', { pdfId: id });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Split failed', 'error');
    } finally {
      setSplitting(false);
    }
  };

  const adjustZoom = (delta: number) => {
    setZoom((prev) => {
      const next = Math.round(Math.max(0.6, Math.min(5.0, prev + delta)) * 100) / 100;
      return next;
    });
  };

  const jumpPage = (target: number) => {
    const clamped = Math.max(1, Math.min(totalPages || 1, target));
    setCurrentPage(clamped);
    viewerRef.current?.gotoPage(clamped);
  };

  const outdatedScan = resolvedId?.startsWith('scan_pdf_') && !pdf;
  const missingPdf = Boolean(pdfId && pdfHydrated && !pdf && !outdatedScan);
  if (loadError || outdatedScan || missingPdf) {
    return (
      <View style={[styles.centerState, { backgroundColor: colors.bg }]}>
        <MaterialCommunityIcons name="file-alert-outline" size={44} color={colors.danger} />
        <AppText bold size={16} color={colors.primaryDark}>
          Could not open PDF
        </AppText>
        <AppText size={13} color={colors.muted} style={styles.centered}>
          {outdatedScan
            ? 'Reopen the updated document from Doc Scanner.'
            : missingPdf
              ? 'This PDF could not be found in your library.'
              : loadError}
        </AppText>
        <AppButton label="Back to PDF Library" onPress={() => navigation.popTo('PdfLibrary')} />
      </View>
    );
  }

  return (
    <View style={[styles.flex, { backgroundColor: colors.bg }]}>
      {/* Inline In-PDF Search Bar */}
      {searchOpen ? (
        <View
          style={[
            styles.searchStrip,
            { backgroundColor: colors.card, borderBottomColor: colors.border },
          ]}
        >
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            onSubmitEditing={() => viewerRef.current?.search(searchQuery)}
            placeholder="Find text in PDF..."
            placeholderTextColor={colors.muted}
            returnKeyType="search"
            autoFocus
            style={[
              styles.searchInput,
              { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
            ]}
          />
          <Pressable
            onPress={() => viewerRef.current?.search(searchQuery)}
            style={[styles.searchGoBtn, { backgroundColor: colors.primary }]}
          >
            <AppText size={12} bold color="#FFFFFF">
              Find
            </AppText>
          </Pressable>
          {searchStatus.total > 0 ? (
            <View style={styles.searchNav}>
              <AppText size={11} semibold color={colors.muted}>
                {searchStatus.index}/{searchStatus.total}
              </AppText>
              <Pressable hitSlop={8} onPress={() => viewerRef.current?.searchPrev()}>
                <MaterialCommunityIcons name="chevron-up" size={20} color={colors.primaryDark} />
              </Pressable>
              <Pressable hitSlop={8} onPress={() => viewerRef.current?.searchNext()}>
                <MaterialCommunityIcons name="chevron-down" size={20} color={colors.primaryDark} />
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Main PDF Canvas */}
      {loadingFile || !base64 ? (
        <View style={styles.centerState}>
          <ActivityIndicator size="large" color={colors.primary} />
          <AppText size={13} color={colors.muted}>
            Opening PDF...
          </AppText>
        </View>
      ) : (
        <PdfJsCanvasViewer
          ref={viewerRef}
          base64={base64}
          initialPage={pdf?.lastPage ?? 1}
          theme={readingTheme}
          viewMode={viewMode}
          zoom={zoom}
          onLoaded={handleLoaded}
          onZoomChanged={setZoom}
          onPageChanged={handlePageChanged}
          onSearchResult={(res) => {
            setSearchStatus({ total: res.totalMatches, index: res.currentIndex });
            if (res.totalMatches === 0 && searchQuery.trim()) {
              showToast(`No matches for “${searchQuery.trim()}”`, 'info');
            }
          }}
          onPageText={(p, text) => void handlePageText(p, text)}
          onPasswordRequired={(incorrect) => {
            setPasswordIncorrect(incorrect);
            setPasswordOpen(true);
          }}
          onError={(msg) => showToast(msg, 'error')}
        />
      )}

      {/* Bottom Acrobat-style Floating Control Bar */}
      <View
        style={[
          styles.bottomBar,
          {
            backgroundColor: colors.card,
            borderTopColor: colors.border,
            paddingBottom: Math.max(bottomInset, 10),
          },
        ]}
      >
        <View style={styles.pageControls}>
          <Pressable
            hitSlop={10}
            disabled={currentPage <= 1}
            onPress={() => jumpPage(currentPage - 1)}
            style={({ pressed }) => [styles.ctrlBtn, { opacity: currentPage <= 1 ? 0.35 : pressed ? 0.6 : 1 }]}
          >
            <MaterialCommunityIcons name="chevron-left" size={22} color={colors.primaryDark} />
          </Pressable>
          <Pressable
            onPress={() => {
              setContentsTab('goto');
              setGotoInput(String(currentPage));
              setContentsOpen(true);
            }}
            style={[styles.pagePill, { backgroundColor: colors.surface }]}
          >
            <AppText size={12} bold color={colors.primaryDark}>
              {currentPage} / {totalPages || '—'}
            </AppText>
          </Pressable>
          <Pressable
            hitSlop={10}
            disabled={totalPages > 0 && currentPage >= totalPages}
            onPress={() => jumpPage(currentPage + 1)}
            style={({ pressed }) => [
              styles.ctrlBtn,
              { opacity: totalPages > 0 && currentPage >= totalPages ? 0.35 : pressed ? 0.6 : 1 },
            ]}
          >
            <MaterialCommunityIcons name="chevron-right" size={22} color={colors.primaryDark} />
          </Pressable>
        </View>

        <View style={styles.zoomControls}>
          <Pressable
            hitSlop={8}
            onPress={() => setNotesOpen(true)}
            accessibilityLabel="Notes and highlights"
            style={styles.ctrlBtn}
          >
            <MaterialCommunityIcons name="note-edit-outline" size={20} color={colors.primaryDark} />
          </Pressable>
          <Pressable
            hitSlop={8}
            onPress={() => {
              setContentsTab(outline.length > 0 ? 'outline' : 'goto');
              setGotoInput(String(currentPage));
              setContentsOpen(true);
            }}
            accessibilityLabel="Contents and bookmarks"
            style={styles.ctrlBtn}
          >
            <MaterialCommunityIcons name="format-list-bulleted" size={20} color={colors.primaryDark} />
          </Pressable>
          <Pressable hitSlop={8} onPress={() => adjustZoom(-0.2)} accessibilityRole="button" accessibilityLabel="Zoom out" disabled={zoom <= 0.6} style={styles.ctrlBtn}>
            <MaterialCommunityIcons name="magnify-minus-outline" size={20} color={colors.primaryDark} />
          </Pressable>
          <Pressable onPress={() => setZoom(1.0)} accessibilityRole="button" accessibilityLabel="Reset zoom" disabled={zoom === 1} hitSlop={6}>
            <AppText size={12} semibold color={colors.muted}>
              {Math.round(zoom * 100)}%
            </AppText>
          </Pressable>
          <Pressable hitSlop={8} onPress={() => adjustZoom(0.2)} accessibilityRole="button" accessibilityLabel="Zoom in" disabled={zoom >= 5} style={styles.ctrlBtn}>
            <MaterialCommunityIcons name="magnify-plus-outline" size={20} color={colors.primaryDark} />
          </Pressable>
        </View>
      </View>

      {/* Bookmark Sheet */}
      <BottomSheetModal
        visible={bookmarkOpen}
        title={currentBookmark ? `Edit Bookmark (Page ${currentPage})` : `Bookmark Page ${currentPage}`}
        onClose={() => setBookmarkOpen(false)}
      >
        <TextInput
          value={bookmarkLabel}
          onChangeText={setBookmarkLabel}
          placeholder="Bookmark label"
          placeholderTextColor={colors.muted}
          style={[
            styles.input,
            { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
          ]}
        />
        <View style={styles.sheetActionStack}>
          <AppButton label="Save" icon="bookmark-check" onPress={handleSaveBookmark} />
          {currentBookmark && pdf ? (
            <AppButton
              label="Remove"
              icon="bookmark-remove-outline"
              variant="danger"
              onPress={() => {
                dispatch(removePdfBookmark({ id: pdf.id, bookmarkId: currentBookmark.id }));
                setBookmarkOpen(false);
                showToast('Bookmark removed', 'info');
              }}
            />
          ) : null}
        </View>
      </BottomSheetModal>

      {/* Notes & Highlights Sheet */}
      <BottomSheetModal
        visible={notesOpen}
        title={`Notes & Highlights (${currentNotesCount})`}
        subtitle={`Currently on Page ${currentPage}`}
        onClose={() => setNotesOpen(false)}
      >
        <View style={styles.chipRow}>
          <Chip
            label="Note"
            icon="note-text-outline"
            active={noteKind === 'note'}
            onPress={() => setNoteKind('note')}
          />
          <Chip
            label="Highlight"
            icon="marker"
            active={noteKind === 'highlight'}
            onPress={() => setNoteKind('highlight')}
          />
          <Chip
            label="Extract"
            icon="text-box-outline"
            onPress={() => {
              pageTextIntentRef.current = 'highlight';
              setNotesOpen(false);
              viewerRef.current?.extractPageText(currentPage);
            }}
          />
        </View>

        <View style={styles.colorRow}>
          {ANNOTATION_COLORS.map((c) => (
            <Pressable
              key={c.id}
              onPress={() => setNoteColor(c.hex)}
              style={[
                styles.colorDot,
                {
                  backgroundColor: c.hex,
                  borderColor: noteColor === c.hex ? colors.primaryDark : 'transparent',
                },
              ]}
            />
          ))}
        </View>

        <TextInput
          value={noteText}
          onChangeText={setNoteText}
          placeholder={noteKind === 'highlight' ? 'Highlighted text' : 'Note'}
          placeholderTextColor={colors.muted}
          multiline
          numberOfLines={3}
          style={[
            styles.input,
            styles.multiline,
            { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
          ]}
        />
        <AppButton
          label="Save"
          icon="content-save-outline"
          disabled={!noteText.trim()}
          onPress={handleAddNote}
        />

        {pdf && pdf.annotations.length > 0 ? (
          <ScrollView style={styles.notesList} contentContainerStyle={styles.notesListContent}>
            {pdf.annotations.map((ann) => (
              <View
                key={ann.id}
                style={[
                  styles.noteItem,
                  { backgroundColor: colors.surface, borderLeftColor: ann.color },
                ]}
              >
                <Pressable
                  style={styles.flex}
                  onPress={() => {
                    setNotesOpen(false);
                    jumpPage(ann.page);
                  }}
                >
                  <AppText size={11} bold color={colors.primary}>
                    Page {ann.page} · {ann.kind === 'highlight' ? 'Highlight' : 'Note'}
                  </AppText>
                  <AppText size={13} color={colors.text}>
                    {ann.text}
                  </AppText>
                </Pressable>
                <Pressable
                  hitSlop={8}
                  onPress={() =>
                    dispatch(removePdfAnnotation({ id: pdf.id, annotationId: ann.id }))
                  }
                >
                  <MaterialCommunityIcons name="trash-can-outline" size={17} color={colors.danger} />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        ) : null}
      </BottomSheetModal>

      {/* Contents / Outline / Bookmarks / Jump to Page Sheet */}
      <BottomSheetModal
        visible={contentsOpen}
        title="Navigate Document"
        onClose={() => setContentsOpen(false)}
      >
        <View style={styles.chipRow}>
          <Chip
            label={`Contents (${outline.length})`}
            icon="format-list-bulleted"
            active={contentsTab === 'outline'}
            onPress={() => setContentsTab('outline')}
          />
          <Chip
            label={`Bookmarks (${pdf?.bookmarks.length ?? 0})`}
            icon="bookmark-outline"
            active={contentsTab === 'bookmarks'}
            onPress={() => setContentsTab('bookmarks')}
          />
          <Chip
            label="Page"
            icon="page-next-outline"
            active={contentsTab === 'goto'}
            onPress={() => setContentsTab('goto')}
          />
        </View>

        {contentsTab === 'outline' ? (
          outline.length === 0 ? (
            <AppText size={13} color={colors.muted}>
              This PDF does not include an embedded Table of Contents. Use Bookmarks or Go to Page.
            </AppText>
          ) : (
            <ScrollView style={styles.notesList} contentContainerStyle={styles.notesListContent}>
              {outline.map((item, idx) => (
                <Pressable
                  key={`${item.title}-${idx}`}
                  onPress={() => {
                    setContentsOpen(false);
                    jumpPage(item.page);
                  }}
                  style={[
                    styles.navRow,
                    {
                      backgroundColor: colors.surface,
                      paddingLeft: 12 + item.depth * 14,
                    },
                  ]}
                >
                  <AppText size={13} color={colors.primaryDark} numberOfLines={1} style={styles.flex}>
                    {item.title}
                  </AppText>
                  <AppText size={12} bold color={colors.primary}>
                    p.{item.page}
                  </AppText>
                </Pressable>
              ))}
            </ScrollView>
          )
        ) : contentsTab === 'bookmarks' ? (
          !pdf || pdf.bookmarks.length === 0 ? (
            <AppText size={13} color={colors.muted}>
              No bookmarks yet. Tap the bookmark icon in the top bar on any page to save one.
            </AppText>
          ) : (
            <ScrollView style={styles.notesList} contentContainerStyle={styles.notesListContent}>
              {pdf.bookmarks.map((bm) => (
                <Pressable
                  key={bm.id}
                  onPress={() => {
                    setContentsOpen(false);
                    jumpPage(bm.page);
                  }}
                  style={[styles.navRow, { backgroundColor: colors.surface }]}
                >
                  <MaterialCommunityIcons name="bookmark" size={16} color="#F59E0B" />
                  <AppText size={13} color={colors.primaryDark} style={styles.flex}>
                    {bm.label}
                  </AppText>
                  <AppText size={12} bold color={colors.primary}>
                    p.{bm.page}
                  </AppText>
                </Pressable>
              ))}
            </ScrollView>
          )
        ) : (
          <View style={styles.sheetActionStack}>
            <TextInput
              value={gotoInput}
              onChangeText={setGotoInput}
              keyboardType="number-pad"
              placeholder={`Enter page number (1 – ${totalPages || 1})`}
              placeholderTextColor={colors.muted}
              style={[
                styles.input,
                { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
              ]}
            />
            <AppButton
              label="Jump"
              icon="arrow-right-circle-outline"
              onPress={() => {
                const n = parseInt(gotoInput, 10);
                if (!Number.isNaN(n)) {
                  setContentsOpen(false);
                  jumpPage(n);
                }
              }}
            />
          </View>
        )}
      </BottomSheetModal>

      {/* Reading Theme, View Mode & Acrobat Tools Sheet */}
      <BottomSheetModal
        visible={toolsOpen}
        title="Reader Settings & PDF Tools"
        onClose={() => setToolsOpen(false)}
      >
        <View style={styles.field}>
          <AppText size={12} bold color={colors.muted}>
            READING THEME
          </AppText>
          <View style={styles.chipRow}>
            <Chip
              label="Light"
              icon="white-balance-sunny"
              active={readingTheme === 'light'}
              onPress={() => setReadingTheme('light')}
            />
            <Chip
              label="Sepia"
              icon="book-open-variant"
              active={readingTheme === 'sepia'}
              onPress={() => setReadingTheme('sepia')}
            />
            <Chip
              label="Dark"
              icon="weather-night"
              active={readingTheme === 'dark'}
              onPress={() => setReadingTheme('dark')}
            />
          </View>
        </View>

        <View style={styles.field}>
          <AppText size={12} bold color={colors.muted}>
            PAGE LAYOUT
          </AppText>
          <View style={styles.chipRow}>
            <Chip
              label="Scroll"
              icon="view-sequential-outline"
              active={viewMode === 'continuous'}
              onPress={() => setViewMode('continuous')}
            />
            <Chip
              label="Single"
              icon="file-outline"
              active={viewMode === 'single'}
              onPress={() => setViewMode('single')}
            />
          </View>
        </View>

        <View style={styles.sheetActionStack}>
          <AppButton
            label={signingBusy ? 'Signing PDF...' : `Sign Page ${currentPage} (E-Signature)`}
            icon="draw-pen"
            disabled={signingBusy}
            onPress={() => {
              setToolsOpen(false);
              if (savedSignatureSvg) {
                void handleApplySignatureToPdf(savedSignatureSvg);
              } else {
                setSignPadOpen(true);
              }
            }}
          />
          {savedSignatureSvg ? (
            <AppButton
              label="Redraw"
              icon="pencil-outline"
              variant="secondary"
              disabled={signingBusy}
              onPress={() => {
                setToolsOpen(false);
                setSignPadOpen(true);
              }}
            />
          ) : null}
          <AppButton
            label={
              savedInkStampUri
                ? `Place Ink Stamp on Page ${currentPage}`
                : 'Extract Real Ink Stamp'
            }
            icon="stamper"
            variant="secondary"
            disabled={signingBusy}
            onPress={() => {
              setToolsOpen(false);
              if (savedInkStampUri) {
                void handleApplyInkStampToPdf(savedInkStampUri);
              } else {
                setInkStampOpen(true);
              }
            }}
          />
          {savedInkStampUri ? (
            <AppButton
              label="Change Ink Stamp"
              icon="stamper"
              variant="secondary"
              disabled={signingBusy}
              onPress={() => {
                setToolsOpen(false);
                setInkStampOpen(true);
              }}
            />
          ) : null}
          <AppButton
            label={`Copy Text From Page ${currentPage}`}
            icon="content-copy"
            variant="secondary"
            onPress={() => {
              pageTextIntentRef.current = 'copy';
              setToolsOpen(false);
              viewerRef.current?.extractPageText(currentPage);
            }}
          />
          <AppButton
            label="Split"
            icon="content-cut"
            variant="secondary"
            onPress={() => {
              setToolsOpen(false);
              setSplitRange(`1-${Math.min(2, totalPages || 1)}`);
              setSplitTitle('');
              setSplitOpen(true);
            }}
          />
          {pdf ? (
            <View style={styles.rowBtns}>
              <AppButton
                label="Share"
                icon="share-variant-outline"
                variant="secondary"
                onPress={() => {
                  setToolsOpen(false);
                  void sharePdfFile(pdf).catch((e) =>
                    showToast(e instanceof Error ? e.message : 'Share failed', 'error'),
                  );
                }}
                style={styles.flex}
              />
              <AppButton
                label="Print"
                icon="printer-outline"
                variant="secondary"
                onPress={() => {
                  setToolsOpen(false);
                  void printPdfFile(pdf).catch((e) =>
                    showToast(e instanceof Error ? e.message : 'Print failed', 'error'),
                  );
                }}
                style={styles.flex}
              />
            </View>
          ) : null}
        </View>
      </BottomSheetModal>

      {/* Split / Extract Pages Sheet */}
      <BottomSheetModal
        visible={splitOpen}
        title="Extract / Split Pages"
        subtitle={`This PDF has ${totalPages || pdf?.pageCount || 1} pages. Creates a new PDF offline.`}
        onClose={() => setSplitOpen(false)}
      >
        <TextInput
          value={splitRange}
          onChangeText={setSplitRange}
          placeholder="Page range (e.g., 1-3, 5)"
          placeholderTextColor={colors.muted}
          style={[
            styles.input,
            { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
          ]}
        />
        <TextInput
          value={splitTitle}
          onChangeText={setSplitTitle}
          placeholder="New PDF title (optional)"
          placeholderTextColor={colors.muted}
          style={[
            styles.input,
            { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
          ]}
        />
        <AppButton
          label={splitting ? 'Extracting...' : 'Extract'}
          icon="content-cut"
          disabled={splitting || !splitRange.trim()}
          onPress={() => void handleSplitPdf()}
        />
      </BottomSheetModal>

      {/* Password-Protected PDF Sheet */}
      <BottomSheetModal
        visible={passwordOpen}
        title="Password Required"
        subtitle={
          passwordIncorrect
            ? 'Incorrect password — please try again.'
            : 'Enter the password to unlock this PDF.'
        }
        onClose={() => setPasswordOpen(false)}
      >
        <TextInput
          value={passwordInput}
          onChangeText={setPasswordInput}
          secureTextEntry
          style={[
            styles.input,
            { backgroundColor: colors.inputBg, borderColor: colors.border, color: colors.text },
          ]}
        />
        <AppButton
          label="Unlock"
          icon="lock-open-outline"
          disabled={!passwordInput}
          onPress={() => {
            setPasswordOpen(false);
            viewerRef.current?.submitPassword(passwordInput);
            setPasswordInput('');
          }}
        />
      </BottomSheetModal>

      <SignaturePadModal
        visible={signPadOpen}
        onClose={() => setSignPadOpen(false)}
        onSaveSignature={(svg) => void handleApplySignatureToPdf(svg)}
      />

      <InkStampExtractorModal
        visible={inkStampOpen}
        initialStampUri={savedInkStampUri}
        onClose={() => setInkStampOpen(false)}
        onSaveStamp={(uri) => void handleApplyInkStampToPdf(uri)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerIcons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingRight: 2,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.sm + 2,
  },
  centered: { textAlign: 'center' },
  searchStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: spacing.sm + 4,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  searchInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 13,
  },
  searchGoBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
  },
  searchNav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingTop: 8,
    borderTopWidth: 1,
  },
  pageControls: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  zoomControls: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ctrlBtn: { padding: 4 },
  pagePill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  field: { gap: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs + 2 },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
  colorRow: { flexDirection: 'row', gap: 10 },
  colorDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
  },
  sheetActionStack: { gap: spacing.sm },
  rowBtns: { flexDirection: 'row', gap: spacing.sm },
  notesList: { maxHeight: 220 },
  notesListContent: { gap: spacing.xs + 2 },
  noteItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 10,
    borderRadius: radius.md,
    borderLeftWidth: 4,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.md,
  },
});
