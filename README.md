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
  * **Multi-page scanning** via camera or multi-select gallery import
  * **Enhancement filters** (`Original`, `Crisp Doc`, `B&W`), 90° rotation, and page reordering
  * **1-tap watermark-free A4 PDF export & share** (`expo-print` + `expo-sharing`)
  * Offline SQLite storage, category folders (`IDs & Cards`, `Receipts`, `Bills & Tax`, `Medical`, `Work`, `Other`), and full integration with **Home Universal Search**
* **Production-Grade Persistence & Optional Sync:**
  * **SQLite (`expo-sqlite`)** on Android & iOS with WAL mode, indexes, and automatic migration from legacy AsyncStorage; **Browser Storage** adapter on Web
  * **JSON Backup Export & Validated Restore** in Settings
  * **Optional Supabase Cloud Sync** (Last-Write-Wins merge + ready-to-apply `supabase/schema.sql` with RLS)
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
* `.github/workflows/ci.yml` — Typecheck, Jest tests, and web build check on every push/PR
* `.github/workflows/deploy-web.yml` — Deploy static web bundle + privacy policy to GitHub Pages
* `.github/workflows/android-apk.yml` — Build Android release APK (including the native Quick Pin widget) & publish GitHub Release on `v*` tags
* `.github/workflows/android-aab.yml` — Build signed Play Store `.aab` bundle
