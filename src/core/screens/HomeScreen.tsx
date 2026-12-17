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
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';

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

const TILE_TAGLINES: Record<string, string> = {
  places: 'Pin & navigate',
  scanner: 'Scan & export',
  snaps: 'Save screenshots',
  pdfreader: 'Read & sign',
};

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
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={[
        styles.scrollContent,
        { backgroundColor: colors.bg, paddingBottom: bottomInset + 84 },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      {/* Ambient Violet Backdrop: Adani OneApp gradient (Light) / District radial glow (Dark) */}
      <View style={isDark ? styles.darkGlowBackdrop : styles.lightHeroBackdrop} pointerEvents="none">
        {isDark ? (
          <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 400 320">
            <Defs>
              <RadialGradient id="districtGlow" cx="50%" cy="18%" r="72%">
                <Stop offset="0%" stopColor="#7C3AED" stopOpacity="0.58" />
                <Stop offset="48%" stopColor="#4C1D95" stopOpacity="0.32" />
                <Stop offset="100%" stopColor="#0B0A12" stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width="400" height="320" fill="url(#districtGlow)" />
          </Svg>
        ) : (
          <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 400 90">
            <Defs>
              <LinearGradient id="adaniHeader" x1="0%" y1="0%" x2="100%" y2="100%">
                <Stop offset="0%" stopColor="#6D28D9" />
                <Stop offset="55%" stopColor="#8B2FC9" />
                <Stop offset="100%" stopColor="#A21CAF" />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="400" height="90" fill="url(#adaniHeader)" />
            <Circle cx="360" cy="18" r="56" fill="#FFFFFF" fillOpacity="0.08" />
            <Circle cx="44" cy="76" r="42" fill="#FFFFFF" fillOpacity="0.06" />
          </Svg>
        )}
      </View>

      <View style={styles.container}>
        {/* Floating Overlapping Search Bar */}
        <View
          style={[
            styles.searchBar,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              shadowColor: '#000000',
            },
          ]}
        >
          <MaterialCommunityIcons name="magnify" size={20} color={colors.primary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search places, docs, snaps, PDFs..."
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
              <AppText size={11} bold color={colors.muted} style={styles.sectionLabel}>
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
            {/* 4 Flagship Utility Tiles */}
            <View style={styles.grid}>
              {SUB_APPS.map((app) => {
                const itemCount =
                  app.id === 'places'
                    ? places.items.length
                    : app.id === 'scanner'
                      ? documents.items.length
                      : app.id === 'snaps'
                        ? snaps.items.length
                        : app.id === 'pdfreader'
                          ? pdfFiles.items.length
                          : 0;
                const tileBg = isDark ? app.darkTintBg : app.tintBg;
                const tagline = TILE_TAGLINES[app.id] ?? app.description;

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
                    <Card
                      style={[
                        styles.tile,
                        isDark && styles.darkTile,
                      ]}
                    >
                      {itemCount > 0 ? (
                        <View style={[styles.countPill, { backgroundColor: app.tint }]}>
                          <AppText size={11} bold style={styles.countPillText}>
                            {itemCount}
                          </AppText>
                        </View>
                      ) : null}
                      <IconBadge icon={app.icon} color={app.tint} bg={tileBg} size={56} />
                      <View style={styles.tileTextGroup}>
                        <AppText bold size={16} color={colors.text} style={styles.tileTitle}>
                          {app.title}
                        </AppText>
                        <AppText
                          size={12}
                          color={colors.muted}
                          style={styles.tileSubtitle}
                          numberOfLines={1}
                        >
                          {tagline}
                        </AppText>
                      </View>
                    </Card>
                  </Pressable>
                );
              })}
            </View>

            {/* Recent Activity (only shown once user has saved items) */}
            {recentActivity.length > 0 ? (
              <View style={styles.sectionBlock}>
                <View style={styles.sectionHeader}>
                  <AppText size={11} bold color={colors.muted} style={styles.sectionLabel}>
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
                        <AppText bold size={14} color={colors.text} numberOfLines={1}>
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
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
  },
  lightHeroBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 62,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    overflow: 'hidden',
  },
  darkGlowBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 360,
  },
  container: {
    paddingHorizontal: spacing.md,
    paddingTop: 14,
    gap: spacing.md,
  },
  flex: { flex: 1 },
  pressed: { opacity: 0.88, transform: [{ scale: 0.98 }] },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 16,
    paddingVertical: Platform.OS === 'ios' ? 13 : 9,
    shadowOpacity: 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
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
    paddingHorizontal: 4,
  },
  sectionLabel: {
    letterSpacing: 1.1,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -spacing.xs,
    marginTop: 2,
  },
  cell: { padding: spacing.xs },
  tile: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    minHeight: 164,
    paddingVertical: 22,
    paddingHorizontal: 12,
    borderRadius: radius.xl,
    position: 'relative',
  },
  darkTile: {
    backgroundColor: 'rgba(23, 21, 36, 0.92)',
  },
  countPill: {
    position: 'absolute',
    top: 10,
    right: 10,
    minWidth: 24,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  countPillText: {
    color: '#FFFFFF',
    lineHeight: 11,
    includeFontPadding: false,
  },
  tileTextGroup: {
    alignItems: 'center',
    gap: 2,
  },
  tileTitle: {
    textAlign: 'center',
  },
  tileSubtitle: {
    textAlign: 'center',
  },
  listCard: {
    paddingVertical: 4,
    paddingHorizontal: 14,
    borderRadius: radius.xl,
  },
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
    borderRadius: radius.xl,
  },
});
