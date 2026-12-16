import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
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
  const tileWidth = width >= 960 ? '25%' : '50%';

  const places = useAppSelector((s) => s.places);
  const documents = useAppSelector((s) => s.documents);
  const snaps = useAppSelector((s) => s.snaps);
  const pdfFiles = useAppSelector((s) => s.pdfFiles);
  const settings = useAppSelector((s) => s.settings);
  const rootState = useMemo(
    () => ({ settings, places, documents, snaps, pdfFiles }),
    [settings, places, documents, snaps, pdfFiles],
  );
  const [query, setQuery] = useState('');

  const recentActivity = useMemo(() => collectRecentActivity(rootState, 4), [rootState]);
  const searchHits = useMemo(() => runUniversalSearch(rootState, query), [rootState, query]);
  const isSearching = query.trim().length > 0;

  const navigateTarget = (target: PluginRouteTarget) => {
    if (target.route === 'Places') {
      navigation.navigate('Places', target.params);
    } else if (target.route === 'Scanner') {
      navigation.navigate('Scanner', target.params);
    } else if (target.route === 'Snaps') {
      navigation.navigate('Snaps', target.params);
    } else if (target.route === 'PdfReader') {
      navigation.navigate('PdfReader', target.params);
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
      {/* Compact Universal Search */}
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
          placeholder="Search all apps..."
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
              RESULTS ({searchHits.length})
            </AppText>
          </View>
          {searchHits.length === 0 ? (
            <Card style={styles.emptySearch}>
              <MaterialCommunityIcons name="magnify-close" size={26} color={colors.muted} />
              <AppText semibold size={14} color={colors.primaryDark}>
                No matches for “{query.trim()}”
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
                  <Chip
                    label={hit.pluginTitle}
                    color={hit.tint}
                    bg={isDark ? hit.darkTintBg : hit.tintBg}
                  />
                </Pressable>
              ))}
            </Card>
          )}
        </View>
      ) : (
        <>
          {/* Clean 4-App Launcher Grid */}
          <View style={styles.grid}>
            {SUB_APPS.map((app) => {
              const badge = app.getSummaryBadge?.(rootState) ?? null;
              const tileBg = isDark ? app.darkTintBg : app.tintBg;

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
                    styles.cell,
                    { width: tileWidth },
                    pressed && styles.pressed,
                  ]}
                >
                  <Card style={styles.tile}>
                    <View style={[styles.tileAccent, { backgroundColor: app.tint }]} />
                    <IconBadge icon={app.icon} color={app.tint} bg={tileBg} size={56} />
                    <AppText bold size={16} color={colors.primaryDark} style={styles.tileTitle}>
                      {app.title}
                    </AppText>
                    {badge ? (
                      <View style={[styles.tileBadge, { backgroundColor: tileBg }]}>
                        <AppText size={11} bold color={app.tint} numberOfLines={1}>
                          {badge}
                        </AppText>
                      </View>
                    ) : null}
                  </Card>
                </Pressable>
              );
            })}
          </View>

          {/* Recent Activity (only shown once user has saved items) */}
          {recentActivity.length > 0 ? (
            <View style={styles.sectionBlock}>
              <View style={styles.sectionHeader}>
                <AppText size={12} bold color={colors.muted}>
                  RECENT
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
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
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
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 164,
    paddingVertical: spacing.lg,
    overflow: 'hidden',
  },
  tileAccent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 3.5,
    opacity: 0.85,
  },
  tileTitle: {
    textAlign: 'center',
  },
  tileBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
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
