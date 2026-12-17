import { fireEvent, render, screen } from '@testing-library/react-native';

import RootNavigator from '../src/core/navigation/RootNavigator';

const mockHaptic = jest.fn();

jest.mock('@expo/vector-icons', () => ({ MaterialCommunityIcons: () => null, Ionicons: () => null }));
jest.mock('expo-haptics', () => ({ selectionAsync: () => mockHaptic() }));
jest.mock('expo-linking', () => ({ createURL: () => 'dailyutility://' }));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ left: 0, right: 0, top: 0, bottom: 0 }),
}));
jest.mock('../src/core/theme', () => ({
  useTheme: () => ({ colors: {}, isDark: false }),
  fonts: {}, radius: { pill: 30 }, spacing: { md: 16 },
}));

jest.mock('../src/core/screens/HomeScreen', () => () =>
  require('react').createElement(require('react-native').Text, null, 'Home content'),
);
jest.mock('../src/core/screens/SettingsScreen', () => () =>
  require('react').createElement(require('react-native').Text, null, 'Settings content'),
);
jest.mock('../src/features/places/navigation/PlacesNavigator', () => () => null);
jest.mock('../src/features/scanner/navigation/ScannerNavigator', () => () => null);
jest.mock('../src/features/snaps/navigation/SnapsNavigator', () => () => null);
jest.mock('../src/features/pdfreader/screens/PdfLibraryScreen', () => () =>
  require('react').createElement(require('react-native').Text, null, 'PDF library content'),
);
jest.mock('../src/features/pdfreader/screens/PdfViewerScreen', () => () => null);

it('switches to the nested PDF library, returns to Home, and hides tabs in Settings', async () => {
  await render(<RootNavigator />);
  expect(await screen.findByText('Home content')).toBeTruthy();
  await fireEvent.press(screen.getByRole('tab', { name: 'PDFs' }));
  expect(await screen.findByText('PDF library content')).toBeTruthy();
  expect(screen.getByRole('tab', { name: 'PDFs', selected: true })).toBeTruthy();
  await fireEvent.press(screen.getByRole('tab', { name: 'Home' }));
  expect(await screen.findByText('Home content')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Open settings'));
  expect(await screen.findByText('Settings content')).toBeTruthy();
  expect(screen.queryByRole('tab', { name: 'PDFs' })).toBeNull();
});
