# Android scanner and promo review · 1 January 2027

## Local fixes · 2 January 2027

All six failures from the recheck of `0e3bbfd` have regression coverage and pass locally.

- Deleting or replacing a page checks other saved scans and the scanner clipboard after the storage operation succeeds.
- Saving an older marked-up document or typing in its OCR draft keeps unverified text hidden until explicit confirmation or fresh OCR.
- Page changes invalidate pending OCR results.
- Scanner PDFs record the source revision. Outdated or unversioned copies are hidden. Open the scan from **From Doc Scanner** to regenerate it. Failed regeneration leaves the old copy blocked. Independent PDF imports remain separate.
- Rename persists the new title.
- Duplicate persists the new document under its own ID.

TypeScript and all 187 tests in 33 suites passed. Native file operations used mocks. No Android device or emulator was connected.

### Android verification still needed

- [ ] Duplicate a scan, delete one copy, restart and open the survivor. Repeat with a page pasted into another document.
- [ ] Rename and duplicate, then restart and check both titles.
- [ ] Redact during OCR and verify search, sharing and Word export after restart.
- [ ] Star an old linked PDF, edit the scan, and verify only the updated rendering can be opened, printed or shared.

<details>
<summary>Historical review before these fixes</summary>

## Recheck of `0e3bbfd` against `24365ad`

**Hold the scanner release.** The five earlier cases now pass, but six additional regression checks failed. Prioritize the shared image deletion and the three privacy cases below.

### P0 · Deleting a copy targets the original image

- [ ] `src/features/scanner/store/documentsSlice.ts:47–58,160–184` gives copies new IDs but retains their file URIs. `src/core/store/persistenceMiddleware.ts:146–160,180–192` checks only the edited document or deletes every file in the deleted document. The Android cleanup helper deletes managed local files.
- **Reproduced** by duplicating a scan and deleting the copy. The original still referenced the URI passed to the deletion mock. The test intercepted the call before any real deletion.
- Copy managed files independently or track references across documents and the clipboard. Run cleanup only after a successful database change. Verify deleting or replacing either copy, cross-document paste, reopening the survivor and cleanup after the final reference disappears.

### P0 · Saving an older redacted scan makes hidden text available

- [ ] `src/features/scanner/screens/ScanEditorScreen.tsx:96–97,354,367,380` converts a missing OCR status to false. `src/features/scanner/utils/docUtils.ts:92–107` treats false as reviewed, including on redacted pages.
- **Reproduced** by loading an older redacted scan with dummy OCR and no status. The safe-text helper hid the number before opening Edit and returned it after tapping Save without changing anything.
- Preserve the unknown state or mark sensitive legacy text stale on editor entry. Only accept text after a current sanitized OCR pass or explicit review. A single keystroke at lines 955–956 should not certify the entire old text. Check search, copy, share and unpacked Word XML after Save, Export and restart.

### P0 · Late OCR can override a newer redaction

- [ ] `src/features/scanner/screens/ScanEditorScreen.tsx:268–282,307–325,600–601` accepts results for an earlier page state. The OCR button is disabled while running but markup remains available.
- **Reproduced** by starting Edit text, applying a redaction, completing the pending OCR with the pre-mask text and saving. The saved page contained the mask, yet the safe-text helper returned the hidden value.
- Tie the request to a document revision and discard results after changes to page content or markup. Cover crop, retake, deletion and redaction, plus a control where current OCR succeeds.

### P0 · An old linked PDF can still be opened

- [ ] `src/features/pdfreader/screens/PdfLibraryScreen.tsx:231–256` compares PDF metadata time with scan edit time. Opening or favoriting a PDF changes that time without changing the file (`src/features/pdfreader/store/pdfFilesSlice.ts:155–167`).
- **Reproduced** with an older linked PDF without a text preview and a newer redacted scan. From Doc Scanner regenerated it in the control. Favoriting the old PDF first caused navigation to the existing PDF with zero regeneration calls.
- Store the source scan revision used to generate the PDF. Invalidate on scan edits. Guard ordinary PDF rows, search, share and print as well as From Doc Scanner. The current ordinary library paths at lines 161–169, 223–229, 319, 437 and 547 bypass the freshness check. Do not modify independent user exports.

### P1 · Rename and Duplicate do not independently persist

- [ ] `src/features/scanner/screens/DocumentDetailScreen.tsx:207–223` dispatches actions missing from the persistence listener at `src/core/store/persistenceMiddleware.ts:135–160`. The generic ID lookup would also target the source on duplicate.
- **Reproduced in two checks** using the shared middleware with the project's test storage adapter. Reload returned the old name after Rename and one document instead of two after Duplicate. Persist the renamed document and the copy by its new ID. Test cold start immediately after each action.

### Verification

- TypeScript, whitespace checks and all 178 repository tests passed across 33 suites. The prior SQLite single and bulk round trips, backup search, decompressed Word XML and explicit linked-preview replacement now pass. Keep these tests.
- Seven additional temporary tests ran against the editor, PDF library and persistence middleware. Six failed as documented above. The unchanged-metadata PDF control passed. These tests used synthetic data, mocked native operations and no actual device files. No temporary tests remain.
- No full Android build or device test was performed. The current recheck covers scanner and linked PDF behavior. Earlier reviews below are historical.

<details>
<summary>Previous review of 24365ad (historical)</summary>

## Recheck of `24365ad` against `e940561`

**Hold the scanner release.** Outdated extracted text can become searchable and enter Word exports again after restore. The PDF Reader also retains outdated linked files and text. These findings concern saved data and generated copies, even when the current scan looks correct.

### P0 · Preserve OCR invalidation across restart and restore

- [ ] **Android SQLite.** `src/core/storage/documentsDriver.native.ts:12–45,59–99` reads and writes the text but drops `ocrStale` in both single and bulk writes. Add a schema migration in `src/core/storage/database.native.ts:63–75,118–125`, update both writes and the row reader, or keep unsafe text out of the active text field entirely. Preserve manual drafts separately. Consider old rows where the previous version already discarded the flag.
- [ ] **Backup restore.** `src/core/backup/suiteBackup.ts:212–225` reconstructs documents with OCR but omits the flag. Preserve the boolean and handle older backups conservatively. Verify both local and Drive restore flows.
- **Reproduced** with an unmarked replacement page, dummy OCR and `ocrStale: true`. Each of `upsert → loadAll`, `upsertMany → loadAll` and `serializeSuiteBackup → parseSuiteBackup` produced an undefined flag. Scanner search found the dummy number in all three cases. A separate Word test confirmed it was absent before backup and present after restore in the decompressed `word/document.xml`.
- **Regression tests.** Add round trips in `__tests__/sqliteStorage.test.ts` and backup tests. Check search, Copy, Share and Word before and after restart and restore. Include a fresh OCR control that must appear. The existing reducer test in `__tests__/pageRenderAndRedaction.test.ts` never reloads storage. Searching compressed DOCX bytes as UTF-8 can also pass incorrectly. Unzip and inspect the XML.

### P0 · Refresh linked PDFs and remove stale preview text

- [ ] `src/features/pdfreader/screens/PdfLibraryScreen.tsx:230–246` opens an existing linked PDF by ID without checking whether the scan has changed. A user who opens an unmasked scan, redacts it, then reopens it from **From Doc Scanner** can get the earlier copy. Invalidate or regenerate the linked PDF when source pages change. If regeneration fails, do not present the old file as current. Preserve independent user exports.
- [ ] The same screen passes raw OCR to the PDF preview even for stale or sensitive documents. The scanner detail screen passes undefined for those cases, but `src/features/pdfreader/store/pdfFilesSlice.ts:85–96` only overwrites nonempty previews. The old preview remains searchable via `src/features/pdfreader/utils/pdfUtils.ts:60–68`. Use a shared safe-text check at both entry points and explicitly clear obsolete previews on replacement. Apply the same sensitive-markup check to `src/features/scanner/utils/docUtils.ts:103` for legacy scans without a stale flag.
- **Reproduced** by replacing a linked PDF under the same ID with a new URI and undefined preview. The URI changed, but searching the previous dummy number still returned one result. The stale file reuse path was identified by source inspection. Verify on device by opening from both screens, redacting, reopening and checking the displayed and shared PDF plus search after restarting.

### Resolved in source and verification limits

- The bounds pass now opens its stream separately. The brightness matrix uses multiplicative brightness after contrast. Sensitive masks are rendered before crop and the shared renderer rejects unconfirmed legacy sensitive markup. These address the prior decoder, brightness and crop findings in code.
- TypeScript and all 177 existing tests in 33 suites passed. Five additional temporary regression cases failed as described above. Those checks used the project drivers with in-memory SQLite, the backup parser, Word generation with mocked image I/O and the PDF reducer. No test files were left behind.
- Compiled the two Kotlin sources from the plugin templates against Android API 37 and React Native 0.88.1. Compilation succeeded with a deprecated override warning. A full APK build, on-device pixel checks and physical device restore were not performed. Prior promo results are unchanged.

<details>
<summary>Previous review of e940561 (historical)</summary>

## Recheck of `e940561` against `ba8a0d9`

**Hold the Android scanner release.** The shared native decoder returns early on valid images. Fix that first, then verify privacy with real files. The new export architecture is an improvement, but passing JavaScript tests cannot establish that the Android renderer works.

### P0 · Android image decoding stops before reading pixels

- [ ] Fix `plugins/withAndroidImageTransform.js:73–88`. With `inJustDecodeBounds = true`, [Android returns null and fills the dimensions](https://developer.android.com/reference/android/graphics/BitmapFactory.Options#inJustDecodeBounds). Line 75 applies `?: return null` to the result of `use`, which is the decoder’s expected null result. Even a valid stream therefore exits before the real decode on line 88.
- This blocks perspective crop, adjustment, edited-page rendering and auto-detection (calls at lines 282, 376, 428 and 521). It also blocks OCR on redacted pages. The current failure is a rejected operation. I found no raw-image fallback on this rejection for sensitive pages.
- Check the stream before calling `use`. Keep the dimension checks and open a fresh stream for pixel decoding. Replace the bounds pass with the following Kotlin.

```kotlin
val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
val input = openUriStream(fileUri) ?: return null
input.use { BitmapFactory.decodeStream(it, null, bounds) }
if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
```

- **Verify** in a regenerated Android build with real JPEG and PNG fixtures through both file and content URIs. Exercise all four native methods and a corrupt input. Confirm the exported pixels, including an opaque mask over a dummy number. The test at `__tests__/pageRenderAndRedaction.test.ts:99–120` supplies the output URI through a mock and never runs this Kotlin.

### P0 · Old OCR text can still be shared

- [ ] In `src/features/scanner/screens/ScanEditorScreen.tsx:97,196–218,280–282,298–305,312–318,332–371,934–947`, the stale warning is local state. Saving still writes the old text. Removing a page does not even set the warning. An empty OCR result leaves previous text in place.
- `screens/DocumentDetailScreen.tsx:174–183,352–392` displays, copies and shares that text after reopening. `services/docxExportService.ts:78–89` omits OCR while sensitive marks exist, but retake, page removal or crop can remove those marks and allow obsolete text into Word.
- **Reproduce** by running OCR on a dummy number, redacting it, saving and reopening, then checking Copy and Share text. Separately retake the page with a blank sheet and export Word. Check for the old number in the document text.
- Persist invalidation with the document or quarantine the old OCR as a private draft until reviewed. Suppress stale text in previews, search, copy, share and exports. Distinguish manually edited notes from generated text. Test an empty OCR rerun and a restart.

### P0 · Cropped and legacy redactions still need an export guard

- [ ] `screens/ScanEditorScreen.tsx:203–223` clears every annotation after cropping and only displays a toast. A full-frame crop can therefore remove the only mask over a number while retaining the number itself. After decoding is repaired, an ordinary export can include those pixels. Preserve the masks by transforming or sanitizing them before crop, or persist a review requirement that blocks export until resolved.
- [ ] `services/pageRenderService.ts:37–39,243–305` identifies legacy coordinates, but the check is only used for warnings in the detail and editor screens. The renderer accepts old canvas-relative coordinates as image-relative positions. Require explicit confirmation or replacement of legacy sensitive marks before rendering for export or OCR. Include quick share and gallery actions.
- **Verify** with a full-frame crop of a masked page and an older landscape card with a narrow mask near its upper edge. No destination should output the sensitive pixels or stale text. Test cancellation, reopening and duplication.

### P2 · Brightness preview still differs from saved pixels

- [ ] `components/AdjustPageModal.tsx:22–32,141–153` now previews contrast, but brightness multiplies channels by `1 + brightness`. The native save in `plugins/withAndroidImageTransform.js:382–395` adds `brightness × 255`. At neutral contrast and +20% brightness, black stays 0 in preview and becomes about 51 on save. Use matching math and compare black, gray and white patches after decoding is fixed.

### Status of the seven original findings

| Original finding | Recheck |
|---|---|
| 1. Image and Word exports | Shared renderer and sensitive Word OCR exclusion added. Decoder and stale text blockers remain. |
| 2. PDF markup | Image-space coordinates and pre-rendering added. Legacy marks still need enforcement. |
| 3. Retake, rotation and crop | Single-page retake and rotated coordinates added. Crop clears marks and stale OCR survives. |
| 4. Large crops | Original landscape distortion addressed in code with proportional sizing. Test on Android after decoder repair. |
| 5. Tilt and geometry | Inverse tilt mapping, boundary preview and convexity checks added. Native output still unverified. |
| 6. Adjustment preview | Contrast preview added. Brightness mismatch remains. |
| 7. Failure handling | Missing-module handling, detection feedback and busy guards improved. Exercise success and failure on device. |

### Verification

- TypeScript passed. All 174 Jest tests passed across 33 suites. The commit diff passed whitespace checks.
- Findings above are based on the source, installed Android SDK and tests. The local generated Android tree lacks the new module. No native execution or exported-pixel verification was performed.
- No promo files changed in this fix. Earlier Chrome results are retained below.

<details>
<summary>Original review of ba8a0d9 and test scenarios (historical)</summary>

**Hold the scanner release at ba8a0d9 until the export and page integrity issues below are fixed.** The most serious risk is sharing information the user believes they have hidden. Use synthetic documents for testing. The promo checks passed.

## P0 · Prevent disclosure through exports

### 1. Image and Word exports bypass markup

- [ ] Fix `src/features/scanner/services/imageExportService.ts:89–148`, `docxExportService.ts:80–93` and the folder paths in `folderExportService.ts:109–156`.
- High quality JPG/PNG can copy the original bytes. The conversion path applies rotation and resizing but skips annotations and filters. Word reads the source URI and includes stored OCR text. A black box visible in the editor can disappear entirely on export. Signatures, whiteout and highlights also go missing. This affects the newly exposed folder workflow as well as existing share paths.
- Render the edited page once for all export destinations. Burn redaction into the pixels before encoding, never include the original image alongside it, and omit or regenerate OCR from the sanitized page. Restrict direct copy to genuinely unchanged pages. Block unsafe exports if rendering fails.
- **Verify** with a dummy account number. Run OCR, redact the number, add a signature and export at each quality via Files, Gallery and Share where offered. Inspect both Word text and embedded images. No artifact should contain the original number.

### 2. PDF markup can shift and the source image remains under the overlay

- [ ] Fix `components/PageMarkupModal.tsx:109–116,475–513`, `components/PagePreviewImage.tsx:89–101`, `utils/docUtils.ts:118–164,253–282` and `services/pdfExportService.ts:289–298` under `src/features/scanner/`.
- The editor records percentages of the entire canvas, including blank margins around a contained image. PDF printing uses a different frame. A landscape photo centered in a square editor starts at 25% height for a 2:1 photo, but at about 32% in portrait A4. The same box can miss its target. The HTML also embeds the full scan under separate rectangles. The existing HTML tests prove the rectangles exist, not that underlying content is removed.
- Store coordinates relative to the displayed image after undoing zoom and pan. Reuse that mapping for preview and export. Sanitize the raster before printing. Flag older marked scans for review when their original frame geometry cannot be recovered.
- **Verify** on a fresh Android build with a 2:1 test card, corner labels and a narrow redaction near the top. Check standard and ID layouts at different page sizes. Inspect the PDF's embedded images for the dummy number. Recoverability from the final Android PDF has not been tested here.

## P1 · Keep page edits faithful

### 3. Retake, rotation and crop retain stale page data

- [ ] Review `screens/ScanEditorScreen.tsx:155–199,288–330` and `services/scanImageService.ts:58–81`.
- Retake spreads the old page over a new image, carrying marks such as a signature onto unrelated content. The camera accepts up to 24 pages but Retake uses only the first. Crop and physical rotation keep the old annotation coordinates. Stored document OCR can still describe the discarded content.
- Limit Retake to one page, reset page-specific marks on replacement and flag stale OCR for review without silently deleting manually edited text. Transform marks with the image or require explicit review before export. Preserve marks on edits that leave geometry unchanged.
- **Verify** by marking, signing and recognizing page A, then retaking it as B. Save, reopen and export. Check that A's signature and text are absent. Separately rotate and crop A and verify the marks follow their targets.

### 4. Large crops distort proportions

- [ ] Fix `plugins/withAndroidImageTransform.js:128–141`. The native code caps width and height independently. Selecting the whole 4032 × 3024 image yields 2400 × 3024, changing landscape to portrait. High quality export cannot undo this.
- Apply a single scale factor to both dimensions after computing the corrected shape. Under the current limits the example should yield 2400 × 1800. Test landscape, portrait, square and panoramic grid images with circles. Assert the aspect ratio within rounding tolerance.

### 5. Tilt preview and saved crop use different geometry

- [ ] Align `components/CropStraightenModal.tsx:98–106,284–305,369–395` with `plugins/withAndroidImageTransform.js:144–169`.
- The preview rotates the image behind fixed handles. Apply uses those coordinates on the unrotated image, then rotates the warped bitmap inside a fixed-size canvas. Content near a corner can be clipped. The drag limits also permit a concave selection, for example moving the top left corner to (0.8, 0.8) with the other corners at full-frame defaults.
- Match preview and output transform order, show the real clipping boundary and reject non-convex or near-zero-area selections before applying. Test a numbered border with an asymmetric crop at both tilt limits and a corner dragged past the opposite diagonal.

## P2 · Make controls and failures honest

### 6. Contrast changes have no visual preview

- [ ] In `components/AdjustPageModal.tsx:51–53,91–109` only a brightness overlay changes the image. Contrast changes the label while the native save uses a color matrix. Use the same adjustment math for preview and save. With brightness at zero, compare contrast at 0.6 and 1.6 on a grayscale chart before and after saving.

### 7. Detection and adjustment failures can look successful

- [ ] Review `services/imageTransformService.ts:155–194`, `components/AdjustPageModal.tsx:37–47`, `components/CropStraightenModal.tsx:284–305` and `plugins/withAndroidImageTransform.js:300–325`.
- An unavailable adjustment module returns the original URI and the editor announces success. Failed detection replaces manual corners with a default inset. Native Apply errors only clear the busy flag without explaining the failure.
- Return explicit unavailable and no-detection results, preserve manual work, show actionable errors and only report completed changes. Test with a blank image, unavailable module and unreadable source. Disable Apply during detection and ignore late results after closing or switching pages.

## Verification and scope

- TypeScript passed. Jest passed all 166 tests in 32 suites. The existing tests do not verify the exported pixels or native Android rendering.
- Headless Chrome with a 390 × 844 mobile viewport tested local `public/promo.html` in English and Tamil at 3afb50f. Both started with audio when permitted. With a gesture required, both advanced muted, displayed the prompt and restarted unmuted at zero on tap. External resources were blocked during the playback check. This was not a visual check of the hosted page or an Android WebView test.
- The PDF reader defaults to light in code. Check a color ID in Android dark mode and manually switch all three themes.
- Android findings are from source inspection and geometry checks. The ignored local Android project lacks the new native module. CI runs a fresh Expo prebuild. Verify module registration in a freshly generated build before device testing. Complete the checks above plus cancellation, low storage and multi-page export to a real Android Files folder.

</details>

</details>

</details>

</details>
