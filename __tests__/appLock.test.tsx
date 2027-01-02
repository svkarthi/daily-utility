import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AppState, Text, type AppStateStatus } from 'react-native';

import { AppLockGate } from '../src/core/security/AppLockGate';

let mockSecurity = { lockEnabled: true, fallbackPin: '1234' as string | null };
const mockHardware = jest.fn();
const mockEnrolled = jest.fn();
const mockAuthenticate = jest.fn();

jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: () => mockHardware(),
  isEnrolledAsync: () => mockEnrolled(),
  authenticateAsync: (options: unknown) => mockAuthenticate(options),
}));
jest.mock('../src/core/security/secureStorage', () => ({
  getSecureItem: jest.fn(async () => null),
  readSecureItem: jest.fn(async () => ({ status: 'ok', value: null })),
  setSecureItem: jest.fn(async () => true),
  deleteSecureItem: jest.fn(async () => undefined),
}));
const mockDispatch = jest.fn();
jest.mock('../src/core/store/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (state: unknown) => unknown) =>
    selector({ settings: { security: mockSecurity } }),
}));
jest.mock('@expo/vector-icons', () => ({
  MaterialCommunityIcons: ({ name }: { name: string }) =>
    require('react').createElement(require('react-native').Text, null, name),
}));
jest.mock('../src/core/components/ui', () => ({
  AppText: require('react-native').Text,
  AppButton: ({ label, onPress }: { label: string; onPress: () => void }) =>
    require('react').createElement(require('react-native').Text, { onPress }, label),
}));
jest.mock('../src/core/theme', () => ({
  useTheme: () => ({ colors: {} }),
  spacing: { lg: 24, xs: 4 },
  radius: { lg: 16 },
}));

const gate = <AppLockGate><Text>Private library</Text></AppLockGate>;

async function enterDigits(digits: string) {
  for (const digit of digits) await fireEvent.press(screen.getByText(digit));
}

beforeEach(() => {
  mockSecurity = { lockEnabled: true, fallbackPin: '1234' };
  mockHardware.mockReset().mockResolvedValue(false);
  mockEnrolled.mockReset();
  mockAuthenticate.mockReset();
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('hides content until the correct PIN is entered and allows correcting a digit', async () => {
  await render(gate);
  expect(screen.queryByText('Private library')).toBeNull();
  await enterDigits('1111');
  expect(screen.getByText(/Incorrect PIN/)).toBeTruthy();
  await enterDigits('19');
  await fireEvent.press(screen.getByText('backspace-outline'));
  await enterDigits('234');
  expect(screen.getByText('Private library')).toBeTruthy();
});

it('enforces a cooldown after three wrong PINs', async () => {
  jest.useFakeTimers();
  await render(gate);
  await enterDigits('111111111111');
  expect(screen.getByText(/try again in 30s/)).toBeTruthy();
  await enterDigits('1234');
  expect(screen.queryByText('Private library')).toBeNull();
  await act(async () => { jest.advanceTimersByTime(30_000); });
  expect(screen.queryByText(/Too many attempts/)).toBeNull();
  await enterDigits('1234');
  expect(screen.getByText('Private library')).toBeTruthy();
});

it('relocks after the background grace period', async () => {
  jest.useFakeTimers();
  let onChange: ((state: AppStateStatus) => void) | undefined;
  const remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    onChange = listener;
    return { remove };
  });
  const view = await render(gate);
  await enterDigits('1234');
  await act(async () => {
    onChange?.('background');
    jest.advanceTimersByTime(14_999);
    onChange?.('active');
  });
  expect(screen.getByText('Private library')).toBeTruthy();
  await act(async () => {
    onChange?.('background');
    jest.advanceTimersByTime(15_000);
    onChange?.('active');
  });
  expect(screen.queryByText('Private library')).toBeNull();
  expect(screen.getByText('Daily Utility Locked')).toBeTruthy();
  await view.unmount();
  expect(remove).toHaveBeenCalled();
});

it('allows retrying dismissed biometric authentication', async () => {
  mockSecurity.fallbackPin = null;
  mockHardware.mockResolvedValue(true);
  mockEnrolled.mockResolvedValue(true);
  mockAuthenticate.mockResolvedValueOnce({ success: false }).mockResolvedValueOnce({ success: true });
  await render(gate);
  expect(screen.getByText('Authenticate to unlock.')).toBeTruthy();
  expect(screen.queryByText('Private library')).toBeNull();
  await fireEvent.press(screen.getByText('Biometrics'));
  expect(screen.getByText('Private library')).toBeTruthy();
  expect(mockAuthenticate).toHaveBeenCalledTimes(2);
});
