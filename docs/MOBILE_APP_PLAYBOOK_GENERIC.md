# Mobile App Development Playbook (React Native + Expo + Web)

A battle-tested blueprint distilled from building, polishing, signing, and shipping a multi-module Android + Web app with Expo, TypeScript, Redux Toolkit, SQLite, Native Google Sign-In, and Google Play Store CI/CD.

---

## 1. Architecture & Code Organization

### Modular Plugin-First Structure
Organize multi-feature apps so each feature ("sub-app") is self-contained and registers into a central registry:

```text
src/
├── core/
│   ├── components/       # Shared UI primitives, FloatingTabBar, FAB, BottomSheetModal, BulkSelectBar
│   ├── navigation/       # RootNavigator, headerStyle, linking config
│   ├── plugins/          # SubAppPlugin interface (search, recent activity, badges, routes)
│   ├── security/         # Biometric + PIN App Lock
│   ├── storage/          # Platform-split SQLite (.native.ts) / AsyncStorage (.web.ts)
│   ├── store/            # Redux Toolkit store + slices
│   ├── sync/             # Google Drive AppData backup & native sign-in
│   └── theme/            # Light & Dark palette tokens + ThemeProvider
└── features/
    ├── registry.ts       # Central array of registered sub-apps
    └── <feature>/
        ├── components/
        ├── navigation/
        ├── screens/
        ├── services/
        ├── store/
        ├── types.ts
        └── plugin.ts
```

### Critical Rule: Platform-Split Files (`.native.ts` vs `.web.ts`)
- **NEVER** create a base `foo.ts` file that re-exports `./foo.web` alongside `foo.native.ts`. It can shadow `.native.ts` or make native SQLite/scanner/Google Sign-In dead code.
- Instead:
  1. Create **only** `foo.native.ts` and `foo.web.ts`.
  2. Add `"moduleSuffixes": [".native", ""]` to `tsconfig.json` so TypeScript resolves imports cleanly without breaking `node_modules` types (e.g., `expo-file-system`).
  3. Keep `foo.native.ts` and `foo.web.ts` exporting the **exact same TypeScript types and function signatures**.

### Storage Best Practice (SQLite + Disk)
- Store **structured metadata** (titles, categories, tags, timestamps, bookmarks, notes, file URIs) in SQLite on native / AsyncStorage on web.
- Store **large binary files** (PDFs, high-res scans, photos) directly on the device filesystem (`FileSystem.documentDirectory`), **not** as Base64 blobs inside SQLite.

---

## 2. UI / UX & Visual Polish Rules

### Decluttering Principles (Real Reviewer Feedback)
1. **No explanatory paragraphs on forms or settings.** If a label is self-explanatory (`Place Name`, `Theme`, `App Lock`), delete the helper sentence and placeholder.
2. **Progressive disclosure for optional fields.** Show only the 2–3 essential fields by default; tuck secondary fields (`Person`, `Address`, `Notes`) behind a single `+ Add extra details` toggle.
3. **Cap categories to 4.** Too many chips cause decision paralysis. Keep 4 clear, broad categories across both creation forms and list filters.
4. **Collapse tutorial walls into a bottom sheet.** Never dump multi-paragraph tips onto a Settings screen; use a single tappable `Shortcuts & Tips >` row that opens a `BottomSheetModal`.
5. **Group related settings into 1 card with hairline dividers** and use native `Switch` toggles instead of tall cards with full-width buttons.
6. **1-tap delete + Multi-select / Select All** directly from list screens (`BulkSelectBar`) so users never have to open an item just to delete it.
7. **Sticky primary action buttons** on long forms so users don't have to scroll to save.

### Flagship Aesthetic Lessons (Adani OneApp + District)
- **Light Mode:** Vibrant brand gradient top header (`react-native-svg` `LinearGradient`, zero extra native deps) + overlapping floating pill search bar + airy tinted canvas + pure-white softly elevated cards (`borderRadius: 20`, subtle `#000000` shadow).
- **Dark Mode:** Deep near-black charcoal canvas (`#0B0A12`) + subtle ambient radial brand glow (`RadialGradient`) behind dark slate cards (`#171524`). Always keep `shadowColor: '#000000'` in dark mode (never use a light text/accent token as `shadowColor`).
- **2–3 Word Action Subtitles:** Every Home launcher tile should follow: **Bold Icon + 1–2 Word Title + 2–3 Word Action Subtitle** (e.g., *Pin & navigate*, *Scan & export*). Show a tiny numeric count badge in the top-right **only** when `count > 0` — never put fallback sentences in a corner badge.
- **Navigation Pattern:**
  - Use a **Floating Pill Bottom Tab Bar** for ≤ 5 top-level destinations (`Home` + sub-apps) — automatically hidden on detail/editor/settings screens, with `FAB` lifted cleanly above it.
  - **Skip hamburger side drawers** when you have ≤ 5 destinations; drawers are only justified for 15–30+ module apps (like banking apps).
  - Always set `headerBackVisible: false` and `headerLeft: () => null` on `Home`, and reset the stack cleanly when switching top-level tabs so Home never shows a stray back arrow.
- **Future-Proof Copy:** Never hardcode feature counts (`"4 Everyday Apps"`) in store graphics, promo videos, or headlines — use count-free phrasing (`"Everyday Personal Apps in 1 Clean Suite"`) so adding new sub-apps never invalidates marketing assets.

---

## 3. Hard-Won Technical Gotchas & Fixes

### 1. Metro Web `tslib` ESM Crash (`pdf-lib` / `@cantoo/pdf-lib`)
- **Symptom:** `Cannot destructure property '__extends' of 'tslib.default'` on Expo Web.
- **Fix:** In `metro.config.js`, alias `tslib` to top-level `node_modules/tslib/tslib.es6.js`:
  ```js
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    if (moduleName === 'tslib') {
      return {
        filePath: path.resolve(__dirname, 'node_modules/tslib/tslib.es6.js'),
        type: 'sourceFile',
      };
    }
    return context.resolveRequest(context, moduleName, platform);
  };
  ```
- Also prefer `@cantoo/pdf-lib` over unmaintained `pdf-lib` when you need real **PDF password encryption** (`pdfDoc.encrypt(...)`).

### 2. Android APK Installation Failures on Xiaomi / Redmi Devices
- **Symptom:** Release APK builds cleanly in CI, but fails to install (`App not installed`) on Redmi / MIUI / HyperOS phones.
- **Fix:**
  - Disable `enableShrinkResourcesInReleaseBuilds` and `splits.abi` for universal side-load APKs.
  - Set `reactNativeArchitectures=arm64-v8a,armeabi-v7a` and `expo.useLegacyPackaging=true`.
  - Keep `enableMinifyInReleaseBuilds=true` (R8) for code shrinking without breaking resource packaging.

### 3. Google Play Protect "Enhanced Fraud Protection" Block
- **Symptom:** Play Protect blocks APK installation on Android 14/15.
- **Root Cause:** Declaring `BIND_ACCESSIBILITY_SERVICE` in `AndroidManifest.xml`.
- **Fix:** Never use Accessibility Services for utility shortcuts; use standard Android APIs (`MediaProjection`, `TileService`, `Share Intent`, `AppWidgetProvider`).

### 4. Google Play Console `READ_MEDIA_VIDEO` Rejection / Prompt
- **Symptom:** Play Console demands a Video Permission declaration even though your app only touches photos.
- **Root Cause:** `expo-media-library` injects `READ_MEDIA_VIDEO` by default.
- **Fix:** In `app.json`:
  - Add `"android.permission.READ_MEDIA_VIDEO"` to `android.blockedPermissions`.
  - Configure `expo-media-library` plugin with `"granularPermissions": ["photo"]`.

### 5. Google OAuth on Android (`Error 400: Custom URI scheme is not enabled`)
- **Symptom:** `expo-auth-session` web-redirect Google login fails on Android with `Error 400: Custom URI scheme is not enabled for your Android client`.
- **Fix:** Use native **`@react-native-google-signin/google-signin`** (Google Play Services) on Android, and reserve `expo-auth-session` for Web.
- **Critical SHA-1 Rule:** To avoid `DEVELOPER_ERROR` (code 10), register an Android OAuth Client ID in Google Cloud Console for **every signing certificate**:
  1. Debug keystore SHA-1 (local dev)
  2. Upload / Release keystore SHA-1 (GitHub Releases APKs)
  3. **Google Play App Signing SHA-1** (Play Console → *App Integrity*, for Play Store installs)

### 6. GitHub Actions Maven Central `HTTP 429 Too Many Requests`
- **Symptom:** Gradle fails transiently downloading a Kotlin/Maven artifact on GitHub-hosted runners.
- **Fix:** Shared runner IP rate limit — simply click **Re-run failed jobs** in GitHub Actions.

---

## 4. Testing & Local Mobile Preview Workflow

- **Fast local UI preview on real phone (no Android Studio needed):**
  1. Run `npx expo start --web --port 8081` on your Mac.
  2. Find local IP: `ipconfig getifaddr en0`.
  3. Open `http://<LOCAL_IP>:8081` on your phone browser (same Wi-Fi) for instant hot-reload layout/theme checks.
- **Note on Expo Go:** Apps with custom native modules (ML Kit Scanner, Native Google Sign-In, native OCR, custom Android widgets/tiles) **cannot** run inside Expo Go. Use:
  - Local Wi-Fi web URL for rapid UI/UX iteration, and
  - GitHub Actions Release APK (or `npx expo run:android` over USB) for full native feature verification.
- **Pre-push gate (always run before committing):**
  ```bash
  npm run typecheck && npm test
  ```

---

## 5. CI/CD & Release Checklist

1. **Three GitHub Actions Workflows:**
   - **CI (`ci.yml`):** Runs typecheck, Jest tests, and an Expo Web export check on pull requests (and manual dispatch).
   - **Deploy Web (`deploy-web.yml`):** On push to `main`, runs typecheck + tests once, builds the Expo Web bundle + `public/` (`promo.html`, `privacy.html`, `manifest.json`) assets, then deploys to GitHub Pages in a separate job so reruns don't hit duplicate-artifact errors.
   - **Build Android APK & AAB (`android-build.yml`):** Triggered on `v*` tags or manual dispatch; typechecks/tests once, then builds the signed release APK and Play Store `.aab` in a single Gradle invocation. Both are uploaded as artifacts; tag builds attach the APK to a GitHub Release.
2. **Before every Play Store release:**
   - Increment `expo.version` **and** `expo.android.versionCode` in `app.json` (and sync `package.json` + `package-lock.json`).
   - Verify `public/privacy.html` URL is live.
   - Verify Play Store assets: `512×512` icon, `1024×500` feature graphic (no hardcoded feature counts), and `1080×1920` phone screenshots.
   - Tag and push: `git tag vX.Y.Z && git push origin vX.Y.Z`.
