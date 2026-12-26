import { Ionicons } from '@expo/vector-icons';
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  StackActions,
  useNavigationContainerRef,
  type LinkingOptions,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import * as Linking from 'expo-linking';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import PdfReaderNavigator from '../../features/pdfreader/navigation/PdfReaderNavigator';
import PlacesNavigator from '../../features/places/navigation/PlacesNavigator';
import ScannerNavigator from '../../features/scanner/navigation/ScannerNavigator';
import SnapsNavigator from '../../features/snaps/navigation/SnapsNavigator';
import { FloatingTabBar, type FloatingTabKey } from '../components/FloatingTabBar';
import { ToastProvider } from '../components/ToastProvider';
import HomeScreen from '../screens/HomeScreen';
import SettingsScreen from '../screens/SettingsScreen';
import { useTheme } from '../theme';
import { buildHeaderOptions } from './headerStyle';
import { ChromeVisibilityProvider, useChromeVisibility } from './ChromeVisibilityContext';
import type { RootStackParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();

const LEAF_ROUTE_TO_TAB: Record<string, FloatingTabKey> = {
  Home: 'Home',
  PlacesList: 'Places',
  ScannerList: 'Scanner',
  SnapsGrid: 'Snaps',
  PdfLibrary: 'PdfReader',
};

const linking: LinkingOptions<RootStackParamList> = {
  prefixes: [Linking.createURL('/'), 'dailyutility://'],
  config: {
    screens: {
      Home: '',
      Settings: 'settings',
      Places: {
        path: 'places',
        screens: {
          PlacesList: '',
          SavePlace: 'save',
          PlaceDetail: ':placeId',
        },
      },
      Scanner: {
        path: 'scanner',
        screens: {
          ScannerList: '',
          ScanEditor: 'new',
          DocumentDetail: ':documentId',
        },
      },
      Snaps: {
        path: 'snaps',
        screens: {
          SnapsGrid: '',
          SaveSnap: 'new',
          SnapDetail: ':snapId',
        },
      },
      PdfReader: {
        path: 'pdf',
        screens: {
          PdfLibrary: '',
          PdfViewer: 'open',
        },
      },
    },
  },
};

/** Add a new sub-app by registering its navigator here and its plugin in `src/features/registry.ts`. */
function RootNavigatorInner() {
  const { colors, isDark } = useTheme();
  const { setChromeVisible, setDockVisible } = useChromeVisibility();
  const navigationRef = useNavigationContainerRef<RootStackParamList>();
  const [activeLeafRoute, setActiveLeafRoute] = useState<string>('Home');

  const syncCurrentRoute = useCallback(() => {
    const current = navigationRef.getCurrentRoute()?.name;
    if (current) {
      setActiveLeafRoute(current);
      setChromeVisible(true);
    }
  }, [navigationRef, setChromeVisible]);

  const activeTab = LEAF_ROUTE_TO_TAB[activeLeafRoute] ?? null;

  useEffect(() => {
    setDockVisible(Boolean(activeTab));
    return () => setDockVisible(false);
  }, [activeTab, setDockVisible]);

  const handleSelectTab = useCallback(
    (tab: FloatingTabKey) => {
      if (!navigationRef.isReady()) return;
      if (tab === 'Home') {
        navigationRef.navigate('Home');
        return;
      }
      if (activeTab === 'Home') {
        navigationRef.navigate(tab);
      } else {
        // Smooth cross-fade replace between sibling sub-apps instead of tearing down the stack
        navigationRef.dispatch(StackActions.replace(tab));
      }
    },
    [navigationRef, activeTab],
  );

  const navTheme = useMemo(() => {
    const base = isDark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        background: colors.bg,
        primary: colors.primary,
        card: colors.card,
        text: colors.text,
        border: colors.border,
      },
    };
  }, [colors, isDark]);

  const screenOptions = useMemo(() => buildHeaderOptions(colors), [colors]);

  return (
    <View style={styles.root}>
      <NavigationContainer
        ref={navigationRef}
        theme={navTheme}
        linking={linking}
        onReady={syncCurrentRoute}
        onStateChange={syncCurrentRoute}
      >
        <Stack.Navigator screenOptions={screenOptions}>
          <Stack.Screen
            name="Home"
            component={HomeScreen}
            options={({ navigation }) => ({
              title: 'Daily Utility',
              headerTitleAlign: 'left',
              headerBackVisible: false,
              headerLeft: () => (
                <View style={styles.brandMark} pointerEvents="none" accessible={false}>
                  <Ionicons name="grid-outline" size={16} color={colors.heroText} />
                </View>
              ),
              headerRight: () => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open settings"
                  onPress={() => navigation.navigate('Settings')}
                  hitSlop={10}
                  style={({ pressed }) => [
                    styles.headerAction,
                    pressed && styles.headerActionPressed,
                  ]}
                >
                  <Ionicons name="settings-outline" size={19} color={colors.heroText} />
                </Pressable>
              ),
            })}
          />
          <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: 'Settings' }} />
          <Stack.Screen
            name="Places"
            component={PlacesNavigator}
            options={{ headerShown: false, animation: 'fade', animationDuration: 180 }}
          />
          <Stack.Screen
            name="Scanner"
            component={ScannerNavigator}
            options={{ headerShown: false, animation: 'fade', animationDuration: 180 }}
          />
          <Stack.Screen
            name="Snaps"
            component={SnapsNavigator}
            options={{ headerShown: false, animation: 'fade', animationDuration: 180 }}
          />
          <Stack.Screen
            name="PdfReader"
            component={PdfReaderNavigator}
            options={{ headerShown: false, animation: 'fade', animationDuration: 180 }}
          />
        </Stack.Navigator>
      </NavigationContainer>

      {activeTab ? <FloatingTabBar activeTab={activeTab} onSelect={handleSelectTab} /> : null}
    </View>
  );
}

export default function RootNavigator() {
  return (
    <ChromeVisibilityProvider>
      <ToastProvider>
        <RootNavigatorInner />
      </ToastProvider>
    </ChromeVisibilityProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  brandMark: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    marginRight: 10,
  },
  headerAction: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    marginLeft: 4,
  },
  headerActionPressed: {
    opacity: 0.65,
  },
});
