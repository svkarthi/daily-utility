import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { type ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { useStore } from 'react-redux';

import { useToast } from '@core/components/ToastProvider';
import { ImageLightboxModal } from '@core/components/ImageLightboxModal';
import { ZoomablePreview, type PreviewZoom } from '@core/components/ZoomablePreview';
import { AppButton, AppText, Card, Chip, useStickyFooterPadding } from '@core/components/ui';
import {
  cleanupUnreferencedScanUris,
  releaseActiveScanUris,
  retainActiveScanUris,
} from '@core/storage/activeScanUris';
import type { RootState } from '@core/store';
import { useAppDispatch, useAppSelector } from '@core/store/hooks';
import {
  deleteEditPreset,
  saveEditPreset,
  setSavedInkStampUri,
  setSavedSignatureSvg,
} from '@core/store/settingsSlice';
import { radius, spacing, useTheme } from '@core/theme';
import AdjustPageModal from '../components/AdjustPageModal';
import AutoRedactModal from '../components/AutoRedactModal';
import BeforeAfterCompare from '../components/BeforeAfterCompare';
import CropStraightenModal from '../components/CropStraightenModal';
import ExportPdfSheet from '../components/ExportPdfSheet';
import PageMarkupModal from '../components/PageMarkupModal';
import PagePreviewImage from '../components/PagePreviewImage';
import RestoreAndExpandModal from '../components/RestoreAndExpandModal';
import SplitSpreadModal from '../components/SplitSpreadModal';
import ToneLabModal from '../components/ToneLabModal';
import type { ScannerStackParamList } from '../navigation/types';
import { exportDocumentAsPdf } from '../services/pdfExportService';
import {
  captureScanPages,
  isAutoCornerScannerAvailable,
  rotateNativeImage90,
  type ScanSource,
} from '../services/scanImageService';
import {
  addDocument,
  cloneScannedPage,
  copyPageToClipboard,
  updateDocument,
} from '../store/documentsSlice';
import {
  DOC_CATEGORIES,
  SCAN_FILTERS,
  type DocCategory,
  type DocLayout,
  type PageAnnotation,
  type PdfExtraOptions,
  type PdfQuality,
  type ScanFilter,
  type ScannedDocument,
  type ScannedPage,
  type ToneRecipe,
} from '../types';
import { applyToneRecipe } from '../services/imageTransformService';
import { renderPageForExport } from '../services/pageRenderService';
import { getSafeDocumentOcrText, movePage, nextRotation } from '../utils/docUtils';
import { hasSensitiveMarkup, rotateAnnotations90Cw } from '../utils/imageGeometry';

function defaultScanTitle(layout: DocLayout): string {
  const today = new Date().toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return layout === 'idCard' ? `ID Card — ${today}` : `Scan — ${today}`;
}

export default function ScanEditorScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<ScannerStackParamList>>();
  const route = useRoute<RouteProp<ScannerStackParamList, 'ScanEditor'>>();
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const { colors } = useTheme();
  const { showToast } = useToast();
  const stickyFooterPadding = useStickyFooterPadding();

  const [persistedDocId, setPersistedDocId] = useState<string | null>(
    route.params?.documentId ?? null,
  );
  const persistedDocIdRef = useRef<string | null>(route.params?.documentId ?? null);
  // Keep one stable document ID across draft -> first save so retrying an export
  // never changes ExportPdfSheet's doc.id and resets Lock / password / watermark.
  const sessionDocIdRef = useRef<string>(
    route.params?.documentId ??
      `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
  );
  const initialSource = route.params?.initialSource;
  const initialLayout = route.params?.initialLayout;
  const existing = useAppSelector((s) =>
    persistedDocId ? s.documents.items.find((d) => d.id === persistedDocId) : undefined,
  );
  const savedSignatureSvg = useAppSelector((s) => s.settings.savedSignatureSvg);
  const savedInkStampUri = useAppSelector((s) => s.settings.savedInkStampUri ?? null);
  const savedEditPresets = useAppSelector((s) => s.settings.savedEditPresets ?? []);
  const copiedPage = useAppSelector((s) => s.documents.copiedPage);
  const titleInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const [title, setTitle] = useState(existing?.title ?? '');
  const [layout, setLayout] = useState<DocLayout>(
    existing?.layout ?? initialLayout ?? 'standard',
  );
  const [category, setCategory] = useState<DocCategory>(
    existing?.category ?? 'personal',
  );
  const notes = existing?.notes ?? '';
  const [ocrText, setOcrText] = useState(existing?.ocrText ?? '');
  const [ocrStale, setOcrStaleState] = useState(
    () => Boolean(existing?.ocrText?.trim() && !getSafeDocumentOcrText(existing)),
  );
  const ocrStaleRef = useRef(ocrStale);
  const setOcrStale = useCallback((next: boolean) => {
    ocrStaleRef.current = next;
    setOcrStaleState(next);
  }, []);
  const [pages, updatePages] = useState<ScannedPage[]>(existing?.pages ?? []);
  const pagesRef = useRef<ScannedPage[]>(existing?.pages ?? []);
  type EditorSnapshot = {
    pages: ScannedPage[];
    toneByPage: Record<string, ToneRecipe>;
    ocrStale: boolean;
  };
  const [historyPast, setHistoryPast] = useState<EditorSnapshot[]>([]);
  const [historyFuture, setHistoryFuture] = useState<EditorSnapshot[]>([]);
  const originalPagesRef = useRef<Map<string, ScannedPage>>(
    new Map((existing?.pages ?? []).map((p) => [p.id, p])),
  );
  const sessionSeenUrisRef = useRef<Set<string>>(
    new Set((existing?.pages ?? []).map((p) => p.uri)),
  );
  const editorOwnerIdRef = useRef(
    `scan-editor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  );
  const lastToneByPageRef = useRef<Map<string, ToneRecipe>>(new Map());
  // Invalidate pending extraction synchronously, including edits batched by React.
  const ocrRevision = useRef(0);
  const setPages = useCallback((next: React.SetStateAction<ScannedPage[]>) => {
    const prev = pagesRef.current;
    const resolved = typeof next === 'function' ? next(prev) : next;
    ocrRevision.current += 1;
    if (resolved === prev) return;
    const prevSnapshot: EditorSnapshot = {
      pages: prev,
      toneByPage: Object.fromEntries(lastToneByPageRef.current.entries()),
      ocrStale: ocrStaleRef.current,
    };
    // Keep history/ref bookkeeping outside React's state updater so it stays pure.
    pagesRef.current = resolved;
    for (const p of resolved) {
      if (p.uri) sessionSeenUrisRef.current.add(p.uri);
      if (!originalPagesRef.current.has(p.id)) {
        originalPagesRef.current.set(p.id, p);
      }
    }
    updatePages(resolved);
    setHistoryPast((past) => [...past.slice(-24), prevSnapshot]);
    setHistoryFuture([]);
  }, []);
  const [selectedIdx, setSelectedIdx] = useState(0);

  // Retain all URIs reachable from current pages, Undo/Redo stacks, and Compare baseline
  // so disk cleanup never deletes files while the editor session is open.
  useEffect(() => {
    const retained = new Set<string>();
    const collect = (list: ScannedPage[]) => {
      for (const p of list) {
        if (p.uri) retained.add(p.uri);
        for (const ann of p.annotations ?? []) {
          if (ann.type === 'stamp' && ann.imageUri) retained.add(ann.imageUri);
        }
      }
    };
    collect(pages);
    for (const snap of historyPast) collect(snap.pages);
    for (const snap of historyFuture) collect(snap.pages);
    collect(Array.from(originalPagesRef.current.values()));
    retainActiveScanUris(editorOwnerIdRef.current, retained);
  }, [pages, historyPast, historyFuture]);

  useEffect(() => {
    const ownerId = editorOwnerIdRef.current;
    return () => {
      releaseActiveScanUris(ownerId);
      cleanupUnreferencedScanUris(store.getState(), Array.from(sessionSeenUrisRef.current));
    };
  }, [store]);

  const [previewZoom, setPreviewZoom] = useState<PreviewZoom | null>(null);
  const [markupOpen, setMarkupOpen] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [toneLabOpen, setToneLabOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [autoRedactOpen, setAutoRedactOpen] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const [compareMode, setCompareMode] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [copiedEdits, setCopiedEdits] = useState<{
    filter: ScanFilter;
    toneRecipe?: ToneRecipe;
  } | null>(null);
  const [exportSheetDoc, setExportSheetDoc] = useState<ScannedDocument | null>(null);
  const [busy, setBusy] = useState(false);

  const launchedInitial = useRef(false);

  const handleAddPages = useCallback(
    async (source: ScanSource) => {
      try {
        const { pages: added, usedAutoCornerDetection } = await captureScanPages(source);
        if (added.length > 0) {
          const next = [...pagesRef.current, ...added];
          setPages(next);
          setSelectedIdx(next.length - 1);
          if (ocrText.trim()) setOcrStale(true);
          showToast(
            usedAutoCornerDetection
              ? `Auto-cropped ${added.length} ${added.length === 1 ? 'page' : 'pages'}`
              : `Added ${added.length} ${added.length === 1 ? 'page' : 'pages'}`,
            'success',
          );
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not capture page', 'error');
      }
    },
    [showToast],
  );

  useEffect(() => {
    if (!existing && initialSource && !launchedInitial.current) {
      launchedInitial.current = true;
      void handleAddPages(initialSource);
    }
  }, [existing, initialSource, handleAddPages]);

  const activePage = pages[selectedIdx] ?? pages[0];

  const handleSetFilter = (filter: ScanFilter) => {
    if (!activePage) return;
    setPages((prev) =>
      prev.map((p, idx) => (idx === selectedIdx ? { ...p, filter } : p)),
    );
  };

  const handleApplyFilterAll = () => {
    if (!activePage) return;
    setPages((prev) => prev.map((p) => ({ ...p, filter: activePage.filter })));
    showToast(`Applied "${activePage.filter}" filter to all pages`, 'info');
  };

  const handleRotate = async () => {
    if (!activePage || busy) return;
    const targetPage = activePage;
    setBusy(true);
    try {
      const rotatedUri =
        targetPage.rotation % 360 === 0
          ? await rotateNativeImage90(targetPage.uri)
          : null;
      setPages((prev) =>
        prev.map((p) => {
          if (p.id !== targetPage.id) return p;
          const rotatedAnns = rotateAnnotations90Cw(p.annotations);
          if (rotatedUri) {
            return { ...p, uri: rotatedUri, rotation: 0, annotations: rotatedAnns };
          }
          return { ...p, rotation: nextRotation(p.rotation), annotations: rotatedAnns };
        }),
      );
      if (ocrText.trim()) setOcrStale(true);
      showToast('Rotated 90°', 'info');
    } finally {
      setBusy(false);
    }
  };

  const handleRetakePage = async () => {
    if (!activePage || busy) return;
    const targetPage = activePage;
    setBusy(true);
    try {
      const source: ScanSource = Platform.OS === 'web' ? 'library' : 'camera';
      const { pages: captured } = await captureScanPages(source, { maxPages: 1 });
      if (captured.length === 0) return;
      const replacement = captured[0];
      const hadMarkup = Boolean(targetPage.annotations?.length);
      setPages((prev) =>
        prev.map((p) =>
          p.id === targetPage.id
            ? {
                ...p,
                id: replacement.id,
                uri: replacement.uri,
                rotation: 0,
                annotations: undefined,
                annotationSpace: undefined,
              }
            : p,
        ),
      );
      lastToneByPageRef.current.delete(targetPage.id);
      setCompareMode(false);
      if (ocrText.trim()) setOcrStale(true);
      showToast(hadMarkup ? 'Page retaken (previous markup cleared)' : 'Page retaken', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not retake page', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCroppedUri = (newUri: string) => {
    const hadMarkup = Boolean(activePage?.annotations?.length);
    setPages((prev) =>
      prev.map((p, idx) =>
        idx === selectedIdx
          ? {
              ...p,
              uri: newUri,
              rotation: 0,
              annotations: undefined,
              annotationSpace: undefined,
            }
          : p,
      ),
    );
    if (ocrText.trim()) setOcrStale(true);
    showToast(
      hadMarkup ? 'Cropped & straightened — re-apply markup if needed' : 'Cropped & straightened',
      'success',
    );
  };

  const handleApplyAdjustedUri = (
    newUri: string,
    meta?: { burnedMarkup?: boolean; filter?: ScanFilter },
  ) => {
    // Brightness & contrast preserve exact page geometry; if De-Shadow / Tone Lab burned
    // sensitive markup into pixels, clear rotation & annotations so they are not double-applied.
    setPages((prev) =>
      prev.map((p, idx) => {
        if (idx !== selectedIdx) return p;
        const nextFilter = meta?.filter ?? p.filter;
        if (meta?.burnedMarkup) {
          return {
            ...p,
            uri: newUri,
            filter: nextFilter,
            rotation: 0,
            annotations: undefined,
            annotationSpace: undefined,
          };
        }
        return { ...p, uri: newUri, filter: nextFilter };
      }),
    );
    if (ocrText.trim()) setOcrStale(true);
    showToast('Adjustments applied', 'success');
  };

  const handleApplyToneLabUri = (
    newUri: string,
    recipe: ToneRecipe,
    meta?: { burnedMarkup?: boolean; filter?: ScanFilter },
  ) => {
    const targetId = activePage?.id;
    // Apply page update BEFORE recording the new recipe so Undo snapshots preserve the prior recipe.
    handleApplyAdjustedUri(newUri, meta);
    if (targetId) {
      lastToneByPageRef.current.set(targetId, recipe);
    }
  };

  const handleCopyEdits = () => {
    if (!activePage) return;
    setCopiedEdits({
      filter: activePage.filter,
      toneRecipe: lastToneByPageRef.current.get(activePage.id),
    });
    showToast('Copied page edits — tap Paste Edits on any page', 'success');
  };

  const handlePasteEdits = async () => {
    if (!activePage || !copiedEdits || busy) return;
    const targetPage = activePage;
    setBusy(true);
    try {
      let nextUri = targetPage.uri;
      let burnedMarkup = false;
      if (copiedEdits.toneRecipe) {
        let sourceUri = targetPage.uri;
        if (hasSensitiveMarkup(targetPage.annotations)) {
          const sanitized = await renderPageForExport(
            { ...targetPage, filter: 'original' },
            { format: 'jpeg', quality: 'high' },
          );
          sourceUri = sanitized.uri;
          burnedMarkup = true;
        }
        const res = await applyToneRecipe(sourceUri, copiedEdits.toneRecipe);
        if (res.status !== 'applied') {
          // Never mutate the page (or clear redactions) unless the edited pixels were produced.
          showToast(
            res.status === 'unavailable'
              ? res.message
              : 'Could not apply copied tone edits to this page.',
            'error',
          );
          return;
        }
        nextUri = res.uri;
      }
      setPages((prev) =>
        prev.map((p) =>
          p.id === targetPage.id
            ? burnedMarkup
              ? {
                  ...p,
                  uri: nextUri,
                  filter: copiedEdits.filter,
                  rotation: 0,
                  annotations: undefined,
                  annotationSpace: undefined,
                }
              : { ...p, uri: nextUri, filter: copiedEdits.filter }
            : p,
        ),
      );
      if (copiedEdits.toneRecipe) {
        lastToneByPageRef.current.set(targetPage.id, copiedEdits.toneRecipe);
      }
      if (ocrText.trim()) setOcrStale(true);
      showToast('Pasted edits onto page', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not paste edits', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyAutoRedactions = (newRedactions: PageAnnotation[]) => {
    if (!activePage || newRedactions.length === 0) return;
    setPages((prev) =>
      prev.map((p, idx) =>
        idx === selectedIdx
          ? {
              ...p,
              annotations: [...(p.annotations ?? []), ...newRedactions],
              annotationSpace: 'image',
            }
          : p,
      ),
    );
    if (ocrText.trim()) setOcrStale(true);
    showToast(
      `Redacted ${newRedactions.length} sensitive item${newRedactions.length === 1 ? '' : 's'}`,
      'success',
    );
  };

  const handleApplySplit = (firstUri: string, secondUri: string) => {
    if (!activePage) return;
    const now = new Date().toISOString();
    // SplitSpreadModal burns rotation and all annotations into the split source pixels.
    const firstPage: ScannedPage = {
      id: `page_${Date.now()}_a_${Math.random().toString(36).slice(2, 6)}`,
      uri: firstUri,
      rotation: 0,
      filter: activePage.filter,
      addedAt: now,
    };
    const secondPage: ScannedPage = {
      id: `page_${Date.now()}_b_${Math.random().toString(36).slice(2, 6)}`,
      uri: secondUri,
      rotation: 0,
      filter: activePage.filter,
      addedAt: now,
    };
    setPages((prev) => {
      const next = [...prev];
      next.splice(selectedIdx, 1, firstPage, secondPage);
      return next;
    });
    lastToneByPageRef.current.delete(activePage.id);
    setCompareMode(false);
    if (ocrText.trim()) setOcrStale(true);
    showToast('Split spread into 2 clean pages', 'success');
  };

  const handleUndo = () => {
    if (historyPast.length === 0) return;
    const previous = historyPast[historyPast.length - 1];
    const current: EditorSnapshot = {
      pages: pagesRef.current,
      toneByPage: Object.fromEntries(lastToneByPageRef.current.entries()),
      ocrStale: ocrStaleRef.current,
    };
    ocrRevision.current += 1;
    setHistoryPast((past) => past.slice(0, -1));
    setHistoryFuture((future) => [current, ...future.slice(0, 24)]);
    pagesRef.current = previous.pages;
    lastToneByPageRef.current = new Map(Object.entries(previous.toneByPage));
    setOcrStale(previous.ocrStale);
    updatePages(previous.pages);
    setSelectedIdx((idx) => Math.max(0, Math.min(idx, Math.max(0, previous.pages.length - 1))));
    showToast('Undid last change', 'info');
  };

  const handleRedo = () => {
    if (historyFuture.length === 0) return;
    const next = historyFuture[0];
    const current: EditorSnapshot = {
      pages: pagesRef.current,
      toneByPage: Object.fromEntries(lastToneByPageRef.current.entries()),
      ocrStale: ocrStaleRef.current,
    };
    ocrRevision.current += 1;
    setHistoryFuture((future) => future.slice(1));
    setHistoryPast((past) => [...past.slice(-24), current]);
    pagesRef.current = next.pages;
    lastToneByPageRef.current = new Map(Object.entries(next.toneByPage));
    setOcrStale(next.ocrStale);
    updatePages(next.pages);
    setSelectedIdx((idx) => Math.max(0, Math.min(idx, Math.max(0, next.pages.length - 1))));
    showToast('Redid change', 'info');
  };

  const handleDuplicatePage = () => {
    if (!activePage) return;
    const copy = cloneScannedPage(activePage);
    const insertAt = Math.min(pages.length, selectedIdx + 1);
    setPages((prev) => {
      const next = [...prev];
      next.splice(insertAt, 0, copy);
      return next;
    });
    setSelectedIdx(insertAt);
    if (ocrText.trim()) setOcrStale(true);
    showToast('Page duplicated', 'success');
  };

  const handleCopyPage = () => {
    if (!activePage) return;
    dispatch(copyPageToClipboard(activePage));
    showToast('Page copied — tap Paste to insert', 'success');
  };

  const handlePastePage = () => {
    if (!copiedPage) {
      showToast('Copy a page first before pasting', 'info');
      return;
    }
    const pasted = cloneScannedPage(copiedPage);
    const insertAt = pages.length === 0 ? 0 : Math.min(pages.length, selectedIdx + 1);
    setPages((prev) => {
      const next = [...prev];
      next.splice(insertAt, 0, pasted);
      return next;
    });
    setSelectedIdx(insertAt);
    if (ocrText.trim()) setOcrStale(true);
    showToast('Page pasted', 'success');
  };

  const handleApplyAnnotations = (annotations: PageAnnotation[]) => {
    setPages((prev) =>
      prev.map((p, idx) =>
        idx === selectedIdx
          ? {
              ...p,
              annotations,
              annotationSpace: annotations.length > 0 ? 'image' : undefined,
            }
          : p,
      ),
    );
    if (hasSensitiveMarkup(annotations) && ocrText.trim()) {
      setOcrStale(true);
    }
    showToast(
      annotations.length > 0
        ? `Applied ${annotations.length} markup item${annotations.length === 1 ? '' : 's'}`
        : 'Markup cleared',
      'success',
    );
  };

  const handleMove = (direction: 'left' | 'right') => {
    const target = direction === 'left' ? selectedIdx - 1 : selectedIdx + 1;
    if (target < 0 || target >= pages.length) return;
    setPages((prev) => movePage(prev, selectedIdx, direction));
    setSelectedIdx(target);
  };

  const handleRemovePage = () => {
    if (!activePage) return;
    const nextPages = pages.filter((_, idx) => idx !== selectedIdx);
    setPages(nextPages);
    setSelectedIdx(Math.max(0, Math.min(selectedIdx, nextPages.length - 1)));
    if (ocrText.trim()) setOcrStale(true);
    showToast('Page removed', 'info');
  };

  const buildDraftDocument = (overrideId?: string): ScannedDocument => {
    const finalTitle = title.trim() || defaultScanTitle(layout);
    const now = new Date().toISOString();
    const docId = overrideId ?? persistedDocIdRef.current ?? sessionDocIdRef.current;
    return {
      id: docId,
      title: finalTitle,
      category,
      layout,
      notes: notes.trim() || undefined,
      ocrText: ocrText.trim() || undefined,
      ocrStale: ocrText.trim() ? ocrStale : false,
      pages,
      isFavorite: existing?.isFavorite ?? false,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
  };

  const persistCurrentDocument = (): ScannedDocument => {
    const finalTitle = title.trim() || defaultScanTitle(layout);
    const existingId = persistedDocIdRef.current;
    const docId = existingId ?? sessionDocIdRef.current;

    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }

    const alreadyPersisted = Boolean(
      existingId && store.getState().documents.items.some((d) => d.id === existingId),
    );

    if (alreadyPersisted && existingId) {
      dispatch(
        updateDocument({
          id: existingId,
          title: finalTitle,
          category,
          layout,
          notes,
          ocrText,
          ocrStale: ocrText.trim() ? ocrStale : false,
          pages,
        }),
      );
    } else {
      dispatch(
        addDocument({
          id: docId,
          title: finalTitle,
          category,
          layout,
          notes,
          ocrText,
          ocrStale: ocrText.trim() ? ocrStale : false,
          pages,
        }),
      );
      persistedDocIdRef.current = docId;
      setPersistedDocId(docId);
    }

    const savedInStore = store.getState().documents.items.find((d) => d.id === docId);
    return savedInStore ?? buildDraftDocument(docId);
  };

  const handleSaveOnly = () => {
    if (pages.length === 0) {
      showToast('Add at least one scanned page first', 'error');
      return;
    }
    const wasExisting = Boolean(persistedDocIdRef.current);
    const saved = persistCurrentDocument();
    showToast(wasExisting ? 'Document updated' : `Saved “${saved.title}”`, 'success');
    navigation.popTo('ScannerList');
  };

  const handleSaveAndOpenExport = () => {
    if (pages.length === 0) {
      showToast('Add at least one scanned page first', 'error');
      return;
    }
    // Defer persistence until export is actually confirmed so cancelling never creates
    // duplicate or unredacted copies in the library.
    setExportSheetDoc(buildDraftDocument());
  };

  const handleExportConfirm = async (
    quality: PdfQuality,
    chosenLayout: DocLayout,
    extra?: PdfExtraOptions,
  ) => {
    if (!exportSheetDoc) return;
    setBusy(true);
    try {
      const saved = persistCurrentDocument();
      setExportSheetDoc(saved);
      await exportDocumentAsPdf(saved, { quality, layout: chosenLayout, ...extra });
      setExportSheetDoc(null);
      showToast('Saved & exported PDF', 'success');
      navigation.popTo('ScannerList');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'PDF export failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const activeMarkupCount = activePage?.annotations?.length ?? 0;
  const originalActivePage = activePage ? originalPagesRef.current.get(activePage.id) : undefined;
  const canCompare = Boolean(
    activePage &&
      originalActivePage &&
      (originalActivePage.uri !== activePage.uri ||
        originalActivePage.filter !== activePage.filter ||
        originalActivePage.rotation !== activePage.rotation ||
        (originalActivePage.annotations?.length ?? 0) !== (activePage.annotations?.length ?? 0)),
  );

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: colors.bg }]}
      behavior="padding"
    >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.container,
          { backgroundColor: colors.bg, paddingBottom: spacing.lg },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Sleek Top Inline Title Bar (Adobe Scan style) */}
        <View
          style={[
            styles.titleBar,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <MaterialCommunityIcons name="file-document-edit-outline" size={20} color={colors.primary} />
          <TextInput
            ref={titleInputRef}
            value={title}
            onChangeText={setTitle}
            placeholder="Untitled scan"
            placeholderTextColor={colors.muted}
            style={[styles.titleInput, { color: colors.text }]}
          />
          {title.length > 0 ? (
            <Pressable onPress={() => setTitle('')} hitSlop={8}>
              <MaterialCommunityIcons name="close-circle" size={17} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>

        {/* Dark Studio Preview Stage */}
        <View style={styles.studioStage}>
          {activePage ? (
            <>
              <View style={styles.stageCanvasWrap}>
                {compareMode && originalActivePage ? (
                  <BeforeAfterCompare
                    height={320}
                    beforeLabel="Before"
                    afterLabel="After"
                    before={
                      <PagePreviewImage
                        uri={originalActivePage.uri}
                        filter={originalActivePage.filter}
                        rotation={originalActivePage.rotation}
                        annotations={originalActivePage.annotations}
                        height={320}
                      />
                    }
                    after={
                      <PagePreviewImage
                        uri={activePage.uri}
                        filter={activePage.filter}
                        rotation={activePage.rotation}
                        annotations={activePage.annotations}
                        height={320}
                      />
                    }
                  />
                ) : (
                  <ZoomablePreview label="Zoom scanned page" onOpen={setPreviewZoom}>
                    <PagePreviewImage
                      uri={activePage.uri}
                      filter={activePage.filter}
                      rotation={activePage.rotation}
                      annotations={activePage.annotations}
                      height={320}
                    />
                  </ZoomablePreview>
                )}

                {/* Floating Page Counter Pill (Top-Left) */}
                <View pointerEvents="none" style={styles.stagePageBadge}>
                  <AppText size={11} bold color="#FFFFFF">
                    {layout === 'idCard' && pages.length <= 2
                      ? selectedIdx === 0
                        ? 'Front Side'
                        : 'Back Side'
                      : `${selectedIdx + 1} / ${pages.length}`}
                  </AppText>
                </View>

                {/* Floating Delete Page Icon (Top-Right) */}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Delete Page"
                  onPress={handleRemovePage}
                  hitSlop={8}
                  style={({ pressed }) => [styles.stageDeleteBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="trash-can-outline" size={18} color="#FCA5A5" />
                </Pressable>
              </View>

              {/* Inline Studio Filter Bar (toggled from Filters tool) */}
              {filtersOpen ? (
                <View style={styles.studioFilterRow}>
                  <View style={styles.chipWrap}>
                    {SCAN_FILTERS.map((f) => {
                      const active = activePage.filter === f.id;
                      return (
                        <Pressable
                          key={f.id}
                          accessibilityRole="button"
                          onPress={() => handleSetFilter(f.id)}
                          style={({ pressed }) => [
                            styles.studioChip,
                            active ? styles.studioChipActive : styles.studioChipIdle,
                            pressed && styles.pressed,
                          ]}
                        >
                          <MaterialCommunityIcons
                            name={f.icon}
                            size={14}
                            color={active ? '#FFFFFF' : '#CBD5E1'}
                          />
                          <AppText size={12} semibold color={active ? '#FFFFFF' : '#CBD5E1'}>
                            {f.label}
                          </AppText>
                        </Pressable>
                      );
                    })}
                  </View>
                  {pages.length > 1 ? (
                    <Pressable onPress={handleApplyFilterAll} hitSlop={6}>
                      <AppText size={11} bold color="#C4B5FD">
                        Apply to all pages
                      </AppText>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}

              {/* Adobe-style Horizontal Dark Scanner Toolbar */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.studioToolbar}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Retake page"
                  onPress={() => void handleRetakePage()}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="camera-retake-outline" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Retake
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Crop and straighten page"
                  onPress={() => setCropOpen(true)}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="crop" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Crop
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Rotate page"
                  onPress={() => void handleRotate()}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="rotate-right" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Rotate
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Filters"
                  onPress={() => setFiltersOpen((v) => !v)}
                  style={({ pressed }) => [
                    styles.toolBtn,
                    (filtersOpen || activePage.filter !== 'original') && styles.toolBtnActive,
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialCommunityIcons
                    name="checkbox-multiple-blank-circle-outline"
                    size={22}
                    color={filtersOpen || activePage.filter !== 'original' ? '#FFFFFF' : '#E2E8F0'}
                  />
                  <AppText
                    size={11}
                    semibold
                    color={filtersOpen || activePage.filter !== 'original' ? '#FFFFFF' : '#CBD5E1'}
                    numberOfLines={1}
                  >
                    Filters
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Adjust brightness and contrast"
                  onPress={() => setAdjustOpen(true)}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="brightness-6" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Adjust
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Tone Lab"
                  onPress={() => setToneLabOpen(true)}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="tune-vertical" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Tone Lab
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Restore or expand page"
                  onPress={() => setRestoreOpen(true)}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="broom" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Restore
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Auto redact sensitive PII"
                  onPress={() => setAutoRedactOpen(true)}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="shield-search" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Auto-Redact
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Copy page edits"
                  onPress={handleCopyEdits}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="content-copy" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Copy Edits
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Paste page edits"
                  disabled={!copiedEdits || busy}
                  onPress={() => void handlePasteEdits()}
                  style={({ pressed }) => [
                    styles.toolBtn,
                    copiedEdits ? styles.toolBtnActive : styles.dockDisabled,
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialCommunityIcons
                    name="clipboard-check-outline"
                    size={22}
                    color={copiedEdits ? '#FFFFFF' : '#E2E8F0'}
                  />
                  <AppText
                    size={11}
                    semibold
                    color={copiedEdits ? '#FFFFFF' : '#CBD5E1'}
                    numberOfLines={1}
                  >
                    Paste Edits
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Split book spread"
                  onPress={() => setSplitOpen(true)}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="book-open-page-variant-outline" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Split
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Compare before and after"
                  disabled={!canCompare && !compareMode}
                  onPress={() => setCompareMode((v) => !v)}
                  style={({ pressed }) => [
                    styles.toolBtn,
                    compareMode && styles.toolBtnActive,
                    !canCompare && !compareMode && styles.dockDisabled,
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialCommunityIcons
                    name="compare"
                    size={22}
                    color={compareMode ? '#FFFFFF' : '#E2E8F0'}
                  />
                  <AppText
                    size={11}
                    semibold
                    color={compareMode ? '#FFFFFF' : '#CBD5E1'}
                    numberOfLines={1}
                  >
                    Compare
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Undo edit"
                  disabled={historyPast.length === 0}
                  onPress={handleUndo}
                  style={({ pressed }) => [
                    styles.toolBtn,
                    historyPast.length === 0 && styles.dockDisabled,
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialCommunityIcons name="undo" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Undo
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Redo edit"
                  disabled={historyFuture.length === 0}
                  onPress={handleRedo}
                  style={({ pressed }) => [
                    styles.toolBtn,
                    historyFuture.length === 0 && styles.dockDisabled,
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialCommunityIcons name="redo" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Redo
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    activeMarkupCount > 0
                      ? `Sign or redact, ${activeMarkupCount} markup added`
                      : 'Sign or redact'
                  }
                  onPress={() => setMarkupOpen(true)}
                  style={({ pressed }) => [
                    styles.toolBtn,
                    activeMarkupCount > 0 && styles.toolBtnActive,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.toolIconBadgeWrap}>
                    <MaterialCommunityIcons
                      name="gesture"
                      size={22}
                      color={activeMarkupCount > 0 ? '#FFFFFF' : '#E2E8F0'}
                    />
                    {activeMarkupCount > 0 ? (
                      <View style={[styles.dockCountBadge, { backgroundColor: '#130F21' }]}>
                        <AppText size={9} bold color="#FFFFFF">
                          {activeMarkupCount}
                        </AppText>
                      </View>
                    ) : null}
                  </View>
                  <AppText
                    size={11}
                    semibold
                    color={activeMarkupCount > 0 ? '#FFFFFF' : '#CBD5E1'}
                    numberOfLines={1}
                  >
                    Markup
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Rename document"
                  onPress={() => {
                    scrollRef.current?.scrollTo({ y: 0, animated: true });
                    titleInputRef.current?.focus();
                  }}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="pencil-outline" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Rename
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Duplicate page"
                  onPress={handleDuplicatePage}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="content-duplicate" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Duplicate
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Copy page"
                  onPress={handleCopyPage}
                  style={({ pressed }) => [styles.toolBtn, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="content-copy" size={22} color="#E2E8F0" />
                  <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                    Copy
                  </AppText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Paste page"
                  disabled={!copiedPage}
                  onPress={handlePastePage}
                  style={({ pressed }) => [
                    styles.toolBtn,
                    copiedPage ? styles.toolBtnActive : styles.dockDisabled,
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialCommunityIcons
                    name="content-paste"
                    size={22}
                    color={copiedPage ? '#FFFFFF' : '#E2E8F0'}
                  />
                  <AppText
                    size={11}
                    semibold
                    color={copiedPage ? '#FFFFFF' : '#CBD5E1'}
                    numberOfLines={1}
                  >
                    Paste
                  </AppText>
                </Pressable>

                {pages.length > 1 ? (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Move page left"
                      disabled={selectedIdx === 0}
                      onPress={() => handleMove('left')}
                      style={({ pressed }) => [
                        styles.toolBtn,
                        selectedIdx === 0 && styles.dockDisabled,
                        pressed && styles.pressed,
                      ]}
                    >
                      <MaterialCommunityIcons name="arrow-left" size={22} color="#E2E8F0" />
                      <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                        Left
                      </AppText>
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Move page right"
                      disabled={selectedIdx >= pages.length - 1}
                      onPress={() => handleMove('right')}
                      style={({ pressed }) => [
                        styles.toolBtn,
                        selectedIdx >= pages.length - 1 && styles.dockDisabled,
                        pressed && styles.pressed,
                      ]}
                    >
                      <MaterialCommunityIcons name="arrow-right" size={22} color="#E2E8F0" />
                      <AppText size={11} semibold color="#CBD5E1" numberOfLines={1}>
                        Right
                      </AppText>
                    </Pressable>
                  </>
                ) : null}
              </ScrollView>

              {/* Studio Filmstrip + Quick Add Tiles */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.thumbStrip}
              >
                {pages.map((p, idx) => (
                  <Pressable
                    key={p.id}
                    onPress={() => setSelectedIdx(idx)}
                    style={[
                      styles.thumbItem,
                      {
                        borderColor: idx === selectedIdx ? '#A78BFA' : 'rgba(255,255,255,0.18)',
                        borderWidth: idx === selectedIdx ? 2 : 1,
                      },
                    ]}
                  >
                    <PagePreviewImage
                      uri={p.uri}
                      filter={p.filter}
                      rotation={p.rotation}
                      annotations={p.annotations}
                      height={58}
                      frameWidth={46}
                      frameStyle={styles.thumbImg}
                    />
                    <View style={[styles.thumbNum, { backgroundColor: colors.primary }]}>
                      <AppText size={10} bold color="#FFFFFF">
                        {layout === 'idCard' && idx < 2 ? (idx === 0 ? 'F' : 'B') : idx + 1}
                      </AppText>
                    </View>
                  </Pressable>
                ))}

                {Platform.OS !== 'web' ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void handleAddPages('camera')}
                    style={({ pressed }) => [styles.filmAddTile, pressed && styles.pressed]}
                  >
                    <MaterialCommunityIcons name="camera-plus-outline" size={20} color="#E9D5FF" />
                    <AppText size={10} bold color="#E9D5FF">
                      {isAutoCornerScannerAvailable() ? 'Scan' : 'Camera'}
                    </AppText>
                  </Pressable>
                ) : null}

                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleAddPages('library')}
                  style={({ pressed }) => [styles.filmAddTile, pressed && styles.pressed]}
                >
                  <MaterialCommunityIcons name="image-plus" size={20} color="#E9D5FF" />
                  <AppText size={10} bold color="#E9D5FF">
                    Gallery
                  </AppText>
                </Pressable>
              </ScrollView>
            </>
          ) : (
            <View style={styles.emptyStage}>
              <View style={styles.emptyIconRing}>
                <MaterialCommunityIcons
                  name={layout === 'idCard' ? 'card-account-details-outline' : 'line-scan'}
                  size={34}
                  color="#C4B5FD"
                />
              </View>
              <AppText bold size={16} color="#FFFFFF">
                {layout === 'idCard' ? 'Scan Front & Back' : 'Ready to Scan'}
              </AppText>
              <View style={styles.emptyActionRow}>
                {Platform.OS !== 'web' ? (
                  <AppButton
                    label={isAutoCornerScannerAvailable() ? 'Scan' : 'Camera'}
                    icon="camera-plus-outline"
                    onPress={() => void handleAddPages('camera')}
                    style={styles.flex}
                  />
                ) : null}
                <AppButton
                  label="Gallery"
                  icon="image-multiple-outline"
                  variant="secondary"
                  onPress={() => void handleAddPages('library')}
                  style={styles.flex}
                />
                {copiedPage ? (
                  <AppButton
                    label="Paste"
                    icon="content-paste"
                    variant="secondary"
                    onPress={handlePastePage}
                    style={styles.flex}
                  />
                ) : null}
              </View>
            </View>
          )}
        </View>

        {/* Compact Category, Layout & Extracted Text Card */}
        <Card style={styles.metaCard}>
          <View style={styles.metaBlock}>
            <AppText size={11} bold color={colors.muted} style={styles.kicker}>
              CATEGORY
            </AppText>
            <View style={styles.chipWrap}>
              {DOC_CATEGORIES.map((cat) => (
                <Chip
                  key={cat.id}
                  label={cat.label}
                  icon={cat.icon}
                  active={category === cat.id}
                  onPress={() => setCategory(cat.id)}
                />
              ))}
            </View>
          </View>

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          <View style={styles.metaBlock}>
            <AppText size={11} bold color={colors.muted} style={styles.kicker}>
              LAYOUT
            </AppText>
            <View style={styles.chipWrap}>
              <Chip
                label="Standard"
                icon="file-document-outline"
                active={layout === 'standard'}
                onPress={() => setLayout('standard')}
              />
              <Chip
                label="ID Card"
                icon="card-account-details-outline"
                active={layout === 'idCard'}
                onPress={() => setLayout('idCard')}
              />
            </View>
          </View>

          {ocrText ? (
            <>
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              <View style={styles.metaBlock}>
                <AppText size={11} bold color={colors.muted} style={styles.kicker}>
                  EXTRACTED TEXT
                </AppText>
                {ocrStale ? (
                  <View style={[styles.staleOcrBanner, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    <MaterialCommunityIcons name="alert-outline" size={15} color="#D97706" />
                    <AppText size={11} color={colors.muted} style={styles.flex}>
                      This draft is hidden from search and exports. Review or edit the extracted text below.
                    </AppText>
                  </View>
                ) : null}
                <TextInput
                  value={ocrText}
                  onChangeText={(val) => {
                    ocrRevision.current += 1;
                    setOcrText(val);
                  }}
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
                {ocrStale ? (
                  <AppButton
                    label="Confirm reviewed text"
                    variant="secondary"
                    onPress={() => setOcrStale(false)}
                  />
                ) : null}
              </View>
            </>
          ) : null}
        </Card>
      </ScrollView>

      {/* Sticky Bottom Studio Action Bar — always 1 tap away */}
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
          label="Export"
          icon="export-variant"
          variant="secondary"
          onPress={handleSaveAndOpenExport}
          disabled={busy || pages.length === 0}
          style={styles.flex}
        />
        <AppButton
          label="Save"
          icon="content-save-outline"
          onPress={handleSaveOnly}
          disabled={busy || pages.length === 0}
          style={styles.flex}
        />
      </View>

      {previewZoom && pages.length > 0 && (
        <ImageLightboxModal
          keepZoomBetweenImages
          visible
          title="Scanned pages"
          images={pages.map((page) => ({ uri: page.uri, rotation: page.rotation }))}
          initialIndex={selectedIdx}
          renderImage={(pageIndex, size) => (
            <PagePreviewImage {...pages[pageIndex]} height={size.height} frameWidth={size.width} />
          )}
          initialZoom={previewZoom}
          onClose={() => setPreviewZoom(null)}
        />
      )}

      <PageMarkupModal
        visible={markupOpen}
        page={activePage}
        savedSignatureSvg={savedSignatureSvg}
        savedInkStampUri={savedInkStampUri}
        onSaveSignatureTemplate={(svg) => {
          dispatch(setSavedSignatureSvg(svg));
          showToast('Signature saved for reuse', 'success');
        }}
        onSaveInkStampUri={(uri) => {
          dispatch(setSavedInkStampUri(uri));
          showToast('Real ink stamp saved for reuse', 'success');
        }}
        onApplyAnnotations={handleApplyAnnotations}
        onClose={() => setMarkupOpen(false)}
      />

      <CropStraightenModal
        visible={cropOpen}
        page={activePage}
        onApplyUri={handleApplyCroppedUri}
        onClose={() => setCropOpen(false)}
      />

      <AdjustPageModal
        visible={adjustOpen}
        page={activePage}
        onApplyUri={handleApplyAdjustedUri}
        onClose={() => setAdjustOpen(false)}
      />

      <ToneLabModal
        visible={toneLabOpen}
        page={activePage}
        savedPresets={savedEditPresets}
        onSavePreset={(preset) => dispatch(saveEditPreset(preset))}
        onDeletePreset={(presetId) => dispatch(deleteEditPreset(presetId))}
        onApplyUri={handleApplyToneLabUri}
        onClose={() => setToneLabOpen(false)}
      />

      <RestoreAndExpandModal
        visible={restoreOpen}
        page={activePage}
        onApplyUri={handleApplyAdjustedUri}
        onClose={() => setRestoreOpen(false)}
      />

      <AutoRedactModal
        visible={autoRedactOpen}
        page={activePage}
        onApplyRedactions={handleApplyAutoRedactions}
        onClose={() => setAutoRedactOpen(false)}
      />

      <SplitSpreadModal
        visible={splitOpen}
        page={activePage}
        onApplySplit={handleApplySplit}
        onClose={() => setSplitOpen(false)}
      />

      <ExportPdfSheet
        visible={exportSheetDoc !== null}
        doc={exportSheetDoc}
        busy={busy}
        onBeforeExport={() => {
          const saved = persistCurrentDocument();
          setExportSheetDoc(saved);
          return saved;
        }}
        onClose={() => {
          setExportSheetDoc(null);
        }}
        onExport={(quality, chosenLayout, extra) =>
          void handleExportConfirm(quality, chosenLayout, extra)
        }
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { padding: spacing.md, gap: 12, flexGrow: 1 },
  pressed: { opacity: 0.78 },
  titleBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 12 : 8,
  },
  titleInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
  },
  studioStage: {
    backgroundColor: '#130F21',
    borderRadius: radius.xl,
    padding: 12,
    gap: 12,
  },
  stageCanvasWrap: {
    position: 'relative',
  },
  stagePageBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(15, 11, 28, 0.78)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  stageDeleteBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(15, 11, 28, 0.78)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  studioFilterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  studioChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  studioChipActive: {
    backgroundColor: '#7C3AED',
  },
  studioChipIdle: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  staleOcrBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  studioToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  toolBtn: {
    minWidth: 60,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  toolBtnActive: {
    backgroundColor: '#7C3AED',
  },
  toolIconBadgeWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbStrip: { gap: 8, paddingTop: 2 },
  thumbItem: {
    width: 54,
    height: 70,
    borderRadius: radius.sm,
    overflow: 'hidden',
    position: 'relative',
  },
  thumbImg: { width: '100%', height: '100%' },
  thumbNum: {
    position: 'absolute',
    bottom: 3,
    right: 3,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  filmAddTile: {
    width: 54,
    height: 70,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(216, 180, 254, 0.45)',
    backgroundColor: 'rgba(124, 58, 237, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  emptyStage: {
    paddingVertical: 32,
    paddingHorizontal: 12,
    alignItems: 'center',
    gap: 14,
  },
  emptyIconRing: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(124, 58, 237, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyActionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    width: '100%',
    marginTop: 4,
  },
  dockCard: {
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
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
  },
  dockDisabled: {
    opacity: 0.35,
  },
  dockIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  dockCountBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaCard: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 12,
  },
  metaBlock: {
    gap: 8,
  },
  kicker: {
    letterSpacing: 0.9,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs + 2 },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
  stickyFooter: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    borderTopWidth: 1,
  },
});
