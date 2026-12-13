import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type MapAppPreference = 'google' | 'system';

export type SettingsState = {
  mapApp: MapAppPreference;
};

const initialState: SettingsState = {
  mapApp: 'google',
};

const settingsSlice = createSlice({
  name: 'settings',
  initialState,
  reducers: {
    setMapApp(state, action: PayloadAction<MapAppPreference>) {
      state.mapApp = action.payload;
    },
  },
});

export const { setMapApp } = settingsSlice.actions;
export default settingsSlice.reducer;
