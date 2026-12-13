import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import {
  collectQuickActions,
  collectRecentActivity,
  runUniversalSearch,
  SUB_APPS,
} from '../../features/registry';
import { AppText, Card, Chip, IconBadge, useBottomInset } from '../components/ui';
import type { RootStackParamList } from '../navigation/types';
import type { PluginRouteTarget } from '../plugins/types';
import { useAppSelector } from '../store/hooks';
import { radius, spacing, useTheme } from '../theme';

export default function HomeScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors, isDark } = useTheme();
  const bottomInset = useBottomInset();
  const { width } = useWindowDimensions();
  const tileWidth = width >= 960 ? '25%' : width >= 640 ? '33.333%' : '50%';

  const rootState = useAppSelector((s) => s);
  const [query, setQuery] = useState('');

  const quickActions = useMemo(() => collectQuickActions(), []);
  const recentActivity = useMemo(() => collectRecentActivity(rootState, 4), [rootState]);
  const searchHits = useMemo(() => runUniversalSearch(rootState, query), [rootState, query]);
  const isSearching = query.trim().length > 0;

  const isCloudSignedIn = Boolean(rootState.settings.cloudSync.userEmail);
  const storageBadge = isCloudSignedIn
    ? 'Cloud Sync Ready'
    : rootState.places.storageEngine === 'sqlite'
      ? 'SQLite Offline-First'
      : 'Local Storage';

  const navigateTarget = (target: PluginRouteTarget) => {
    if (target.route === 'Places') {
      navigation.navigate('Places', target.params);
    } else if (target.route === 'Scanner') {
      navigation.navigate('Scanner', target.params);
    } else if (target.route === 'Snaps') {
      navigation.navigate('Snaps', target.params);
    } else {
      navigation.navigate('Settings');
    }
  };

  return (
    <ScrollView
      contentContainerStyle={[
        styles.container,
        { backgroundColor: colors.bg, paddingBottom: bottomInset },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      {/* Universal Suite Search Bar */}
      <View
        style={[
          styles.searchBar,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <MaterialCommunityIcons name="magnify" size={20} color={colors.muted} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search places, scans, screenshots, #tags or OCR text..."
          placeholderTextColor={colors.muted}
          style={[styles.searchInput, { color: colors.text }]}
          returnKeyType="search"
        />
        {isSearching ? (
          <Pressable onPress={() => setQuery('')} hitSlop={8}>
            <MaterialCommunityIcons name="close-circle" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>

      {isSearching ? (
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeader}>
            <AppText size={12} bold color={colors.muted}>
              SEARCH RESULTS
            </AppText>
            <AppText size={12} color={colors.muted}>
              {searchHits.length} found
            </AppText>
          </View>
          {searchHits.length === 0 ? (
            <Card style={styles.emptySearch}>
              <MaterialCommunityIcons name="magnify-close" size={28} color={colors.muted} />
              <AppText semibold size={14} color={colors.primaryDark}>
                No matches for “{query.trim()}”
              </AppText>
              <AppText size={12} color={colors.muted}>
                Try searching by place name, scanned PDF text, screenshot #tag, or person.
              </AppText>
            </Card>
          ) : (
            <Card style={styles.listCard}>
              {searchHits.map((hit, idx) => (
                <Pressable
                  key={hit.id}
                  onPress={() => navigateTarget(hit.target)}
                  style={({ pressed }) => [
                    styles.activityRow,
                    idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                    pressed && styles.pressed,
                  ]}
                >
                  <IconBadge
                    icon={hit.icon}
                    color={hit.tint}
                    bg={isDark ? hit.darkTintBg : hit.tintBg}
                    size={38}
                  />
                  <View style={styles.flex}>
                    <AppText bold size={14} color={colors.primaryDark} numberOfLines={1}>
                      {hit.title}
                    </AppText>
                    <AppText size={12} color={colors.muted} numberOfLines={1}>
                      {hit.subtitle}
                    </AppText>
                  </View>
                  <Chip label={hit.pluginTitle} color={hit.tint} bg={isDark ? hit.darkTintBg : hit.tintBg} />
                </Pressable>
              ))}
            </Card>
          )}
        </View>
      ) : (
        <>
          {/* Suite Hero */}
          <Card variant="hero" style={styles.heroCard}>
            <View style={styles.heroTop}>
              <View style={styles.flex}>
                <View style={styles.eyebrowRow}>
                  <AppText size={11} bold color={colors.heroAccent}>
                    DAILY UTILITY SUITE
                  </AppText>
                  <View style={[styles.statusPill, { backgroundColor: colors.heroSurface }]}>
                    <View style={[styles.statusDot, { backgroundColor: colors.success }]} />
                    <AppText size={10} semibold color={colors.heroText}>
                      {storageBadge}
                    </AppText>
                  </View>
                </View>
                <AppText bold size={22} color={colors.heroText} style={styles.heroTitle}>
                  Everyday Tools
                </AppText>
                <AppText size={13} color={colors.heroMuted} style={styles.heroSub}>
                  Modular micro-apps designed for speed, offline reliability, and zero clutter.
                </AppText>
              </View>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.quickActionRow}
            >
              {quickActions.map((action) => (
                <Pressable
                  key={action.id}
                  accessibilityRole="button"
                  onPress={() => navigateTarget(action.target)}
                  style={({ pressed }) => [
                    styles.heroBtn,
                    action.primary
                      ? { backgroundColor: '#FFFFFF' }
                      : { backgroundColor: colors.heroSurface },
                    pressed && styles.pressed,
                  ]}
                >
                  <MaterialCommunityIcons
                    name={action.icon}
                    size={17}
                    color={action.primary ? colors.heroBg : colors.heroText}
                  />
                  <AppText
                    bold={action.primary}
                    semibold={!action.primary}
                    size={13}
                    color={action.primary ? colors.heroBg : colors.heroText}
                  >
                    {action.label}
                  </AppText>
                </Pressable>
              ))}
            </ScrollView>
          </Card>

          {/* Registered Sub-Apps Grid */}
          <View style={styles.sectionHeader}>
            <AppText size={12} bold color={colors.muted}>
              YOUR APPS
            </AppText>
            <AppText size={12} color={colors.muted}>
              {SUB_APPS.filter((a) => a.route !== null).length} active
            </AppText>
          </View>

          <View style={styles.grid}>
            {SUB_APPS.map((app) => {
              const disabled = app.route === null;
              const badge = app.getSummaryBadge?.(rootState) ?? null;
              const tileBg = isDark ? app.darkTintBg : app.tintBg;

              return (
                <Pressable
                  key={app.id}
                  accessibilityRole="button"
                  accessibilityState={{ disabled }}
                  disabled={disabled}
                  onPress={() => app.route && navigation.navigate(app.route)}
                  style={({ pressed }) => [
                    styles.cell,
                    { width: tileWidth },
                    pressed && styles.pressed,
                  ]}
                >
                  <Card style={[styles.tile, disabled && styles.disabled]}>
                    <View style={styles.tileHead}>
                      <IconBadge icon={app.icon} color={app.tint} bg={tileBg} size={46} />
                      {!disabled ? (
                        <MaterialCommunityIcons
                          name="chevron-right"
                          size={18}
                          color={colors.border}
                        />
                      ) : null}
                    </View>

                    <AppText bold size={16} color={colors.primaryDark}>
                      {app.title}
                    </AppText>
                    <AppText size={12} color={colors.muted} numberOfLines={3} style={styles.flex}>
                      {app.description}
                    </AppText>

                    {badge ? (
                      <View style={[styles.tileBadge, { backgroundColor: tileBg }]}>
                        <AppText size={11} bold color={app.tint} numberOfLines={1}>
                          {badge}
                        </AppText>
                      </View>
                    ) : null}

                    {disabled ? (
                      <Chip label="Coming soon" color={colors.neutral} bg={colors.surface} />
                    ) : null}
                  </Card>
                </Pressable>
              );
            })}
          </View>

          {/* Unified Recent Activity across all Sub-Apps */}
          {recentActivity.length > 0 ? (
            <View style={styles.sectionBlock}>
              <View style={styles.sectionHeader}>
                <AppText size={12} bold color={colors.muted}>
                  RECENT ACTIVITY
                </AppText>
                <AppText size={12} color={colors.muted}>
                  Across all apps
                </AppText>
              </View>
              <Card style={styles.listCard}>
                {recentActivity.map((item, idx) => (
                  <Pressable
                    key={item.id}
                    onPress={() => navigateTarget(item.target)}
                    style={({ pressed }) => [
                      styles.activityRow,
                      idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                      pressed && styles.pressed,
                    ]}
                  >
                    <IconBadge
                      icon={item.icon}
                      color={item.tint}
                      bg={isDark ? item.darkTintBg : item.tintBg}
                      size={38}
                    />
                    <View style={styles.flex}>
                      <AppText bold size={14} color={colors.primaryDark} numberOfLines={1}>
                        {item.title}
                      </AppText>
                      <AppText size={12} color={colors.muted} numberOfLines={1}>
                        {item.subtitle}
                      </AppText>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={18} color={colors.muted} />
                  </Pressable>
                ))}
              </Card>
            </View>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: spacing.md,
    gap: spacing.md,
    flexGrow: 1,
  },
  flex: { flex: 1 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 12 : 7,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
  },
  heroCard: { gap: spacing.md },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  heroTitle: { marginTop: 4 },
  heroSub: { marginTop: 4, lineHeight: 19 },
  quickActionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingVertical: 2,
  },
  heroBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  sectionBlock: { gap: spacing.sm },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -spacing.xs,
  },
  cell: { padding: spacing.xs },
  tile: {
    gap: 6,
    minHeight: 186,
    justifyContent: 'flex-start',
  },
  tileHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tileBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
    marginTop: 4,
  },
  disabled: { opacity: 0.6 },
  listCard: { paddingVertical: 4, paddingHorizontal: 12 },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  emptySearch: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: spacing.lg,
  },
});
