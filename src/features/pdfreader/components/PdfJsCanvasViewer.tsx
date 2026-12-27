import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import type { PdfReadingTheme, PdfViewMode } from '../types';
import { buildPdfViewerHtml } from './pdfViewerHtml';

export type PdfOutlineItem = {
  title: string;
  page: number;
  depth: number;
};

export type PdfViewerHandle = {
  gotoPage: (page: number) => void;
  setZoom: (scale: number) => void;
  setTheme: (theme: PdfReadingTheme) => void;
  setViewMode: (mode: PdfViewMode) => void;
  search: (query: string) => void;
  searchNext: () => void;
  searchPrev: () => void;
  extractPageText: (page?: number) => void;
  submitPassword: (password: string) => void;
};

type PdfJsCanvasViewerProps = {
  base64: string;
  initialPage?: number;
  theme: PdfReadingTheme;
  viewMode: PdfViewMode;
  zoom: number;
  onLoaded?: (info: {
    totalPages: number;
    page: number;
    outline: PdfOutlineItem[];
    extractedPreview?: string;
  }) => void;
  onZoomChanged?: (scale: number) => void;
  onPageChanged?: (page: number, totalPages: number) => void;
  onSearchResult?: (res: {
    totalMatches: number;
    currentIndex: number;
    pages: number[];
  }) => void;
  onPageText?: (page: number, text: string) => void;
  onPasswordRequired?: (incorrect: boolean) => void;
  onError?: (message: string) => void;
};

/**
 * Large PDFs are streamed into the WebView as base64 chunks instead of one
 * huge injected script string, avoiding bridge/evaluateJavascript size limits
 * and lowering peak memory on Android devices.
 */
const LOAD_CHUNK_SIZE = 256 * 1024;

const PdfJsCanvasViewer = forwardRef<PdfViewerHandle, PdfJsCanvasViewerProps>(
  function PdfJsCanvasViewer(
    {
      base64,
      initialPage = 1,
      theme,
      viewMode,
      zoom,
      onLoaded,
      onZoomChanged,
      onPageChanged,
      onSearchResult,
      onPageText,
      onPasswordRequired,
      onError,
    },
    ref,
  ) {
    const webViewRef = useRef<{ injectJavaScript: (js: string) => void } | null>(null);
    const iframeRef = useRef<HTMLIFrameElement | null>(null);
    const engineReadyRef = useRef(false);
    const loadedDocRef = useRef<string | null>(null);

    const html = useMemo(() => buildPdfViewerHtml(), []);

    const sendCommand = (cmd: Record<string, unknown>) => {
      if (Platform.OS === 'web') {
        iframeRef.current?.contentWindow?.postMessage(
          JSON.stringify({ ...cmd, __toPdfViewer: true }),
          '*',
        );
      } else {
        const js = `window.__PDF_CMD__ && window.__PDF_CMD__(${JSON.stringify(cmd)}); true;`;
        webViewRef.current?.injectJavaScript(js);
      }
    };

    const sendLoad = (b64: string, page: number, password?: string) => {
      if (b64.length <= LOAD_CHUNK_SIZE) {
        sendCommand({ type: 'load', base64: b64, initialPage: page, password });
        return;
      }
      sendCommand({ type: 'loadBegin', totalLength: b64.length, initialPage: page });
      for (let offset = 0; offset < b64.length; offset += LOAD_CHUNK_SIZE) {
        sendCommand({ type: 'loadChunk', chunk: b64.slice(offset, offset + LOAD_CHUNK_SIZE) });
      }
      sendCommand({ type: 'loadEnd', initialPage: page, password });
    };

    const handleIncomingMessage = (raw: string) => {
      try {
        const msg = JSON.parse(raw);
        if (!msg || typeof msg !== 'object') return;
        switch (msg.type) {
          case 'engineReady':
            engineReadyRef.current = true;
            sendCommand({ type: 'theme', theme });
            sendCommand({ type: 'viewMode', mode: viewMode });
            if (base64) {
              loadedDocRef.current = base64.slice(0, 64);
              sendLoad(base64, initialPage);
            }
            break;
          case 'loaded':
            onLoaded?.({
              totalPages: Number(msg.totalPages) || 1,
              page: Number(msg.page) || 1,
              outline: Array.isArray(msg.outline) ? (msg.outline as PdfOutlineItem[]) : [],
              extractedPreview:
                typeof msg.extractedPreview === 'string' ? msg.extractedPreview : undefined,
            });
            break;
          case 'zoomChanged':
            if (Number.isFinite(msg.scale) && msg.scale >= 0.6 && msg.scale <= 5) {
              onZoomChanged?.(msg.scale);
            }
            break;
          case 'pageChanged':
            onPageChanged?.(Number(msg.page) || 1, Number(msg.totalPages) || 1);
            break;
          case 'searchResult':
            onSearchResult?.({
              totalMatches: Number(msg.totalMatches) || 0,
              currentIndex: Number(msg.currentIndex) || 0,
              pages: Array.isArray(msg.pages) ? (msg.pages as number[]) : [],
            });
            break;
          case 'pageText':
            onPageText?.(Number(msg.page) || 1, String(msg.text || ''));
            break;
          case 'passwordRequired':
            onPasswordRequired?.(Boolean(msg.incorrect));
            break;
          case 'error':
            onError?.(String(msg.message || 'Could not load PDF.'));
            break;
        }
      } catch {
        // Ignore malformed bridge messages
      }
    };

    useEffect(() => {
      if (Platform.OS !== 'web' || typeof window === 'undefined') return;
      const listener = (event: MessageEvent) => {
        if (event.source === iframeRef.current?.contentWindow && typeof event.data === 'string') {
          handleIncomingMessage(event.data);
        }
      };
      window.addEventListener('message', listener);
      return () => window.removeEventListener('message', listener);
    });

    useEffect(() => {
      if (!engineReadyRef.current || !base64) return;
      const sig = base64.slice(0, 64);
      if (loadedDocRef.current !== sig) {
        loadedDocRef.current = sig;
        sendLoad(base64, initialPage);
      }
    }, [base64, initialPage]);

    useEffect(() => {
      if (engineReadyRef.current) {
        sendCommand({ type: 'theme', theme });
      }
    }, [theme]);

    useEffect(() => {
      if (engineReadyRef.current) {
        sendCommand({ type: 'viewMode', mode: viewMode });
      }
    }, [viewMode]);

    useEffect(() => {
      if (engineReadyRef.current) {
        sendCommand({ type: 'zoom', scale: zoom });
      }
    }, [zoom]);

    useImperativeHandle(ref, () => ({
      gotoPage: (page) => sendCommand({ type: 'goto', page }),
      setZoom: (scale) => sendCommand({ type: 'zoom', scale }),
      setTheme: (nextTheme) => sendCommand({ type: 'theme', theme: nextTheme }),
      setViewMode: (mode) => sendCommand({ type: 'viewMode', mode }),
      search: (query) => sendCommand({ type: 'search', query }),
      searchNext: () => sendCommand({ type: 'searchNext' }),
      searchPrev: () => sendCommand({ type: 'searchPrev' }),
      extractPageText: (page) => sendCommand({ type: 'extractPageText', page }),
      submitPassword: (password) =>
        sendCommand({ type: 'password', password, initialPage }),
    }));

    const canvasBg =
      theme === 'dark' ? '#0B1120' : theme === 'sepia' ? '#E7DCC6' : '#E2E8F0';

    if (Platform.OS === 'web') {
      return (
        <View style={[styles.fill, { backgroundColor: canvasBg }]}>
          <iframe
            ref={iframeRef}
            title="Daily Utility PDF Reader"
            srcDoc={html}
            style={{ width: '100%', height: '100%', border: 'none', backgroundColor: canvasBg }}
          />
        </View>
      );
    }

    return (
      <View style={[styles.fill, { backgroundColor: canvasBg }]}>
        <WebView
          ref={(node) => {
            webViewRef.current = node;
          }}
          originWhitelist={['*']}
          source={{ html, baseUrl: 'https://dailyutility.local/' }}
          setBuiltInZoomControls={false}
          javaScriptEnabled
          domStorageEnabled
          onShouldStartLoadWithRequest={(req) =>
            req.url === 'about:blank' || req.url.startsWith('https://dailyutility.local')
          }
          onMessage={(e: WebViewMessageEvent) => handleIncomingMessage(e.nativeEvent.data)}
          style={[styles.fill, { backgroundColor: canvasBg }]}
        />
      </View>
    );
  },
);

export default PdfJsCanvasViewer;

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
