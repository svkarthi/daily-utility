import { Ionicons } from '@expo/vector-icons';
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  type LinkingOptions,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import * as Linking from 'expo-linking';
import { useMemo } from 'react';
import { Pressable } from 'react-native';

import PdfReaderNavigator from '../../features/pdfreader/navigation/PdfReaderNavigator';
import PlacesNavigator from '../../features/places/navigation/PlacesNavigator';
import ScannerNavigator from '../../features/scanner/navigation/ScannerNavigator';
import SnapsNavigator from '../../features/snaps/navigation/SnapsNavigator';
import HomeScreen from '../screens/HomeScreen';
import SettingsScreen from '../screens/SettingsScreen';
import { useTheme } from '../theme';
import { buildHeaderOptions } from './headerStyle';
import type { RootStackParamList } from './types';

const Stack = createNativeStackNavigator<RootStackParamList>();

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
    <NavigationContainer theme={navTheme} linking={linking}>
      <Stack.Navigator screenOptions={screenOptions}>
        <Stack.Screen
          name="Home"
          component={HomeScreen}
          options={({ navigation }) => ({
            title: 'Daily Utility',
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
        <Stack.Screen name="Scanner" component={ScannerNavigator} options={{ headerShown: false }} />
        <Stack.Screen name="Snaps" component={SnapsNavigator} options={{ headerShown: false }} />
        <Stack.Screen
          name="PdfReader"
          component={PdfReaderNavigator}
          options={{ headerShown: false }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
