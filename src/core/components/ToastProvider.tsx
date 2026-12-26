import { MaterialCommunityIcons } from '@expo/vector-icons';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useChromeVisibility } from '../navigation/ChromeVisibilityContext';
import { useTheme } from '../theme/ThemeProvider';
import { radius, spacing } from '../theme';
import { AppText } from './ui';

export type ToastTone = 'info' | 'success' | 'error';

type ToastMessage = {
  id: number;
  text: string;
  tone: ToastTone;
};

type ToastContextValue = {
  showToast: (text: string, tone?: ToastTone) => void;
};

const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
});

export function ToastProvider({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const { dockVisible } = useChromeVisibility();
  const dockClearance = dockVisible ? 72 : 0;
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(16)).current;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (text: string, tone: ToastTone = 'info') => {
      if (timerRef.current) clearTimeout(timerRef.current);
      setToast({ id: Date.now(), text, tone });
      opacity.setValue(0);
      translateY.setValue(16);

      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: 180,
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.timing(translateY, {
          toValue: 0,
          duration: 180,
          useNativeDriver: Platform.OS !== 'web',
        }),
      ]).start();

      timerRef.current = setTimeout(() => {
        Animated.timing(opacity, {
          toValue: 0,
          duration: 200,
          useNativeDriver: Platform.OS !== 'web',
        }).start(() => setToast(null));
      }, 2400);
    },
    [opacity, translateY],
  );

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const iconName =
    toast?.tone === 'success'
      ? 'check-circle'
      : toast?.tone === 'error'
        ? 'alert-circle'
        : 'information';

  const accentColor =
    toast?.tone === 'success'
      ? colors.success
      : toast?.tone === 'error'
        ? colors.danger
        : colors.primary;

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {toast ? (
        <View
          pointerEvents="none"
          style={[
            styles.host,
            { bottom: Math.max(bottom, spacing.md) + 12 + dockClearance },
          ]}
        >
          <Animated.View
            style={[
              styles.toast,
              {
                backgroundColor: colors.isDark ? '#1E293B' : '#0F172A',
                borderColor: colors.isDark ? colors.border : '#1E293B',
                opacity,
                transform: [{ translateY }],
              },
            ]}
          >
            <MaterialCommunityIcons name={iconName} size={18} color={accentColor} />
            <AppText size={13} semibold color="#FFFFFF" style={styles.text}>
              {toast.text}
            </AppText>
          </Animated.View>
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    alignItems: 'center',
    zIndex: 999,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: radius.pill,
    borderWidth: 1,
    maxWidth: 440,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  text: { flexShrink: 1 },
});
