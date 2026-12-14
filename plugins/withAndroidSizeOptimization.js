const { withGradleProperties, withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const EXTRA_PROGUARD_RULES = `
# Daily Utility — Keep native widgets, screenshot services, ML Kit & Expo modules
-keep class com.svkarthi.dailyutility.widget.** { *; }
-keep class com.svkarthi.dailyutility.screenshot.** { *; }
-keep class com.documentscanner.** { *; }
-keep class expo.modules.textextractor.** { *; }
-keep class com.google.mlkit.** { *; }
-keep class com.google.android.gms.mlkit.** { *; }
-dontwarn com.google.mlkit.**
-dontwarn org.bouncycastle.**
`;

function withAndroidSizeOptimization(config) {
  // 1. Enable R8 code minification + Expo's built-in compressed native libs (expo.useLegacyPackaging=true)
  // Keep shrinkResources=false so manifest-only resources (Quick Settings tile icon, widget XML,
  // accessibility XML) are never stripped or invalidated on MIUI / HyperOS / Android 14+.
  config = withGradleProperties(config, (cfg) => {
    const props = cfg.modResults;
    const setProp = (key, value) => {
      const existing = props.find((p) => p.type === 'property' && p.key === key);
      if (existing) {
        existing.value = value;
      } else {
        props.push({ type: 'property', key, value });
      }
    };
    setProp('android.enableMinifyInReleaseBuilds', 'true');
    setProp('android.enableShrinkResourcesInReleaseBuilds', 'false');
    setProp('expo.useLegacyPackaging', 'true');
    // Drop x86 / x86_64 emulator-only ABIs to cut native .so payload in half while supporting
    // 100% of real Android phones & tablets (both 64-bit arm64-v8a and 32-bit armeabi-v7a).
    setProp('reactNativeArchitectures', 'arm64-v8a,armeabi-v7a');
    return cfg;
  });

  // 2. Append safe R8/ProGuard keep rules so native modules & ML Kit are never stripped
  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const proguardPath = path.join(
        cfg.modRequest.platformProjectRoot,
        'app',
        'proguard-rules.pro',
      );
      if (fs.existsSync(proguardPath)) {
        const current = fs.readFileSync(proguardPath, 'utf8');
        if (!current.includes('com.svkarthi.dailyutility.widget')) {
          fs.writeFileSync(proguardPath, `${current}\n${EXTRA_PROGUARD_RULES}`, 'utf8');
        }
      }
      return cfg;
    },
  ]);

  return config;
}

module.exports = withAndroidSizeOptimization;
