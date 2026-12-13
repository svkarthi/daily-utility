import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { SUB_APPS } from '../../features/registry';
import { AppText, Card, Chip, IconBadge, useBottomInset } from '../components/ui';
import type { RootStackParamList } from '../navigation/types';
import { useAppSelector } from '../store/hooks';
import { colors, radius, spacing } from '../theme';

export default function HomeScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const bottomInset = useBottomInset();
  const { width } = useWindowDimensions();
  const tileWidth = width >= 960 ? '25%' : width >= 640 ? '33.333%' : '50%';

  const placesCount = useAppSelector((s) => s.places.items.length);
  const favoritesCount = useAppSelector((s) => s.places.items.filter((p) => p.isFavorite).length);
  const latestPlace = useAppSelector((s) => s.places.items[0]);

  const liveBadge: Partial<Record<string, string>> = {
    places: placesCount === 0 ? 'Tap to pin a spot' : `${placesCount} ${placesCount === 1 ? 'place' : 'places'} saved`,
  };

  return (
    <ScrollView contentContainerStyle={[styles.container, { paddingBottom: bottomInset }]}>
      <Card variant="hero" style={styles.heroCard}>
        <View style={styles.heroTop}>
          <View style={styles.flex}>
            <AppText size={12} semibold color={colors.heroAccent}>
              YOUR UTILITY SUITE
            </AppText>
            <AppText bold size={22} color={colors.heroText}>
              Everyday Tools
            </AppText>
            <AppText size={13} color={colors.heroMuted} style={styles.heroSub}>
              All your daily micro-apps in one place — offline-first and fast.
            </AppText>
          </View>
          <View style={styles.heroIconWrap}>
            <MaterialCommunityIcons name="view-grid-outline" size={26} color={colors.heroAccent} />
          </View>
        </View>

        <View style={styles.quickActionRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => navigation.navigate('Places', { screen: 'SavePlace', params: {} })}
            style={({ pressed }) => [styles.primaryHeroBtn, pressed && styles.pressed]}
          >
            <MaterialCommunityIcons name="crosshairs-gps" size={18} color={colors.heroBg} />
            <AppText bold size={13} color={colors.heroBg}>
              Save Current Location
            </AppText>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => navigation.navigate('Places', { screen: 'PlacesList' })}
            style={({ pressed }) => [styles.secondaryHeroBtn, pressed && styles.pressed]}
          >
            <AppText semibold size={13} color={colors.heroText}>
              {placesCount} Saved{favoritesCount > 0 ? ` · ${favoritesCount} ★` : ''}
            </AppText>
          </Pressable>
        </View>

        {latestPlace ? (
          <Pressable
            onPress={() =>
              navigation.navigate('Places', {
                screen: 'PlaceDetail',
                params: { placeId: latestPlace.id },
              })
            }
            style={({ pressed }) => [styles.recentBanner, pressed && styles.pressed]}
          >
            <MaterialCommunityIcons name="history" size={16} color={colors.heroAccent} />
            <AppText size={12} color={colors.heroMuted} numberOfLines={1} style={styles.flex}>
              Last saved:{' '}
              <AppText size={12} bold color={colors.heroText}>
                {latestPlace.name}
              </AppText>
            </AppText>
            <MaterialCommunityIcons name="chevron-right" size={16} color={colors.heroAccent} />
          </Pressable>
        ) : null}
      </Card>

      <View style={styles.sectionHeader}>
        <AppText size={13} bold color={colors.muted}>
          APPS
        </AppText>
        <AppText size={12} color={colors.muted}>
          {SUB_APPS.filter((a) => a.route !== null).length} active
        </AppText>
      </View>

      <View style={styles.grid}>
        {SUB_APPS.map((app) => {
          const disabled = app.route === null;
          const badge = liveBadge[app.id];
          return (
            <Pressable
              key={app.id}
              accessibilityRole="button"
              accessibilityState={{ disabled }}
              disabled={disabled}
              onPress={() => app.route && navigation.navigate(app.route)}
              style={({ pressed }) => [styles.cell, { width: tileWidth }, pressed && styles.pressed]}
            >
              <Card style={[styles.tile, disabled && styles.disabled]}>
                <View style={styles.tileHead}>
                  <IconBadge icon={app.icon} color={app.tint} bg={app.tintBg} size={46} />
                  {!disabled ? (
                    <MaterialCommunityIcons name="chevron-right" size={18} color={colors.border} />
                  ) : null}
                </View>

                <AppText bold size={16} color={colors.primaryDark}>
                  {app.title}
                </AppText>
                <AppText size={12} color={colors.muted} numberOfLines={3} style={styles.flex}>
                  {app.description}
                </AppText>

                {badge ? (
                  <View style={[styles.tileBadge, { backgroundColor: app.tintBg }]}>
                    <AppText size={11} bold color={app.tint} numberOfLines={1}>
                      {badge}
                    </AppText>
                  </View>
                ) : null}

                {disabled ? <Chip label="Coming soon" color={colors.neutral} bg={colors.surface} /> : null}
              </Card>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: spacing.md,
    gap: spacing.md,
    backgroundColor: colors.bg,
    flexGrow: 1,
  },
  flex: { flex: 1 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  heroCard: { gap: spacing.md },
  heroTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  heroSub: { marginTop: 4, lineHeight: 18 },
  heroIconWrap: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.heroSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickActionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  primaryHeroBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  secondaryHeroBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.heroSurface,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  recentBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.heroSurface,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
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
  cell: {
    padding: spacing.xs,
  },
  tile: {
    gap: 6,
    minHeight: 184,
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
  disabled: { opacity: 0.62 },
});
