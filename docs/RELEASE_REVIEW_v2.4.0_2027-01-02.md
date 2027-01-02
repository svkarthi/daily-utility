# Release Review — v2.4.0 (`e231b74`)

Reviewed the latest commit tag: **`e231b74` — `release(v2.4.0): implement Scanner Pro Studio ...`** (~8,184 insertions / 494 deletions across 50 files).

OCR text extraction removal is treated as expected per product decision and is not reported as a finding.

## Verification performed

- `npm run typecheck` — passed
- `npx jest --silent` — 44 suites / 247 tests passed
- `git diff --check` — clean
- Not run in this environment: Android/Gradle build, emulator/device test, web export, live Drive/ML Kit verification

---

## High

### 1. Paste Edits can clear redaction annotations while keeping unredacted pixels

**Location:** `src/features/scanner/screens/ScanEditorScreen.tsx:320-350`

When `copiedEdits.toneRecipe` exists and the target page has sensitive markup, the handler renders a sanitized redacted URI and sets `burnedMarkup = true` (`:324-330`). It then calls `applyToneRecipe(sourceUri, recipe)`.

If `applyToneRecipe` returns `{ status: 'unavailable' }` (or any non-`applied` status), `nextUri` remains the **original unredacted `activePage.uri`**, but `burnedMarkup` is still true, so the `setPages` branch at `:341-349` clears `annotations` and `rotation`.

**Impact:** Redaction/whiteout/heal annotations are deleted while the original source image remains visible. Reachable when JS runs against a native build without `applyToneRecipe`, or any platform where rendering succeeds but tone application is unavailable. It also silently reports “Pasted edits onto page”.

**Recommended fix:** Treat any non-`applied` tone result as a hard failure before mutating the page; only clear annotations when the sanitized + edited URI was actually produced. Add a regression test covering the `unavailable` branch with sensitive markup.

---

### 2. Auto-Redact places redaction boxes in the wrong place on rotated pages

**Location:** `src/features/scanner/components/AutoRedactModal.tsx:61-79`, `src/features/scanner/screens/ScanEditorScreen.tsx:362-374`

`AutoRedactModal` only renders `page.uri` through `renderPageForExport` when `hasSensitiveMarkup(page.annotations)` is true.

If the page has `rotation !== 0` and no sensitive markup, OCR runs on the raw unrotated image. The returned boxes are in unrotated coordinates. `handleApplyAutoRedactions` then appends those boxes as `annotationSpace: 'image'` while leaving `page.rotation` unchanged. Preview/export rotates the page, so the redaction boxes are drawn in rotated coordinate space and no longer cover the detected text.

The same handler also unconditionally sets `annotationSpace: 'image'` on the entire existing annotation array, which can silently reinterpret legacy non-sensitive markup coordinates without user confirmation.

**Recommended fix:** Always render rotation (and existing markup) into the OCR source, or transform OCR boxes back through the inverse rotation; preserve `annotationSpace` per existing annotations or migrate them explicitly. Add a rotated-page Auto-Redact test.

---

### 3. Auto-Redact modal can get permanently stuck in “Scanning…”

**Location:** `src/features/scanner/components/AutoRedactModal.tsx:61-100`

`runScan` sets `scanning = true`, but the `visible` effect only increments `sessionRef` and clears lists; it never resets `setScanning(false)`.

If the modal is closed while OCR is in flight, the completion `finally` sees a mismatched `sid` and skips `setScanning(false)`. Reopening the modal renders a closure with stale `scanning === true`, so `runScan()` returns immediately at `:62` and the Rescan button also becomes a no-op. This persists until the component unmounts.

**Recommended fix:** Reset `setScanning(false)` in the visibility/page effect and guard requests with a request token independent of the busy state; also abort/ignore stale scans cleanly.

---

## Medium

### 4. Split Spread loses non-sensitive annotations and its preview is inaccurate

**Location:** `src/features/scanner/components/SplitSpreadModal.tsx:99,155-170`, `src/features/scanner/screens/ScanEditorScreen.tsx:382-406`

`SplitSpreadModal` only sanitizes/renders the page when it has sensitive markup or non-zero rotation. For a normal unrotated page with highlights, legacy signatures, stamps, text, shapes, or pen paths, `handleApplySplit` creates two new pages with `annotations` omitted. All existing non-sensitive annotations are silently lost. (For rotated or sensitive pages they are burned in by `renderPageForExport`, making behavior inconsistent.)

The split stage displays only the raw image with rotation, ignoring `page.filter` and all annotations, and its percentage line is relative to the whole stage rather than the contained image bounds; letterboxed images make the visual split line not match the actual crop.

**Recommended fix:** Render annotations/filters consistently in the preview and either burn all annotations into both halves or map them onto the corresponding output page; compute the overlay from the contained image rect.

---

### 5. Backup/restore omits new stamp assets and edit presets

**Location:** `src/core/backup/localBackup.ts:148-160`, `src/core/backup/suiteBackup.ts`, `src/core/store/settingsSlice.ts`, `src/features/scanner/types.ts:104-108`

`localBackup` embeds only `page.uri` for scanned docs. A `stamp` annotation stores a file URI from `filesDir/signatures/ink_stamp_*.png` (`plugins/withAndroidImageTransform.js:750-760`).

`savedInkStampUri` and `savedEditPresets` live only in persisted Redux settings; suite backup serialization/restoration has no settings section, and `filterBackupForAvailableFiles` only checks `page.uri`, not annotation `imageUri`.

**Impact:** After restore to another device/reinstall, scan pages containing ink stamps reference missing files (native renderer silently draws nothing), and saved stamps/presets disappear. On web, stamp data URIs become huge metadata payloads not covered by the embedded-file budget.

**Recommended fix:** Include stamp assets in backup assets, rewrite stamp `imageUri` on restore, validate/remove missing stamp annotations in availability filtering, and decide whether presets/settings should be backed up.

---

### 6. New annotation types do not render consistently across preview, HTML/PDF, web canvas, and native

**Locations:**
- `src/features/scanner/components/PagePreviewImage.tsx:151,184-200,263-264`
- `src/features/scanner/components/PageMarkupModal.tsx` (shape/text/heal rendering, `bgColor` creation)
- `src/features/scanner/utils/docUtils.ts:150,158-171`
- `src/features/scanner/services/pageRenderService.ts:118-183,230,246`
- `plugins/withAndroidImageTransform.js:488-495,503,535`
- `src/features/scanner/utils/imageGeometry.ts:95-118`

Details:

- **Shape stroke width:** Preview SVGs and HTML hardcode `strokeWidth="6"` in a `viewBox="0 0 100 100"` (6% of the box), ignoring `ann.strokeWidth`. Native and web canvas use `ann.strokeWidth * min(outW, outH)` (0.007 of page min dimension, with a 2px floor). Exported pixels differ dramatically from preview/HTML fallback.
- **Text:** Preview/HTML use fixed 13px font; native/web scale `0.58 * rect.height` and native shrinks text to fit width, while HTML does not. Also the Text tool creates `bgColor: 'rgba(255,255,255,0.88)'`, but Android `parseColorSafe` uses `Color.parseColor`, which does not accept CSS `rgba(...)`; it falls back to opaque white.
- **Magic Eraser (heal):** Preview and HTML hardcode cream `#F8F7F4`, while native/web rendering samples the median surrounding paper color (`applyPaperHealRect`).
- **Rotation:** `rotateAnnotations90Cw` rotates path points but only swaps shape boxes. A `line`/`arrow` shape always renders bottom-left→top-right within its box, so rotating the page changes its direction instead of rotating it.

**Recommended fix:** Define stroke widths in consistent normalized units across all four renderers; use a color parser that supports rgba or store hex+opacity; preview heal using sampled paper or avoid implying exact color; rotate line/arrow endpoints or store endpoint geometry.

---

### 7. Tone Lab / Adjust / Restore previews and web fallbacks do not match saved output

**Locations:** `src/features/scanner/components/ToneLabModal.tsx:55-74`, `src/features/scanner/components/AdjustPageModal.tsx:28-48`, `src/features/scanner/components/RestoreAndExpandModal.tsx`, `src/features/scanner/services/imageTransformService.ts:776+`, `:930-947`

- `ToneLabModal` approximates the entire recipe with CSS `contrast/brightness/saturate`; temperature, tint, auto white balance, curve presets, sharpening, and de-shadow are not represented mathematically, and the preview ignores `page.filter` and annotations.
- `AdjustPageModal` uses a heuristic brightness/contrast boost for De-Shadow instead of the actual illumination-normalization math.
- `RestoreAndExpandModal` preview ignores filter/rotation/annotations and offsets/scales with a CSS transform that need not match final canvas output.
- Web fallbacks drop behavior: `applyWebToneRecipe` ignores `sharpen`; `restoreDocumentImage` on web ignores `removeBleedThrough`, `despeckle`, and `preserveWarmPaper` and only applies de-shadow. Android caps `expandCanvasImage` output at 3200px while web does not.

This violates the stated guardrail that preview math must match saved pixels.

**Recommended fix:** Render a real preview through the same pipeline at preview resolution/bounded size, or explicitly label previews as approximate and align web behavior or gate unavailable options.

---

### 8. Markup object duplication/scale has edge-case bugs

**Location:** `src/features/scanner/components/PageMarkupModal.tsx:715-725,740-748`

- Duplicating a `path` annotation shifts `x`/`y` by 0.04, but `path` rendering uses only `points`, which are not shifted. The duplicate overlaps the original while its selection box sits elsewhere; moving it later suddenly jumps its geometry.
- `handleScaleSelected` explicitly returns `path` annotations unchanged, yet the inspector still shows −/+ Size controls that do nothing for paths.

**Recommended fix:** Shift path points when duplicating, and either implement path scaling or hide/disable size controls for paths.

---

## Low

### 9. Destructive pixel edits do not consistently invalidate OCR state

**Location:** `src/features/scanner/screens/ScanEditorScreen.tsx:275-295,316-360`

`handleApplyAdjustedUri` (Adjust/Tone Lab/Restore/Expand) and `handlePasteEdits` update page pixels without calling `setOcrStale(true)`. Crop/rotate/split/remove/annotations paths do. Once OCR is restored, stale text can remain visible/searchable after tone/restore/expand edits.

**Recommended fix:** Invalidate OCR whenever page pixels or geometry change, consistently across all edit paths.

---

### 10. Side effects inside a React state updater in ScanEditor

**Location:** `src/features/scanner/screens/ScanEditorScreen.tsx:122-137`

`setPages` calls `setHistoryPast`, `setHistoryFuture`, and mutates `originalPagesRef` inside the `updatePages` updater. State updaters should be pure; under React StrictMode/concurrent rendering, updaters can run twice, potentially duplicating history entries or mutating the ref mid-render.

**Recommended fix:** Compute history updates via a reducer or outside the updater (e.g., derive in an effect or use a dedicated history state action).

---

### 11. Export sheet / preset minor issues

**Locations:** `src/features/scanner/components/ExportPdfSheet.tsx:60-74`, `src/features/scanner/components/ToneLabModal.tsx`, `src/features/scanner/screens/PdfViewerScreen.tsx:356-375`

- `ExportPdfSheet` does not reset `exactPrint` when a different document opens, unlike `layout`/`pageIndex`; a previously selected ID/passport preset can silently carry over to the next export.
- Saved Tone Lab presets have no delete button even though `deleteEditPreset` exists; applying a saved preset ignores its stored `filter` field.
- `PdfViewerScreen` dispatches `setSavedInkStampUri` before stamping succeeds, so a failed stamp still overwrites the saved stamp reference; also once a stamp is saved, the PDF tools button no longer offers a way to extract/replace it (it immediately stamps the saved one).

---

## Scope/tooling notes

- New `tools/adk_review/` files appear self-contained and the workflow checks passed in the existing environment; no app-blocking issue found there.
- `design/toolbox-icon/README.md` and `design/universal-toolbox/README.md` were deleted as unrelated cleanup; confirm intentional.
- The new Kotlin code in `plugins/withAndroidImageTransform.js` is generated only at prebuild time and was not compiled here. Before release, run an Android prebuild/build and verify ML Kit dependency resolution (`withMlKitOcr.js`), new native methods, and permissions/API behavior on a device.
- New Jest coverage heavily mocks `renderPageForExport` and `NativeModules.ImageTransform`; the issues above (Paste Edits failure path, rotated Auto-Redact, split annotation loss, backup round-trip, renderer parity) are not covered by the current tests.
