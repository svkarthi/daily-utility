import { Image, Platform, StyleSheet, View, type ImageStyle, type StyleProp } from 'react-native';

import { radius, useTheme } from '@core/theme';
import type { PageRotation, ScanFilter } from '../types';
import { getCssFilter } from '../utils/docUtils';

type PagePreviewImageProps = {
  uri: string;
  filter: ScanFilter;
  rotation: PageRotation;
  height?: number;
  style?: StyleProp<ImageStyle>;
};

export default function PagePreviewImage({
  uri,
  filter,
  rotation,
  height = 240,
  style,
}: PagePreviewImageProps) {
  const { colors } = useTheme();
  const cssFilter = getCssFilter(filter);

  // On web, apply crisp live CSS filter + rotation directly; on native, rotate via transform.
  const webFilterStyle =
    Platform.OS === 'web' && cssFilter !== 'none'
      ? ({ filter: cssFilter } as unknown as ImageStyle)
      : undefined;

  const rotateStyle: ImageStyle | undefined = rotation
    ? { transform: [{ rotate: `${rotation}deg` }] }
    : undefined;

  return (
    <View
      style={[
        styles.frame,
        { height, backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <Image
        source={{ uri }}
        resizeMode="contain"
        style={[styles.image, webFilterStyle, rotateStyle, style]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    borderRadius: radius.md,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
});
