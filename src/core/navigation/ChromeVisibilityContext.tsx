import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Animated,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

type ChromeVisibilityContextValue = {
  visible: boolean;
  anim: Animated.Value;
  setChromeVisible: (next: boolean) => void;
  /** True when the floating tab dock is mounted on a top-level route. */
  dockVisible: boolean;
  setDockVisible: (next: boolean) => void;
};

const defaultAnim = new Animated.Value(1);
const ChromeVisibilityContext = createContext<ChromeVisibilityContextValue>({
  visible: true,
  anim: defaultAnim,
  setChromeVisible: () => {},
  dockVisible: false,
  setDockVisible: () => {},
});

/**
 * Coordinates smooth hide-on-scroll visibility for floating bottom chrome
 * (FloatingTabBar and FloatingActionButton) across top-level scrollable screens.
 */
export function ChromeVisibilityProvider({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(true);
  const [dockVisible, setDockVisible] = useState(false);
  const visibleRef = useRef(true);
  const anim = useRef(new Animated.Value(1)).current;

  const setChromeVisible = useCallback(
    (next: boolean) => {
      if (visibleRef.current === next) return;
      visibleRef.current = next;
      setVisible(next);
      Animated.timing(anim, {
        toValue: next ? 1 : 0,
        duration: 180,
        useNativeDriver: true,
      }).start();
    },
    [anim],
  );

  const value = useMemo(
    () => ({ visible, anim, setChromeVisible, dockVisible, setDockVisible }),
    [visible, anim, setChromeVisible, dockVisible],
  );

  return (
    <ChromeVisibilityContext.Provider value={value}>
      {children}
    </ChromeVisibilityContext.Provider>
  );
}

export function useChromeVisibility(): ChromeVisibilityContextValue {
  return useContext(ChromeVisibilityContext);
}

/**
 * Attach `{...hideOnScrollProps}` to any vertical ScrollView or FlatList to
 * automatically hide floating bottom chrome when scrolling down and reveal it
 * immediately when scrolling up or returning to the top.
 */
export function useHideOnScroll() {
  const { setChromeVisible } = useChromeVisibility();
  const lastYRef = useRef(0);

  useEffect(() => {
    setChromeVisible(true);
    return () => {
      setChromeVisible(true);
    };
  }, [setChromeVisible]);

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = event.nativeEvent.contentOffset.y;
      if (y <= 16) {
        lastYRef.current = Math.max(0, y);
        setChromeVisible(true);
        return;
      }

      const delta = y - lastYRef.current;
      if (Math.abs(delta) < 10) return;

      lastYRef.current = y;
      if (delta > 0 && y > 48) {
        setChromeVisible(false);
      } else if (delta < 0) {
        setChromeVisible(true);
      }
    },
    [setChromeVisible],
  );

  return { onScroll, scrollEventThrottle: 16 as const };
}
