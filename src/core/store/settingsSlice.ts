import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { SavedEditPreset } from '../../features/scanner/types';
import { getDefaultGoogleClientIds } from '../sync/googleDriveBackup';
import type { ThemeMode } from '../theme';

export type MapAppPreference = 'google' | 'system';

export type PinReadStatus = 'idle' | 'loaded' | 'missing' | 'error';

export type SecuritySettings = {
  lockEnabled: boolean;
  fallbackPin: string | null;
};

export type GoogleDriveSyncSelection = {
  placePhotos: boolean;
  scans: boolean;
  snaps: boolean;
  pdfs: boolean;
};

export type GoogleDriveSettings = {
  webClientId: string;
  androidClientId: string;
  iosClientId: string;
  userEmail: string | null;
  accessToken: string | null;
  lastBackedUpAt: string | null;
  syncFiles?: GoogleDriveSyncSelection;
};

export type SettingsState = {
  mapApp: MapAppPreference;
  themeMode: ThemeMode;
  googleDrive: GoogleDriveSettings;
  security: SecuritySettings;
  /** Transient runtime status of the last secure-storage PIN read (never persisted). */
  pinStatus?: PinReadStatus;
  savedSignatureSvg: string | null;
  savedInkStampUri?: string | null;
  savedEditPresets?: SavedEditPreset[];
};

const DEFAULT_SYNC_FILES: GoogleDriveSyncSelection = {
  placePhotos: true,
  scans: true,
  snaps: true,
  pdfs: true,
};

const defaultGoogle = getDefaultGoogleClientIds();

const initialState: SettingsState = {
  mapApp: 'google',
  themeMode: 'system',
  googleDrive: {
    webClientId: defaultGoogle.webClientId,
    androidClientId: defaultGoogle.androidClientId,
    iosClientId: defaultGoogle.iosClientId,
    userEmail: null,
    accessToken: null,
    lastBackedUpAt: null,
    syncFiles: {
      placePhotos: true,
      scans: true,
      snaps: true,
      pdfs: true,
    },
  },
  security: {
    lockEnabled: false,
    fallbackPin: null,
  },
  savedSignatureSvg: null,
  savedInkStampUri: null,
  savedEditPresets: [],
};

const settingsSlice = createSlice({
  name: 'settings',
  initialState,
  reducers: {
    setMapApp(state, action: PayloadAction<MapAppPreference>) {
      state.mapApp = action.payload;
    },
    setThemeMode(state, action: PayloadAction<ThemeMode>) {
      state.themeMode = action.payload;
    },
    setAppLock(
      state,
      action: PayloadAction<{ lockEnabled: boolean; fallbackPin: string | null }>,
    ) {
      state.security = {
        lockEnabled: action.payload.lockEnabled,
        fallbackPin: action.payload.fallbackPin,
      };
      state.pinStatus = action.payload.fallbackPin ? 'loaded' : 'idle';
    },
    hydrateSecureSession(
      state,
      action: PayloadAction<{
        fallbackPin?: string | null;
        pinStatus?: PinReadStatus;
        googleAccessToken?: string | null;
      }>,
    ) {
      if (action.payload.fallbackPin !== undefined) {
        state.security.fallbackPin = action.payload.fallbackPin;
      }
      if (action.payload.pinStatus !== undefined) {
        state.pinStatus = action.payload.pinStatus;
      }
      if (action.payload.googleAccessToken !== undefined) {
        if (!state.googleDrive) {
          state.googleDrive = { ...initialState.googleDrive };
        }
        state.googleDrive.accessToken = action.payload.googleAccessToken;
      }
    },
    setSavedSignatureSvg(state, action: PayloadAction<string | null>) {
      state.savedSignatureSvg = action.payload;
    },
    setSavedInkStampUri(state, action: PayloadAction<string | null>) {
      state.savedInkStampUri = action.payload;
    },
    saveEditPreset(state, action: PayloadAction<SavedEditPreset>) {
      const current = state.savedEditPresets ?? [];
      const filtered = current.filter((p) => p.id !== action.payload.id && p.name !== action.payload.name);
      state.savedEditPresets = [action.payload, ...filtered].slice(0, 12);
    },
    deleteEditPreset(state, action: PayloadAction<string>) {
      state.savedEditPresets = (state.savedEditPresets ?? []).filter((p) => p.id !== action.payload);
    },
    setSavedEditPresets(state, action: PayloadAction<SavedEditPreset[]>) {
      state.savedEditPresets = action.payload.slice(0, 12);
    },
    setGoogleClientIds(
      state,
      action: PayloadAction<{ webClientId: string; androidClientId: string; iosClientId: string }>,
    ) {
      if (!state.googleDrive) {
        state.googleDrive = { ...initialState.googleDrive };
      }
      state.googleDrive.webClientId = action.payload.webClientId.trim();
      state.googleDrive.androidClientId = action.payload.androidClientId.trim();
      state.googleDrive.iosClientId = action.payload.iosClientId.trim();
    },
    setGoogleDriveSession(
      state,
      action: PayloadAction<{ accessToken: string; userEmail: string | null }>,
    ) {
      if (!state.googleDrive) {
        state.googleDrive = { ...initialState.googleDrive };
      }
      state.googleDrive.accessToken = action.payload.accessToken;
      state.googleDrive.userEmail = action.payload.userEmail;
    },
    setGoogleLastBackedUpAt(state, action: PayloadAction<string>) {
      if (!state.googleDrive) {
        state.googleDrive = { ...initialState.googleDrive };
      }
      state.googleDrive.lastBackedUpAt = action.payload;
    },
    setGoogleDriveSyncFiles(state, action: PayloadAction<Partial<GoogleDriveSyncSelection>>) {
      if (!state.googleDrive) {
        state.googleDrive = { ...initialState.googleDrive };
      }
      state.googleDrive.syncFiles = {
        ...DEFAULT_SYNC_FILES,
        ...state.googleDrive.syncFiles,
        ...action.payload,
      };
    },
    clearGoogleDriveSession(state) {
      if (!state.googleDrive) return;
      state.googleDrive.accessToken = null;
      state.googleDrive.userEmail = null;
    },
  },
});

export const {
  setMapApp,
  setThemeMode,
  setAppLock,
  hydrateSecureSession,
  setSavedSignatureSvg,
  setSavedInkStampUri,
  saveEditPreset,
  deleteEditPreset,
  setSavedEditPresets,
  setGoogleClientIds,
  setGoogleDriveSession,
  setGoogleLastBackedUpAt,
  setGoogleDriveSyncFiles,
  clearGoogleDriveSession,
} = settingsSlice.actions;
export default settingsSlice.reducer;
