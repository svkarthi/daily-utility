# Scanner Pro Studio — Offline Photoshop-Grade Editing Roadmap

Goal: Give **Daily Utility** studio-quality, **100% offline** document editing features that outperform **Adobe Scan / Acrobat Pro** without cloud uploads or subscriptions.

All pixel operations run locally inside Android's native `ImageTransformModule` (`plugins/withAndroidImageTransform.js`, `android.graphics.Bitmap` / `Canvas` / `ColorMatrix`) with web canvas parity where applicable.

---

## Phase 1 — Highest Impact (Build First)

### 1. Shadow & Uneven Lighting Removal ("De-Shadow" / Flat Paper)
- **User problem:** Phone photos of documents under overhead lights almost always have a dark phone shadow or yellow gradient across half the page.
- **How it works (100% offline in Kotlin):**
  1. Downscale the bitmap (e.g., `1/16` width) and apply a fast box/Gaussian blur to estimate the local paper illumination map $B(x, y)$.
  2. Upscale $B(x, y)$ smoothly with bilinear filtering.
  3. Normalize each pixel: $\text{out} = \text{clamp}(255 \times \text{orig} / \max(B, 1))$ with an adjustable **Strength** slider (`0%` – `100%`).
  4. Result: shadowed gray/yellow paper becomes pure white while **photos, blue pen ink, and colored stamps remain vivid**.
- **UI:** One-tap **De-Shadow** toggle + Strength stepper inside the **Adjust** sheet (or dedicated toolbar button).
- **Advantage over Adobe Pro:** Adobe paywalls advanced cleanup; this runs offline in `<300ms`.

### 2. Smart Paper Eraser (Color-Matched Heal Brush)
- **User problem:** Plain white rectangles ("Whiteout") stand out awkwardly on cream paper, textured receipts, or slightly off-white scans.
- **How it works (100% offline):**
  - Upgrade the **Markup** modal with a **Magic Eraser** brush/box mode alongside Redact (solid black) and Whiteout (solid white).
  - When rendering in `ImageTransformModule.renderEditedPage`, sample the median border RGB of the surrounding 8–16px ring around the erased region (optionally adding subtle feathered edges) and fill with the matched local paper tone.
  - Perfect for erasing fingers holding page corners, coffee stains, staple marks, or stray notes.
- **Advantage over Adobe Pro:** Adobe's Magic Eraser is behind a paid subscription.

### 3. Before / After Split-Screen Compare Slider + Undo/Redo
- **User problem:** Hard to judge whether Adjust / De-Shadow / Filters improved legibility without toggling back and forth.
- **How it works:**
  - Overlay a draggable vertical divider (`Before | After`) over the preview in `AdjustPageModal` and `ScanEditorScreen` (clips the edited preview on the right of the divider against the original on the left).
  - Add a lightweight in-memory page edit history stack (`Undo` / `Redo`) in `ScanEditorScreen` so users can experiment fearlessly.

---

## Phase 2 — High-Value Studio Tools

### 4. Real Ink Signature & Stamp Extractor (Transparent PNG)
- **User problem:** Finger-drawn signatures look unnatural; users prefer their real pen signature or company rubber stamp.
- **How it works (100% offline):**
  1. Capture or pick a photo of a signature or rubber stamp on white paper.
  2. Native Kotlin pass converts near-white background pixels (`luminance > threshold && low saturation`) to `alpha = 0` with smooth anti-aliased edges, preserving the real ink color (blue/black/red/purple).
  3. Auto-crop transparent padding and save as a reusable transparent PNG in `settings` / app storage.
  4. Place & resize onto any scanned page or PDF in **Markup** / **PDF Sign**.

### 5. Book Spread Auto-Split (2-in-1 → 2 Clean Pages)
- **User problem:** Scanning open books, notebooks, or folded multi-column bills requires taking twice as many shots.
- **How it works (100% offline):**
  - One-tap **Split Spread** in `ScanEditorScreen` (with draggable vertical/horizontal split line).
  - Splits the active page into two high-resolution `ScannedPage` items and optionally applies De-Shadow along the center gutter.

### 6. True-Scale ID Card & Passport Print Sheet
- **User problem:** Printing Front + Back of an ID card or passport photos usually scales them to the wrong physical size.
- **How it works (100% offline):**
  - In `ExportPdfSheet`, add an **Exact Size Print** option:
    - **ID Card (CR80):** exact `85.6 mm × 54.0 mm` (`242.6 × 153.1 pt`) centered on A4/Letter with faint corner cut-marks.
    - **Passport Photos:** 4-up or 8-up grid at `35 × 45 mm` (India/EU) or `2 × 2 in` (US) on a single printable sheet.

---

## Technical Architecture Notes for Implementation
- **Native module:** `plugins/withAndroidImageTransform.js` (`ImageTransformModule.kt`) — add `deshadowImage(uri, strength)`, `extractInkStamp(uri, threshold)`, and `heal` annotation type support inside `renderEditedPage`.
- **TS bridge:** `src/features/scanner/services/imageTransformService.ts` + web canvas fallbacks for browser testing.
- **Safety invariant:** Keep the existing redaction/whiteout burn-in safety gate intact — any destructive pixel edit (`De-Shadow`, `Crop`, `Split`) must burn existing sensitive redactions first so hidden content can never be exposed.
- **Tests:** Add Jest unit tests for every new transform & UI modal, and verify on Android API 37 emulator with fresh prebuild.
