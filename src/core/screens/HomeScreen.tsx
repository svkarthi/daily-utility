import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useState } from 'react';
import {
  AppState,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import {
  collectRecentActivity,
  runUniversalSearch,
  SUB_APPS,
} from '../../features/registry';
import { ListLoadingState } from '../components/ListLoadingState';
import { RateAppPrompt } from '../components/RateAppPrompt';
import {
  AppText,
  Card,
  Chip,
  IconBadge,
  type IconName,
  useBottomInset,
} from '../components/ui';
import { useHideOnScroll } from '../navigation/ChromeVisibilityContext';
import type { RootStackParamList } from '../navigation/types';
import type { PluginRouteTarget, SubAppPlugin } from '../plugins/types';
import { useAppSelector } from '../store/hooks';
import { radius, spacing, useTheme } from '../theme';
import {
  dismissReviewPromptForever,
  openStoreReview,
  recordLaunchAndShouldPrompt,
  snoozeReviewPrompt,
} from '../utils/reviewPrompt';

const RECENT_PREVIEW_COUNT = 4;
const RECENT_FETCH_LIMIT = 12;

function formatToolStatus(unit: SubAppPlugin['itemUnit'], count: number) {
  if (!unit) return count === 0 ? 'Empty' : `${count}`;
  if (count === 0) return `No ${unit.many}`;
  return `${count} ${count === 1 ? unit.one : unit.many}`;
}

function formatRelativeTime(timestamp: string, nowMs: number) {
  const then = new Date(timestamp).getTime();
  if (Number.isNaN(then)) return '';
  const diff = Math.max(0, nowMs - then);
  if (diff < 60_000) return 'Just now';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  return new Date(then).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

type ActivityArtworkProps = {
  uri?: string;
  icon: IconName;
  tint: string;
  tintBg: string;
  size?: number;
};

/** Shows a real image thumbnail when available, falling back to a pastel icon tile. */
function ActivityArtwork({ uri, icon, tint, tintBg, size = 44 }: ActivityArtworkProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  if (uri && !failed) {
    return (
      <Image
        source={{ uri }}
        resizeMode="cover"
        onError={() => setFailed(true)}
        style={[
          styles.artwork,
          { width: size, height: size, borderRadius: radius.md, backgroundColor: tintBg },
        ]}
      />
    );
  }

  return <IconBadge icon={icon} color={tint} bg={tintBg} size={size} />;
}

export default function HomeScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors, isDark } = useTheme();
  const bottomInset = useBottomInset(88);
  const hideOnScroll = useHideOnScroll();
  const { width, fontScale } = useWindowDimensions();
  const useCompactDockLabels = width / Math.max(1, fontScale) < 360;

  const places = useAppSelector((s) => s.places);
  const documents = useAppSelector((s) => s.documents);
  const snaps = useAppSelector((s) => s.snaps);
  const pdfFiles = useAppSelector((s) => s.pdfFiles);
  const settings = useAppSelector((s) => s.settings);
  const hydrated =
    places.hydrated && documents.hydrated && snaps.hydrated && pdfFiles.hydrated;
  const rootState = useMemo(
    () => ({ settings, places, documents, snaps, pdfFiles }),
    [settings, places, documents, snaps, pdfFiles],
  );
  const [query, setQuery] = useState('');
  const [recentExpanded, setRecentExpanded] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [ratePromptVisible, setRatePromptVisible] = useState(false);

  useEffect(() => {
    let active = true;
    void recordLaunchAndShouldPrompt().then((show) => {
      if (active && show) setRatePromptVisible(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const unsubFocus = navigation.addListener?.('focus', () => setNowMs(Date.now()));
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setNowMs(Date.now());
    });
    return () => {
      unsubFocus?.();
      sub.remove();
    };
  }, [navigation]);

  const allRecent = useMemo(() => collectRecentActivity(rootState, RECENT_FETCH_LIMIT), [rootState]);
  const recentActivity = recentExpanded ? allRecent : allRecent.slice(0, RECENT_PREVIEW_COUNT);
  const hasMoreRecent = allRecent.length > RECENT_PREVIEW_COUNT;

  const searchHits = useMemo(() => runUniversalSearch(rootState, query), [rootState, query]);
  const isSearching = query.trim().length > 0;

  const navigateTarget = (target: PluginRouteTarget) => {
    if (target.params !== undefined) {
      (navigation.navigate as (route: string, params?: unknown) => void)(
        target.route,
        target.params,
      );
    } else {
      (navigation.navigate as (route: string) => void)(target.route);
    }
  };

  return (
    <ScrollView
      {...hideOnScroll}
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={[
        styles.scrollContent,
        { backgroundColor: colors.bg, paddingBottom: bottomInset },
      ]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.container}>
        {/* Calm, flat search field */}
        <View
          style={[
            styles.searchBar,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <MaterialCommunityIcons name="magnify" size={19} color={colors.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search your saved items..."
            placeholderTextColor={colors.muted}
            style={[styles.searchInput, { color: colors.text }]}
            returnKeyType="search"
          />
          {isSearching ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              onPress={() => setQuery('')}
              hitSlop={8}
            >
              <MaterialCommunityIcons name="close-circle" size={18} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>

        {isSearching ? (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeader}>
              <AppText size={10.5} semibold color={colors.muted} style={styles.sectionLabel}>
                RESULTS ({searchHits.length})
              </AppText>
            </View>
            {searchHits.length === 0 ? (
              <Card style={styles.emptySearch}>
                <MaterialCommunityIcons name="magnify-close" size={26} color={colors.muted} />
                <AppText semibold size={14} color={colors.text}>
                  No matches for “{query.trim()}”
                </AppText>
              </Card>
            ) : (
              <Card style={styles.listCard}>
                {searchHits.map((hit, idx) => (
                  <View key={hit.id}>
                    {idx > 0 ? (
                      <View style={[styles.divider, { backgroundColor: colors.border }]} />
                    ) : null}
                    <Pressable
                      onPress={() => navigateTarget(hit.target)}
                      style={({ pressed }) => [styles.activityRow, pressed && styles.pressedRow]}
                    >
                      <ActivityArtwork
                        uri={hit.thumbnailUri}
                        icon={hit.icon}
                        tint={hit.tint}
                        tintBg={isDark ? hit.darkTintBg : hit.tintBg}
                      />
                      <View style={styles.flex}>
                        <AppText bold size={14.5} color={colors.text} numberOfLines={1}>
                          {hit.title}
                        </AppText>
                        <AppText
                          size={11.5}
                          color={colors.muted}
                          numberOfLines={1}
                          style={styles.activityMeta}
                        >
                          {hit.subtitle}
                        </AppText>
                      </View>
                      <Chip
                        label={hit.pluginTitle}
                        color={hit.tint}
                        bg={isDark ? hit.darkTintBg : hit.tintBg}
                      />
                    </Pressable>
                  </View>
                ))}
              </Card>
            )}
          </View>
        ) : (
          <>
            {/* Sub-app launcher dock */}
            <View style={styles.sectionBlock}>
              <View style={styles.sectionHeader}>
                <AppText size={10.5} semibold color={colors.muted} style={styles.sectionLabel}>
                  QUICK ACCESS
                </AppText>
              </View>
              <Card style={styles.toolDock}>
                {SUB_APPS.map((app) => {
                  const tileBg = isDark ? app.darkTintBg : app.tintBg;
                  const count = app.getCount?.(rootState) ?? 0;

                  return (
                    <Pressable
                      key={app.id}
                      accessibilityRole="button"
                      onPress={() => {
                        if (Platform.OS !== 'web') {
                          void Haptics.selectionAsync();
                        }
                        if (app.route) navigation.navigate(app.route);
                      }}
                      style={({ pressed }) => [
                        styles.toolItem,
                        pressed && styles.pressedTool,
                      ]}
                    >
                      <IconBadge icon={app.icon} color={app.tint} bg={tileBg} size={46} />
                      <AppText
                        semibold
                        size={11.5}
                        color={colors.text}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.85}
                        style={styles.toolLabel}
                      >
                        {useCompactDockLabels ? (app.shortTitle ?? app.title) : app.title}
                      </AppText>
                      <AppText
                        medium
                        size={10}
                        color={colors.muted}
                        numberOfLines={1}
                        style={styles.toolStatus}
                      >
                        {formatToolStatus(app.itemUnit, count)}
                      </AppText>
                    </Pressable>
                  );
                })}
              </Card>
            </View>

            {/* Recent Activity */}
            <View style={styles.sectionBlock}>
              <View style={styles.sectionHeader}>
                <AppText size={10.5} semibold color={colors.muted} style={styles.sectionLabel}>
                  RECENT
                </AppText>
                {hasMoreRecent ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setRecentExpanded((prev) => !prev)}
                    hitSlop={8}
                    style={({ pressed }) => pressed && styles.pressedRow}
                  >
                    <AppText size={12} semibold color={colors.primary}>
                      {recentExpanded ? 'Show less' : 'See all'}
                    </AppText>
                  </Pressable>
                ) : null}
              </View>
              {recentActivity.length > 0 ? (
                <Card style={styles.listCard}>
                  {recentActivity.map((item, idx) => {
                    const relativeTime = formatRelativeTime(item.timestamp, nowMs);
                    const meta = [item.subtitle, relativeTime].filter(Boolean).join(' · ');
                    return (
                      <View key={item.id}>
                        {idx > 0 ? (
                          <View style={[styles.divider, { backgroundColor: colors.border }]} />
                        ) : null}
                        <Pressable
                          onPress={() => navigateTarget(item.target)}
                          style={({ pressed }) => [
                            styles.activityRow,
                            pressed && styles.pressedRow,
                          ]}
                        >
                          <ActivityArtwork
                            uri={item.thumbnailUri}
                            icon={item.icon}
                            tint={item.tint}
                            tintBg={isDark ? item.darkTintBg : item.tintBg}
                          />
                          <View style={styles.flex}>
                            <AppText bold size={14.5} color={colors.text} numberOfLines={1}>
                              {item.title}
                            </AppText>
                            <AppText
                              size={11.5}
                              color={colors.muted}
                              numberOfLines={1}
                              style={styles.activityMeta}
                            >
                              {meta}
                            </AppText>
                          </View>
                          <MaterialCommunityIcons
                            name="chevron-right"
                            size={18}
                            color={colors.muted}
                          />
                        </Pressable>
                      </View>
                    );
                  })}
                </Card>
              ) : !hydrated ? (
                <ListLoadingState rows={2} />
              ) : (
                <Card style={styles.emptyRecent}>
                  <IconBadge
                    icon="clock-outline"
                    color={colors.muted}
                    bg={isDark ? '#262238' : '#F2F0F7'}
                    size={40}
                  />
                  <View style={styles.flex}>
                    <AppText semibold size={13.5} color={colors.text}>
                      No recent items yet
                    </AppText>
                    <AppText size={12} color={colors.muted} style={styles.activityMeta}>
                      Your saved places, scans, snaps, and PDFs will appear here.
                    </AppText>
                  </View>
                </Card>
              )}
            </View>
          </>
        )}
      </View>
      <RateAppPrompt
        visible={ratePromptVisible}
        onRate={() => {
          setRatePromptVisible(false);
          void openStoreReview();
        }}
        onLater={() => {
          setRatePromptVisible(false);
          void snoozeReviewPrompt();
        }}
        onNever={() => {
          setRatePromptVisible(false);
          void dismissReviewPromptForever();
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
  },
  container: {
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    paddingHorizontal: spacing.md,
    paddingTop: 14,
    gap: spacing.md,
  },
  flex: { flex: 1 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: Platform.OS === 'ios' ? 10 : 6,
  },
  sectionBlock: { gap: spacing.sm },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    minHeight: 20,
  },
  sectionLabel: {
    letterSpacing: 0.8,
  },
  toolDock: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 14,
    paddingHorizontal: 4,
    borderRadius: 20,
  },
  toolItem: {
    flex: 1,
    alignItems: 'center',
    minWidth: 0,
    paddingHorizontal: 2,
    borderRadius: 14,
  },
  toolLabel: {
    marginTop: 8,
    letterSpacing: -0.15,
  },
  toolStatus: {
    marginTop: 2,
  },
  listCard: {
    paddingVertical: 2,
    paddingHorizontal: 14,
    borderRadius: 18,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 56,
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
  },
  activityMeta: {
    marginTop: 2,
    lineHeight: 15,
  },
  artwork: {
    overflow: 'hidden',
  },
  emptySearch: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: spacing.lg,
    borderRadius: 18,
  },
  emptyRecent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 18,
  },
  pressedRow: { opacity: 0.7 },
  pressedTool: { opacity: 0.7 },
});
