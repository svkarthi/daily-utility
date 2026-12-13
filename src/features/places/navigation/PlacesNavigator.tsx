import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useMemo } from 'react';

import { buildHeaderOptions } from '@core/navigation/headerStyle';
import { useTheme } from '@core/theme';
import PlaceDetailScreen from '../screens/PlaceDetailScreen';
import PlacesListScreen from '../screens/PlacesListScreen';
import SavePlaceScreen from '../screens/SavePlaceScreen';
import type { PlacesStackParamList } from './types';

const Stack = createNativeStackNavigator<PlacesStackParamList>();

export default function PlacesNavigator() {
  const { colors } = useTheme();
  const screenOptions = useMemo(() => buildHeaderOptions(colors), [colors]);

  return (
    <Stack.Navigator screenOptions={screenOptions}>
      <Stack.Screen
        name="PlacesList"
        component={PlacesListScreen}
        options={{ title: 'Saved Places' }}
      />
      <Stack.Screen
        name="SavePlace"
        component={SavePlaceScreen}
        options={({ route }) => ({
          title: route.params?.placeId ? 'Edit Place' : 'Save Current Location',
        })}
      />
      <Stack.Screen
        name="PlaceDetail"
        component={PlaceDetailScreen}
        options={{ title: 'Place Details' }}
      />
    </Stack.Navigator>
  );
}
