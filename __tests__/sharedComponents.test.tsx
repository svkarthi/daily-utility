import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Animated, Image, Platform, Text } from 'react-native';

import { FloatingTabBar } from '../src/core/components/FloatingTabBar';
import { ImageLightboxModal } from '../src/core/components/ImageLightboxModal';
import {
  anchoredOffset, elasticOffset, fitContent, resolveSwipe, rubberBand,
} from '../src/core/components/ZoomSurface';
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
  withSpring: (value: number) => value,
  withDecay: (value: number) => value,
  cancelAnimation: jest.fn(),
}));
jest.mock('react-native-gesture-handler', () => {
  const { View } = require('react-native');
  const registry: Record<string, Array<{ __handlers: Record<string, (...args: unknown[]) => unknown> }>> = {};
  const createGesture = (kind: string) => {
    const handlers: Record<string, (...args: unknown[]) => unknown> = {};
    const gesture: Record<string, unknown> = { __handlers: handlers };
    const chain = (name: string) => (fn: (...args: unknown[]) => unknown) => { handlers[name] = fn; return gesture; };
    const noop = () => gesture;
    gesture.onStart = chain('start');
    gesture.onBegin = chain('begin');
    gesture.onEnd = chain('end');
    gesture.onUpdate = chain('update');
    gesture.onFinalize = chain('finalize');
    gesture.averageTouches = noop;
    gesture.numberOfTaps = noop;
    gesture.maxDelay = noop;
    gesture.enabled = noop;
    gesture.simultaneousWithExternalGesture = noop;
    (registry[kind] ||= []).push(gesture as { __handlers: Record<string, (...args: unknown[]) => unknown> });
    return gesture;
  };
  return {
    __getGestures: (kind: string) => registry[kind] ?? [],
    __clearGestures: () => { for (const key of Object.keys(registry)) delete registry[key]; },
    GestureHandlerRootView: View,
    Gesture: {
      Pan: () => createGesture('pan'),
      Pinch: () => createGesture('pinch'),
      Tap: () => createGesture('tap'),
      Simultaneous: (...gestures: unknown[]) => gestures,
    },
    GestureDetector: View,
    PinchGestureHandler: ({ children, ...props }: { children: React.ReactNode }) =>
      require('react').createElement(View, { ...props, testID: 'native-pinch' }, children),
    State: { BEGAN: 2, ACTIVE: 4, END: 5, CANCELLED: 3, FAILED: 1 },
  };
});

const gestureMock = jest.requireMock('react-native-gesture-handler') as {
  __getGestures: (kind: string) => Array<{ __handlers: Record<string, (...args: unknown[]) => unknown> }>;
  __clearGestures: () => void;
};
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
  gestureMock.__clearGestures();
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

it('zooms the preview live and opens the viewer at the pinched scale and focal point', async () => {
  const onOpen = jest.fn();
  await render(<ZoomablePreview label="Zoom preview" onOpen={onOpen}><Text>Preview</Text></ZoomablePreview>);
  await fireEvent(screen.getByRole('button', { name: 'Zoom preview' }), 'layout', {
    nativeEvent: { layout: { width: 200, height: 100 } },
  });
  const pinch = gestureMock.__getGestures('pinch').at(-1)!;
  const liveScale = () => screen.getByTestId('zoom-preview-content').props.style[1].transform[2].scale;
  await act(async () => {
    pinch.__handlers.start?.({ focalX: 70, focalY: 40 });
    pinch.__handlers.update?.({ scale: 1.8, focalX: 70, focalY: 40 });
  });
  expect(liveScale()).toBe(1.8);
  expect(onOpen).not.toHaveBeenCalled();
  await act(async () => { pinch.__handlers.finalize?.({}, true); });
  expect(onOpen).toHaveBeenCalledWith({ scale: 1.8, x: 0.35, y: 0.4 });
  expect(liveScale()).toBe(1);
});

it('double-tap zooms the lightbox, keeps panning while zoomed, and swipes only at fit scale', async () => {
  const images = [
    { uri: 'file:///one.jpg', label: 'Front' },
    { uri: 'file:///two.jpg', label: 'Back' },
  ];
  await render(<ImageLightboxModal visible images={images} onClose={jest.fn()} />);
  const transform = () => screen.getByTestId('zoom-content').props.style[1].transform;

  let tap = gestureMock.__getGestures('tap').at(-1)!;
  await act(async () => { tap.__handlers.end?.({ x: 100, y: 100 }, true); });
  expect(transform()[2].scale).toBe(2);
  expect(transform()[0].translateX).not.toBe(0);

  let pan = gestureMock.__getGestures('pan').at(-1)!;
  await act(async () => {
    pan.__handlers.begin?.();
    pan.__handlers.update?.({ translationX: -200, translationY: 0, numberOfPointers: 1 });
    pan.__handlers.end?.({ translationX: -200, velocityX: -1200, numberOfPointers: 1 });
  });
  expect(screen.getByText('1 / 2')).toBeTruthy();
  expect(screen.getByText('Front')).toBeTruthy();

  tap = gestureMock.__getGestures('tap').at(-1)!;
  await act(async () => { tap.__handlers.end?.({ x: 100, y: 100 }, true); });
  expect(transform()[2].scale).toBe(1);

  pan = gestureMock.__getGestures('pan').at(-1)!;
  await act(async () => {
    pan.__handlers.begin?.();
    pan.__handlers.update?.({ translationX: -80, translationY: 4, numberOfPointers: 1 });
    pan.__handlers.update?.({ translationX: -130, translationY: 4, numberOfPointers: 1 });
    pan.__handlers.end?.({ translationX: -130, velocityX: -200, numberOfPointers: 1 });
  });
  expect(screen.getByText('2 / 2')).toBeTruthy();
  expect(screen.getByText('Back')).toBeTruthy();
});

it('fits rotated pages and models elastic bounds plus swipe decisions', () => {
  const rotated = fitContent(400, 800, 1080 / 1920, 90);
  expect(rotated.width).toBe(400);
  expect(rotated.height).toBeCloseTo(225);
  const upright = fitContent(400, 800, 1080 / 1920, 0);
  expect(upright.width).toBe(400);
  expect(upright.height).toBeCloseTo(711.11, 1);
  expect(fitContent(400, 800, undefined, 0)).toEqual({ width: 400, height: 800 });

  expect(resolveSwipe(-120, 0, 400, true, true)).toBe(1);
  expect(resolveSwipe(120, 0, 400, true, true)).toBe(-1);
  expect(resolveSwipe(-120, 0, 400, true, false)).toBe(0);
  expect(resolveSwipe(0, -900, 400, true, true)).toBe(1);

  expect(rubberBand(100, 400)).toBeGreaterThan(0);
  expect(rubberBand(100, 400)).toBeLessThan(100);
  expect(rubberBand(-100, 400)).toBeLessThan(0);
  const limit = (400 * 2 - 400) / 2;
  const stretched = elasticOffset(limit + 40, 400, 2);
  expect(stretched).toBeGreaterThan(limit);
  expect(stretched).toBeLessThan(limit + 40);
  expect(elasticOffset(60, 400, 2)).toBe(60);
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
