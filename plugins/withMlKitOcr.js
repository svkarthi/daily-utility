const { withAndroidManifest } = require('expo/config-plugins');

const MLKIT_META_NAME = 'com.google.mlkit.vision.DEPENDENCIES';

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

function withMlKitOcr(config) {
  return withAndroidManifest(config, (cfg) => {
    cfg.modResults = addMlKitOcrMetaData(cfg.modResults);
    return cfg;
  });
}

withMlKitOcr.addMlKitOcrMetaData = addMlKitOcrMetaData;

module.exports = withMlKitOcr;
