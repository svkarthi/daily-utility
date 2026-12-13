import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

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

export type SettingsState = {
  mapApp: MapAppPreference;
  themeMode: ThemeMode;
  cloudSync: CloudSyncSettings;
  security: SecuritySettings;
  savedSignatureSvg: string | null;
};

const defaultCloud = getDefaultSupabaseConfig();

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
} = settingsSlice.actions;
export default settingsSlice.reducer;
