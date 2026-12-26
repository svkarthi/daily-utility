import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Animated, Image, Platform, Text } from 'react-native';

import { FloatingTabBar } from '../src/core/components/FloatingTabBar';
import { ImageLightboxModal } from '../src/core/components/ImageLightboxModal';
import { anchoredOffset } from '../src/core/components/ZoomSurface';
import { ZoomablePreview } from '../src/core/components/ZoomablePreview';
import { ToastProvider, useToast } from '../src/core/components/ToastProvider';
import MapPinPreview from '../src/features/places/components/MapPinPreview';

beforeEach(() => {
  jest.spyOn(Image, 'getSize').mockImplementation((_uri, success) => { success(1080, 1920); });
});
afterEach(() => { jest.restoreAllMocks(); });

const mockHaptic = jest.fn();
const mockWebView = jest.fn();
const mockColors = { primary: '#123456', danger: '#880000', success: '#008800', isDark: false };
let mockDarkMode = false;
type MapBridgeProps = {
  source: { html: string };
  onMessage: (e: { nativeEvent: { data: string } }) => void;
};

jest.mock('@expo/vector-icons', () => ({
  MaterialCommunityIcons: ({ name }: { name: string }) =>
    require('react').createElement(require('react-native').Text, null, name),
}));
jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: Function, ...args: unknown[]) => fn(...args),
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: require('react-native').View, createAnimatedComponent: (view: unknown) => view },
  useSharedValue: (value: unknown) => require('react').useRef({ value }).current,
  useAnimatedStyle: (getStyle: Function) => ({ get transform() { return getStyle().transform; } }),
  withTiming: (value: number) => value,
  cancelAnimation: jest.fn(),
}));
jest.mock('react-native-gesture-handler', () => {
  const { View } = require('react-native');
  const createGesture = () => ({
    onStart: jest.fn().mockReturnThis(),
    onBegin: jest.fn().mockReturnThis(),
    onEnd: jest.fn().mockReturnThis(),
    onUpdate: jest.fn().mockReturnThis(),
    onFinalize: jest.fn().mockReturnThis(),
    averageTouches: jest.fn().mockReturnThis(),
    numberOfTaps: jest.fn().mockReturnThis(),
    maxDelay: jest.fn().mockReturnThis(),
  });
  return {
    GestureHandlerRootView: View,
    Gesture: { Pan: createGesture, Pinch: createGesture, Tap: createGesture, Simultaneous: (...gestures: unknown[]) => gestures },
    GestureDetector: View,
    PinchGestureHandler: ({ children, ...props }: { children: React.ReactNode }) =>
      require('react').createElement(View, { ...props, testID: 'native-pinch' }, children),
    State: { BEGAN: 2, ACTIVE: 4, END: 5, CANCELLED: 3, FAILED: 1 },
  };
});
jest.mock('expo-haptics', () => ({ selectionAsync: () => mockHaptic() }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 12, bottom: 16, left: 0, right: 0 }),
}));
jest.mock('../src/core/theme', () => ({
  useTheme: () => ({ colors: mockColors, isDark: mockDarkMode }), fonts: {},
  radius: { md: 10, pill: 30 }, spacing: { md: 16, sm: 8 },
}));
jest.mock('../src/core/theme/ThemeProvider', () => ({ useTheme: () => ({ colors: mockColors }) }));
jest.mock('react-native-webview', () => ({
  WebView: (props: MapBridgeProps) => { mockWebView(props); return null; },
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockDarkMode = false;
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('marks the active tab and routes a press on a different tab', async () => {
  const select = jest.fn();
  await render(<FloatingTabBar activeTab="Scanner" onSelect={select} />);
  const current = screen.getByRole('tab', { name: 'Scan', selected: true });
  await fireEvent.press(current);
  expect(select).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('tab', { name: 'PDFs' }));
  expect(select).toHaveBeenCalledWith('PdfReader');
  expect(mockHaptic).toHaveBeenCalledTimes(1);
});

it('clamps the initial lightbox page, resets zoom when changing pages, and closes', async () => {
  const onClose = jest.fn();
  const images = [{ uri: 'file:///one.jpg', label: 'Front' }, { uri: 'file:///two.jpg', label: 'Back' }];
  const view = await render(<ImageLightboxModal visible title="Document" images={images} initialIndex={10} onClose={onClose} />);
  expect(screen.getByText('Back')).toBeTruthy();
  await fireEvent.press(screen.getByText('Next'));
  expect(screen.getByText('2 / 2')).toBeTruthy();
  const zoomScale = () => screen.getByTestId('zoom-content').props.style[1].transform[2].scale;
  await fireEvent.press(screen.getByRole('button', { name: 'Zoom in' }));
  expect(zoomScale()).toBe(1.5);
  await fireEvent.press(screen.getByRole('button', { name: 'Zoom out' }));
  expect(zoomScale()).toBe(1);
  await fireEvent.press(screen.getByText('3×'));
  expect(zoomScale()).toBe(3);
  await fireEvent.press(screen.getByText('Previous'));
  expect(screen.getByText('Front')).toBeTruthy();
  expect(zoomScale()).toBe(1);
  await fireEvent.press(screen.getByLabelText('Close full-screen viewer'));
  expect(onClose).toHaveBeenCalledTimes(1);
  await view.rerender(<ImageLightboxModal visible images={[]} onClose={onClose} />);
  expect(screen.queryByText('Front')).toBeNull();
});

it('opens a preview at the pinch scale without a separate tap', async () => {
  const onOpen = jest.fn();
  await render(<ZoomablePreview label="Zoom preview" onOpen={onOpen}><Text>Preview</Text></ZoomablePreview>);
  await fireEvent(screen.getByRole('button', { name: 'Zoom preview' }), 'layout', {
    nativeEvent: { layout: { width: 200, height: 100 } },
  });
  const gesture = screen.getByTestId('native-pinch');
  await fireEvent(gesture, 'handlerStateChange', { nativeEvent: { state: 2 } });
  await fireEvent(gesture, 'gestureEvent', { nativeEvent: { scale: 1.8, focalX: 70, focalY: 40 } });
  expect(onOpen).not.toHaveBeenCalled();
  await fireEvent(gesture, 'handlerStateChange', { nativeEvent: { state: 5, scale: 1.8 } });
  expect(onOpen).toHaveBeenCalledWith({ scale: 1.8, x: 0.35, y: 0.4 });
});

it('keeps the initial pinch zoom when switching scanned pages', async () => {
  const images = [{ uri: 'file:///front.jpg' }, { uri: 'file:///back.jpg' }];
  await render(
    <ImageLightboxModal
      visible
      images={images}
      initialZoom={{ scale: 2.5, x: 0.25, y: 0.75 }}
      keepZoomBetweenImages
      onClose={jest.fn()}
    />,
  );
  const previewScale = () => screen.getByTestId('zoom-content').props.style[1].transform[2].scale;
  const zoomedScale = previewScale();
  expect(zoomedScale).toBe(2.5);
  await fireEvent.press(screen.getByText('Next'));
  expect(screen.getByText('2 / 2')).toBeTruthy();
  expect(previewScale()).toBe(zoomedScale);
  await fireEvent.press(screen.getByRole('button', { name: 'Reset zoom to fit' }));
  expect(previewScale()).toBe(zoomedScale / 2.5);
});

it('keeps a moving pinch anchored through successive zooms and clamps at fit', () => {
  const first = anchoredOffset(0, 120, 150, 400, 1, 2);
  expect(first).toBe(110);
  expect(anchoredOffset(first, 150, 150, 400, 2, 4)).toBe(270);
  expect(anchoredOffset(270, 150, 120, 400, 4, 1)).toBe(0);
});

function ToastActions() {
  const { showToast } = useToast();
  return <>
    <Text onPress={() => showToast('First message')}>Show first</Text>
    <Text onPress={() => showToast('Save failed', 'error')}>Show error</Text>
    <Text onPress={() => showToast('Saved successfully', 'success')}>Show success</Text>
  </>;
}

it('replaces pending toasts, chooses the status icon, and dismisses after the latest timeout', async () => {
  jest.useFakeTimers();
  const animation = { start: (finish?: (state: { finished: boolean }) => void) => finish?.({ finished: true }),
    stop: jest.fn(), reset: jest.fn() };
  jest.spyOn(Animated, 'timing').mockReturnValue(animation);
  jest.spyOn(Animated, 'parallel').mockReturnValue(animation);
  await render(<ToastProvider><ToastActions /></ToastProvider>);
  await fireEvent.press(screen.getByText('Show first'));
  expect(screen.getByText('information')).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(1_000); });
  await fireEvent.press(screen.getByText('Show error'));
  expect(screen.queryByText('First message')).toBeNull();
  expect(screen.getByText('alert-circle')).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(1_500); });
  expect(screen.getByText('Save failed')).toBeTruthy();
  await fireEvent.press(screen.getByText('Show success'));
  expect(screen.getByText('check-circle')).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(2_400); });
  expect(screen.queryByText('Saved successfully')).toBeNull();
});

it('sets up the native map and only emits valid native pin moves', async () => {
  const move = jest.fn();
  const originalKey = process.env.EXPO_PUBLIC_CARTO_API_KEY;
  delete process.env.EXPO_PUBLIC_CARTO_API_KEY;
  try {
    const view = await render(<MapPinPreview latitude={13.0000006} longitude={80} interactive onPinMoved={move} />);
    const bridge = mockWebView.mock.calls.at(-1)?.[0] as MapBridgeProps;
    expect(bridge.source.html).toContain('https://tile.openstreetmap.org/');
    expect(bridge.source.html).toContain('setView([13.000001, 80]');
    bridge.onMessage({ nativeEvent: { data: '{bad JSON' } });
    bridge.onMessage({ nativeEvent: { data: JSON.stringify({ type: 'PIN_MOVED', lat: '13', lng: 82 }) } });
    expect(move).not.toHaveBeenCalled();
    bridge.onMessage({ nativeEvent: { data: JSON.stringify({ type: 'PIN_MOVED', lat: 14, lng: 82 }) } });
    expect(move).toHaveBeenCalledWith(14, 82);

    process.env.EXPO_PUBLIC_CARTO_API_KEY = 'fake-test-key';
    mockDarkMode = true;
    await view.rerender(<MapPinPreview latitude={13} longitude={80} />);
    const updated = mockWebView.mock.calls.at(-1)?.[0] as MapBridgeProps;
    expect(updated.source.html).toContain('/dark_all/');
    expect(updated.source.html).toContain('var interactive = false');
    updated.onMessage({ nativeEvent: { data: '{"type":"PIN_MOVED","lat":20,"lng":30}' } });
    expect(move).toHaveBeenCalledTimes(1);
  } finally {
    if (originalKey === undefined) delete process.env.EXPO_PUBLIC_CARTO_API_KEY;
    else process.env.EXPO_PUBLIC_CARTO_API_KEY = originalKey;
  }
});

it('removes the browser map listener when unmounted', async () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  const add = jest.fn();
  const remove = jest.fn();
  const previousAdd = Object.getOwnPropertyDescriptor(window, 'addEventListener');
  const previousRemove = Object.getOwnPropertyDescriptor(window, 'removeEventListener');
  Object.defineProperty(window, 'addEventListener', { configurable: true, value: add });
  Object.defineProperty(window, 'removeEventListener', { configurable: true, value: remove });
  try {
    const move = jest.fn();
    const view = await render(<MapPinPreview latitude={13} longitude={80} interactive onPinMoved={move} />);
    expect(screen.getByText('Drag map to move pin · Tap Adjust')).toBeTruthy();
    const [, handler] = add.mock.calls[0];
    handler({ data: '{bad JSON' });
    handler({ data: { type: 'PIN_MOVED', lat: 13.2, lng: 80.4 } });
    expect(move).toHaveBeenCalledTimes(1);
    expect(move).toHaveBeenCalledWith(13.2, 80.4);
    await view.unmount();
    expect(remove).toHaveBeenCalledWith('message', handler);
  } finally {
    if (previousAdd) Object.defineProperty(window, 'addEventListener', previousAdd);
    else Reflect.deleteProperty(window, 'addEventListener');
    if (previousRemove) Object.defineProperty(window, 'removeEventListener', previousRemove);
    else Reflect.deleteProperty(window, 'removeEventListener');
  }
});
