import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { ErrorBoundary } from '../src/core/monitoring/ErrorBoundary';
import { captureError, initMonitoring, isMonitoringEnabled } from '../src/core/monitoring/sentry';

const mockInit = jest.fn();
const mockCapture = jest.fn();
jest.mock('@sentry/react-native', () => ({
  init: (options: unknown) => mockInit(options),
  captureException: (...args: unknown[]) => mockCapture(...args),
}));
jest.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: () => null }));

it('reports initialization errors without enabling monitoring and initializes once after recovery', () => {
  const originalDsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    delete process.env.EXPO_PUBLIC_SENTRY_DSN;
    initMonitoring();
    expect(mockInit).not.toHaveBeenCalled();
    captureError('Test warning', 'bootstrap');
    expect(warn).toHaveBeenCalledWith('[DailyUtility:bootstrap]', 'Test warning');

    process.env.EXPO_PUBLIC_SENTRY_DSN = ' https://example.test/1 ';
    mockInit.mockImplementationOnce(() => { throw new Error('SDK unavailable'); });
    initMonitoring();
    expect(isMonitoringEnabled()).toBe(false);
    initMonitoring();
    initMonitoring();
    expect(isMonitoringEnabled()).toBe(true);
    expect(mockInit).toHaveBeenCalledTimes(2);
    expect(mockInit).toHaveBeenLastCalledWith(expect.objectContaining({ dsn: 'https://example.test/1' }));
    mockCapture.mockImplementationOnce(() => { throw new Error('Transport offline'); });
    expect(() => captureError('Telemetry failed')).not.toThrow();
  } finally {
    warn.mockRestore();
    if (originalDsn === undefined) delete process.env.EXPO_PUBLIC_SENTRY_DSN;
    else process.env.EXPO_PUBLIC_SENTRY_DSN = originalDsn;
  }
});

it('renders an error fallback and retries the app after a transient rendering error', async () => {
  let shouldThrow = true;
  const error = new Error('Could not render screen');
  function Screen() {
    if (shouldThrow) throw error;
    return <Text>Recovered screen</Text>;
  }
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await render(<ErrorBoundary><Screen /></ErrorBoundary>);
    expect(screen.getByText('Something went wrong')).toBeTruthy();
    expect(screen.getByText(error.message)).toBeTruthy();
    shouldThrow = false;
    await fireEvent.press(screen.getByText('Reload App View'));
    expect(screen.getByText('Recovered screen')).toBeTruthy();
  } finally {
    log.mockRestore();
  }
});
