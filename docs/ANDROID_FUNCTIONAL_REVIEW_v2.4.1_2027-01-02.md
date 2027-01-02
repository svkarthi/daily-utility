# Android review of v2.4.0 and v2.4.1

**Recommendation — hold v2.4.1 for fixes.** Reviewed the Scanner Pro Studio release at e231b74 and its fixes at a60debc. All runtime results below refer to v2.4.1 on fresh installs. Upgrade compatibility and web behavior are outside scope. Some issues in the shared app flows predate 2.4.

## Release priorities

### 1. High — Protected PDF export can offer an unlocked file

In a focused Android service test, a simulated storage-full error while writing the protected PDF still opened sharing with the original unencrypted print file. No file was sent. The catch block also covers encryption failures. If sharing is unavailable, the service prints the original HTML.

In `src/features/scanner/services/pdfExportService.ts` lines 125–165, stop on any protected export failure and show a retryable error. Test write failure, encryption failure and unavailable sharing. None should hand off plaintext.

### 2. High — Cancelling export can leave an unredacted copy

Reproduced with the editor and real document reducer. Import a new page, tap Export, close the sheet, redact a region and Save. The library contains two documents, one without the redaction. Opening the sheet saves a document and the next save creates a different ID.

In `src/features/scanner/screens/ScanEditorScreen.tsx` lines 524–592 and 1422–1425, defer persistence until confirmation or retain a single document ID throughout editing. Verify cancellation and retry leave just the intended document.

### 3. High — Exact Print changes physical dimensions

On Android, the default A4 export produced a 612 × 792 pt US Letter PDF for both presets. The eight-photo sheet contained eight cells, but the PDF drawing coordinates show undersized cells at 100% print scale.

| Preset | Requested mm | Measured cell mm |
| --- | --- | --- |
| EU passport | 35 × 45 | 32.9 × 42.3 |
| CR80 | 85.6 × 54 | 80.4 × 50.8 |

Measurements use the PDF clipping rectangles multiplied by the PDF transform of 0.24 pt per unit and converted to millimetres. No physical printer was used. The HTML specifies millimetres, but both native print calls pass only HTML. See `src/features/scanner/utils/docUtils.ts` lines 261–275 and 466–477 and `src/features/scanner/services/pdfExportService.ts` lines 125 and 212. Generate preset sheets directly in PDF points and assert page and cell dimensions on Android for A4 and Letter.

### 4. High — Missing stamp can silently overwrite a complete scan

Simulated a backup with the page available and its stamp image missing. Filtering removed the stamp, reported zero skipped records and allowed import to replace an equally dated local document that still had the stamp. The 2.4.1 backup path includes stamp assets, but partial restores remain unsafe.

Check every referenced stamp before replacing a document. Preserve the complete local version and report incomplete scans. Test local and Drive restore. See `src/core/backup/suiteBackup.ts` lines 451–470 and `src/features/scanner/store/documentsSlice.ts` lines 219–224.

### 5. High — Failed PIN setup can leave no unlock method

A simulated secure-storage failure followed by a restart with biometrics unavailable left the lock enabled with neither a keypad nor a biometric button. Settings enables the lock before confirming the PIN was saved. Storage errors are logged and swallowed.

Confirm the secure write before enabling the lock. Show a failure and keep the prior setting if the write fails. Test a restart after failed setup. See `src/core/screens/SettingsScreen.tsx` lines 65–78, `src/core/security/secureStorage.native.ts` lines 14–20 and `src/core/security/AppLockGate.tsx` lines 153–157.

## Other scanner findings

- **High, code inspection only — Undo can reference a deleted file.** Open an existing managed scan, apply a pixel edit, open Export, wait for the database write, cancel and Undo. Cleanup deletes the previous file when no saved document or clipboard references it. Undo and Compare still hold the old path. Retain files needed by active history until editor exit. Verify that the restored page opens and exports. See `ScanEditorScreen.tsx` lines 116–137, 424–434 and 591, and `src/core/store/persistenceMiddleware.ts` lines 145–177.
- **Medium, reproduced — Undo leaves the previous tone recipe active.** Apply sharpening, Undo, Copy Edits and Paste Edits. The test observed a call applying the undone 0.4 sharpening value. Include tone recipes in Undo and Redo snapshots. See `ScanEditorScreen.tsx` lines 302–317 and 424–448.
- **Medium, reproduced — PDF password survives document changes.** Enable Lock, enter a password, close the sheet and open it for another scan. The masked field still contains the first password. Clear the lock and password for each new session. See `src/features/scanner/components/ExportPdfSheet.tsx` lines 64–76 and 159.

## Other Android flows

- **Medium, reproduced — PDF Split can select the wrong page.** On a three-page document, entering 8–10 returns page 3 and 0–0 returns page 1. Reject wholly invalid ranges before export. See `src/features/pdfreader/utils/pdfUtils.ts` lines 98–99.
- **Medium, reproduced — Manual coordinates can silently change.** Entering `13,456` saved latitude 13. Validate the entire input and either support decimal commas or ask for correction. See `src/features/places/screens/SavePlaceScreen.tsx` lines 94–95.

## Verification and limits

- TypeScript and the Android debug build passed. All 255 repository tests passed across 44 suites. The full-source coverage run failed its separate line threshold at 75.29% against 85%.
- A temporary instrumented build on a fresh Android emulator exercised native de-shadow, ink extraction, vertical spread splitting, tone adjustment, restoration, OCR and PDF generation. The tools returned files and OCR found the sample label. This checks execution only. It does not establish image quality or reliable redaction across real documents.
- Additional temporary regression tests exercised the editor, export, backup merge, PIN storage failure, page ranges and manual coordinates. These tests used simulated failures and mocked platform boundaries. They are separate from the repository suite.
- Physical camera and printer behavior, live Google sign-in and Drive transfers, and a signed production build remain unverified.
