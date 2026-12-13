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
};

export type SettingsState = {
  mapApp: MapAppPreference;
  themeMode: ThemeMode;
  cloudSync: CloudSyncSettings;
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
    clearCloudSession(state) {
      state.cloudSync.userEmail = null;
      state.cloudSync.userId = null;
      state.cloudSync.accessToken = null;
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
  clearCloudSession,
  setSavedSignatureSvg,
} = settingsSlice.actions;
export default settingsSlice.reducer;
