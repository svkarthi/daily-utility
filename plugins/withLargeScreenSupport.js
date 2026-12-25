const { withAndroidManifest } = require('expo/config-plugins');

const MLKIT_SCANNER_ACTIVITY =
  'com.google.mlkit.vision.documentscanner.internal.GmsDocumentScanningDelegateActivity';

/**
 * Removes Android 16 large-screen / foldable orientation & resizability
 * restrictions flagged by Google Play Console:
 * 1. Strips android:screenOrientation from MainActivity (and sets resizeableActivity=true).
 * 2. Strips android:screenOrientation from Google ML Kit's bundled
 *    GmsDocumentScanningDelegateActivity via manifest merger tools:remove.
 */
function applyLargeScreenManifestFixes(manifest) {
  manifest.manifest.$ = manifest.manifest.$ || {};
  manifest.manifest.$['xmlns:tools'] =
    manifest.manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools';

  const app = manifest.manifest?.application?.[0];
  if (!app) return manifest;

  app.$ = app.$ || {};
  app.$['android:resizeableActivity'] = 'true';
  app.activity = app.activity || [];

  // Remove screenOrientation lock from MainActivity if present
  for (const act of app.activity) {
    if (act.$ && (act.$['android:name'] === '.MainActivity' || String(act.$['android:name']).endsWith('.MainActivity'))) {
      delete act.$['android:screenOrientation'];
      act.$['android:resizeableActivity'] = 'true';
    }
  }

  // Strip portrait lock from ML Kit's GmsDocumentScanningDelegateActivity via manifest merger
  const existingMlKit = app.activity.find(
    (act) => act.$ && act.$['android:name'] === MLKIT_SCANNER_ACTIVITY,
  );
  if (existingMlKit) {
    existingMlKit.$['tools:node'] = 'merge';
    existingMlKit.$['tools:remove'] = 'android:screenOrientation';
    delete existingMlKit.$['android:screenOrientation'];
  } else {
    app.activity.push({
      $: {
        'android:name': MLKIT_SCANNER_ACTIVITY,
        'tools:node': 'merge',
        'tools:remove': 'android:screenOrientation',
      },
    });
  }

  return manifest;
}

function withLargeScreenSupport(config) {
  return withAndroidManifest(config, (cfg) => {
    cfg.modResults = applyLargeScreenManifestFixes(cfg.modResults);
    return cfg;
  });
}

withLargeScreenSupport.applyLargeScreenManifestFixes = applyLargeScreenManifestFixes;

module.exports = withLargeScreenSupport;
