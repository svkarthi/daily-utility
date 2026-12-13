# Daily Utility

A modular React Native (Expo + TypeScript) suite of everyday micro-apps — designed like Microsoft Office so multiple personal utility sub-apps live cleanly under one launcher.

## Included Sub-Apps

1. **Saved Places** (`src/features/places/`)
   - 1-tap capture of your current GPS location + reverse-geocoded street address
   - Save with custom name, category, person/contact, and landmark notes
   - Offline-first persistence via Redux Toolkit + AsyncStorage
   - Search & filter by name, person, address, notes, category, or favorites
   - 1-tap **Navigate** (opens Google Maps or system maps directly to the pin) and **Share** link
   - Backup/export all saved places from Settings

## Running the App

```bash
npm install
npm start          # Expo Dev Server (scan QR in Expo Go)
npm run android    # Launch on Android emulator / device
npm run web        # Preview in browser
```

## Verification

```bash
npm run typecheck
npm test
```

## Adding a New Sub-App

1. Create a folder under `src/features/<your-app>/` with its own screens, navigator, and optional Redux slice.
2. Add its reducer to `src/core/store/index.ts` (if it persists state).
3. Register its navigator in `src/core/navigation/RootNavigator.tsx` and `src/core/navigation/types.ts`.
4. Add a tile entry in `src/features/registry.ts` — it automatically appears on the Home hub!
