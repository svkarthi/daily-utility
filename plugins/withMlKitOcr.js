const { withAndroidManifest, withAppBuildGradle } = require('expo/config-plugins');

const MLKIT_META_NAME = 'com.google.mlkit.vision.DEPENDENCIES';
const MLKIT_TEXT_DEP = 'com.google.android.gms:play-services-mlkit-text-recognition:19.0.1';

/**
 * Declares ML Kit OCR as an install-time Google Play dependency so the
 * on-device text recognition model is pre-downloaded with the app instead of
 * waiting/failing on first offline OCR run.
 */
function addMlKitOcrMetaData(manifest) {
  const app = manifest.manifest?.application?.[0];
  if (!app) return manifest;
  app['meta-data'] = app['meta-data'] || [];

  const existing = app['meta-data'].find(
    (item) => item.$ && item.$['android:name'] === MLKIT_META_NAME,
  );

  if (existing) {
    const current = String(existing.$['android:value'] || '');
    const tokens = current
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!tokens.includes('ocr')) {
      tokens.push('ocr');
      existing.$['android:value'] = tokens.join(',');
    }
  } else {
    app['meta-data'].push({
      $: {
        'android:name': MLKIT_META_NAME,
        'android:value': 'ocr',
      },
    });
  }

  return manifest;
}

function addMlKitGradleDependency(buildGradle) {
  if (
    buildGradle.includes('play-services-mlkit-text-recognition') ||
    buildGradle.includes('com.google.mlkit:text-recognition')
  ) {
    return buildGradle;
  }
  return buildGradle.replace(
    /dependencies\s*\{/,
    `dependencies {\n    implementation("${MLKIT_TEXT_DEP}")`,
  );
}

function withMlKitOcr(config) {
  config = withAndroidManifest(config, (cfg) => {
    cfg.modResults = addMlKitOcrMetaData(cfg.modResults);
    return cfg;
  });
  config = withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = addMlKitGradleDependency(cfg.modResults.contents);
    return cfg;
  });
  return config;
}

withMlKitOcr.addMlKitOcrMetaData = addMlKitOcrMetaData;
withMlKitOcr.addMlKitGradleDependency = addMlKitGradleDependency;

module.exports = withMlKitOcr;
