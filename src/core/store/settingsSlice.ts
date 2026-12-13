import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import { getDefaultGoogleClientIds } from '../sync/googleDriveBackup';
import { getDefaultSupabaseConfig } from '../sync/supabaseSync';
import type { ThemeMode } from '../theme';

export type MapAppPreference = 'google' | 'system';

export type CloudSyncSettings = {
  supabaseUrl: string;
  supabaseAnonKey: string;
  userEmail: string | null;
  userId: string | null;
  accessToken: string | null;
  lastSyncedAt: string | null;
  pendingDeletedPlaceIds: string[];
};

export type SecuritySettings = {
  lockEnabled: boolean;
  fallbackPin: string | null;
};

export type GoogleDriveSettings = {
  webClientId: string;
  androidClientId: string;
  iosClientId: string;
  userEmail: string | null;
  accessToken: string | null;
  lastBackedUpAt: string | null;
};

export type SettingsState = {
  mapApp: MapAppPreference;
  themeMode: ThemeMode;
  cloudSync: CloudSyncSettings;
  googleDrive: GoogleDriveSettings;
  security: SecuritySettings;
  savedSignatureSvg: string | null;
};

const defaultCloud = getDefaultSupabaseConfig();
const defaultGoogle = getDefaultGoogleClientIds();

const initialState: SettingsState = {
  mapApp: 'google',
  themeMode: 'system',
  cloudSync: {
    supabaseUrl: defaultCloud.url,
    supabaseAnonKey: defaultCloud.anonKey,
    userEmail: null,
    userId: null,
    accessToken: null,
    lastSyncedAt: null,
    pendingDeletedPlaceIds: [],
  },
  googleDrive: {
    webClientId: defaultGoogle.webClientId,
    androidClientId: defaultGoogle.androidClientId,
    iosClientId: defaultGoogle.iosClientId,
    userEmail: null,
    accessToken: null,
    lastBackedUpAt: null,
  },
  security: {
    lockEnabled: false,
    fallbackPin: null,
  },
  savedSignatureSvg: null,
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
    setCloudCredentials(
      state,
      action: PayloadAction<{ supabaseUrl: string; supabaseAnonKey: string }>,
    ) {
      state.cloudSync.supabaseUrl = action.payload.supabaseUrl.trim().replace(/\/+$/, '');
      state.cloudSync.supabaseAnonKey = action.payload.supabaseAnonKey.trim();
    },
    setCloudSession(
      state,
      action: PayloadAction<{ email: string; userId: string; accessToken: string }>,
    ) {
      state.cloudSync.userEmail = action.payload.email;
      state.cloudSync.userId = action.payload.userId;
      state.cloudSync.accessToken = action.payload.accessToken;
    },
    setLastSyncedAt(state, action: PayloadAction<string>) {
      state.cloudSync.lastSyncedAt = action.payload;
    },
    recordDeletedPlaceId(state, action: PayloadAction<string>) {
      const list = state.cloudSync.pendingDeletedPlaceIds ?? [];
      if (!list.includes(action.payload)) {
        state.cloudSync.pendingDeletedPlaceIds = [...list, action.payload];
      }
    },
    clearPendingDeletedPlaceIds(state) {
      state.cloudSync.pendingDeletedPlaceIds = [];
    },
    clearCloudSession(state) {
      state.cloudSync.userEmail = null;
      state.cloudSync.userId = null;
      state.cloudSync.accessToken = null;
    },
    setAppLock(
      state,
      action: PayloadAction<{ lockEnabled: boolean; fallbackPin: string | null }>,
    ) {
      state.security = {
        lockEnabled: action.payload.lockEnabled,
        fallbackPin: action.payload.fallbackPin,
      };
    },
    setSavedSignatureSvg(state, action: PayloadAction<string | null>) {
      state.savedSignatureSvg = action.payload;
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
  setCloudCredentials,
  setCloudSession,
  setLastSyncedAt,
  recordDeletedPlaceId,
  clearPendingDeletedPlaceIds,
  clearCloudSession,
  setAppLock,
  setSavedSignatureSvg,
  setGoogleClientIds,
  setGoogleDriveSession,
  setGoogleLastBackedUpAt,
  clearGoogleDriveSession,
} = settingsSlice.actions;
export default settingsSlice.reducer;
