# Android v2.4.2 recheck

**All three follow-up findings passed retesting.** Reviewed the updated working tree over a60debc, Android version code 57, for fresh installs. This report follows the [v2.4.1 findings](ANDROID_FUNCTIONAL_REVIEW_v2.4.1_2027-01-02.md).

- **Protected export retry** kept the same document ID and produced an encrypted PDF after a simulated print failure. An independent test checked the encryption flag on the bytes passed to the simulated share service.
- **App Lock recovery** kept private content hidden when the PIN was unreadable or missing and authentication was unavailable or denied. Tests used simulated device authentication. When the PIN is confirmed missing, successful device verification disables App Lock until the user sets it up again.
- **Exact Print** generated correctly spaced cutting guides for CR80 and EU and US passport presets. The fallback sends the generated PDF to the printer. Extra tests measured all four cells of each four-photo layout on A4 and Letter.

TypeScript and the Android ARM64 debug build passed. All 271 tests in 45 suites passed. Full-source line coverage was 76.65%, below the configured 85% threshold. Physical printing and device credential prompts remain unverified on hardware.

---

The sections below record the earlier review before these fixes. The latest results above supersede them.

## High — Retrying a protected export can share an unlocked PDF

A temporary editor integration test imported a new page, chose Export, enabled Lock and supplied a password. The simulated print operation failed. The first attempt correctly stopped. The sheet then cleared Lock. On tapping Export again, the file offered to the mocked share service matched the unencrypted PDF byte for byte. No file was sent.

A new draft ID at `src/features/scanner/screens/ScanEditorScreen.tsx:623` differs from the first persisted ID at line 642. Replacing the sheet document at line 717 triggers the reset in `src/features/scanner/components/ExportPdfSheet.tsx:70–88`. This also clears the watermark and Exact Print preset.

Keep the session ID stable through first save or reset settings only when changing documents or closing. If the password must be cleared, keep Lock enabled and require re-entry. Add a test that fails the first export, retries and verifies the shared file is protected. Keep the existing cross-document reset test.

## High — App Lock recovery grants access without authentication

The failed PIN setup case is fixed. However, `src/core/security/secureStorage.native.ts:5–11` returns null on a read error. When biometrics are unavailable and the PIN cannot be retrieved, `src/core/security/AppLockGate.tsx:232–246` allows Reset App Lock to disable the lock and open the existing library without proof of identity. The test at `__tests__/v242ReleaseHardening.test.tsx:825–861` explicitly expects this access.

Distinguish read errors from absent credentials. Offer retry and require authenticated device recovery before exposing private data or removing the lock. Test both missing and unreadable PIN cases without biometrics.

## Medium — Exact Print cutting guides are oversized

The generated A4 and Letter page sizes and nominal cell calculations are corrected. In the generated PDF drawing commands, each cutting line sits 2 points outside its intended edge. Cutting at the printed intersections adds 4 points, about 1.41 mm, to each dimension. EU passport guides span approximately 36.41 × 46.41 mm and CR80 guides 87.01 × 55.41 mm. See `src/features/scanner/services/pdfExportService.ts:330–353`.

Align each line with its intended trim edge and leave the gap only along the extension outside the image. Assert distances between opposing guides in the PDF output. The current test at `__tests__/v242ReleaseHardening.test.tsx:446` checks sheet dimensions and content presence. The share-unavailable fallback at `pdfExportService.ts:150–163` also still prints HTML before reaching the exact-size path. Use the generated PDF for that fallback.

## Recheck of the ten earlier findings

| Earlier finding | Current result |
| --- | --- |
| Protected PDF failure | First attempt stops safely. Retry issue above. |
| Cancelled export creates an extra scan | Passed the cancellation, redaction and save test. |
| Exact Print | Sheet sizes corrected. Guide and fallback issues above. |
| Incomplete stamp restore | Incomplete scan skipped and counted. |
| PIN setup failure | Lock remains disabled on failed setup. Recovery issue above. |
| Undo loses files | Editor retains active paths. Retention helper tested, full device lifecycle unverified. |
| Undo retains tone | Regression test passed. |
| Password carries to another document | Cross-document reset passed. |
| Wholly invalid split ranges | Regression test passed. |
| Manual coordinate parsing | Malformed input rejected. |

## Verification

Android ARM64 debug build and TypeScript passed. All 270 tests in 45 repository suites passed. Full-source line coverage was 76.57%, below the configured 85% threshold. Additional temporary tests used simulated platform operations and real PDF bytes. No physical print, live account, or device recovery test was performed. Application code was left unchanged.
