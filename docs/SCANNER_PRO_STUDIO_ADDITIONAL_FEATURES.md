# Scanner Pro Studio — Additional Pro Editing Features

Companion to `docs/SCANNER_PRO_STUDIO_PLAN.md` and `docs/SCANNER_PRO_STUDIO_ADVANTAGE_ADDENDUM.md`.

Goal: add Photoshop-style editing depth to the offline scanner while keeping it document-focused and fast. All features below run 100% offline through the existing Kotlin `ImageTransformModule` (`plugins/withAndroidImageTransform.js`) with matching TypeScript bridges and web fallbacks.

---

## Tier 1 — Highest-impact additions

### 1. Tone Lab: Histogram, Levels, Curves & White Balance
**Advantage:** Paid scanner apps generally offer black-box filters; manual tone controls with a live histogram are rare.

- Live RGB/luminance histogram with clipping warnings.
- **Levels:** black point, midtone gamma, white point.
- **Curves:** master + R/G/B channels as 256-entry LUTs; drag points or choose presets.
- **White balance:** temperature/tint sliders, grey-world auto white balance, and an eyedropper to tap neutral paper.
- **Colour:** saturation, vibrance, hue.
- **Detail:** unsharp mask (sharpen), denoise, local contrast.
- **Auto Enhance:** one-tap stretch + white balance + mild sharpen; sliders remain editable afterward.
- **Native design:** `applyToneRecipe(uri, recipeJson)` using LUTs/pixel loops; preview at screen resolution, full-resolution render only on Apply. Preview and saved pixels must use identical math.

### 2. Selectable & Transformable Markup Objects
**Advantage:** Existing markup only draws append-only rectangles. Pro editing requires selecting and adjusting what was placed.

- Tap-to-select annotations with handles: drag to move, corner handles to resize, rotate, duplicate, delete.
- Z-order controls (bring forward / send backward), opacity, colour/stroke width.
- **Freehand tools:** pen, highlighter, eraser, straight line, arrow, rectangle, ellipse.
- **Document stamps:** text labels, dates, page numbers, checkmark/cross, custom rubber stamps.
- Smoothing for finger-drawn strokes; in-modal undo/redo.
- Extend `PageAnnotation` with `path`, `text`, and `shape` types; update Android renderer, web canvas renderer, and PDF HTML renderer together.

### 3. Unified Undo/Redo + Copy/Paste Edits
**Advantage:** Batch consistency and fearless experimentation without repeated JPEG loss.

- In-session history stack spanning filters, Tone Lab, markup, heal, rotate, and crop.
- **Copy Edits / Paste Edits** to another page or all pages.
- Saved user presets ("Receipt", "Contract", "ID Card").
- Defer non-destructive persisted recipes until the editor stabilizes; keep destructive flattening for pages with redactions.

---

## Tier 2 — Scanner-specific "magic"

### 4. Freehand Heal Brush + Clone Stamp
Extends Phase 1's Smart Paper Eraser from rectangles to real retouching.

- Brush-size and feather controls with stroke masks.
- **Smart Erase:** content-aware/diffusion inpainting or exemplar patch fill so paper grain, lined paper, and receipts are not left with a flat smear.
- **Clone Stamp:** sample a nearby area and paint over stains, fold lines, staple holes, and finger edges.
- Process only the masked bounding region for speed.

### 5. Scanner Restoration Suite
One-tap **Restore** sheet extending De-Shadow with document-specific cleanup:

- Show-through / bleed-through removal for thin two-sided paper.
- Despeckle, dust/scratch removal, hole-punch removal.
- Fingerprint, glare, and stain suppression.
- Moiré / descreen for halftone prints and photographed screens.
- Paper-tone flattening with optional "preserve warm paper" toggle.

### 6. Offline Auto-Redact (OCR + PII Patterns)
**Advantage:** Strong privacy differentiator; paid PDF suites charge for advanced redaction.

- On-device ML Kit recognition returning word/line bounding boxes.
- Detect phone numbers, emails, PAN/tax IDs, Aadhaar-like IDs, bank account numbers, dates of birth, and custom keywords.
- Highlight candidates for user review; one tap creates ordinary `redact` annotations so the existing burn-in pipeline applies.
- Requires a small native OCR-bounding-box bridge; `expo-text-extractor` currently returns strings only.

### 7. Canvas Expand / Paper Extension
- Extend a cut-off page to A4/Letter by sampling border paper colour/texture.
- Let the user drag/position the original content inside the expanded page.
- Pairs naturally with the planned Exact Size ID/Passport print sheet.

---

## Tier 3 — Stretch differentiators

- **Curved-page dewarping:** correction from text baselines or a simple 3-point curvature control for thick books.
- **Offline 2×/3× resolution enhance:** Lanczos upscale + edge-aware unsharp; label honestly as classic enhancement.
- **Batch recipes across documents/folders** with saved presets.

---

## Recommended build order

1. Tone Lab (histogram, levels, curves, white balance, auto enhance)
2. Selectable/transformable markup + freehand/text/shape tools
3. Unified Undo/Redo + Copy/Paste Edits
4. Freehand heal/clone + Scanner Restoration Suite
5. Offline Auto-Redact with OCR boxes
6. Canvas Expand
7. Curved dewarp / upscale only if R&D capacity allows

---

## Guardrails

- **Redaction safety:** any pixel-reading operation (tone, deshadow, heal, clone, inpaint, crop, OCR, history snapshot) must first burn existing `redact`/`whiteout` annotations via `renderPageForExport`; never read pixels under a mask.
- **Renderer parity:** every new annotation/edit type must work in native Android, web canvas, and PDF/HTML output.
- **Preview parity:** live preview math must match saved output exactly.
- **Persistence:** new page/recipe fields must survive SQLite, backup/restore, and stale-OCR invalidation.
- **Scope:** keep the app document-focused; skip blend-mode layers, CMYK, RAW, generative AI, and cloud processing.
