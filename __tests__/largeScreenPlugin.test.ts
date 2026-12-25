const plugin = require('../plugins/withLargeScreenSupport');

describe('withLargeScreenSupport config plugin', () => {
  it('removes MainActivity portrait lock and strips ML Kit scanner orientation restriction idempotently', () => {
    const manifest: { manifest: { $: Record<string, string>; application: any[] } } = {
      manifest: {
        $: {},
        application: [
          {
            $: {},
            activity: [
              {
                $: {
                  'android:name': '.MainActivity',
                  'android:screenOrientation': 'portrait',
                },
              },
            ],
          },
        ],
      },
    };

    plugin.applyLargeScreenManifestFixes(manifest);
    plugin.applyLargeScreenManifestFixes(manifest);

    expect(manifest.manifest.$['xmlns:tools']).toBe('http://schemas.android.com/tools');
    const app = manifest.manifest.application[0] as any;
    expect(app.$['android:resizeableActivity']).toBe('true');

    const mainAct = app.activity.find((a: any) => a.$['android:name'] === '.MainActivity');
    expect(mainAct.$['android:screenOrientation']).toBeUndefined();
    expect(mainAct.$['android:resizeableActivity']).toBe('true');

    const mlkitActs = app.activity.filter(
      (a: any) =>
        a.$['android:name'] ===
        'com.google.mlkit.vision.documentscanner.internal.GmsDocumentScanningDelegateActivity',
    );
    expect(mlkitActs).toHaveLength(1);
    expect(mlkitActs[0].$['tools:remove']).toBe('android:screenOrientation');
    expect(mlkitActs[0].$['tools:node']).toBe('merge');
  });
});
