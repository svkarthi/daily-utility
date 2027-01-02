# Daily Utility Android functional review · 2 January 2027

## Latest Android recheck · Backup retry and cleanup

**Both outstanding Drive findings passed on the local changes after 3830ae1.** Fresh-install scenarios used only data created by this version.

- [x] An oversized replacement stopped the backup before publishing a new index or deleting the previous file. A later retry with a smaller replacement restored the new bytes and requested deletion of the old file only after publishing the new index.
- [x] A transient read error while checking a deselected, restored snap stopped the backup and left the previous copy recoverable. A successful retry preserved the unchanged snap for the next fresh restore.
- [x] A failed replacement upload, a normal deselected backup and a selected file readable on retry also passed.

Five isolated cases exercised the current backup handler and helpers with simulated file storage and Drive. All 198 repository tests in 34 suites passed, along with TypeScript and whitespace checks. The coverage command failed its separate line coverage requirement at 76.89% against 85%.

No live Drive account, signed release or physical Android device was used in this recheck. The isolated checks are outside the repository suite. Before release, verify the backup, restore and retry sequence on a device with a test Google account.

<details>
<summary>Historical findings before the retry and cleanup fixes</summary>

## Latest Android recheck · Drive media preservation

**The two previously reported restore cases now pass. Two additional partial backup cases still risk losing access to the previous backup.** Tested the working tree after 3830ae1 using data created in this version.

### High · Oversized replacement can trigger deletion of the previous file

- [ ] Before publishing a new backup index, check whether a skipped replacement would make an existing item unrecoverable. Retain the previous complete backup until the replacement can be saved or the user explicitly accepts the omission. Do not attach old content to a changed record.
- **Simulated** a backed-up snap replaced by a file over 20 MB. [Upload accounting](../src/core/backup/driveMediaSync.ts#L205) reports one oversized skip, zero failures and no upload error key. The previous file reference is correctly excluded from the changed record. [Backup and cleanup](../src/core/components/GoogleDriveBackupCard.tsx#L271) still allow publishing the incomplete index and running cleanup. The cleanup mock received a delete request for the original file.
- Verify that an oversized replacement leaves the previous backup restorable, and a later successful upload permits cleanup.

### High · A transient read error on deselected media can drop a valid reference

- [ ] Distinguish an unreadable file from a confirmed replacement. If the prior file cannot be verified, retry or stop before overwriting the recoverable index. Keep the protection against stale images.
- **Simulated** a successful restore to a new path, followed by a backup with Snap Vault media disabled. One local read failed during [content verification](../src/core/backup/driveMediaSync.ts#L334). [Preservation](../src/core/backup/driveMediaSync.ts#L379) dropped the previous reference because the paths differed. The upload error list was empty. A second fresh restore downloaded zero files instead of one. The original binary was not deleted in this case.
- Verify a retry after temporary storage failure restores the unchanged snap on another fresh installation.

### Passing checks and limits

- The original deselected and failed-upload cases passed with readable, unchanged content. A changed snap whose upload failed was correctly rejected for reuse.
- TypeScript and whitespace checks passed. All 197 tests in 34 suites passed. Line coverage was 76.86%, below the configured 85% threshold.
- Five additional isolated checks used the app's backup helpers with mocked storage and Drive, including the cleanup condition used by the screen. Three passed and two failed as described above. No real files were deleted. No live Drive or device test was run in this recheck.

<details>
<summary>Previous review before content verification changes</summary>

## Latest Android recheck · local fixes after 3830ae1

**All four previous cases passed. One new Drive issue remains.** Tested fresh installs only, using data created by this version.

### High · A second restore can lose unchanged media after a partial backup

- [ ] Preserve an unchanged file across restores using a stable asset identity or a verified content match. Keep the existing protection against replaced and removed images. If a failed upload prevents a complete backup, keep the last recoverable backup available.
- **Reproduced in two simulated Drive tests.** Back up a snap, restore it on a fresh installation, leave it unchanged, then back up again with Snap Vault media deselected or its upload failing. Restore all categories on another empty installation. Both cases downloaded zero files instead of one. The missing-record check reported zero missing records before the second backup.
- [Restore creates a new local filename](../src/core/backup/mediaFileIo.native.ts#L47). [The merge](../src/core/backup/driveMediaSync.ts#L342) drops the previous file reference because its original URI differs from the restored path. [The upload](../src/core/components/GoogleDriveBackupCard.tsx#L271) replaces the backup index. This demonstrates loss of the reference, not deletion of the remote binary.
- Verify the same sequence for photos, scans, snaps and PDFs, including a control where media was replaced after restore. Test a failed upload and a deselected category separately.

### Results

- On a fresh API 37 emulator, native Open With kept two different 2,400-byte PDFs named same.pdf. SQLite showed BLUE and GOLD, and reopening BLUE left two files. A three-page PDF saved on page 2 reopened on page 2 after force-stop. Both the viewer and SQLite confirmed it.
- Simulated tests blocked outdated scan, snap and place images on partial restore. Rejected copies for Places, Snap Vault and PDF import surfaced errors. Scanner copy failure handling was reviewed in source.
- TypeScript and whitespace checks passed. All 196 repository tests across 34 suites and 20 isolated regression checks passed. The two additional restore tests above failed. Line coverage was 76.81%, below the configured 85% target.
- The emulator ran current JavaScript in the existing Android debug shell. No signed release, physical phone or live Drive account was tested.

<details>
<summary>Earlier findings before the latest local fixes</summary>

## Fresh-install recheck · v2.3.0 · 3830ae1

**Hold release for the four issues below.** Only Android data created in this version is in scope. No upgrade, migration, or web compatibility work is required for these checks.

### 1. High · Partial Drive backup can restore the wrong image

- [ ] Bind preserved media to the specific image revision. Never attach a previous image to a replaced or removed one. Preserve a consistent earlier backup or explicitly skip incomplete records with a warning.
- **Four simulated failures.** Back up a scan, retake a page, then back up with scans deselected or with the replacement upload failing. Restore all categories on an empty device. Both paths attached the pre-retake image to the new page. The same test restored an old image after replacing a snap and a removed photo after confirming overwrite of a place with its photo removed.
- [Retake](../src/features/scanner/screens/ScanEditorScreen.tsx#L191) keeps the page ID and clears markup. [Manifest preservation](../src/core/backup/driveMediaSync.ts#L295) checks revisions only for scanner PDFs. [Restore](../src/core/backup/driveMediaSync.ts#L567) attaches the previous image by ID. An old scan image may now appear without its former masks. The linked PDF regression itself passed.
- Test deselected, failed, oversized and successful uploads. Use a masked original followed by a retake. Verify the image and its annotations belong to the same revision.

### 2. High · Different PDFs can open the wrong content

- [ ] Compare contents before treating files as identical. Use name and size to narrow candidates only. Keep separate IDs for distinct documents and remove only redundant copies created by the import.
- **Android emulator.** Open two valid one-page documents through the native receiver, both named same.pdf and both 2,400 bytes. The first contains BLUE, the second GOLD. After the second open, only the BLUE preview, record and saved file remained. [Matching](../src/features/pdfreader/store/pdfFilesSlice.ts#L69) and [external open](../src/features/pdfreader/screens/PdfViewerScreen.tsx#L158) explain the result. The original external source was untouched.
- [Picker import](../src/features/pdfreader/screens/PdfLibraryScreen.tsx#L120) also skips cleanup of [already copied files](../src/features/pdfreader/services/pdfFileService.ts#L203) on a match. This is a code inspection finding. Test both picker and Open With, including a repeated selection in the same batch.

### 3. Medium · The saved PDF page advances on reopening

- [ ] Keep the requested page stable during initial layout and save only the correctly resolved current page. Inspect [initial scrolling](../src/features/pdfreader/components/pdfViewerHtml.ts#L422) and the [end-of-document rule](../src/features/pdfreader/components/pdfViewerHtml.ts#L343). The exact trigger still needs isolation.
- **Android emulator.** Open a three-page portrait PDF in continuous mode. Navigate to page 2 and verify both the toolbar and SQLite show 2. Stop the app and reopen the same file through the native receiver. Both now show 3 without user scrolling. Observed twice, including one run with database checks before and after. There was only one file and one record for this document. Test middle and penultimate pages at different screen sizes.

### 4. High · Failed permanent saves still return temporary files

- [ ] Report copy failures to the screen, retain the original saved item and offer retry. Never confirm permanent storage while relying on a cache path.
- **Three simulated failures.** Reject the native copy with a storage-full error. [Places](../src/features/places/services/photoService.ts#L54), [Snap Vault](../src/features/snaps/services/snapMediaService.ts#L27) and [PDF import](../src/features/pdfreader/services/pdfFileService.ts#L158) all returned cache paths as successful results. [Scanner](../src/features/scanner/services/scanImageService.ts#L51) has the same fallback by inspection. Verify that cache cleanup after failed replacement cannot lose the previously saved photo.

### Checks that passed and remaining limits

- TypeScript, whitespace checks, all 193 tests across 34 suites, and 13 previous focused checks passed. Generated output tests used the new allowDuplicate option. Coverage was 76.83%, below the 85% target.
- Linked PDF revision checks, delayed file writes, deletion failures, stale Snap OCR, generated output IDs and scan favorites passed. Category round trips passed. Nearest sort and full PDF viewer content comparison were corrected in code.
- Fresh API 37 emulator install using the existing ARM64 debug shell with current JavaScript. Native Open With kept one managed file and one SQLite row across repeated opens of the same PDF. The debug shell predates the version-number bump. No signed release artifact, live Drive account or physical hardware was tested.
- Additional failure tests used isolated copies and mocked storage. No production user data was involved.

<details>
<summary>Historical review before 3830ae1</summary>
**Hold the Android release.** The highest priority is preventing older PDF content from reappearing after a partial Drive restore. The next priorities are protecting files on storage failures and fixing duplicate PDF imports.

Reviewed the working tree based on `0e3bbfd`, including the local scanner fixes. This review covers the Android app. Web and promo pages were excluded.

## Findings and regression checks

### P0 · Drive can restore an older PDF as the current redacted version

- [ ] Bind each linked PDF file in the Drive backup to the scan revision that actually generated its bytes. Omit a mismatched file or require regeneration from the restored scan. Preserve the previous complete backup if a safe update cannot be made.
- **Reproduced with simulated Drive storage in two cases.** Back up an unredacted linked PDF, then redact the scan and regenerate the PDF. Back up the updated scan with PDF uploads disabled or with the PDF upload failing. Restore all categories on an empty device. Both cases passed the previous PDF path through file availability checks and the current-PDF selector under the new revision. This used a synthetic old file reference and mocked downloads. No real Drive account or sensitive document was used.
- [Drive backup flow](../src/core/components/GoogleDriveBackupCard.tsx#L247) writes current metadata alongside [preserved old file references](../src/core/backup/driveMediaSync.ts#L285). [Restore](../src/core/backup/driveMediaSync.ts#L545) replaces the URI by ID while retaining the new revision. [The selector](../src/features/pdfreader/store/currentPdfs.ts#L10) therefore trusts the older file.
- **Verify** both partial cases, an oversized PDF, and a successful update. Only the current redacted PDF should be viewable, printable or shareable. Also check a retaken scan page with the same page ID.

### P1 · Android can save multiple copies of the same PDF and open the wrong reading position

- [ ] Wait for PDF storage to load before matching incoming files. Resolve the final stored ID before navigation. Clean up only redundant files created by the import.
- **Reproduced on Android API 37.** Open the same 1,882-byte, three-page test file via the PDF viewer URI route, advance to page 2, stop the app, then open the same URI again. Repeat after advancing again. The viewer showed page 1 on cold entry. Three opens produced three files and three SQLite IDs for the same name and size. A transient fourth row and duplicate React key warning appeared. A normal restart confirmed three persistent library rows with page positions 1, 3 and 1.
- [Startup](../App.tsx#L52) loads the databases asynchronously. [External open](../src/features/pdfreader/screens/PdfViewerScreen.tsx#L139) starts immediately, copies before matching, and does not wait for [PDF hydration](../src/features/pdfreader/store/pdfFilesSlice.ts#L80). The native [Open With receiver](../plugins/withPdfOpenWith.js#L51) also creates a new file before matching. Startup timing is a likely contributor. The emulator used the viewer URI directly.
- **Verify** ten repeated cold and warm opens via Android Files and the library picker. Expect one file, one ID, one bookmark set and the last page. Check different same-size documents separately.

### P1 · Backup, restore and output files can report success before writing finishes

- [ ] Await each copy or write before returning, sharing or filtering for availability. Propagate rejection to the UI. Avoid reporting a temporary cache URI as permanently saved.
- **Five focused tests** held the native operation pending. All five callers finished early. The installed Expo file system uses asynchronous Android copy and write operations.
- [Place photos](../src/features/places/services/photoService.ts#L54) and [Snap Vault](../src/features/snaps/services/snapMediaService.ts#L27) return the destination before copying finishes. [PDF merge](../src/features/pdfreader/services/pdfFileService.ts#L113) shares its writer with split and signing. [Offline export](../src/core/backup/localBackup.ts#L373) can start sharing an incomplete backup. [Restored media](../src/core/backup/mediaFileIo.native.ts#L49) can be counted before it exists in both restore paths.
- **Verify** delayed writes, insufficient space and a large backup. Reopen each saved file after restart. A failed write must not count as a restored item.

### P1 · Failed deletion can leave a database record without its file

- [ ] Complete the database operation before deleting managed files. Check other records for shared paths. Apply the same ordering to replacement and clear-all actions.
- **Three focused tests** rejected the database removal in [Places](../src/core/store/persistenceMiddleware.ts#L103), [Snap Vault](../src/core/store/persistenceMiddleware.ts#L261) and [PDF Reader](../src/core/store/persistenceMiddleware.ts#L329). Each record remained in test storage after the file deletion mock was called. No actual user files were deleted.
- **Verify** failed edits, deletes and clears leave the original media readable after restart. Successful removal should clean up only unreferenced files.

### P1 · Replacing a Snap Vault image keeps the previous image’s text

- [ ] Clear extracted text on image replacement and discard delayed OCR from the previous image. Keep user-entered notes separate.
- **Reproduced in a screen test.** Edit a saved snap containing extracted text, replace the picture through Gallery, then Save. The new URI persisted alongside the old text. [The picker](../src/features/snaps/screens/SaveSnapScreen.tsx#L81) changes the image while [Save](../src/features/snaps/screens/SaveSnapScreen.tsx#L144) submits the previous text.
- **Verify** searching for a unique string from the first image no longer returns the replacement. Repeat with OCR running and with an image containing no text.

### P1 · Repeated PDF outputs can navigate to a missing ID

- [ ] Separate generated outputs from import matching. Ensure a new output gets its own record or navigate to the actual retained ID. Do not use filename and size alone as proof of identical contents.
- **Reproduced at reducer level.** Add two different file paths with the same display filename and byte count but distinct IDs. [Matching](../src/features/pdfreader/store/pdfFilesSlice.ts#L65) updates the first entry and drops the second ID. [Merge](../src/features/pdfreader/screens/PdfLibraryScreen.tsx#L190), [sign and split](../src/features/pdfreader/screens/PdfViewerScreen.tsx#L339) navigate to the newly requested ID. [Persistence](../src/core/store/persistenceMiddleware.ts#L297) also looks up that ID.
- **Verify** repeating a split with the same name and byte count opens an existing record and survives restart. Import two different same-size files with the same name and verify contents independently.

### P2 · Starring a scan hides its linked PDF

- [ ] Track content revisions separately from favorite status. Continue to invalidate on redaction, crop, retake and other content changes.
- **Reproduced in a store test.** Generate a linked PDF, then star the source scan. [The favorite action](../src/features/scanner/store/documentsSlice.ts#L197) changes the timestamp used by [the selector](../src/features/pdfreader/store/currentPdfs.ts#L14). The PDF disappears from the library until regenerated. The file remains on disk.
- **Verify** toggling the scan star preserves the PDF, bookmarks and last page without regeneration.

## Verification and limits

- TypeScript and whitespace checks passed. All 187 repository tests across 33 suites passed. The coverage command failed its separate 85% line threshold at 76.65%.
- Thirteen additional checks in an isolated temporary copy reproduced the issues above. They are separate from the repository suite. The repeated cold-open finding came from the emulator.
- Fresh Expo Android prebuild, ARM64 debug compilation, install and launch passed on a disposable API 37 emulator. Home, Settings and all four tool landing screens opened. A synthetic PDF rendered, next-page navigation worked, zoom changed from 100% to 120%, and the page 2 bookmark dialog opened.
- The existing local generated Android folder lacked the image transform module. The fresh prebuild included it, as expected from the CI workflow. Regenerate native sources before local scanner testing.

| Area | Line coverage | Remaining checks before release |
| --- | ---: | --- |
| Saved Places | 72.8% | Real GPS and permissions, quick-pin widget, maps handoff and photo retention |
| Doc Scanner | 68.1% | Physical camera, four-corner crop, alignment after rotation, redacted PDF and Word exports, folder picker |
| Snap Vault | 75.7% | Screenshot tile, sharing from another app, gallery permissions and multi-image import |
| PDF Reader | 88.2% | Two-finger pinch on hardware, large documents, password entry, signed output, print and Android Files open |
| Shared app features | 80.9% | Live Google sign-in and Drive round trip, biometric unlock, background lock, update flow and upgrade from the previous release |

Coverage measures executed source lines. It does not establish how many user workflows work. No signed release build, live cloud account, or physical Android device was used.

</details>

</details>

</details>

</details>
