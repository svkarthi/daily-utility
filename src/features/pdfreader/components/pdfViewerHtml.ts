import { PDFJS_LIB_SOURCE, PDFJS_WORKER_SOURCE } from './pdfJsRuntimeSources';

/**
 * Self-contained HTML5 + Mozilla PDF.js viewer template.
 * Runs identically inside React Native WebView (Android/iOS) and iframe (Web).
 *
 * Features:
 * - Offline bundled PDF.js engine + worker (no CDN or network dependency)
 * - Lazy IntersectionObserver HiDPI canvas rendering (smooth even on 200+ page books)
 * - Continuous scroll & Single-page view modes
 * - Pinch, double-tap, and (on web) Ctrl/trackpad-wheel zoom
 * - Light, Sepia, and Dark/Night reading themes
 * - Full-text search across all pages with match count & Next/Prev jump
 * - Embedded PDF Table of Contents (Outline) extraction
 * - Page text extraction for Copy / Highlight / Universal Search indexing
 * - Password-protected PDF unlock flow
 */
export function buildPdfViewerHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<title>Daily Utility PDF Reader</title>
<style>
  :root {
    --bg: #E2E8F0;
    --page-shadow: 0 4px 18px rgba(15, 23, 42, 0.14);
    --badge-bg: rgba(15, 23, 42, 0.72);
    --badge-fg: #FFFFFF;
    --page-filter: none;
    --page-bg: #FFFFFF;
  }
  html.theme-sepia,
  body.theme-sepia {
    --bg: #E7DCC6;
    --page-filter: sepia(0.32) contrast(0.96) brightness(0.98);
    --page-bg: #FBF5E6;
  }
  html.theme-dark,
  body.theme-dark {
    --bg: #0B1120;
    --page-shadow: 0 4px 20px rgba(0, 0, 0, 0.55);
    --badge-bg: rgba(30, 41, 59, 0.9);
    --page-filter: invert(0.9) hue-rotate(180deg);
    --page-bg: #111827;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    min-height: 100%;
    background: var(--bg);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    -webkit-overflow-scrolling: touch;
    transition: background 0.2s ease;
  }
  html { overflow-anchor: none; }
  #status {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 75vh;
    padding: 24px;
    text-align: center;
    color: #475569;
    font-size: 14px;
    gap: 10px;
  }
  body.theme-dark #status { color: #CBD5E1; }
  .spinner {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    border: 3px solid rgba(59, 130, 246, 0.25);
    border-top-color: #2563EB;
    animation: spin 0.75s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  #viewer {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: max-content;
    min-width: 100%;
    touch-action: pan-x pan-y;
    padding: 12px 10px 48px 10px;
    gap: 14px;
  }
  .page-wrap {
    position: relative;
    background: var(--page-bg);
    box-shadow: var(--page-shadow);
    border-radius: 6px;
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .page-wrap.hidden-single {
    display: none;
  }
  .page-wrap canvas {
    display: block;
    width: 100%;
    height: 100%;
    filter: var(--page-filter);
    transition: filter 0.2s ease;
  }
  .match-ring {
    outline: 3px solid #F59E0B;
    outline-offset: 2px;
  }
</style>
</head>
<body>
<div id="status">
  <div class="spinner"></div>
  <div id="statusText">Loading PDF engine...</div>
</div>
<div id="viewer"></div>

<script>${PDFJS_LIB_SOURCE}</script>
<script>
(function() {
  window.__PDFJS_WORKER_SOURCE__ = ${JSON.stringify(PDFJS_WORKER_SOURCE)};

  let pdfDoc = null;
  let totalPages = 0;
  let currentPage = 1;
  let zoomScale = 1.0;
  let viewMode = 'continuous';
  let pageWraps = [];
  let renderedPages = new Map();
  let pageTexts = new Map();
  let searchMatches = [];
  let searchIdx = -1;
  let observer = null;
  let pendingLoad = null;
  let engineReady = false;
  let activeBase64 = null;
  let chunkedLoad = null;

  function post(payload) {
    const msg = JSON.stringify(payload);
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(msg);
    } else if (window.parent && window.parent !== window) {
      window.parent.postMessage(msg, '*');
    }
  }

  function setStatus(text, showSpinner) {
    const el = document.getElementById('status');
    const txt = document.getElementById('statusText');
    el.style.display = 'flex';
    el.querySelector('.spinner').style.display = showSpinner ? 'block' : 'none';
    txt.textContent = text;
  }

  function hideStatus() {
    document.getElementById('status').style.display = 'none';
  }

  function bootEngine() {
    if (!window.pdfjsLib) {
      setStatus('PDF engine unavailable on this device.', false);
      post({ type: 'error', message: 'PDF.js engine failed to start.' });
      return;
    }
    try {
      const workerBlob = new Blob([window.__PDFJS_WORKER_SOURCE__ || ''], {
        type: 'application/javascript'
      });
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(workerBlob);
    } catch (_) {
      setStatus('PDF engine could not start its renderer.', false);
      post({ type: 'error', message: 'PDF.js engine failed to start.' });
      return;
    }
    engineReady = true;
    post({ type: 'engineReady' });
    if (pendingLoad) {
      const req = pendingLoad;
      pendingLoad = null;
      loadPdf(req.base64, req.initialPage, req.password);
    }
  }

  function base64ToUint8Array(b64) {
    const raw = atob(b64);
    const len = raw.length;
    const arr = new Uint8Array(len);
    for (let i = 0; i < len; i++) arr[i] = raw.charCodeAt(i);
    return arr;
  }

  async function extractOutline(doc) {
    try {
      const outline = await doc.getOutline();
      if (!outline || !outline.length) return [];
      const result = [];
      async function walk(items, depth) {
        for (const item of items) {
          let pageNum = null;
          try {
            let dest = item.dest;
            if (typeof dest === 'string') dest = await doc.getDestination(dest);
            if (Array.isArray(dest) && dest[0]) {
              const idx = await doc.getPageIndex(dest[0]);
              pageNum = idx + 1;
            }
          } catch (_) {}
          if (item.title && pageNum) {
            result.push({ title: item.title, page: pageNum, depth: depth });
          }
          if (item.items && item.items.length && depth < 2) {
            await walk(item.items, depth + 1);
          }
          if (result.length >= 80) return;
        }
      }
      await walk(outline, 0);
      return result;
    } catch (_) {
      return [];
    }
  }

  async function getPageText(pageNum) {
    if (pageTexts.has(pageNum)) return pageTexts.get(pageNum);
    if (!pdfDoc) return '';
    try {
      const page = await pdfDoc.getPage(pageNum);
      const tc = await page.getTextContent();
      const str = tc.items.map((it) => it.str || '').join(' ').replace(/\\s+/g, ' ').trim();
      pageTexts.set(pageNum, str);
      return str;
    } catch (_) {
      return '';
    }
  }

  async function renderPage(pageNum) {
    if (!pdfDoc) return;
    const wrap = pageWraps[pageNum - 1];
    if (!wrap) return;
    const scale = zoomScale;
    const documentToRender = pdfDoc;
    if (renderedPages.get(pageNum) === scale) return;

    renderedPages.set(pageNum, scale);
    try {
      const page = await documentToRender.getPage(pageNum);
      if (pdfDoc !== documentToRender || zoomScale !== scale || pageWraps[pageNum - 1] !== wrap) return;
      const containerWidth = Math.max(280, window.innerWidth - 24);
      const baseVp = page.getViewport({ scale: 1 });
      const fitScale = containerWidth / baseVp.width;
      const viewport = page.getViewport({ scale: fitScale * scale });

      // Bound the backing store on high-density phones at large magnifications.
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5,
        Math.sqrt(6000000 / (viewport.width * viewport.height)));

      // Keep the previous canvas visible until the sharper render is ready.
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      await page.render({ canvasContext: ctx, viewport: viewport }).promise;
      if (pdfDoc !== documentToRender || zoomScale !== scale || pageWraps[pageNum - 1] !== wrap) return;

      wrap.style.width = viewport.width + 'px';
      wrap.style.height = viewport.height + 'px';
      const oldCanvas = wrap.querySelector('canvas');
      if (oldCanvas) oldCanvas.replaceWith(canvas);
      else wrap.insertBefore(canvas, wrap.firstChild);
    } catch (_) {
      if (pageWraps[pageNum - 1] === wrap && renderedPages.get(pageNum) === scale) {
        renderedPages.delete(pageNum);
      }
    }
  }

  function applyViewModeVisibility() {
    pageWraps.forEach((wrap, idx) => {
      const pageNum = idx + 1;
      if (viewMode === 'single') {
        if (pageNum === currentPage) {
          wrap.classList.remove('hidden-single');
          renderPage(pageNum);
        } else {
          wrap.classList.add('hidden-single');
        }
      } else {
        wrap.classList.remove('hidden-single');
      }
    });
  }

  function jumpToPage(pageNum, highlight) {
    const clamped = Math.max(1, Math.min(totalPages || 1, pageNum));
    currentPage = clamped;
    if (viewMode === 'single') {
      // Force re-render of target page: canvas content can be lost when hidden
      // via display:none on some Android WebView versions, so don't skip render
      renderedPages.delete(clamped);
      applyViewModeVisibility();
      window.scrollTo({ top: 0, behavior: 'auto' });
    } else {
      const wrap = pageWraps[clamped - 1];
      if (wrap) {
        programmaticScrollUntil = Date.now() + 450;
        wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
        renderPage(clamped);
        if (clamped + 1 <= totalPages) renderPage(clamped + 1);
      }
    }
    pageWraps.forEach((w) => w.classList.remove('match-ring'));
    if (highlight && pageWraps[clamped - 1]) {
      pageWraps[clamped - 1].classList.add('match-ring');
    }
    post({ type: 'pageChanged', page: currentPage, totalPages: totalPages });
  }

  let scrollRaf = null;
  let programmaticScrollUntil = 0;

  function updateCurrentPageFromScroll() {
    if (viewMode === 'single' || !pageWraps.length || pinch) return;
    if (Date.now() < programmaticScrollUntil) return;

    const vh = window.innerHeight || document.documentElement.clientHeight || 600;
    const scrollY =
      window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
    const scrollH = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);

    let bestPage = currentPage;
    if (scrollY <= 12) {
      bestPage = 1;
    } else {
      let bestVisible = -1;
      for (let i = 0; i < pageWraps.length; i++) {
        const rect = pageWraps[i].getBoundingClientRect();
        const visible = Math.max(0, Math.min(rect.bottom, vh) - Math.max(rect.top, 0));
        if (visible > bestVisible) {
          bestVisible = visible;
          bestPage = i + 1;
        }
      }
      // Only snap to the last page at scroll bottom if the last page actually occupies
      // at least half the viewport (prevents jumping from penultimate page on tall screens).
      if (totalPages > 1 && scrollY + vh >= scrollH - 12) {
        const lastRect = pageWraps[totalPages - 1].getBoundingClientRect();
        const lastVisible = Math.max(0, Math.min(lastRect.bottom, vh) - Math.max(lastRect.top, 0));
        if (lastVisible >= Math.min(vh * 0.5, lastRect.height * 0.85) && lastVisible >= bestVisible) {
          bestPage = totalPages;
        }
      }
    }

    if (bestPage !== currentPage) {
      currentPage = bestPage;
      post({ type: 'pageChanged', page: currentPage, totalPages: totalPages });
    }
    renderPage(bestPage);
    if (bestPage > 1) renderPage(bestPage - 1);
    if (bestPage < totalPages) renderPage(bestPage + 1);
  }

  function onScroll() {
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(function() {
      scrollRaf = null;
      updateCurrentPageFromScroll();
    });
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });

  async function setupPages(initialPage) {
    const viewer = document.getElementById('viewer');
    viewer.innerHTML = '';
    pageWraps = [];
    renderedPages.clear();
    if (observer) observer.disconnect();

    const firstPage = await pdfDoc.getPage(1);
    const containerWidth = Math.max(280, window.innerWidth - 24);
    const vp1 = firstPage.getViewport({ scale: 1 });
    const estW = Math.floor(containerWidth * zoomScale);
    const estH = Math.floor(estW * (vp1.height / vp1.width));

    for (let i = 1; i <= totalPages; i++) {
      const wrap = document.createElement('div');
      wrap.className = 'page-wrap';
      wrap.dataset.page = String(i);
      wrap.style.width = estW + 'px';
      wrap.style.height = estH + 'px';

      viewer.appendChild(wrap);
      pageWraps.push(wrap);
    }

    // IntersectionObserver handles lazy rendering only; active page tracking
    // is driven by updateCurrentPageFromScroll() for accurate continuous scroll.
    observer = new IntersectionObserver(
      (entries) => {
        if (viewMode === 'single') return;
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const p = parseInt(entry.target.dataset.page, 10);
            renderPage(p);
            if (p + 1 <= totalPages) renderPage(p + 1);
          }
        });
      },
      { rootMargin: '300px 0px', threshold: 0.01 }
    );

    pageWraps.forEach((w) => observer.observe(w));
    applyViewModeVisibility();

    const startPage = Math.max(1, Math.min(totalPages, initialPage || 1));
    currentPage = startPage;
    await renderPage(startPage);
    if (startPage + 1 <= totalPages && viewMode === 'continuous') {
      renderPage(startPage + 1);
    }
    if (startPage > 1 && viewMode === 'continuous' && pageWraps[startPage - 1]) {
      // Suppress scroll-driven pageChanged emissions while initial layout settles on startPage
      programmaticScrollUntil = Date.now() + 700;
      pageWraps[startPage - 1].scrollIntoView({ behavior: 'auto', block: 'start' });
    }
    hideStatus();
  }

  async function loadPdf(base64, initialPage, password) {
    activeBase64 = base64;
    if (!engineReady) {
      pendingLoad = { base64, initialPage, password };
      return;
    }
    setStatus('Opening PDF...', true);
    try {
      const data = base64ToUint8Array(base64);
      const loadingTask = window.pdfjsLib.getDocument({
        data: data,
        password: password || undefined
      });
      pdfDoc = await loadingTask.promise;
      totalPages = pdfDoc.numPages;
      pageTexts.clear();
      searchMatches = [];
      searchIdx = -1;

      await setupPages(initialPage);

      const outline = await extractOutline(pdfDoc);
      // Extract preview snippet from first 2 pages for Universal Search indexing
      let preview = '';
      for (let p = 1; p <= Math.min(2, totalPages); p++) {
        const t = await getPageText(p);
        if (t) preview += (preview ? ' ' : '') + t;
      }
      preview = preview.slice(0, 1200);

      post({
        type: 'loaded',
        totalPages: totalPages,
        page: currentPage,
        outline: outline,
        extractedPreview: preview
      });
    } catch (err) {
      if (err && (err.name === 'PasswordException' || err.code === 1 || err.code === 2)) {
        setStatus('This PDF is password protected.', false);
        post({ type: 'passwordRequired', incorrect: err.code === 2 });
      } else {
        const msg = (err && err.message) ? err.message : 'Unable to render this PDF.';
        setStatus(msg, false);
        post({ type: 'error', message: msg });
      }
    }
  }

  async function runSearch(query) {
    const q = (query || '').trim().toLowerCase();
    pageWraps.forEach((w) => w.classList.remove('match-ring'));
    searchMatches = [];
    searchIdx = -1;
    if (!q || !pdfDoc) {
      post({ type: 'searchResult', query: q, totalMatches: 0, currentIndex: 0, pages: [] });
      return;
    }
    for (let p = 1; p <= totalPages; p++) {
      const txt = (await getPageText(p)).toLowerCase();
      if (txt.includes(q)) {
        searchMatches.push(p);
      }
    }
    if (searchMatches.length > 0) {
      searchIdx = 0;
      jumpToPage(searchMatches[0], true);
    }
    post({
      type: 'searchResult',
      query: q,
      totalMatches: searchMatches.length,
      currentIndex: searchMatches.length > 0 ? 1 : 0,
      pages: searchMatches
    });
  }

  function stepSearch(delta) {
    if (!searchMatches.length) return;
    searchIdx = (searchIdx + delta + searchMatches.length) % searchMatches.length;
    jumpToPage(searchMatches[searchIdx], true);
    post({
      type: 'searchResult',
      totalMatches: searchMatches.length,
      currentIndex: searchIdx + 1,
      pages: searchMatches
    });
  }

  const viewer = document.getElementById('viewer');
  let pinch = null;
  let drag = null;
  let tapStart = null;
  let lastTap = null;
  let lastTouchAt = 0;

  function clampZoom(scale) {
    return Math.round(Math.max(0.6, Math.min(5, scale)) * 100) / 100;
  }

  function anchorAt(x, y) {
    const wrap = document.elementFromPoint(x, y)?.closest('.page-wrap') || pageWraps[currentPage - 1];
    if (!wrap) return null;
    const rect = wrap.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      wrap: wrap,
      x: (x - rect.left) / rect.width,
      y: (y - rect.top) / rect.height,
    };
  }

  function applyZoom(scale, anchor, x, y) {
    const nextScale = clampZoom(scale);
    const ratio = nextScale / zoomScale;
    zoomScale = nextScale;


    // Resize placeholders as well as rendered pages so the reading position
    // stays stable in long documents and when the viewer renders nearby pages.
    if (ratio !== 1) {
      renderedPages.clear();
      for (const wrap of pageWraps) {
        wrap.style.width = (parseFloat(wrap.style.width) * ratio) + 'px';
        wrap.style.height = (parseFloat(wrap.style.height) * ratio) + 'px';
      }
    }
    if (anchor) {
      const rect = anchor.wrap.getBoundingClientRect();
      programmaticScrollUntil = Date.now() + 250;
      window.scrollTo(
        window.scrollX + rect.left + rect.width * anchor.x - x,
        window.scrollY + rect.top + rect.height * anchor.y - y,
      );
    }

    renderPage(currentPage);
    if (anchor) renderPage(Number(anchor.wrap.dataset.page));
    if (viewMode === 'continuous') {
      if (currentPage > 1) renderPage(currentPage - 1);
      if (currentPage < totalPages) renderPage(currentPage + 1);
    }
  }

  function pinchPoint(touches) {
    const a = touches[0];
    const b = touches[1];
    return {
      x: (a.clientX + b.clientX) / 2,
      y: (a.clientY + b.clientY) / 2,
      distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    };
  }

  viewer.addEventListener('touchstart', function(event) {
    lastTouchAt = Date.now();
    if (event.touches.length !== 1) {
      tapStart = null;
    } else if (!pinch) {
      const touch = event.touches[0];
      tapStart = { x: touch.clientX, y: touch.clientY, time: Date.now() };
    }
    if (event.touches.length !== 2 || !pdfDoc || pinch) return;
    drag = null;
    tapStart = null;
    lastTap = null;
    const point = pinchPoint(event.touches);
    const anchor = anchorAt(point.x, point.y);
    if (!anchor || point.distance === 0) return;
    event.preventDefault();
    const rect = viewer.getBoundingClientRect();
    viewer.style.transformOrigin = (point.x - rect.left) + 'px ' + (point.y - rect.top) + 'px';
    pinch = { start: point, point: point, anchor: anchor, startScale: zoomScale, scale: zoomScale };
  }, { passive: false });

  viewer.addEventListener('touchmove', function(event) {
    if (tapStart && event.touches.length === 1) {
      const touch = event.touches[0];
      if (Math.hypot(touch.clientX - tapStart.x, touch.clientY - tapStart.y) > 12) {
        tapStart = null;
      }
    }
    if (drag && event.touches.length === 1) {
      event.preventDefault();
      const finger = event.touches[0];
      window.scrollBy(drag.x - finger.clientX, drag.y - finger.clientY);
      drag = { x: finger.clientX, y: finger.clientY };
      return;
    }
    if (!pinch || event.touches.length !== 2) return;
    event.preventDefault();
    const point = pinchPoint(event.touches);
    pinch.point = point;
    pinch.scale = clampZoom(pinch.startScale * point.distance / pinch.start.distance);
    const deltaX = point.x - pinch.start.x;
    const deltaY = point.y - pinch.start.y;
    viewer.style.transform = 'translate(' + deltaX + 'px, ' + deltaY + 'px) scale('
      + pinch.scale / pinch.startScale + ')';
  }, { passive: false });

  function finishPinch(event) {
    drag = null;
    if (!pinch || (event.type !== 'touchcancel' && event.touches.length >= 2)) return;
    const gesture = pinch;
    pinch = null;
    viewer.style.transform = '';
    viewer.style.transformOrigin = '';
    if (event.type === 'touchcancel') return;
    event.preventDefault();
    if (event.touches.length === 1) {
      const finger = event.touches[0];
      drag = { x: finger.clientX, y: finger.clientY };
    }
    applyZoom(gesture.scale, gesture.anchor, gesture.point.x, gesture.point.y);
    post({ type: 'zoomChanged', scale: zoomScale });
  }

  viewer.addEventListener('touchend', finishPinch, { passive: false });
  viewer.addEventListener('touchcancel', finishPinch);

  function zoomAtPoint(x, y) {
    if (!pdfDoc) return;
    const anchor = anchorAt(x, y);
    const next = zoomScale > 1.05 ? 1 : 2;
    applyZoom(next, anchor, x, y);
    post({ type: 'zoomChanged', scale: zoomScale });
  }

  // Double tap toggles between fit and 2x, centred on the tapped page point.
  viewer.addEventListener('touchend', function(event) {
    if (event.touches.length !== 0 || !tapStart || pinch) return;
    const start = tapStart;
    tapStart = null;
    const now = Date.now();
    if (now - start.time > 320) return;
    const touch = (event.changedTouches && event.changedTouches[0]) || start;
    const x = touch.clientX;
    const y = touch.clientY;
    if (Math.hypot(x - start.x, y - start.y) > 18) return;
    if (lastTap && now - lastTap.time <= 320 && Math.hypot(x - lastTap.x, y - lastTap.y) <= 44) {
      lastTap = null;
      event.preventDefault();
      zoomAtPoint(x, y);
    } else {
      lastTap = { x: x, y: y, time: now };
    }
  }, { passive: false });

  // Desktop / web trackpad pinch (Ctrl+wheel) and mouse double-click zoom.
  viewer.addEventListener('dblclick', function(event) {
    if (Date.now() - lastTouchAt < 700) return;
    event.preventDefault();
    zoomAtPoint(event.clientX, event.clientY);
  });

  viewer.addEventListener('wheel', function(event) {
    if (!pdfDoc || (!event.ctrlKey && !event.metaKey)) return;
    event.preventDefault();
    const delta = Math.max(-120, Math.min(120, event.deltaY || 0));
    const next = clampZoom(zoomScale * Math.exp(-delta * 0.004));
    if (next === zoomScale) return;
    const x = event.clientX;
    const y = event.clientY;
    applyZoom(next, anchorAt(x, y), x, y);
    post({ type: 'zoomChanged', scale: zoomScale });
  }, { passive: false });

  async function handleCommand(cmd) {
    if (!cmd || !cmd.type) return;
    switch (cmd.type) {
      case 'load':
        await loadPdf(cmd.base64, cmd.initialPage || 1, cmd.password);
        break;
      case 'loadBegin':
        chunkedLoad = {
          parts: [],
          totalLength: Number(cmd.totalLength) || 0,
          initialPage: cmd.initialPage || 1
        };
        break;
      case 'loadChunk':
        if (chunkedLoad && typeof cmd.chunk === 'string') {
          chunkedLoad.parts.push(cmd.chunk);
        }
        break;
      case 'loadEnd': {
        const transfer = chunkedLoad;
        chunkedLoad = null;
        if (transfer) {
          const fullBase64 = transfer.parts.join('');
          transfer.parts.length = 0;
          await loadPdf(
            fullBase64,
            cmd.initialPage || transfer.initialPage || 1,
            cmd.password
          );
        }
        break;
      }
      case 'password':
        if (activeBase64) {
          await loadPdf(activeBase64, cmd.initialPage || 1, cmd.password);
        }
        break;
      case 'goto':
        jumpToPage(cmd.page, false);
        break;
      case 'zoom': {
        const x = window.innerWidth / 2;
        const y = window.innerHeight / 2;
        if (!pinch && Number.isFinite(cmd.scale) && cmd.scale !== zoomScale) applyZoom(cmd.scale, anchorAt(x, y), x, y);
        break;
      }
      case 'theme':
        document.documentElement.classList.remove('theme-sepia', 'theme-dark');
        document.body.classList.remove('theme-sepia', 'theme-dark');
        if (cmd.theme === 'sepia') {
          document.documentElement.classList.add('theme-sepia');
          document.body.classList.add('theme-sepia');
        }
        if (cmd.theme === 'dark') {
          document.documentElement.classList.add('theme-dark');
          document.body.classList.add('theme-dark');
        }
        break;
      case 'viewMode':
        viewMode = cmd.mode === 'single' ? 'single' : 'continuous';
        applyViewModeVisibility();
        if (viewMode === 'continuous' && pageWraps[currentPage - 1]) {
          pageWraps[currentPage - 1].scrollIntoView({ behavior: 'auto', block: 'start' });
        }
        break;
      case 'search':
        await runSearch(cmd.query);
        break;
      case 'searchNext':
        stepSearch(1);
        break;
      case 'searchPrev':
        stepSearch(-1);
        break;
      case 'extractPageText': {
        const text = await getPageText(cmd.page || currentPage);
        post({ type: 'pageText', page: cmd.page || currentPage, text: text });
        break;
      }
    }
  }

  window.__PDF_CMD__ = handleCommand;
  window.addEventListener('message', function(e) {
    try {
      const data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
      if (data && data.__toPdfViewer) {
        handleCommand(data);
      }
    } catch (_) {}
  });

  if (document.readyState === 'complete') {
    bootEngine();
  } else {
    window.addEventListener('load', bootEngine, { once: true });
  }
})();
</script>
</body>
</html>`;
}
