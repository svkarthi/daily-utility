const {
  withAppBuildGradle,
  withGradleProperties,
  withDangerousMod,
} = require('expo/config-plugins');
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
  // 1. Enable R8 code minification + resource shrinking in gradle.properties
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
    setProp('android.enableShrinkResourcesInReleaseBuilds', 'true');
    return cfg;
  });

  // 2. Compress native .so libraries & enable conditional ABI splits for APK builds
  config = withAppBuildGradle(config, (cfg) => {
    let contents = cfg.modResults.contents;

    // Add conditional ABI splits (active only when -PenableAbiSplits=true is passed,
    // so Play Store bundleRelease (.aab) continues working without conflict)
    if (!contents.includes('enableAbiSplits')) {
      const splitsBlock = `
    splits {
        abi {
            enable project.hasProperty("enableAbiSplits")
            reset()
            include "arm64-v8a", "armeabi-v7a"
            universalApk false
        }
    }
`;
      contents = contents.replace(/android\s*\{/, `android {\n${splitsBlock}`);
    }

    // Ensure native .so libraries are compressed inside the APK (useLegacyPackaging = true)
    if (!contents.includes('useLegacyPackaging')) {
      const packagingBlock = `
    packagingOptions {
        jniLibs {
            useLegacyPackaging = true
        }
    }
`;
      contents = contents.replace(/android\s*\{/, `android {\n${packagingBlock}`);
    }

    cfg.modResults.contents = contents;
    return cfg;
  });

  // 3. Append safe R8/ProGuard keep rules so native modules & ML Kit are never stripped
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
