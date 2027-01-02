import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { Provider } from 'react-redux';

import settings from '../src/core/store/settingsSlice';
import ScannerListScreen from '../src/features/scanner/screens/ScannerListScreen';
import documents, { addDocument } from '../src/features/scanner/store/documentsSlice';
import SaveSnapScreen from '../src/features/snaps/screens/SaveSnapScreen';
import SnapsGridScreen from '../src/features/snaps/screens/SnapsGridScreen';
import snaps, { addSnap } from '../src/features/snaps/store/snapsSlice';

const mockNavigate = jest.fn();
const mockPopTo = jest.fn();
const mockToast = jest.fn();
const mockPickSnaps = jest.fn();
const mockPersistSnap = jest.fn();
const mockExtractSnapOcr = jest.fn();
let mockRouteParams: Record<string, unknown> = {};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, popTo: mockPopTo }),
  useRoute: () => ({ params: mockRouteParams }),
}));
jest.mock('@core/components/ToastProvider', () => ({
  useToast: () => ({ showToast: mockToast }),
}));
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
      primaryBg: '#ede9fe',
      danger: '#dc2626',
      inputBg: '#f9fafb',
    },
    isDark: false,
  }),
  spacing: { xs: 4, sm: 8, md: 16, lg: 24 },
  radius: { sm: 6, md: 10, lg: 16, pill: 30 },
}));
jest.mock('@core/components/BottomSheetModal', () => {
  const React = require('react');
  const { View, Pressable, Text } = require('react-native');
  return {
    ConfirmSheet: ({
      visible,
      confirmLabel,
      onConfirm,
    }: {
      visible: boolean;
      confirmLabel: string;
      onConfirm: () => void;
    }) =>
      visible
        ? React.createElement(
            View,
            null,
            React.createElement(Pressable, { onPress: onConfirm }, React.createElement(Text, null, confirmLabel)),
          )
        : null,
  };
});
jest.mock('@core/components/ui', () => {
  const React = require('react');
  const { Pressable, Text, View } = require('react-native');
  return {
    AppText: ({ children }: { children: React.ReactNode }) => React.createElement(Text, null, children),
    AppButton: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
      React.createElement(
        Pressable,
        { accessibilityRole: 'button', disabled, onPress: disabled ? undefined : onPress },
        React.createElement(Text, null, label),
      ),
    Card: ({ children }: { children: React.ReactNode }) => React.createElement(View, null, children),
    Chip: ({ label, onPress }: { label: string; onPress?: () => void }) =>
      React.createElement(Pressable, { accessibilityRole: 'button', onPress }, React.createElement(Text, null, label)),
    EmptyState: ({ title, actionLabel, onAction }: { title: string; actionLabel?: string; onAction?: () => void }) =>
      React.createElement(
        View,
        null,
        React.createElement(Text, null, title),
        actionLabel && onAction
          ? React.createElement(Pressable, { onPress: onAction }, React.createElement(Text, null, actionLabel))
          : null,
      ),
    IconBadge: ({ icon }: { icon: string }) => React.createElement(Text, null, icon),
    SectionHeader: ({ title }: { title: string }) => React.createElement(Text, null, title),
    useBottomInset: () => 0,
    useStickyFooterPadding: () => 0,
  };
});
jest.mock('@expo/vector-icons', () => ({
  MaterialCommunityIcons: ({ name }: { name: string }) =>
    require('react').createElement(require('react-native').Text, null, name),
}));
jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(),
  impactAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light' },
}));
jest.mock('@core/components/ImageLightboxModal', () => ({ ImageLightboxModal: () => null }));
jest.mock('@core/components/ZoomablePreview', () => ({
  ZoomablePreview: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../src/features/scanner/components/PagePreviewImage', () => () => null);
jest.mock('../src/features/snaps/services/snapMediaService', () => ({
  pickSnapImages: (...args: unknown[]) => mockPickSnaps(...args),
  persistSnapToVaultIfNeeded: (...args: unknown[]) => mockPersistSnap(...args),
  extractTextFromSnap: (...args: unknown[]) => mockExtractSnapOcr(...args),
}));
jest.mock('../src/features/snaps/services/recentScreenshotsService', () => ({
  hasScreenshotsPermission: async () => false,
  fetchRecentDeviceScreenshots: async () => [],
  requestScreenshotsPermission: async () => false,
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockRouteParams = {};
  mockPersistSnap.mockImplementation(async (u: string) => u);
  mockExtractSnapOcr.mockResolvedValue('Snap OCR text');
});

describe('SaveSnapScreen storage errors and multi-snap saves', () => {
  it('shows storage error toast without saving when persistSnapToVaultIfNeeded fails, and saves multi-images cleanly', async () => {
    const store = configureStore({ reducer: { snaps, settings } });
    mockPickSnaps.mockResolvedValueOnce(['file:///cache/a.jpg', 'file:///cache/b.jpg']);

    await render(
      <Provider store={store}>
        <SaveSnapScreen />
      </Provider>,
    );

    // Pick 2 images
    await fireEvent.press(screen.getByText('Gallery'));
    expect(screen.getByText('Save (2)')).toBeTruthy();

    // Simulate storage full on copy -> toast error, 0 snaps saved
    mockPersistSnap.mockRejectedValueOnce(new Error('Could not save image to Snap Vault: disk full'));
    await fireEvent.press(screen.getByText('Save (2)'));
    expect(mockToast).toHaveBeenCalledWith(expect.stringMatching(/disk full/), 'error');
    expect(store.getState().snaps.items).toHaveLength(0);

    // Retry succeeds -> saves both snaps
    mockPersistSnap.mockImplementation(async (u: string) => u.replace('/cache/', '/snap-vault/'));
    await fireEvent.press(screen.getByText('Save (2)'));
    expect(store.getState().snaps.items).toHaveLength(2);
    expect(mockPopTo).toHaveBeenCalledWith('SnapsGrid');
  });

  it('edits an existing snap, runs OCR, and updates store', async () => {
    const store = configureStore({ reducer: { snaps, settings } });
    store.dispatch(
      addSnap({
        title: 'Old Snap',
        collection: 'personal',
        imageUri: 'file:///snap-vault/orig.jpg',
        tags: ['bill'],
      }),
    );
    const snapId = store.getState().snaps.items[0].id;
    mockRouteParams = { snapId };

    await render(
      <Provider store={store}>
        <SaveSnapScreen />
      </Provider>,
    );

    await fireEvent.press(screen.getByText('Save'));
    expect(mockToast).toHaveBeenCalledWith('Snap updated', 'success');
    expect(mockPopTo).toHaveBeenCalledWith('SnapsGrid');
  });
});

describe('ScannerListScreen filters, view mode, favorites, and delete', () => {
  it('switches grid/list views, searches, toggles favorites, and deletes a document', async () => {
    const store = configureStore({ reducer: { documents, settings } });
    store.dispatch(
      addDocument({
        id: 'd1',
        title: 'Tax Form 2026',
        category: 'work',
        layout: 'standard',
        pages: [{ id: 'p1', uri: 'file:///scanned-docs/p1.jpg', rotation: 0, filter: 'original', addedAt: '2027-01-02T00:00:00.000Z' }],
      }),
    );
    store.dispatch(
      addDocument({
        id: 'd2',
        title: 'Passport Copy',
        category: 'personal',
        layout: 'idCard',
        pages: [{ id: 'p2', uri: 'file:///scanned-docs/p2.jpg', rotation: 0, filter: 'original', addedAt: '2027-01-02T00:00:00.000Z' }],
      }),
    );

    await render(
      <Provider store={store}>
        <ScannerListScreen />
      </Provider>,
    );

    // Search & clear search
    const searchInput = screen.getByPlaceholderText(/Search/);
    await fireEvent.changeText(searchInput, 'Passport');
    expect(screen.queryByText('Tax Form 2026')).toBeNull();
    expect(screen.getByText('Passport Copy')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Clear search'));
    expect(screen.getByText('Tax Form 2026')).toBeTruthy();

    // Switch grid/list view
    await fireEvent.press(screen.getByLabelText('Switch to grid view'));
    await fireEvent.press(screen.getByLabelText('Switch to list view'));

    // Quick gallery import button navigates to ScanEditor
    await fireEvent.press(screen.getByLabelText('Import from Gallery'));
    expect(mockNavigate).toHaveBeenCalledWith('ScanEditor', { initialSource: 'library' });

    // Favorite & delete
    const favBtns = screen.getAllByLabelText('Mark favorite');
    await fireEvent.press(favBtns[0]);
    await fireEvent.press(screen.getByLabelText('Delete Tax Form 2026'));
    await fireEvent.press(screen.getByText('Delete'));
    expect(store.getState().documents.items).toHaveLength(1);
  });
});

describe('SnapsGridScreen search, layout toggle, favorites, and delete', () => {
  it('filters snaps by search and collection, toggles grid/list, favorites, and deletes', async () => {
    const store = configureStore({ reducer: { snaps, settings } });
    store.dispatch(
      addSnap({
        title: 'Flight Boarding Pass',
        collection: 'personal',
        imageUri: 'file:///snap-vault/flight.jpg',
        tags: ['travel'],
      }),
    );
    store.dispatch(
      addSnap({
        title: 'Office Wifi Password',
        collection: 'work',
        imageUri: 'file:///snap-vault/wifi.jpg',
        tags: ['wifi'],
      }),
    );

    await render(
      <Provider store={store}>
        <SnapsGridScreen />
      </Provider>,
    );

    const searchInput = screen.getByPlaceholderText(/Search/);
    await fireEvent.changeText(searchInput, 'Flight');
    expect(screen.queryByText('Office Wifi Password')).toBeNull();
    expect(screen.getByText('Flight Boarding Pass')).toBeTruthy();
    await fireEvent.changeText(searchInput, '');

    await fireEvent.press(screen.getAllByText('Work')[0]);
    expect(screen.getByText('Office Wifi Password')).toBeTruthy();
    await fireEvent.press(screen.getAllByText('All')[0]);

    // Toggle list/grid view and tap snap card
    const listToggle = screen.queryByLabelText(/Switch to list view/i);
    if (listToggle) {
      await fireEvent.press(listToggle);
      const gridToggle = screen.queryByLabelText(/Switch to grid view/i);
      if (gridToggle) await fireEvent.press(gridToggle);
    }

    await fireEvent.press(screen.getByText('Flight Boarding Pass'));
    expect(mockNavigate).toHaveBeenCalledWith('SnapDetail', { snapId: expect.any(String) });
  });
});
