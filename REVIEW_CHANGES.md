# Daily Utility — Review Comments and Implemented Changes

**Purpose:** Handoff document for review with Antigravity Neon. This maps each user/reviewer comment to the implemented change, affected files, and commit.

**Review scope:** all commits after `d649237` (`v2.2.6`) through tag `v2.2.7`  
**Branch:** `main`  
**Date:** 17 December 2026  
**Remote status:** Pushed to `origin/main` and tagged `v2.2.7`.

> This document describes implementation work, not final device-level acceptance. Static checks and Jest tests pass; Android/iOS/Web behavior still needs manual verification where noted below.

---

## 1. Comment-to-change mapping

### R1 — Saved Places map showed “API Key Required” / map did not render

**Implemented:**
- Added support for `EXPO_PUBLIC_CARTO_API_KEY`.
- When the key exists, the Leaflet map uses CARTO Voyager (light) or Dark Matter (dark) tiles with `?key=...`.
- When no key is configured, the map falls back to keyless OpenStreetMap tiles.
- Added the appropriate OSM/CARTO attribution for each provider.

**Files:**
- `src/features/places/components/MapPinPreview.tsx`

**Commit:** `713cb0b`

**Reviewer note:** CARTO started requiring an API key for raster basemaps. A free key must be requested separately at `carto.com/basemaps/apikey`; no key was added to source control.

---

### R2 — “Take Photo asked me to crop the taken image… Necessary?”

**Implemented:**
- Removed `allowsEditing` and the forced `aspect` crop from the Saved Places photo picker.
- Camera and gallery images are now used directly.

**Files:**
- `src/features/places/services/photoService.ts`

**Commit:** `713cb0b`

---

### R3 — Saved Places count on Home was not well aligned

**Implemented:**
- Reworked the Home tile count pill to use padding-based sizing instead of fixed height.
- Added explicit line height and disabled Android font padding for better vertical centering.
- Changed the pill to a solid app-tint background with white text.

**Files:**
- `src/core/screens/HomeScreen.tsx`

**Commit:** `713cb0b`

---

### R4 — Shared Saved Place link did not reliably open the map

**Implemented:**
- Removed the appended place label from Google Maps share URLs.
- URLs now use only encoded latitude/longitude, avoiding a trailing `)` that chat apps could strip or misparse.
- Updated navigation fallback and share-message call sites.
- Added a regression assertion that the generated URL contains no `(`.

**Files:**
- `src/features/places/utils/maps.ts`
- `__tests__/mapsUtils.test.ts`

**Commit:** `713cb0b`

---

### R5 — “Remove the underlined texts to keep that clean”

**Implemented:**
- Removed Home tile taglines: `Pin & navigate`, `Scan & export`, `Save screenshots`, and `Read & sign`.
- Removed the unused `TILE_TAGLINES` constant and tile subtitle style.
- Initially removed the Recent activity subtitle as part of the same cleanup.

**Files:**
- `src/core/screens/HomeScreen.tsx`

**Commit:** `3f1bd05`

**Chronology note:** The Recent activity subtitle was later restored in R10 with a consistent page-count format. Tile taglines remain removed in the final state.

---

### R6 — “Navigate flows outside the box” on Saved Places cards

**Implemented:**
- Added `overflow: 'hidden'` to place cards.
- Added `flexWrap: 'wrap'` to the card footer so Share/Navigate actions wrap instead of overflowing narrow cards.

**Files:**
- `src/features/places/screens/PlacesListScreen.tsx`

**Commit:** `9030cab`

---

### R7 — Scanner feedback: delete action should be “mela” (on top), and a second-line label looked wrong

**Implemented:**
- Moved page deletion out of the compact transform toolbar into a separate, prominent `Delete Page` row.
- Cleaned the `Sign / Redact` label to `Sign/Redact`.

**Files:**
- `src/features/scanner/screens/ScanEditorScreen.tsx`

**Commit:** `fe95c51`

---

### R8 — “Whole page feels unpolished” and “Extract text test pannanum”

**Implemented:**
- Prevented long Chip labels from wrapping awkwardly: labels now use one line, tail ellipsis, and a maximum width.
- Added OCR unit tests for:
  - Empty page input.
  - Multi-page extraction and page separators.
  - Blank-line trimming.
  - Unsupported native OCR behavior.

**Files:**
- `src/core/components/ui.tsx`
- `__tests__/ocrService.test.ts` (new)

**Commit:** `f506eda`

**Test impact:** Jest increased from 8 suites / 25 tests to 9 suites / 29 tests.

---

### R9 — Export & Share sheet felt cramped; requested more spacing

**Implemented:**
- Increased section gaps and bottom margins.
- Increased quality-card padding and gaps.
- Increased Chip/page-row spacing.
- Increased action-button spacing and stamp-input margin.

**Files:**
- `src/features/scanner/components/ExportPdfSheet.tsx`

**Commit:** `a1f2807`

---

### R10 — “Are numbers not aligned?” in Home Recent activity

**Implemented:**
- Standardized PDF Reader Recent activity subtitles to the scanner-style format: `X pages · Category`.
- Removed the inconsistent `Category · p.X/Y` format from Recent activity.
- Restored the Recent activity subtitle so both scanners and PDFs show consistent page-count information.

**Files:**
- `src/features/pdfreader/plugin.ts`
- `src/core/screens/HomeScreen.tsx`

**Commit:** `c7a04f7`

---

### R11 — PDF library showed page numbers in two places

**Implemented:**
- Removed total page count (`6p`) from the PDF card metadata row.
- Kept file size/date in the metadata row.
- Page progress remains in one place: the progress indicator (`p.3/6`).

**Files:**
- `src/features/pdfreader/screens/PdfLibraryScreen.tsx`

**Commit:** `0d1cbee`

---

### R12 — PDF Viewer duplicate page indicator, and “page 1→2 worked but 2→1 did not work”

**Implemented:**
- Removed per-page HTML badges because the bottom control bar already displays the current page.
- In single-page mode, force the destination page to re-render during navigation instead of skipping it because it was rendered previously.

**Files:**
- `src/features/pdfreader/components/pdfViewerHtml.ts`

**Commit:** `90b1735`

**Implementation rationale:** The previous render cache could skip rendering a previously displayed page. The change invalidates only the destination page cache entry before applying single-page visibility.

---

### R13 — Snap Vault also forced cropping; “Info & Codes” was long; save vibration felt wrong

**Implemented:**
- Removed forced camera cropping in Snap Vault.
- Shortened the Snap collection label `Info & Codes` to `Info`.
- Changed save haptics in Places, Snaps, and Scanner from `NotificationFeedbackType.Success` to `ImpactFeedbackStyle.Light`.

**Files:**
- `src/features/snaps/services/snapMediaService.ts`
- `src/features/snaps/types.ts`
- `src/features/snaps/screens/SaveSnapScreen.tsx`
- `src/features/places/screens/SavePlaceScreen.tsx`
- `src/features/scanner/screens/ScanEditorScreen.tsx`

**Commit:** `0282be4`

---

### R14 — Snap share sent only the photo; requested notes as well

**Implemented:**
- Native sharing now passes both the image URI and composed text to `Share.share`.
- Shared text can include title, caption, and OCR-extracted text.
- Web sharing continues to share the composed text.

**Files:**
- `src/features/snaps/services/snapMediaService.ts`

**Commit:** `04425c3`

---

### R15 — Shortcuts & Tips content needed trimming/cleanup

**Implemented:**
- Shortened Quick Screenshot, Home Screen Widget, and Open PDF instructions.
- Removed unnecessary wording and quotes.
- Added bottom margin between tip rows for readability.

**Files:**
- `src/core/screens/SettingsScreen.tsx`

**Commit:** `291d76f`

---

### R16 — PIN setup lacked visible entry feedback

**Implemented:**
- Added four visible dot indicators to the App Lock setup sheet.
- Dots fill according to entered PIN length.
- Kept `secureTextEntry` on the underlying input.

**Files:**
- `src/core/screens/SettingsScreen.tsx`

**Commit:** `fc43ded`

**Review carefully:** The underlying input is visually hidden using absolute positioning and zero height/width. Confirm on a physical device that focusing the input and opening the keyboard still works reliably.

---

### R17 — “Removing the active lock doesn't ask me for PIN”

**Implemented:**
- Added a Disable App Lock bottom sheet requiring the current PIN.
- Disabling succeeds only when the entered PIN matches the saved PIN.
- Incorrect PIN displays an error and clears the entry.

**Files:**
- `src/core/screens/SettingsScreen.tsx`

**Commit:** `960167b`

---

### R18 — Lock-screen subtitle was too long (“Can trim?”)

**Implemented:**
- Changed `Unlock with your 4-digit PIN or biometrics to access your places, scans & screenshots.` to `Enter your PIN to unlock.`
- Changed `Authenticate to unlock your private suite.` to `Authenticate to unlock.`

**Files:**
- `src/core/security/AppLockGate.tsx`

**Commit:** `bbda4b6`

---

### R19 — “Can add a cool down for successive failed attempts?”

**Implemented:**
- After 3 consecutive wrong PIN attempts, the keypad is disabled for 30 seconds.
- A visible countdown displays the remaining cooldown time.
- Attempt count and cooldown reset after successful unlock or cooldown completion.

**Files:**
- `src/core/security/AppLockGate.tsx`

**Commit:** `f60be4d`

**Security limitation:** Attempt/cooldown state is currently in memory. Restarting the app or remounting the gate can reset it; this is not persistent brute-force protection.

---

### R20 — Neon review blockers (PIN keyboard, Android Snap sharing, PIN state updates)

**Implemented:**
- Replaced the zero-size hidden PIN inputs with transparent inputs overlaid on the visible dots, so autofocus and tap-to-focus work on both Setup and Disable App Lock sheets.
- Android Snap sharing now shares the real image via `expo-sharing` and copies caption/OCR notes to the clipboard with a toast; iOS keeps combined image + message sharing through `Share.share`.
- Moved PIN attempt side effects out of the `setPinEntry` functional updater (avoids double execution under StrictMode/dev builds).
- Successful biometric unlock now also resets failed attempts and cooldown state.

**Files:**
- `src/core/screens/SettingsScreen.tsx`
- `src/core/security/AppLockGate.tsx`
- `src/features/snaps/services/snapMediaService.ts`

**Commit:** `0e24676`

---

### R21 — GitHub Actions pipeline optimization

**Implemented (mirrors nalla-neram):**
- Merged `android-apk.yml` and `android-aab.yml` into `android-build.yml`: one `npm ci`, one typecheck/test run, one `expo prebuild`, and a single Gradle invocation (`assembleRelease bundleRelease`) producing both the APK and AAB.
- Split `deploy-web.yml` into `build` and `deploy` jobs so rerunning no longer fails on a duplicate Pages artifact; the build job now also runs typecheck/tests and copies `public/` in one `cp -r`.
- Restricted `ci.yml` to pull requests and manual dispatch; main-branch verification now runs inside `deploy-web.yml`, removing the duplicate `npm ci` + web export per push.
- Passed `EXPO_PUBLIC_CARTO_API_KEY` from repository variables to the web and Android builds.

**Files:**
- `.github/workflows/android-build.yml` (new, replaces `android-apk.yml` and `android-aab.yml`)
- `.github/workflows/deploy-web.yml`
- `.github/workflows/ci.yml`
- `README.md`

**Commit:** `a6cce96`

---

## 2. Final state notes

- Home tile taglines remain removed.
- Home Recent activity subtitles are present again, using the consistent `X pages · Category` format.
- Page numbers were addressed separately in three places:
  - Home Recent activity format.
  - PDF Library metadata/progress rows.
  - PDF Viewer HTML badges and bottom navigation.
- Release version bumped for this round: `app.json` is `2.2.7` / `versionCode 37`, with `package.json` and `package-lock.json` aligned at `2.2.7`.
- Changes are pushed to `origin/main` and tagged `v2.2.7`; pushing the tag triggers `android-build.yml` to produce the signed APK and Play Store AAB.

---

## 3. Verification completed

After the final code commit (`v2.2.7`):

```bash
npm run typecheck
# Passed (tsc --noEmit)

npx jest
# 9 suites passed, 9 total
# 29 tests passed, 29 total
```

No automated visual, screenshot, native-share, or physical-device tests were added for these UI changes. Visual/haptic/navigation feedback still needs manual validation.

---

## 4. Suggested Neon review priorities

1. **PIN setup usability (`SettingsScreen.tsx`)**  
   Confirm that the zero-size hidden `TextInput` receives focus, opens the keyboard, and accepts all four digits on Android and iOS. Also verify the Disable App Lock PIN sheet.

2. **Native Snap sharing (`snapMediaService.ts`)**  
   On a physical Android device, share to WhatsApp, Gmail, and Drive. Confirm that both the image and title/caption/OCR text arrive; `Share.share({ url })` behavior can vary by receiving app.

3. **PDF Viewer navigation (`pdfViewerHtml.ts`)**  
   Test single-page and continuous modes, forward/back navigation, zoom changes, theme changes, and repeated page revisits. Check for blank canvases, flicker, and unnecessary re-render cost.

4. **Map provider configuration (`MapPinPreview.tsx`)**  
   Test with and without `EXPO_PUBLIC_CARTO_API_KEY`, in light/dark themes, and under offline/slow-network conditions. Verify attribution remains visible.

5. **Lock-screen cooldown (`AppLockGate.tsx`)**  
   Verify three failed attempts trigger exactly 30 seconds of lockout, correct PIN unlocks immediately, biometric unlock resets state, and app background/foreground behavior is acceptable. Decide whether cooldown must persist across app restarts.

6. **Haptics and narrow-screen layouts**  
   Confirm the lighter haptic style on a physical device and check place cards, chips, and the export sheet on small-screen devices.

---

## 5. Commit list in chronological order

| Commit | Summary |
|---|---|
| `713cb0b` | Map provider fallback, no place-photo crop, Home count pill, Maps share URL |
| `3f1bd05` | Remove Home taglines and initial Recent subtitle cleanup |
| `9030cab` | Prevent Navigate actions overflowing place cards |
| `fe95c51` | Separate scanner Delete Page row and clean Sign/Redact label |
| `f506eda` | Chip label polish and OCR tests |
| `a1f2807` | More spacious Export & Share sheet |
| `c7a04f7` | Consistent Recent activity page-count format |
| `0d1cbee` | Remove duplicate page count from PDF Library metadata |
| `90b1735` | Remove PDF page badges and fix single-page back navigation |
| `0282be4` | Snap crop removal, shorter Info label, lighter save haptics |
| `04425c3` | Include text when sharing Snap images |
| `291d76f` | Trim Shortcuts & Tips copy and improve spacing |
| `fc43ded` | Add visible PIN setup dot indicators |
| `960167b` | Require PIN before disabling App Lock |
| `bbda4b6` | Trim lock-screen subtitles |
| `f60be4d` | Add failed-PIN-attempt cooldown |
| `0e24676` | Address Neon blockers: PIN keyboard focus, Android Snap sharing, safe PIN state updates |
| `a6cce96` | Optimize GitHub Actions: single Android build workflow, split Pages build/deploy, dedupe CI |
| `v2.2.7` | Add review handoff + docs and bump version to 2.2.7 / versionCode 37 |
