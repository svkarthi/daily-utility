import { Ionicons } from '@expo/vector-icons';
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  useNavigationContainerRef,
  type LinkingOptions,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import * as Linking from 'expo-linking';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import PdfReaderNavigator from '../../features/pdfreader/navigation/PdfReaderNavigator';
import PlacesNavigator from '../../features/places/navigation/PlacesNavigator';
import ScannerNavigator from '../../features/scanner/navigation/ScannerNavigator';
import SnapsNavigator from '../../features/snaps/navigation/SnapsNavigator';
import { FloatingTabBar, type FloatingTabKey } from '../components/FloatingTabBar';
import HomeScreen from '../screens/HomeScreen';
import SettingsScreen from '../screens/SettingsScreen';
import { useTheme } from '../theme';
import { buildHeaderOptions } from './headerStyle';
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
export default function RootNavigator() {
  const { colors, isDark } = useTheme();
  const navigationRef = useNavigationContainerRef<RootStackParamList>();
  const [activeLeafRoute, setActiveLeafRoute] = useState<string>('Home');

  const syncCurrentRoute = useCallback(() => {
    const current = navigationRef.getCurrentRoute()?.name;
    if (current) {
      setActiveLeafRoute(current);
    }
  }, [navigationRef]);

  const activeTab = LEAF_ROUTE_TO_TAB[activeLeafRoute] ?? null;

  const handleSelectTab = useCallback(
    (tab: FloatingTabKey) => {
      if (!navigationRef.isReady()) return;
      if (tab === 'Home') {
        navigationRef.reset({ index: 0, routes: [{ name: 'Home' }] });
      } else {
        navigationRef.reset({ index: 1, routes: [{ name: 'Home' }, { name: tab }] });
      }
    },
    [navigationRef],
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
              headerBackVisible: false,
              headerLeft: () => null,
              headerRight: () => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open settings"
                  onPress={() => navigation.navigate('Settings')}
                  hitSlop={12}
                  style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1, paddingHorizontal: 4 })}
                >
                  <Ionicons name="settings-outline" size={23} color={colors.heroText} />
                </Pressable>
              ),
            })}
          />
          <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: 'Settings' }} />
          <Stack.Screen name="Places" component={PlacesNavigator} options={{ headerShown: false }} />
          <Stack.Screen
            name="Scanner"
            component={ScannerNavigator}
            options={{ headerShown: false }}
          />
          <Stack.Screen name="Snaps" component={SnapsNavigator} options={{ headerShown: false }} />
          <Stack.Screen
            name="PdfReader"
            component={PdfReaderNavigator}
            options={{ headerShown: false }}
          />
        </Stack.Navigator>
      </NavigationContainer>

      {activeTab ? <FloatingTabBar activeTab={activeTab} onSelect={handleSelectTab} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
