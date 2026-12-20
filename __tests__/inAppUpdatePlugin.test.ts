const plugin = require('../plugins/withAndroidInAppUpdate');

describe('withAndroidInAppUpdate config plugin', () => {
  it('adds Google Play app-update dependency to build.gradle idempotently', () => {
    const sampleGradle = `android {}\ndependencies {\n    implementation("com.facebook.react:react-android")\n}\n`;
    const once = plugin.addPlayUpdateDependency(sampleGradle);
    expect(once).toContain('implementation("com.google.android.play:app-update:2.1.0")');
    expect(plugin.addPlayUpdateDependency(once)).toBe(once);
  });

  it('injects Flexible In-App Update flow into MainActivity.kt idempotently', () => {
    const sampleKt = [
      'package com.svkarthi.dailyutility',
      '',
      'import android.os.Bundle',
      'import com.facebook.react.ReactActivity',
      '',
      'class MainActivity : ReactActivity() {',
      '  override fun onCreate(savedInstanceState: Bundle?) {',
      '    super.onCreate(null)',
      '  }',
      '}',
      '',
    ].join('\n');

    const once = plugin.addPlayUpdateToMainActivity(sampleKt);
    expect(once).toContain('import com.google.android.play.core.appupdate.AppUpdateManagerFactory');
    expect(once).toContain('AppUpdateType.FLEXIBLE');
    expect(once).toContain('super.onCreate(null)\n    checkForPlayUpdate()');
    expect(once).toContain('override fun onResume()');
    expect(once).toContain('override fun onDestroy()');
    expect(plugin.addPlayUpdateToMainActivity(once)).toBe(once);
  });
});
