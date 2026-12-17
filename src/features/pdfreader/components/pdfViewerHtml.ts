/**
 * Self-contained HTML5 + Mozilla PDF.js viewer template.
 * Runs identically inside React Native WebView (Android/iOS) and iframe (Web).
 *
 * Features:
 * - Lazy IntersectionObserver HiDPI canvas rendering (smooth even on 200+ page books)
 * - Continuous scroll & Single-page view modes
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
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=4.0, user-scalable=yes" />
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
  body.theme-sepia {
    --bg: #E7DCC6;
    --page-filter: sepia(0.32) contrast(0.96) brightness(0.98);
    --page-bg: #FBF5E6;
  }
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
    min-height: 100%;
    background: var(--bg);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    transition: background 0.2s ease;
  }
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

<script>
(function() {
  const CDN_SOURCES = [
    {
      lib: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
      worker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'
    },
    {
      lib: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js',
      worker: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js'
    }
  ];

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

  function loadScript(idx) {
    if (idx >= CDN_SOURCES.length) {
      setStatus('Could not load PDF engine. Connect to the internet once to cache it.', false);
      post({ type: 'error', message: 'PDF.js engine failed to load.' });
      return;
    }
    const src = CDN_SOURCES[idx];
    const s = document.createElement('script');
    s.src = src.lib;
    s.async = true;
    s.onload = function() {
      if (window.pdfjsLib) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = src.worker;
        engineReady = true;
        post({ type: 'engineReady' });
        if (pendingLoad) {
          const req = pendingLoad;
          pendingLoad = null;
          loadPdf(req.base64, req.initialPage, req.password);
        }
      } else {
        loadScript(idx + 1);
      }
    };
    s.onerror = function() {
      loadScript(idx + 1);
    };
    document.head.appendChild(s);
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
    const existingScale = renderedPages.get(pageNum);
    if (existingScale === zoomScale) return;

    renderedPages.set(pageNum, zoomScale);
    try {
      const page = await pdfDoc.getPage(pageNum);
      const containerWidth = Math.max(280, window.innerWidth - 24);
      const baseVp = page.getViewport({ scale: 1 });
      const fitScale = containerWidth / baseVp.width;
      const finalScale = fitScale * zoomScale;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const viewport = page.getViewport({ scale: finalScale });

      let canvas = wrap.querySelector('canvas');
      if (!canvas) {
        canvas = document.createElement('canvas');
        wrap.insertBefore(canvas, wrap.firstChild);
      }
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = Math.floor(viewport.width) + 'px';
      canvas.style.height = Math.floor(viewport.height) + 'px';
      wrap.style.width = Math.floor(viewport.width) + 'px';
      wrap.style.height = Math.floor(viewport.height) + 'px';

      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      await page.render({ canvasContext: ctx, viewport: viewport }).promise;
    } catch (_) {
      renderedPages.delete(pageNum);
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
    if (viewMode === 'single' || !pageWraps.length) return;
    if (Date.now() < programmaticScrollUntil) return;

    const vh = window.innerHeight || document.documentElement.clientHeight || 600;
    const scrollY =
      window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
    const scrollH = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);

    let bestPage = currentPage;
    if (totalPages > 1 && scrollY + vh >= scrollH - 20) {
      bestPage = totalPages;
    } else if (scrollY <= 12) {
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

  async function handleCommand(cmd) {
    if (!cmd || !cmd.type) return;
    switch (cmd.type) {
      case 'load':
        await loadPdf(cmd.base64, cmd.initialPage || 1, cmd.password);
        break;
      case 'password':
        if (activeBase64) {
          await loadPdf(activeBase64, cmd.initialPage || 1, cmd.password);
        }
        break;
      case 'goto':
        jumpToPage(cmd.page, false);
        break;
      case 'zoom':
        zoomScale = Math.max(0.6, Math.min(3.0, cmd.scale || 1.0));
        renderedPages.clear();
        if (pdfDoc) {
          await renderPage(currentPage);
          if (viewMode === 'continuous') {
            if (currentPage > 1) renderPage(currentPage - 1);
            if (currentPage < totalPages) renderPage(currentPage + 1);
          }
        }
        break;
      case 'theme':
        document.body.classList.remove('theme-sepia', 'theme-dark');
        if (cmd.theme === 'sepia') document.body.classList.add('theme-sepia');
        if (cmd.theme === 'dark') document.body.classList.add('theme-dark');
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

  loadScript(0);
})();
</script>
</body>
</html>`;
}
