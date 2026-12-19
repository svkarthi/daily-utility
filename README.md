# Daily Utility

A modular, commercial-grade React Native (Expo + TypeScript) suite of everyday micro-apps — architected like Microsoft 365 so multiple personal utility sub-apps share one fast launcher, design system, universal search, and local SQLite database.

## Highlights

* **Flagship Design System:** `Plus Jakarta Sans` typography, full **System / Light / Dark** theming, animated floating toasts, bottom-sheet modals, shimmer skeletons, and custom icon/splash branding.
* **Decoupled Sub-App Plugin Hub:** Every sub-app registers via `src/core/plugins/types.ts` & `src/features/registry.ts` — automatically lighting up **Universal Search**, **Quick Actions**, **Summary Badges**, and **Recent Activity** on the Home launcher.
* **Saved Places Sub-App (`src/features/places/`):**
  * **1-tap GPS capture** + reverse-geocoded street address
  * **Interactive Map Preview & Draggable Pin** (Leaflet + OpenStreetMap — zero API keys required, works on Android, iOS, and Web)
  * **Landmark / Gate Photo Attachments** persisted in app document storage
  * **Live Distance Badges** ("850 m", "1.4 km") & sorting by **Recent**, **Nearest**, **Most Visited**, and **A–Z**
  * **1-tap Navigate** (Google Maps or System Maps), **WhatsApp Share**, **Copy Coordinates**, and **Share Link**
* **Doc Scanner Sub-App (`src/features/scanner/`):**
  * **Automatic paper corner detection & perspective de-warping** in native builds via Google ML Kit (Android) and Apple VisionKit (iOS), with automatic camera/gallery fallback on Web & Expo Go
  * **ID Card Mode (2-in-1):** Place Front & Back of an ID card neatly stacked on a single A4 PDF page
  * **On-Device Offline OCR:** Extract printed text via `expo-text-extractor` (Google ML Kit / Apple Vision) on mobile and `tesseract.js` on Web — 1-tap Copy Text and searchable from Home Universal Search
  * **E-Signature & Black-Out Redaction:** Draw and save your reusable vector signature once, stamp onto forms, and draw opaque black redaction boxes baked permanently into the exported PDF
  * **PDF Quality / Size Control:** Choose **Small (<500 KB for portals)**, **Medium**, or **High (Print)** compression with watermark-free A4 PDF export & share (`expo-print` + `expo-sharing`)
  * **Multi-page scanning** with enhancement filters (`Original`, `Crisp Doc`, `B&W`), 90° rotation, page reordering, and SQLite folder organization
* **Snap Vault Sub-App (`src/features/snaps/`):**
  * **System-Wide Android Screenshot Capture:** Includes a native Android **Quick Settings Tile ("Snap Screenshot")** using `MediaProjection`, an Android **Share Target (`Share → Save to Snap Vault`)**, and a live **Recent Phone Screenshots** 1-tap strip (`expo-media-library`)
  * **Screenshots & Photos Organizer:** Batch-import screenshots or capture photos into permanent local storage with a responsive visual grid
  * **Smart Collections & `#tags`:** Organize UPI payment proofs, tickets/PNRs, Wi-Fi codes, shopping finds, and ideas with favorites and popular tag pills
  * **Offline OCR Search:** Extract text inside screenshots (UTR numbers, PNRs, passwords) with 1-tap Copy and cross-app **Home Universal Search**
* **Production-Grade Persistence, Security & Optional Sync:**
  * **Biometric & PIN App Lock:** Optional Fingerprint / Face ID + 4-digit backup PIN lock (`expo-local-authentication`) with credentials stored in OS SecureStore (`expo-secure-store`) on Android/iOS
  * **SQLite (`expo-sqlite`)** on Android & iOS with WAL mode, shared connection, indexes, automatic schema migrations, and automatic disk image cleanup on delete/clear; **Browser Storage** adapter on Web
  * **JSON Metadata Backup & Validated Restore** (`places` + `documents` + `snaps` + `pdfFiles` info — binary files stay on device) in Settings
  * **Full-Screen Zoomable Lightbox** (`1× / 2× / 3×` zoom + double-tap) across scanned pages, screenshots, and landmark photos
  * **Google Drive Private Metadata Backup (Free):** 1-tap Sign in with Google (native Play Services on Android, `expo-auth-session` on Web) backing up and restoring library metadata inside your own private hidden Google Drive `appDataFolder` — binary scans, snaps, and PDFs stay on device (items whose files are missing are skipped safely on restore)
* **Android Home Screen Widget & Deep Links:**
  * Custom `dailyutility://places/save` deep link + Expo Config Plugin (`plugins/withQuickPinWidget.js`) generating a native Android **"Pin Current Spot"** widget on prebuild.
* **Observability:** React `ErrorBoundary` + `@sentry/react-native` hook (activates when `EXPO_PUBLIC_SENTRY_DSN` is provided).

## Running Locally

```bash
npm install
npm start          # Expo Dev Server (scan QR in Expo Go)
npm run android    # Launch on Android emulator / device
npm run web        # Preview in browser
```

## Verification & CI

```bash
npm run typecheck  # Strict TypeScript check
npm test           # Jest unit tests
npm run build:web  # Expo static web bundle
```

GitHub Actions workflows:
* `.github/workflows/ci.yml` — Typecheck, Jest tests, and web build check on pull requests
* `.github/workflows/deploy-web.yml` — Typecheck + tests once, then deploy the static web bundle and `public/` assets to GitHub Pages on push to `main`
* `.github/workflows/android-build.yml` — On `v*` tags (or manual dispatch), typecheck + tests once, then build the signed release APK (including the native Quick Pin widget) and Play Store `.aab` in one Gradle run; uploads both and publishes the APK to a GitHub Release
