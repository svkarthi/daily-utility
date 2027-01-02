# Android backup review — 31 December 2026

Reviewed release commit `824ab3f` (v2.2.22, Android version code 52) and the uncommitted Drive and offline backup changes. The release assessment covers Android only.

**Seven of the eight original findings are resolved.** Repeat backup performance can be addressed after release. The additional place photo warning is implemented and covered by a unit test.

**Before tagging**, fix the PDF cleanup risk below and complete the Android release checklist.

## Open data protection risk — PDF cleanup

When a local PDF record is newer or has the same timestamp, both [Drive restore](../src/core/components/GoogleDriveBackupCard.tsx#L363) and [offline import](../src/core/components/GoogleDriveBackupCard.tsx#L464) can delete the incoming PDF if its path differs from the local record's path. The incoming path may point to a file that already existed on the phone. The [deletion helper](../src/core/backup/mediaFileIo.native.ts#L56) does not check which files the current restore created.

- [x] Track the exact file paths created during each restore. After merging records, delete only files created by that operation that no retained record uses.
- [x] Test both restore paths with an older backup pointing to a pre-existing PDF. Verify that the original file survives even when the incoming record loses the merge.
- [x] Verify that cleanup removes an unused copy created during the restore and keeps any copy referenced by a retained record.

## Resolved findings

| Area | Verified change |
| --- | --- |
| [Drive backup check](../src/core/components/GoogleDriveBackupCard.tsx#L220) | A failed download or malformed backup stops the upload before cleanup. |
| [Partial restore warning](../src/core/backup/driveMediaSync.ts#L351) | The app compares record IDs and scan page IDs. It detects a single missing PDF and replacements that leave the total count unchanged. |
| [Media filename collisions](../src/core/backup/mediaFileIo.native.ts#L47) | Each restored file gets a unique prefix to protect existing files with the same name. |
| [Missing place photos](../src/core/backup/driveMediaSync.ts#L378) | The overwrite warning now counts a missing photo even when the place itself is still present. |
| [Offline decoding](../src/core/backup/localBackup.ts#L77) | The bundled Base64 decoder works without browser or Node globals. Physical Android testing remains pending. |
| [PDF merge](../src/features/pdfreader/store/pdfFilesSlice.ts#L248) | Import keeps reading progress from the newer record and merges bookmarks by page and annotations by ID. |
| [Offline import](../src/core/backup/localBackup.ts#L397) | The app checks the reported JSON size against 45 MiB before reading and rejects decoded files over 10 MiB. |
| [Export privacy](../src/core/components/GoogleDriveBackupCard.tsx#L668) | The export screen warns that the offline file is unencrypted and recommends saving it privately. |

## Performance follow-up

[Drive backup](../src/core/backup/driveMediaSync.ts#L197) still reads and fingerprints every selected file, even when the upload is reused.

- [ ] Measure repeat backups on a large Android library. If caching is worthwhile, verify that replacing a file still triggers an upload.

## Latest verification

- All 155 tests across 30 suites passed, including failed Drive comparisons, missing records and place photos, **Restore Instead** and PDF merging.
- All eight isolated decoding checks passed using the Android bundle without `atob` or `Buffer`.
- TypeScript, ESLint with Expo's configuration, Git diff checks and Android Hermes bytecode bundle generation passed.
- Physical Android and live Google Drive testing remain pending.

## Android release checklist

Use a test account and disposable files. Keep an independent copy of the originals.

- [ ] Back up all four categories to live Drive and export an offline copy to storage that survives uninstall.
- [ ] On a clean install, tap **Back Up**. Confirm that canceling leaves Drive unchanged, then use **Restore Instead** and verify the files and PDF edits.
- [ ] On another clean install, disconnect the network and restore from the offline copy. Restart the app and reopen the restored files.
- [ ] Repeat with a partial restore, a deselected category, an interrupted upload and a file over the Drive limit. Verify that previously backed-up files remain recoverable.
- [ ] Restore an older backup with a matching filename and different contents. Verify that the newer local record and its file both survive a restart.
- [ ] Restore a place with photos disabled, enable photos and back up again. Repeat after a failed photo download. Verify that the original photo remains recoverable in both cases.
- [ ] Record the Android version, device, build and results before tagging.
