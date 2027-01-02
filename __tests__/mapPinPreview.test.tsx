import { fireEvent, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';

import MapPinPreview from '../src/features/places/components/MapPinPreview';

const mockInjectJs = jest.fn();
let lastWebViewProps: Record<string, unknown> = {};

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('@core/theme', () => ({
  useTheme: () => ({
    colors: {
      bg: '#fff',
      card: '#fff',
      surface: '#f5f5f5',
      border: '#ddd',
      text: '#111',
      muted: '#666',
      primary: '#6d28d9',
      primaryDark: '#4c1d95',
      danger: '#dc2626',
      isDark: false,
    },
    isDark: false,
  }),
  spacing: { xs: 4, sm: 8, md: 16, lg: 24 },
  radius: { sm: 6, md: 10, lg: 16, pill: 30 },
}));
jest.mock('@core/components/ui', () => {
  const React = require('react');
  const { Pressable, Text } = require('react-native');
  return {
    AppText: ({ children }: { children: React.ReactNode }) => React.createElement(Text, null, children),
    AppButton: ({ label, onPress }: { label: string; onPress: () => void }) =>
      React.createElement(Pressable, { accessibilityRole: 'button', onPress }, React.createElement(Text, null, label)),
  };
});
jest.mock('@expo/vector-icons', () => ({
  MaterialCommunityIcons: ({ name }: { name: string }) =>
    require('react').createElement(require('react-native').Text, null, name),
}));
jest.mock('react-native-webview', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    WebView: React.forwardRef((props: Record<string, unknown>, ref: React.Ref<unknown>) => {
      lastWebViewProps = props;
      React.useImperativeHandle(ref, () => ({ injectJavaScript: mockInjectJs }));
      return React.createElement(View, { testID: 'map-webview' });
    }),
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  lastWebViewProps = {};
});

describe('MapPinPreview', () => {
  it('toggles Satellite/Street layers, handles WebView pin moves, and runs full-screen search picker', async () => {
    const onPinMoved = jest.fn();
    const onRecenterGps = jest.fn();

    const origFetch = global.fetch;
    global.fetch = jest.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [{ display_name: 'Marina Beach, Chennai, India', lat: '13.0500', lon: '80.2824' }],
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [],
      })
      .mockRejectedValueOnce(new Error('offline')) as unknown as typeof fetch;

    try {
      const view = await render(
        <MapPinPreview
          latitude={13.0827}
          longitude={80.2707}
          interactive
          onPinMoved={onPinMoved}
          onRecenterGps={onRecenterGps}
        />,
      );

      // Verify WebView URL guard & PIN_MOVED message handling
      const shouldLoad = lastWebViewProps.onShouldStartLoadWithRequest as (r: { url: string }) => boolean;
      expect(shouldLoad({ url: 'about:blank' })).toBe(true);
      expect(shouldLoad({ url: 'https://dailyutility.local/index' })).toBe(true);
      expect(shouldLoad({ url: 'https://evil.example/' })).toBe(false);

      const onMessage = lastWebViewProps.onMessage as (e: { nativeEvent: { data: string } }) => void;
      onMessage({ nativeEvent: { data: JSON.stringify({ type: 'PIN_MOVED', lat: 13.1, lng: 80.3 }) } });
      expect(onPinMoved).toHaveBeenCalledWith(13.1, 80.3);
      // Malformed JSON is safely ignored
      onMessage({ nativeEvent: { data: '{bad' } });

      // Toggle Satellite <-> Map layer
      await fireEvent.press(screen.getByText('Satellite'));
      expect(screen.getByText('Map')).toBeTruthy();
      expect(mockInjectJs).toHaveBeenCalledWith(expect.stringContaining("__SET_LAYER__('satellite')"));

      // Open full-screen map editor
      await fireEvent.press(screen.getByText('Adjust'));
      await fireEvent.press(screen.getByLabelText('Toggle satellite layer'));
      await fireEvent.press(screen.getByLabelText('Re-center to current GPS'));
      expect(onRecenterGps).toHaveBeenCalledTimes(1);

      const searchInput = screen.getByPlaceholderText(/Search area, street/);

      // 1. Search returns result -> tap result -> confirm location
      await fireEvent.changeText(searchInput, 'Marina Beach');
      await fireEvent(searchInput, 'submitEditing');
      expect(await screen.findByText('Marina Beach, Chennai, India')).toBeTruthy();
      await fireEvent.press(screen.getByText('Marina Beach, Chennai, India'));

      // 2. Empty search result shows hint
      await fireEvent.changeText(searchInput, 'Nowhere XYZ');
      await fireEvent(searchInput, 'submitEditing');
      expect(await screen.findByText(/No places found/)).toBeTruthy();

      // 3. Offline search shows error
      await fireEvent.changeText(searchInput, 'Offline Test');
      await fireEvent(searchInput, 'submitEditing');
      expect(await screen.findByText(/requires internet connection/)).toBeTruthy();

      // Confirm selected coordinates
      await fireEvent.press(screen.getByText('Confirm'));
      expect(onPinMoved).toHaveBeenLastCalledWith(13.05, 80.2824);

      // Non-interactive static mode renders without controls
      await view.rerender(<MapPinPreview latitude={13.0827} longitude={80.2707} interactive={false} />);
      expect(screen.queryByText('Adjust')).toBeNull();
    } finally {
      global.fetch = origFetch;
    }
  });
});
