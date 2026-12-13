import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useMemo } from 'react';

import { buildHeaderOptions } from '@core/navigation/headerStyle';
import { useTheme } from '@core/theme';
import SaveSnapScreen from '../screens/SaveSnapScreen';
import SnapDetailScreen from '../screens/SnapDetailScreen';
import SnapsGridScreen from '../screens/SnapsGridScreen';
import type { SnapsStackParamList } from './types';

const Stack = createNativeStackNavigator<SnapsStackParamList>();

export default function SnapsNavigator() {
  const { colors } = useTheme();
  const screenOptions = useMemo(() => buildHeaderOptions(colors), [colors]);

  return (
    <Stack.Navigator screenOptions={screenOptions}>
      <Stack.Screen
        name="SnapsGrid"
        component={SnapsGridScreen}
        options={{ title: 'Snap Vault' }}
      />
      <Stack.Screen
        name="SaveSnap"
        component={SaveSnapScreen}
        options={({ route }) => ({
          title: route.params?.snapId ? 'Edit Screenshot / Photo' : 'Save Screenshot / Photo',
        })}
      />
      <Stack.Screen
        name="SnapDetail"
        component={SnapDetailScreen}
        options={{ title: 'Snap Details' }}
      />
    </Stack.Navigator>
  );
}
