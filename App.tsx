import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Provider } from 'react-redux';
import { PersistGate } from 'redux-persist/integration/react';

import RootNavigator from './src/core/navigation/RootNavigator';
import { persistor, store } from './src/core/store';
import { colors } from './src/core/theme';

const Loading = (
  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
    <ActivityIndicator color={colors.primary} size="large" />
  </View>
);

export default function App() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <View style={Platform.OS === 'web' ? styles.webShell : styles.fill}>
        <Provider store={store}>
          <PersistGate loading={Loading} persistor={persistor}>
            <SafeAreaProvider>
              <RootNavigator />
              <StatusBar style="light" />
            </SafeAreaProvider>
          </PersistGate>
        </Provider>
      </View>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Platform.OS === 'web' ? '#E6ECF5' : colors.bg,
  },
  fill: { flex: 1 },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bg,
  },
  webShell: {
    flex: 1,
    width: '100%',
    maxWidth: 1120,
    alignSelf: 'center',
    backgroundColor: colors.bg,
    boxShadow: '0 0 32px rgba(15, 23, 42, 0.12)',
  },
});
