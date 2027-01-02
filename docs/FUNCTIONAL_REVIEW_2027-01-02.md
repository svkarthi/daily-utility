# Daily Utility functional review · 2 January 2027

## Recheck 4 — commit `8ebb6c5` (v2.3.1)

Committed tree: typecheck, all 34 Jest suites (198 tests), and the web build pass; temporary tests were removed. Two unrelated untracked test files appeared at 11:15 UTC (`__tests__/coreBackupAndUtils.test.ts`, `__tests__/scannerModalsAndRender.test.tsx`) and currently fail/type-error; left untouched.

### Resolved

- **Web padded-Base64 size** — `mediaFileIo.web.ts:16-20` strips whitespace and subtracts `=` padding, so web hashes now match native file-size hashes for real files. A temporary check with 4 bytes (`VEVTVA==`) passed on web.
- **Missing non-scan PDF IDs** — `PdfViewerScreen.tsx:417-431` now shows “This PDF could not be found in your library.” once PDF storage hydrates instead of leaving an endless “Opening PDF...” spinner.
- **Legacy linked scan PDFs** — `selectCurrentPdfs` still hides stale linked PDFs without `sourceScanUpdatedAt` (intentional privacy behavior). Regeneration is available from Doc Scanner / Document Detail “PDF Reader” and the PDF Library “FROM DOC SCANNER” footer (`PdfLibraryScreen.tsx:261-288,771-812`), which reuses the same ID so favorite/bookmark/annotation metadata is preserved. Treat as expected behavior rather than an open defect.

### Remaining findings

1. **Medium — Legacy v2.3.0 Drive refs are still dropped from partial/metadata-only backups.** `resolvePreservedDriveFiles` skips hashing refs without `contentHash` (`driveMediaSync.ts:421-425`), and `mergePreservedDriveFiles` then rejects them because `sourceUri` is also absent (`:376-388`). A temporary test confirmed a legacy place-photo ref is omitted when its category is deselected and the current asset exists; the new manifest is then written without the old Drive media ref. The legacy ref filename already contains the old content fingerprint (`media__...__<size>_<hash>.<ext>`), so it can be backfilled/derived or legacy refs can be preserved when the current item still exists.
2. **Low/Medium — Native data-URI branch still overestimates padded Base64 size.** `mediaFileIo.native.ts:16-23` still uses `Math.floor((b64.length * 3) / 4)` with no padding subtraction, unlike the fixed web branch. A temporary test on `mediaFileIo.native` returned `sizeBytes: 6` for 4-byte `VEVTVA==`. This can arise when a native device restores a web-created Drive backup whose selected media metadata still carries `data:` URIs (`fileAvailability.native.ts:5` treats them as available, so no blob download occurs), causing web/native hash mismatch and preserved-ref drops on a later partial backup.

## Follow-up check (2 Jan 2027, 10:47 local)

No source/test changes were present after Recheck 3. Both focused reproductions (legacy Drive ref drop and web/native padded-Base64 hash mismatch) still fail; the legacy linked-PDF and missing-PDF-ID checks are unchanged. Clean suite: 34 suites / 197 tests pass; typecheck and web build pass. Temporary tests removed.

## Recheck 3 — latest uncommitted fixes (9:40 UTC, 2 Jan 2027)

Typecheck, all 34 Jest suites (197 tests), and the web build pass on the latest tree. Temporary tests were removed.

### Resolved

- **Distinct PDFs with the same filename and size** — imports and external opens now use byte-for-byte content matching via `findMatchingPdfByContent` (`src/features/pdfreader/services/pdfFileService.ts:230-281`); the reducer no longer aliases by name+size (`src/features/pdfreader/store/pdfFilesSlice.ts:69-71`). Mocked screen tests still use name+size, but `__tests__/documentFiles.test.ts` covers the real service.
- **Android Open With cancellation cleanup** — cancelled imports now delete receiver-created `/pdf-library/open_*` copies (`src/features/pdfreader/screens/PdfViewerScreen.tsx:155-180`).
- **Drive stale/replaced media preservation** — manifests now carry `contentHash` + `sourceUri`, cross-device restoration preserves unchanged assets, and backups abort instead of overwriting when a selected upload fails without a verified existing blob (`src/core/backup/driveMediaSync.ts:306-436`, `src/core/components/GoogleDriveBackupCard.tsx:254-278`). Existing regression tests pass.

### Remaining findings

1. **Medium — Legacy v2.3.0 Drive refs are dropped from partial/failed backups.** Manifests from before this change lack both `contentHash` and `sourceUri`. `resolvePreservedDriveFiles` only hashes candidates with `ref.contentHash` (`src/core/backup/driveMediaSync.ts:417-423`), and `mergePreservedDriveFiles` drops refs lacking both fields (`:381-387`). A temporary test confirmed a legacy place-photo ref was omitted when its category was deselected. A later restore would lack those records' media. Derive the fingerprint from the legacy Drive filename (`media__...__<size>_<hash>.<ext>`), compute current hashes for legacy refs, or preserve legacy refs when the current item still exists.
2. **Medium — Web/native content fingerprints disagree because web estimates file size from Base64 padding.** `mediaFileIo.web.ts:17` uses `Math.floor(b64.length * 3 / 4)`, which overcounts by padding bytes, while native uses the actual file size (`mediaFileIo.native.ts:27-30`). `contentFingerprint` includes that size (`driveMediaSync.ts:45-52`). A temporary test with 4 bytes (`8` Base64 chars ending `==`) produced `6_...` on web vs `4_...` natively. After a web↔native Drive restore, a partial backup will treat every padded unchanged file as changed and drop its preserved Drive ref. Compute exact decoded bytes (strip padding) or exclude the size component from the hash.
3. **Medium — Legacy linked scan PDFs without `sourceScanUpdatedAt` are still hidden.** `selectCurrentPdfs` rejects them (`src/features/pdfreader/store/currentPdfs.ts:13-22`) and the SQLite migration adds the column without backfill (`src/core/storage/database.native.ts:120-123`). The existing tests confirm this is intentional privacy behavior, but upgraded users still get no regeneration prompt/migration path for existing linked PDFs.
4. **Low — Missing non-scan PDF IDs still show an endless “Opening PDF...” spinner.** `loadingFile` starts `true` (`src/features/pdfreader/screens/PdfViewerScreen.tsx:89`); the error state only handles `loadError` or `outdatedScan` (`:416-430`), and the PDF load effect never runs without a `pdf` record (`:194-221`). Add a missing-record state alongside `outdatedScan` for defense against stale deep links/state desync.

---

## Recheck — commit `3830ae1` (v2.3.0)

Re-reviewed the fixed tree at `3830ae1`. Typecheck, all 34 Jest suites (193 tests), and the web build pass. Temporary checks were removed.

### Resolved

- **Backup category corruption** — `'personal'` added to Places/Docs validators and `'personal'`/`'work'` added to Snap collections (`src/features/places/utils/backup.ts:10-18`, `src/core/backup/suiteBackup.ts:57-77`). Regression test added in `__tests__/functionalReviewRegressions.test.ts`.
- **Web local backup media loss** — web restore now materializes embedded files as `data:` URIs (`src/core/backup/localBackup.ts:306-312`). Regression test passes.
- **Repeated PDF import stale closure** — `PdfLibraryScreen` now reads `pdfs` from a live ref (`src/features/pdfreader/screens/PdfLibraryScreen.tsx:108-121`). Repeated imports now resolve to the retained ID.
- **PDF viewer prefix identity** — viewer now compares the full Base64 string (`src/features/pdfreader/components/PdfJsCanvasViewer.tsx:115-118,170-176`).
- **Nearest sort failure state** — sort mode changes only after location succeeds (`src/features/places/screens/PlacesListScreen.tsx:81-97`).
- **Android Open With orphan copies** — redundant `/pdf-library/open_*` copies are deleted when matching an existing record (`src/features/pdfreader/screens/PdfViewerScreen.tsx:158-167`).

### Remaining findings

1. **Medium — Distinct PDFs with the same filename and byte size are still aliased.** `findMatchingPdf` still falls back to lowercased `fileName` + `fileSizeBytes` (`src/features/pdfreader/store/pdfFilesSlice.ts:70-76`), used by picker imports (`PdfLibraryScreen.tsx:121`) and external Open With (`PdfViewerScreen.tsx:158`). A temporary recheck confirmed two different URIs/IDs with identical name+size collapse to the first ID. Recommendation remains: hash file contents (or use URI identity) for user imports/external opens.
2. **Medium — Legacy linked scan PDFs without `sourceScanUpdatedAt` remain hidden after upgrade.** `selectCurrentPdfs` still rejects them (`src/features/pdfreader/store/currentPdfs.ts:13-22`); SQLite adds the column without backfill (`src/core/storage/database.native.ts:121-123`). A temporary recheck confirmed a legacy `scan_pdf_*` record is hidden. This is intentional privacy behavior covered by repository tests, but there is still no migration/regeneration prompt for users upgrading with existing linked PDFs.
3. **Low — Android Open With cancellation edge.** If the import effect is cancelled (for example navigating back quickly) before `persistExternalPdfUri` resolves for a `/pdf-library/open_*` receiver copy, the cleanup at `PdfViewerScreen.tsx:154-156` skips deletion because `imported.fileUri === uri`, leaving the copy on disk. Consider deleting `/pdf-library/open_*` copies on cancellation/failure as well.

---

Reviewed the latest working tree based on `0e3bbfd`, including the uncommitted scanner/PDF/backup changes. Findings are ranked by impact; line references refer to the current working tree at the time of review.

## Findings

### 1. High — Backup restore corrupts valid Places, Docs, and Snap categories

**Platforms:** All (local and Drive restore)

The type definitions allow categories that the backup parsers reject and silently replace with `'other'`:

- `PlaceCategory` allows `'personal'` (`src/features/places/types.ts:3`), but `VALID_CATEGORIES` omits it (`src/features/places/utils/backup.ts:10-17`, applied at `:82-83`).
- `DocCategory` allows `'personal'` (`src/features/scanner/types.ts:3`), but `VALID_DOC_CATEGORIES` omits it (`src/core/backup/suiteBackup.ts:57-64`, fallback at `:239`).
- `SnapCollection` allows `'personal'` and `'work'` (`src/features/snaps/types.ts:3-12`), but `VALID_SNAP_COLLECTIONS` omits both (`src/core/backup/suiteBackup.ts:66-74`, fallback at `:281`).

**Evidence:** Temporary tests failed for all three: serializing and parsing a `personal` place, a `personal` document, and `personal`/`work` snaps each restored as `other`. Once restored, the original category is lost unless the user manually changes it again.

**Recommended fix:** Derive these sets from the source category lists/types, or include every member: add `'personal'` for places/docs and `'personal'`, `'work'` for snaps.

---

### 2. High — Web local backup restore discards all embedded media

**Platforms:** Web

- `buildLocalBackupJson` embeds selected files into `embeddedFiles`, then calls `stripDeselectedDataUris` with all flags `false` (`src/core/backup/localBackup.ts:238-245`), stripping every inline `data:` URI from places, scans, snaps, and PDFs.
- Restore attempts to write each embedded file with `writeRestoredMediaFile` (`src/core/backup/localBackup.ts:299-317`).
- The web implementation always returns `null` (`src/core/backup/mediaFileIo.web.ts:20-26`), so every restored file is counted as failed.
- `filterBackupForAvailableFiles` then drops scans/snaps/PDFs whose URIs were stripped and strips missing place photos (`src/core/backup/suiteBackup.ts:354-382`).

**Evidence:** A temporary web-filesystem test exported 4 embedded files but restored `restoredFilesCount: 0` and filtered out all documents, snaps, and PDFs, plus the place photo. On web, the backup JSON contains the binary data but the app cannot restore it.

**Recommended fix:** Make the web writer return a usable `data:` URI, or have restore fall back to the embedded Base64 directly when the platform cannot write files. Add web-specific round-trip coverage.

---

### 3. High — Repeated PDF imports navigate to a nonexistent ID

**Platforms:** All

`handleImport` reads `pdfs` to find existing entries (`src/features/pdfreader/screens/PdfLibraryScreen.tsx:118`) but omits `pdfs` from its `useCallback` dependencies (`:156`). With a stable navigation object (normal React Navigation behavior), the callback keeps the stale library snapshot from its first render.

On a second import of the same file:

- `findMatchingPdf` misses the newly imported entry.
- A fresh random ID is generated and passed to `navigation.navigate` (`src/features/pdfreader/screens/PdfLibraryScreen.tsx:124-141`).
- The reducer deduplicates to the existing record (`src/features/pdfreader/store/pdfFilesSlice.ts:93-142`), so that fresh ID never exists in the store.
- `PdfViewerScreen` resolves `pdf` as `undefined` (`src/features/pdfreader/screens/PdfViewerScreen.tsx:79-89`) and remains on the “Opening PDF...” spinner because `loadingFile` stays true and there is no matching error branch (`:470-476`).
- The toast also incorrectly reports “Imported” instead of “Opened existing”.

The same stale snapshot causes an even worse case: if a PDF present at mount is deleted and then re-imported, the callback finds the deleted entry, skips adding it, and navigates to the deleted ID.

**Evidence:** Stable-navigation temporary tests failed for both a full library test and a focused repeated-import test: the first navigation used the retained ID, and the second used a new random ID. The existing repository test (`__tests__/libraryScreens.test.tsx:51-58`) masks the bug because its `useNavigation` mock returns a new object on every render, forcing the callback to refresh.

**Recommended fix:** Include `pdfs` in the dependency list, or keep the latest PDF list in a ref. Better still, have the reducer/store return the retained record ID and navigate using that resolved ID rather than the generated candidate ID.

---

### 4. Medium — Distinct PDFs with the same filename and byte size are treated as duplicates

**Platforms:** All

`findMatchingPdf` matches by lowercased `fileName` and `fileSizeBytes` when an explicit URI or ID match is unavailable (`src/features/pdfreader/store/pdfFilesSlice.ts:46-77`, especially `:69-76`). `allowDuplicate` only bypasses this for generated Merge/Split/Sign outputs.

Affected paths:

- Document picker imports return the original filename and size with a new stored file URI (`src/features/pdfreader/services/pdfFileService.ts:190-210`), then `PdfLibraryScreen.tsx:118` treats the second distinct file as existing and opens the first.
- Android external Open With uses the same matching in `PdfViewerScreen.tsx:148,158`.
- Direct reducer ingestion overwrites the first record's `fileUri` with the second file's URI while keeping the first ID (`pdfFilesSlice.ts:93-118`).

**Evidence:** The temporary validation test added two records with different IDs and URIs but identical `fileName`/`fileSizeBytes`; the reducer retained only the first ID. Static inspection confirms the picker/external-open paths rely on the same name+size match.

**Recommended fix:** Use a content hash (for example SHA-256 of the file bytes) or URI identity for user imports and external opens. Name and size can remain a cheap pre-filter, but should not be the final proof of sameness.

---

### 5. Medium — Legacy linked scan PDFs disappear after upgrading

**Platforms:** All

`selectCurrentPdfs` hides every `scan_pdf_*` record that lacks `sourceScanUpdatedAt` or whose value does not match the scan's current content revision (`src/features/pdfreader/store/currentPdfs.ts:13-22`). Existing records created before this field existed have no value:

- Native SQLite adds the column as nullable with no backfill (`src/core/storage/database.native.ts:121-123`).
- Backup restore leaves the field `undefined` for old backups (`src/core/backup/suiteBackup.ts:331-332`).

Because the library, Home counts/search, plugin summaries, and backup flows all use `selectCurrentPdfs`, all previously generated linked PDFs vanish from the UI and from backups until the user manually reopens the source scan from Doc Scanner to regenerate them.

**Evidence:** A temporary validation test with a legacy `scan_pdf_d1` record and no `sourceScanUpdatedAt` expected one visible PDF and received zero. Current repository tests intentionally assert this hiding (`__tests__/libraryScreens.test.tsx`, stale/legacy linked PDF cases), because hiding prevents an older unredacted PDF from being mistaken for a newer redacted one.

**Recommended fix:** Keep the safety guarantee, but add a migration or user-facing path: for example, automatically regenerate linked PDFs when opening the scan, or keep the record visible with a “Regenerate from scan” prompt/state instead of silently dropping it from the library and backup.

---

### 6. Medium — Android “Open With” leaves an orphaned PDF copy on every open

**Platforms:** Android

The native receiver copies the incoming PDF into `filesDir/pdf-library/open_<timestamp>_<name>` before launching the deep link (`plugins/withPdfOpenWith.js:53-69`). On the JS side:

- `persistExternalPdfUri` sees that the URI already contains `/pdf-library/` and therefore does not copy it again (`src/features/pdfreader/services/pdfFileService.ts:144-166`).
- When an existing library record matches, the cleanup condition `imported.fileUri !== existing.fileUri && imported.fileUri !== uri` is false because `imported.fileUri === uri` (`src/features/pdfreader/screens/PdfViewerScreen.tsx:158-164`), so the receiver-created copy is never deleted.

Result: database row duplication is fixed (hydration wait added at `PdfViewerScreen.tsx:140-181` and matching reuses the existing ID), but every external open still leaves a full duplicate PDF in app storage. This is based on static inspection; no Android device was available.

**Recommended fix:** Avoid copying in the receiver and pass the original content URI, or delete the managed `open_*` copy after it is either stored or matched to an existing record.

---

### 7. Low/Medium — Failed “Nearest” sort leaves the sort state misleadingly selected

**Platforms:** All

`handleSelectSort` sets `sortMode` to `'nearest'` before requesting location (`src/features/places/screens/PlacesListScreen.tsx:81-95`). If `captureCurrentLocation()` fails (permission denied, no GPS, timeout), the catch only shows a toast and never restores the previous mode. With `userCoords` still null, `sortPlaces` falls through to the recent-order sort (`src/features/places/utils/maps.ts:181-202`), while the “Nearest” sort pill remains highlighted (`PlacesListScreen.tsx:372-389`). The user sees a successful-looking active sort that is not actually applied.

**Recommended fix:** Only switch `sortMode` after coordinates are obtained, or restore the previous sort mode in the catch branch.

---

### 8. Low — Static risk: PDF viewer document identity uses only the first 64 Base64 characters

**Platforms:** All

`PdfJsCanvasViewer` tracks the loaded document with `base64.slice(0, 64)` both on engine-ready (`src/features/pdfreader/components/PdfJsCanvasViewer.tsx:115-118`) and on prop updates (`:170-177`). If the `base64` prop changes while the same viewer remains mounted and the two PDFs share the same first 64 Base64 characters, the effect skips `sendLoad` and keeps displaying the old document. A previous focused check confirmed distinct pdf-lib-generated PDFs can share that prefix.

No end-to-end navigation flow that updates `base64` under the same mounted viewer was confirmed (most route changes remount via the key at `PdfViewerScreen.tsx:62-68`), so this is a static/latent risk rather than a confirmed current regression. It would surface if a record's `fileUri` is replaced or restored while the viewer stays mounted.

**Recommended fix:** Compare the full Base64 string, its length plus a content hash, or pass a document revision/URI identifier instead of a prefix slice.

---

## Previously reported Android issues now addressed in the uncommitted worktree

These should not be re-reported as open from the existing Android review doc:

- **Stale linked-PDF Drive restore:** `sourceScanUpdatedAt` is now persisted/uploaded/restored, `mergePreservedDriveFiles` drops mismatched preserved refs (`src/core/backup/driveMediaSync.ts:291-310`), and restore refuses mismatched blobs (`:500-532`). Regression tests in `__tests__/functionalReviewRegressions.test.ts` pass.
- **Native async copy/write races:** copies/writes are awaited in place photo, Snap Vault, PDF service, local backup share, and restored-media writer.
- **Database-before-file deletion and shared references:** persistence middleware now performs driver removal/upsert first and checks remaining references for places, scans, snaps, and PDFs.
- **Snap image replacement retaining old OCR:** `SaveSnapScreen` now clears OCR and cancels in-flight OCR on image replacement (`src/features/snaps/screens/SaveSnapScreen.tsx:74-140`).
- **Generated PDF outputs aliasing:** Merge/Split/Sign now pass `allowDuplicate: true` (`src/features/pdfreader/store/pdfFilesSlice.ts:33-34,69`).
- **Starring a scan hiding its linked PDF:** content revision is separated via `contentUpdatedAt` (`src/features/scanner/types.ts:72-74`, favorite handling in `src/features/scanner/store/documentsSlice.ts`).

## Verification performed

- `npm run typecheck` — passed.
- `npm test -- --runInBand` — 34 suites, 191 tests passed after removing temporary review tests.
- During validation, temporary reproduction tests produced 7 failures across category restore, web local restore, legacy linked PDF visibility, and repeated import navigation; those temporary files were then deleted.
- `npm run build:web` — passed.
- Browser smoke testing covered Home, Places, PDF library/viewer, Doc Scanner, Snap Vault, and Settings export with no console errors; native file operations and Drive sync were verified through tests/mocks only.

## Worktree and limits

- No commits or pushes were made. Existing uncommitted changes, deletions, review docs, and `__tests__/functionalReviewRegressions.test.ts` were preserved.
- Temporary test files were removed.
- No Android device/emulator or live Google Drive account was available. Native file operations, Drive sync, and Android behavior require device verification.
