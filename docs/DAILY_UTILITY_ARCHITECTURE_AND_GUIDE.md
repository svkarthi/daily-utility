# Daily Utility — Architecture, Sub-Apps & Maintenance Guide

Project-specific technical reference for **Daily Utility** (`com.svkarthi.dailyutility`), an offline-first, ad-free personal utility suite built with React Native (Expo SDK 58), TypeScript, Redux Toolkit, SQLite, and Expo Web.

---

## 1. Key Identifiers & Live URLs

| Item | Value |
| --- | --- |
| **App Name** | Daily Utility |
| **Android Package / iOS Bundle ID** | `com.svkarthi.dailyutility` |
| **URL Scheme** | `dailyutility://` |
| **Repository** | `https://github.com/svkarthi/daily-utility` |
| **Live Web App** | `https://svkarthi.github.io/daily-utility/` |
| **Promo Page (EN + TA)** | `https://svkarthi.github.io/daily-utility/promo.html` |
| **Promo Reel MP4 (1080×1920)** | `https://svkarthi.github.io/daily-utility/daily-utility-promo-reel.mp4` |
| **Privacy Policy** | `https://svkarthi.github.io/daily-utility/privacy.html` |
| **GitHub Releases (APK)** | `https://github.com/svkarthi/daily-utility/releases` |
| **Latest Tag (as of Dec 2026)** | `v2.2.5` *(note: sync `app.json` `version`/`versionCode` before next Play Store AAB)* |

---

## 2. Sub-Apps Overview (`src/features/`)

All sub-apps register into [src/features/registry.ts](file:///Users/karthivelu/dev/mobile-apps/daily-utility/src/features/registry.ts), which automatically powers the **Home launcher grid**, **Universal Search**, and **Recent Activity**. Every sub-app supports **4 clean categories**, **1-tap delete**, and **Multi-Select / Select All** (`BulkSelectBar.tsx`).

### 1. Saved Places (`src/features/places/`)
- **Purpose:** 1-tap GPS pin saving & turn-by-turn navigation.
- **Categories (4):** `Friends & Relatives`, `Work`, `Shops`, `Others`.
- **Key Features:**
  - Interactive Leaflet/OSM draggable pin map (`MapPinPreview`), Haversine distance sorting, landmark photo attachment, WhatsApp/Maps sharing.
  - Collapsible optional fields (`+ Add person, address or notes`) in `SavePlaceScreen.tsx`.
  - Android Home Screen Widget (`Pin Current Spot`) via `plugins/withQuickPinWidget.js`.

### 2. Doc Scanner (`src/features/scanner/`)
- **Purpose:** Flagship offline document scanner with paid-tier features for free.
- **Categories (4):** `IDs & Cards`, `Bills & Tax`, `Work`, `Other`.
- **Key Features:**
  - Auto paper corner detection (`react-native-document-scanner-plugin` — ML Kit / VisionKit), multi-page editor, `Original` / `Crisp Doc` / `B&W` filters, 90° rotation, ID Card 2-in-1 A4 layout.
  - Reusable vector **E-Signature** & **Black-Out Redaction**, offline **OCR** (`expo-text-extractor` on native / `tesseract.js` on web) with 1-tap Copy & Share Text.
  - **Anti-Theft Diagonal Stamp** (`FOR KYC ONLY`, `SELF ATTESTED`, `CONFIDENTIAL`, Custom), **Page Size** (`A4`, `Letter`, `Auto-Fit`) + **Page Numbers**.
  - **Password-Protected PDF encryption** (`@cantoo/pdf-lib`), export as **PDF / JPG / PNG / Word (`.docx`)**, Save to Gallery, and 1-tap **Open in PDF Reader**.

### 3. Snap Vault (`src/features/snaps/`)
- **Purpose:** Organized screenshot vault with offline OCR search.
- **Categories (4):** `Payments`, `Tickets`, `Info & Codes`, `Other`.
- **Key Features:**
  - Visual grid, batch import, `#tags`, offline OCR text extraction & search, Recent Phone Screenshots strip.
  - Android **Share Target** (`Share → Save to Snap Vault`) & **Quick Settings Tile** (`Snap Screenshot`, `MediaProjection` only — no Accessibility Service) via `plugins/withSystemScreenshot.js`.
  - Sticky bottom Save button on `SaveSnapScreen.tsx`.

### 4. PDF Reader (`src/features/pdfreader/`)
- **Purpose:** Offline flagship PDF reader & toolkit (Adobe Acrobat–style).
- **Categories (4):** `Work`, `Bills & Bank`, `Books & Study`, `Other`.
- **Key Features:**
  - HiDPI `pdf.js` viewer (`Light` / `Sepia` / `Night` reading modes, Continuous / Single-page, zoom, auto-resume last page, full-text search, Table of Contents / Outline, bookmarks, color-coded notes & highlights, password unlock).
  - Offline **Merge PDFs**, **Split / Extract Pages**, and **Sign Existing PDFs** (`@cantoo/pdf-lib` + `SignaturePadModal`).
  - Direct **From Doc Scanner** section (reads scanned PDFs without duplicating files).
  - Android **Open With Daily Utility** (`plugins/withPdfOpenWith.js`).
  - Metadata stored in SQLite (`pdf_files` table); actual binary PDFs stored on disk in `pdf-library/`.

---

## 3. Core Architecture & Key Files (`src/core/`)

| Area | Key Files | Notes |
| --- | --- | --- |
| **Theme & Brand** | `src/core/theme/tokens.ts`, `ThemeProvider.tsx` | Adani OneApp–inspired Royal Violet Light (`#6D28D9` / `#7C3AED`, `#F7F5FC` canvas) + District-inspired Dark (`#0B0A12` canvas, `#171524` slate cards, ambient radial violet glow). |
| **Navigation** | `src/core/navigation/RootNavigator.tsx`, `FloatingTabBar.tsx` | Native Stack + detached Floating Pill Bottom Bar (`Home`, `Places`, `Scan`, `Snaps`, `PDFs`) shown only on top-level list screens; auto-hidden on details/editors/PDF viewer/Settings. |
| **Settings & Lock** | `src/core/screens/SettingsScreen.tsx`, `src/core/security/biometricAuth.ts` | Single grouped Preferences card (`Theme`, `Navigation`, `App Lock` Switch), compact `GoogleDriveBackupCard`, collapsible `Shortcuts & Tips` sheet. |
| **Storage Drivers** | `src/core/storage/*Driver.{native,web}.ts` | Platform-split SQLite (`expo-sqlite` on native) & AsyncStorage (web). **No base `.ts` barrel files** — TypeScript uses `"moduleSuffixes": [".native", ""]` in `tsconfig.json`. |
| **Google Drive Backup** | `src/core/sync/googleDriveBackup.ts`, `nativeGoogleSignIn.{native,web}.ts`, `GoogleDriveBackupCard.tsx` | Free private `appDataFolder` backup (`daily-utility-backup.json`). Uses native `@react-native-google-signin/google-signin` on Android and `expo-auth-session` on Web. |
| **Custom Expo Plugins** | `plugins/withQuickPinWidget.js`, `withSystemScreenshot.js`, `withPdfOpenWith.js`, `withAndroidSizeOptimization.js` | Native Android widget, Quick Settings screenshot tile + Share Target, PDF `ACTION_VIEW` intent filter, and Redmi-safe APK build flags. |

---

## 4. Branding, Store & Promo Constraints

- **Product Decisions (Do Not Add):**
  - No RevenueCat / paywalls (100% free, zero ads).
  - No DigiLocker integration.
  - No Supabase / external cloud backend (local-first + user's own Google Drive only).
- **Promo & Copy Rules:**
  - Never include personal name `Karthi` in promo reels/pages — use Tamil sample names (`Senthil’s Home`, `Temple Street`, `M. Ganesh`).
  - Keep all store/promo copy **count-free** (`"Everyday Personal Apps in 1 Clean Suite"`, not `"4 Everyday Apps"`) for future extensibility.
- **Play Store Assets (`assets/store/`):**
  - `playstore-icon-512.png` (512×512)
  - `daily-utility-feature-1024x500.png` (1024×500)
  - `screenshot-1-places.png` through `screenshot-4-pdf.png` (1080×1920)
  - App icon (`assets/icon.png`), adaptive foreground/monochrome icons, splash, and PWA icons in `public/`.

---

## 5. How to Add a 5th Sub-App

1. Create `src/features/<newapp>/` with `types.ts`, `store/<newapp>Slice.ts`, `navigation/<NewApp>Navigator.tsx`, `screens/`, and `plugin.ts` implementing `SubAppPlugin`.
2. Add the new slice to `src/core/store/index.ts` (and `suiteBackup.ts` if backed up to Google Drive).
3. Register the navigator in `src/core/navigation/RootNavigator.tsx` + `src/core/navigation/types.ts`.
4. Append the plugin to `SUB_APPS` in `src/features/registry.ts` — Home grid, Universal Search, and Recent Activity light up automatically.
5. Add a 2–3 word tagline to `TILE_TAGLINES` in `src/core/screens/HomeScreen.tsx`.
6. *(Optional)* If total top-level tabs exceed 5, keep the 5 most-used items in `FloatingTabBar.tsx` and let Home serve as the launcher for all sub-apps.

---

## 6. Build, Test & Release Commands

```bash
# Typecheck & unit tests (8 suites / 25 tests)
npm run typecheck && npm test

# Local live preview (accessible on phone Wi-Fi at http://<MAC_IP>:8081)
npx expo start --web --port 8081

# Verify Web production bundle locally
npx expo export --platform web

# Release a new version (bump version & versionCode in app.json + package.json first)
npm install --package-lock-only
git add -A && git commit -m "feat: <summary> (vX.Y.Z)"
git push origin main
git tag vX.Y.Z && git push origin vX.Y.Z
```
