import { Alert, Platform, ScrollView, Share, StyleSheet, View } from 'react-native';

import { clearAllPlaces } from '../../features/places/store/placesSlice';
import { buildGoogleMapsUrl } from '../../features/places/utils/maps';
import { AppButton, AppText, Card, Chip, useBottomInset } from '../components/ui';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { setMapApp, type MapAppPreference } from '../store/settingsSlice';
import { colors, spacing } from '../theme';

export default function SettingsScreen() {
  const dispatch = useAppDispatch();
  const bottomInset = useBottomInset();
  const mapApp = useAppSelector((s) => s.settings.mapApp);
  const places = useAppSelector((s) => s.places.items);

  const handleSelectMapApp = (pref: MapAppPreference) => {
    dispatch(setMapApp(pref));
  };

  const handleExportPlaces = async () => {
    if (places.length === 0) {
      Alert.alert('Nothing to export', 'Save at least one place first.');
      return;
    }

    const summary = places
      .map((p, idx) => {
        const parts = [
          `${idx + 1}. ${p.name} (${p.category})`,
          p.person ? `   Person: ${p.person}` : null,
          p.address ? `   Address: ${p.address}` : null,
          p.notes ? `   Notes: ${p.notes}` : null,
          `   Map: ${buildGoogleMapsUrl(p.latitude, p.longitude, p.name)}`,
        ].filter(Boolean);
        return parts.join('\n');
      })
      .join('\n\n');

    try {
      await Share.share({
        title: 'Daily Utility — Saved Places Backup',
        message: `My Saved Places (${places.length})\n\n${summary}`,
      });
    } catch {
      Alert.alert('Export cancelled', 'Could not open share sheet.');
    }
  };

  const handleClearPlaces = () => {
    if (places.length === 0) return;

    const doClear = () => dispatch(clearAllPlaces());

    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`Delete all ${places.length} saved places?`)) {
        doClear();
      }
      return;
    }

    Alert.alert(
      'Delete all saved places?',
      `This will permanently remove all ${places.length} saved places from this device.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete All', style: 'destructive', onPress: doClear },
      ],
    );
  };

  return (
    <ScrollView contentContainerStyle={[styles.container, { paddingBottom: bottomInset }]}>
      <Card style={styles.section}>
        <AppText bold size={16} color={colors.primaryDark}>
          Navigation App
        </AppText>
        <AppText size={13} color={colors.muted}>
          Choose how Saved Places opens directions when you tap Navigate.
        </AppText>
        <View style={styles.chipRow}>
          <Chip
            label="Google Maps"
            icon="google-maps"
            active={mapApp === 'google'}
            onPress={() => handleSelectMapApp('google')}
          />
          <Chip
            label="System Default"
            icon="map-outline"
            active={mapApp === 'system'}
            onPress={() => handleSelectMapApp('system')}
          />
        </View>
      </Card>

      <Card style={styles.section}>
        <AppText bold size={16} color={colors.primaryDark}>
          Saved Places Data
        </AppText>
        <AppText size={13} color={colors.muted}>
          All places are stored locally on your device ({places.length} saved). Share a text backup anytime.
        </AppText>
        <View style={styles.buttonStack}>
          <AppButton
            label="Export / Share Backup"
            icon="export-variant"
            variant="secondary"
            onPress={handleExportPlaces}
            disabled={places.length === 0}
          />
          <AppButton
            label="Clear All Saved Places"
            icon="trash-can-outline"
            variant="danger"
            onPress={handleClearPlaces}
            disabled={places.length === 0}
          />
        </View>
      </Card>

      <Card style={styles.section}>
        <AppText bold size={16} color={colors.primaryDark}>
          About Daily Utility
        </AppText>
        <AppText size={13} color={colors.muted}>
          Version 1.0.0 · Modular utility suite built with React Native & Expo.
        </AppText>
      </Card>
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
  section: { gap: spacing.sm },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: 4,
  },
  buttonStack: {
    gap: spacing.sm,
    marginTop: 4,
  },
});
