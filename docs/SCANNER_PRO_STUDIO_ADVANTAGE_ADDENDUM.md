# Scanner Pro Studio — Additional Photoshop-Grade Features

Companion to `docs/SCANNER_PRO_STUDIO_PLAN.md` · 2 January 2027

## Verdict

Yes. The scanner can support substantially more Photoshop-style pro editing than the current plan, using the same **100% offline Kotlin `ImageTransformModule`** architecture. The current plan covers *cleanup* (de-shadow, magic eraser, compare/undo, ink signature, spread split, ID print). What it does **not** yet cover is the *editing* layer that makes an app feel like a pro editor: tone/histogram control, selectable/transformable objects, freehand tools, non-destructive edit recipes, batch edits, and texture-aware repair.

The features below are ordered by impact per engineering effort. They also double as differentiators: paid scanner apps typically gate advanced cleanup, batch tools, redaction, or ad-free/export features, and almost never offer offline Photoshop-grade manual controls.

## Current gaps found in the codebase

- `AdjustPageModal.tsx` exposes only brightness and contrast. Native `adjustImage()` supports only those two parameters.
- `ScanFilter` has only three fixed presets (`original`, `document`, `bw`).
- `PageAnnotation` supports `redact`, `whiteout`, `highlight`, and `signature` boxes only. There is no select/move/resize/rotate/delete, z-order, freehand stroke, shape, or text annotation.
- Adjust, crop, and rotate destructively replace the page URI, so there is no persistent edit history, re-editable recipe, or "copy edits to other pages".
- `renderEditedPage` already burns filters and annotations into output pixels, and all exports route through `pageRenderService.ts`. Any new edit type must be implemented in **both** the Android renderer and the web/PDF renderers, and must pass the existing redaction safety gate.

## Recommended additions

### Tier 1 — Makes it a real pro editor (high impact, moderate effort)

#### A. Tone Lab — Histogram, Levels, Curves, White Balance
**Why:** The single biggest gap versus "Photoshop-like". Brightness/contrast alone cannot rescue mixed lighting, faded ink, or colour casts.

- Live RGB/luminance histogram with clipping indicators.
- **Levels:** black point, white point, gamma (`0.3–3.0`).
- **Curves:** master + R/G/B channel curves implemented as a 256-entry LUT; drag points or use presets (Linear, Strong, Fade).
- **White balance:** temperature/tint sliders + **grey-world auto white balance** and one-tap **neutralize paper** (eyedropper: tap paper to remove colour cast).
- **Colour:** saturation, vibrance, hue shift.
- **Detail:** unsharp mask (amount/radius), denoise (edge-preserving/median), local contrast.
- **One-tap Auto Enhance:** histogram stretch + white balance + de-shadow + mild sharpen; sliders remain editable after auto.
- **Advantage:** paid scanners usually offer a handful of black-box filters. Manual, re-editable tone controls with live histogram are rare and visibly pro.

**Feasibility:** High. All operations are LUT/colour-matrix/pixel-loop work in Kotlin; keep a preview-sized bitmap live and run full-resolution only on Apply. Keep preview math identical to save math (existing brightness preview mismatch was a prior bug).

#### B. Object Editing in Markup — Select, Move, Resize, Rotate, Restyle, Z-order
**Why:** Current markup is draw-only and append-only. Pro editing means editing what you placed.

- Tap-to-select any annotation with visible selection handles; drag to move; corner handles to resize; rotate handle; duplicate/delete.
- Bring forward / send backward; opacity and colour (for highlight/ink/stamp).
- **Freehand tools:** pen, highlighter, eraser, straight line, arrow, rectangle/ellipse, text label, date/page-number stamp, checkmark/cross stamp.
- Pressure/speed smoothing for finger strokes; undo/redo inside the markup session.
- Keep coordinates normalized to image space so zoom, rotation, and export stay accurate.

**Feasibility:** Medium-high. Hit-testing and handles are React Native view work using the existing normalized-coordinate mapping in `PageMarkupModal.tsx`. Add a `path`/`text`/`shape` `PageAnnotation` union member and implement it in `renderEditedPage` (Android `Canvas.drawPath` / `drawText`), web canvas, and PDF HTML. Add transform + serialization tests so all three renderers stay in parity.

#### C. Non-Destructive Edit Recipe + Copy Style to Pages + Unified Undo/Redo
**Why:** Photoshop's adjustment-layer model. Users can re-edit instead of degrading the JPEG again, and can apply the same recipe to a whole batch.

- Store per-page operations (tone recipe, filter, de-shadow strength, crop/rotate, heal strokes) in order; re-render once for export.
- Unified history timeline (undo/redo across filters, tone, markup, crop, erase) with named snapshots.
- **Copy Edits / Paste Edits** to one page or all pages; saved user presets.
- Show a "flattened" or "edited" state clearly.

**Safety constraint:** never keep recoverable unredacted source pixels alongside a page with redaction/whiteout. Once a destructive operation or redaction exists, burn masks first; prune quarantined originals and never persist source images inside history/backup. Prefer a hybrid: non-destructive for tone/geometry until redaction, then burned flatten.

**Feasibility:** Medium. Requires extending `ScannedPage`/backup/SQLite migration and changing export to consume a recipe. Do after A and B stabilize.

### Tier 2 — Scanner-specific "magic" that paid apps do not match offline

#### D. Freehand Heal Brush + Clone Stamp (upgrade of Phase 1 Smart Eraser)
- Add brush-size and feather controls; stroke masks instead of only rectangles.
- **Smart Erase:** content-aware fill (diffusion/nearest-propagation inpainting) or exemplar patch fill so paper texture, receipts, and lined paper are not left with a flat smug.
- **Clone Stamp:** sample a nearby patch and paint over stains/fold lines/staple holes; adjustable source offset.
- Preserve grain/colour match; run on masked bounding box only for `<300ms` performance.

**Feasibility:** Medium. Pure Kotlin patch-based inpainting is straightforward for small regions; good quality on patterned paper needs a fallback to clone/texture fill.

#### E. Scanner Restoration Suite
A single one-tap **Restore** sheet extending De-Shadow with:

- **Bleed-through / show-through removal** for thin two-sided paper.
- **Despeckle / dust & scratch removal / hole-punch removal.**
- **Fingerprint, glare, and stain suppression** (local contrast + colour normalization).
- **Moiré / descreen** for screens and halftone prints.
- **Paper tone / white balance flattening** with optional "preserve warm paper" toggle.

**Advantage:** Directly solves real document-photo pain that generic photo editors and paid scanner filters do poorly.

#### F. Offline Auto-Redact (OCR + PII patterns)
**Why:** Acrobat Pro paywalls redaction; privacy-first offline auto-redact is a killer feature.

- Use on-device ML Kit text recognition with **word/line bounding boxes**; detect phones, emails, PAN, Aadhaar-like ID numbers, account numbers, dates of birth, and user-defined keywords.
- Highlight candidate regions on the page; user taps Apply (or toggles each) to create ordinary `redact` annotations so the existing burn-in pipeline applies.
- Never upload; no cloud dependency.
- **Implementation note:** `expo-text-extractor` currently returns plain strings only. Add a small Kotlin ML Kit text-recognition bridge (or extend the existing plugin) that returns text blocks with boxes; the ML Kit OCR dependency is already declared in the manifest.

**Feasibility:** Medium. Bounding boxes are the only new native piece; redaction itself already exists.

#### G. Canvas Expand / Paper Extension
- Extend a cut-off page to a chosen aspect (A4/Letter) by sampling border paper colour/texture and filling the margin; align original content with a simple drag.
- Pair with **Exact Size Print** in the existing plan for clean ID/photo sheets.

**Feasibility:** High; reuses border sampling from the Smart Eraser.

### Tier 3 — Stretch differentiators (only if R&D budget allows)

- **Curved-page dewarping:** elastic mesh correction from detected text baselines/curvature for thick books. High impact, high complexity; can ship as guided 3-point curvature control first.
- **Offline 2×/3× resolution enhance:** Lanczos upscale + edge-aware unsharp (classical, no bundled ML model). Clear labeling so it is not oversold as AI.
- **Batch recipe application** across documents/folders and saved presets.

## What not to build (keep it a scanner, not Photoshop)

- Full layer stack with blend modes, CMYK, RAW development, liquify, generative AI, cloud AI upscaling.
- These add UI complexity, APK size, privacy risk, and do not help beat scanner apps.

## Architecture fit and safety invariants

- **Native surface:** extend `plugins/withAndroidImageTransform.js` with `applyToneRecipe(uri, recipeJson)`, `deshadowImage(uri, strength)`, `extractInkStamp(uri, threshold)`, heal/clone support inside `renderEditedPage`, and an OCR-box bridge. Keep TS bridges and web fallbacks in `imageTransformService.ts`.
- **Single source of truth for render:** any new annotation type must be added to Android, web canvas, and PDF HTML renderers together; add parity tests.
- **Redaction gate:** any operation that rasterizes or reads raw pixels under markup (heal, clone, inpaint, tone, crop, deshadow, history snapshot, OCR) must first burn existing `redact`/`whiteout` annotations with `renderPageForExport` and reject unconfirmed legacy markup. An inpainting/clone tool must never see pixels under a redaction.
- **Preview parity:** live preview and saved pixels must use the same math; add tests with black/grey/white patches for every tone control.
- **Backup/restore:** any new persisted recipe/annotation fields must round-trip through SQLite, backup, and restore; stale OCR must still invalidate on content-affecting edits.

## Suggested priority

1. Tone Lab (histogram/levels/curves/white balance/auto) — biggest pro-editor perception win.
2. Selectable/transformable annotations + freehand/text/shape tools — fixes the largest actual editing gap.
3. Unified Undo/Redo + Copy/Paste Edits (from this addendum) — extends Phase 1's history.
4. Freehand heal/clone + Restore suite (extends Phase 1 De-Shadow/Magic Eraser).
5. Offline Auto-Redact with OCR boxes.
6. Non-destructive Edit Recipe persistence + batch presets.
7. Canvas Expand; curved dewarp and 2× upscale only if R&D capacity remains.
