import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useMemo } from 'react';

import { buildHeaderOptions } from '@core/navigation/headerStyle';
import { useTheme } from '@core/theme';
import DocumentDetailScreen from '../screens/DocumentDetailScreen';
import ScanEditorScreen from '../screens/ScanEditorScreen';
import ScannerListScreen from '../screens/ScannerListScreen';
import type { ScannerStackParamList } from './types';

const Stack = createNativeStackNavigator<ScannerStackParamList>();

export default function ScannerNavigator() {
  const { colors } = useTheme();
  const screenOptions = useMemo(() => buildHeaderOptions(colors), [colors]);

  return (
    <Stack.Navigator screenOptions={screenOptions}>
      <Stack.Screen
        name="ScannerList"
        component={ScannerListScreen}
        options={{ title: 'Doc Scanner' }}
      />
      <Stack.Screen
        name="ScanEditor"
        component={ScanEditorScreen}
        options={({ route }) => ({
          title: route.params?.documentId ? 'Edit Scan' : 'New Document Scan',
        })}
      />
      <Stack.Screen
        name="DocumentDetail"
        component={DocumentDetailScreen}
        options={{ title: 'Document' }}
      />
    </Stack.Navigator>
  );
}
