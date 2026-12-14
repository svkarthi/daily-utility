import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useMemo } from 'react';

import { buildHeaderOptions } from '@core/navigation/headerStyle';
import { useTheme } from '@core/theme';
import PdfLibraryScreen from '../screens/PdfLibraryScreen';
import PdfViewerScreen from '../screens/PdfViewerScreen';
import type { PdfReaderStackParamList } from './types';

const Stack = createNativeStackNavigator<PdfReaderStackParamList>();

export default function PdfReaderNavigator() {
  const { colors } = useTheme();
  const screenOptions = useMemo(() => buildHeaderOptions(colors), [colors]);

  return (
    <Stack.Navigator screenOptions={screenOptions}>
      <Stack.Screen
        name="PdfLibrary"
        component={PdfLibraryScreen}
        options={{ title: 'PDF Reader' }}
      />
      <Stack.Screen
        name="PdfViewer"
        component={PdfViewerScreen}
        options={{ title: 'Reading PDF' }}
      />
    </Stack.Navigator>
  );
}
