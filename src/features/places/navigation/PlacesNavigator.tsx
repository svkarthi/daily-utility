import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { headerStyle } from '@core/navigation/headerStyle';
import PlaceDetailScreen from '../screens/PlaceDetailScreen';
import PlacesListScreen from '../screens/PlacesListScreen';
import SavePlaceScreen from '../screens/SavePlaceScreen';
import type { PlacesStackParamList } from './types';

const Stack = createNativeStackNavigator<PlacesStackParamList>();

export default function PlacesNavigator() {
  return (
    <Stack.Navigator screenOptions={headerStyle}>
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
