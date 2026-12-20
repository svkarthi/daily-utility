const { withAppBuildGradle, withMainActivity } = require('expo/config-plugins');

const PLAY_APP_UPDATE_DEP = 'implementation("com.google.android.play:app-update:2.1.0")';

const KOTLIN_IMPORTS = [
  'import androidx.activity.result.ActivityResultLauncher',
  'import androidx.activity.result.IntentSenderRequest',
  'import androidx.activity.result.contract.ActivityResultContracts',
  'import com.google.android.play.core.appupdate.AppUpdateManager',
  'import com.google.android.play.core.appupdate.AppUpdateManagerFactory',
  'import com.google.android.play.core.appupdate.AppUpdateOptions',
  'import com.google.android.play.core.install.InstallStateUpdatedListener',
  'import com.google.android.play.core.install.model.AppUpdateType',
  'import com.google.android.play.core.install.model.InstallStatus',
  'import com.google.android.play.core.install.model.UpdateAvailability',
];

const KOTLIN_MEMBERS = `
  private var appUpdateManager: AppUpdateManager? = null
  private val appUpdateLauncher: ActivityResultLauncher<IntentSenderRequest> =
    registerForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { _ -> }
  private val appUpdateListener = InstallStateUpdatedListener { state ->
    if (state.installStatus() == InstallStatus.DOWNLOADED) {
      try {
        appUpdateManager?.completeUpdate()
      } catch (_: Throwable) {
      }
    }
  }

  private fun checkForPlayUpdate() {
    try {
      val manager = AppUpdateManagerFactory.create(this)
      appUpdateManager = manager
      manager.registerListener(appUpdateListener)
      manager.appUpdateInfo.addOnSuccessListener { info ->
        if (info.installStatus() == InstallStatus.DOWNLOADED) {
          manager.completeUpdate()
        } else if (
          info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE &&
          info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)
        ) {
          manager.startUpdateFlowForResult(
            info,
            appUpdateLauncher,
            AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build()
          )
        }
      }
    } catch (_: Throwable) {
      // Ignore on sideloaded builds or devices without Google Play Services.
    }
  }

  override fun onResume() {
    super.onResume()
    try {
      appUpdateManager?.appUpdateInfo?.addOnSuccessListener { info ->
        if (info.installStatus() == InstallStatus.DOWNLOADED) {
          appUpdateManager?.completeUpdate()
        }
      }
    } catch (_: Throwable) {
    }
  }

  override fun onDestroy() {
    try {
      appUpdateManager?.unregisterListener(appUpdateListener)
    } catch (_: Throwable) {
    }
    super.onDestroy()
  }
`;

/** Injects Google Play Core app-update dependency into android/app/build.gradle (idempotent). */
function addPlayUpdateDependency(buildGradle) {
  if (buildGradle.includes('com.google.android.play:app-update')) {
    return buildGradle;
  }
  return buildGradle.replace(/dependencies\s*\{/, `dependencies {\n    ${PLAY_APP_UPDATE_DEP}`);
}

/** Injects Google Play Flexible In-App Update flow into MainActivity.kt (idempotent). */
function addPlayUpdateToMainActivity(src) {
  if (src.includes('checkForPlayUpdate')) {
    return src;
  }

  let out = src;

  // 1. Add missing Kotlin imports right after the package declaration.
  const missingImports = KOTLIN_IMPORTS.filter((imp) => !out.includes(imp));
  if (missingImports.length > 0) {
    out = out.replace(/^(package [^\n]+\n)/m, `$1\n${missingImports.join('\n')}\n`);
  }

  // 2. Call checkForPlayUpdate() inside onCreate right after super.onCreate(...).
  out = out.replace(/(super\.onCreate\([^\n]*\))/, '$1\n    checkForPlayUpdate()');

  // 3. Add Play Update manager, launcher, listener, and lifecycle hooks inside MainActivity.
  out = out.replace(/(class MainActivity\s*:\s*ReactActivity\(\)\s*\{)/, `$1\n${KOTLIN_MEMBERS}`);

  return out;
}

/**
 * Adds a lightweight Google Play Flexible In-App Update check on Android launch.
 * Works on Internal / Closed (Alpha) testing tracks and Production releases;
 * silently ignored on sideloaded builds, emulators, iOS, and Web.
 */
function withAndroidInAppUpdate(config) {
  config = withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = addPlayUpdateDependency(cfg.modResults.contents);
    return cfg;
  });

  config = withMainActivity(config, (cfg) => {
    if (cfg.modResults.language === 'kt') {
      cfg.modResults.contents = addPlayUpdateToMainActivity(cfg.modResults.contents);
    }
    return cfg;
  });

  return config;
}

withAndroidInAppUpdate.addPlayUpdateDependency = addPlayUpdateDependency;
withAndroidInAppUpdate.addPlayUpdateToMainActivity = addPlayUpdateToMainActivity;

module.exports = withAndroidInAppUpdate;
