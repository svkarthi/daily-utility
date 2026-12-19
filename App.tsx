import { PlusJakartaSans_400Regular } from '@expo-google-fonts/plus-jakarta-sans/400Regular';
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Provider } from 'react-redux';
import { PersistGate } from 'redux-persist/integration/react';

import { ToastProvider } from './src/core/components/ToastProvider';
import { ErrorBoundary } from './src/core/monitoring/ErrorBoundary';
import { initMonitoring } from './src/core/monitoring/sentry';
import RootNavigator from './src/core/navigation/RootNavigator';
import { AppLockGate } from './src/core/security/AppLockGate';
import { restoreSecureSession } from './src/core/security/secureSession';
import { useAppDispatch } from './src/core/store/hooks';
import { bootstrapLocalDatabases, persistor, store } from './src/core/store';
import { colors, ThemeProvider, useTheme } from './src/core/theme';

initMonitoring();

const Loading = (
  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
    <ActivityIndicator color={colors.primary} size="large" />
  </View>
);

function SecureBootstrap({ children }: { children: ReactNode }) {
  const dispatch = useAppDispatch();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void restoreSecureSession(() => store.getState(), dispatch).finally(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [dispatch]);

  if (!ready) return Loading;
  return <>{children}</>;
}

function AppShell() {
  const { colors: palette } = useTheme();

  useEffect(() => {
    void bootstrapLocalDatabases();
  }, []);

  return (
    <GestureHandlerRootView
      style={[
        styles.root,
        { backgroundColor: Platform.OS === 'web' ? palette.webCanvas : palette.bg },
      ]}
    >
      <View
        style={
          Platform.OS === 'web'
            ? [styles.webShell, { backgroundColor: palette.bg }]
            : styles.fill
        }
      >
        <SafeAreaProvider>
          <ToastProvider>
            <AppLockGate>
              <RootNavigator />
            </AppLockGate>
            <StatusBar style="light" />
          </ToastProvider>
        </SafeAreaProvider>
      </View>
    </GestureHandlerRootView>
  );
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });

  if (!fontsLoaded && !fontError) return Loading;

  return (
    <ErrorBoundary>
      <Provider store={store}>
        <PersistGate loading={Loading} persistor={persistor}>
          <SecureBootstrap>
            <ThemeProvider>
              <AppShell />
            </ThemeProvider>
          </SecureBootstrap>
        </PersistGate>
      </Provider>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  fill: { flex: 1 },
  webShell: {
    flex: 1,
    width: '100%',
    maxWidth: 1120,
    alignSelf: 'center',
    boxShadow: '0 0 36px rgba(15, 23, 42, 0.18)',
  },
});
