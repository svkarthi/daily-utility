const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const ICON_DRAWABLE_XML = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFF"
        android:pathData="M4,4h4v2H6v2H4V4M16,4h4v4h-2V6h-2V4M4,16h2v2h2v2H4v-4M18,16h2v4h-4v-2h2v-2M9,8h6a2,2 0 0,1 2,2v4a2,2 0 0,1 -2,2H9a2,2 0 0,1 -2,-2v-4a2,2 0 0,1 2,-2m0,2v4h6v-4H9z" />
</vector>
`;

const ACCESSIBILITY_CONFIG_XML = `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:canTakeScreenshot="true"
    android:description="@string/daily_utility_a11y_desc"
    android:notificationTimeout="100" />
`;

const STRINGS_XML = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="daily_utility_a11y_desc">Allows the Daily Utility Snap Screenshot tile to capture instant 1-tap screenshots directly into Snap Vault without asking to record or cast.</string>
</resources>
`;

function buildAccessibilityServiceKt(pkg) {
  return `package ${pkg}.screenshot

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import java.io.File
import java.io.FileOutputStream

class QuickScreenshotAccessibilityService : AccessibilityService() {
    companion object {
        @Volatile
        var instance: QuickScreenshotAccessibilityService? = null
            private set
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onUnbind(intent: Intent?): Boolean {
        instance = null
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        instance = null
        super.onDestroy()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Not used — service only performs on-demand screenshots when user taps the tile.
    }

    override fun onInterrupt() {
        // No-op
    }

    fun captureInstantScreenshot() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return

        // Dismiss the Quick Settings shade first so we capture the app underneath
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            performGlobalAction(GLOBAL_ACTION_DISMISS_NOTIFICATION_SHADE)
        } else {
            performGlobalAction(GLOBAL_ACTION_BACK)
        }

        Handler(Looper.getMainLooper()).postDelayed({
            try {
                takeScreenshot(
                    Display.DEFAULT_DISPLAY,
                    mainExecutor,
                    object : TakeScreenshotCallback {
                        override fun onSuccess(screenshot: ScreenshotResult) {
                            try {
                                val hwBuffer = screenshot.hardwareBuffer
                                val colorSpace = screenshot.colorSpace
                                val hwBitmap = Bitmap.wrapHardwareBuffer(hwBuffer, colorSpace)
                                val softBitmap = hwBitmap?.copy(Bitmap.Config.ARGB_8888, false)
                                hwBitmap?.recycle()
                                hwBuffer.close()

                                if (softBitmap == null) return

                                val outDir = File(filesDir, "snap-vault").apply { mkdirs() }
                                val outFile = File(outDir, "capture_\${System.currentTimeMillis()}.png")
                                FileOutputStream(outFile).use { fos ->
                                    softBitmap.compress(Bitmap.CompressFormat.PNG, 95, fos)
                                }
                                softBitmap.recycle()

                                val fileUri = Uri.fromFile(outFile).toString()
                                val deepLink = Uri.parse(
                                    "dailyutility://snaps/new?uri=\${Uri.encode(fileUri)}"
                                )
                                val launch = Intent(Intent.ACTION_VIEW, deepLink).apply {
                                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                                }
                                startActivity(launch)
                            } catch (_: Exception) {
                                // Ignore unexpected file/bitmap errors
                            }
                        }

                        override fun onFailure(errorCode: Int) {
                            // No-op
                        }
                    }
                )
            } catch (_: Exception) {
                // No-op
            }
        }, 420)
    }
}
`;
}

function buildQuickScreenshotTileKt(pkg) {
  return `package ${pkg}.screenshot

import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

class QuickScreenshotTileService : TileService() {
    override fun onStartListening() {
        super.onStartListening()
        qsTile?.let { tile ->
            tile.state = Tile.STATE_INACTIVE
            tile.label = "Snap Screenshot"
            tile.updateTile()
        }
    }

    override fun onClick() {
        super.onClick()
        // If user enabled the zero-popup Accessibility service, snap instantly with zero dialogs!
        val a11y = QuickScreenshotAccessibilityService.instance
        if (a11y != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            a11y.captureInstantScreenshot()
            return
        }

        // Fallback: standard MediaProjection capture (defaulted to Entire Screen on Android 14+)
        val intent = Intent(this, ScreenshotCaptureActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            val pi = PendingIntent.getActivity(
                this,
                1001,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            startActivityAndCollapse(pi)
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(intent)
        }
    }
}
`;
}

function buildScreenshotCaptureActivityKt(pkg) {
  return `package ${pkg}.screenshot

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle

class ScreenshotCaptureActivity : Activity() {
    companion object {
        private const val REQUEST_MEDIA_PROJECTION = 4401
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        val captureIntent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            mgr.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay())
        } else {
            mgr.createScreenCaptureIntent()
        }
        @Suppress("DEPRECATION")
        startActivityForResult(captureIntent, REQUEST_MEDIA_PROJECTION)
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQUEST_MEDIA_PROJECTION && resultCode == RESULT_OK && data != null) {
            val svc = Intent(this, ScreenshotCaptureService::class.java).apply {
                putExtra(ScreenshotCaptureService.EXTRA_RESULT_CODE, resultCode)
                putExtra(ScreenshotCaptureService.EXTRA_DATA, data)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svc)
            } else {
                startService(svc)
            }
        }
        finish()
    }
}
`;
}

function buildScreenshotCaptureServiceKt(pkg) {
  return `package ${pkg}.screenshot

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import java.io.File
import java.io.FileOutputStream

class ScreenshotCaptureService : Service() {
    companion object {
        const val EXTRA_RESULT_CODE = "result_code"
        const val EXTRA_DATA = "result_data"
        private const val CHANNEL_ID = "daily_utility_screenshot"
        private const val NOTIF_ID = 4402
    }

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var captured = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startCaptureForeground()

        val resultCode = intent?.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED)
            ?: Activity.RESULT_CANCELED
        @Suppress("DEPRECATION")
        val data: Intent? = intent?.getParcelableExtra(EXTRA_DATA)

        if (resultCode != Activity.RESULT_OK || data == null) {
            cleanupAndStop()
            return START_NOT_STICKY
        }

        Handler(Looper.getMainLooper()).postDelayed({
            captureScreen(resultCode, data)
        }, 420)

        return START_NOT_STICKY
    }

    private fun startCaptureForeground() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val ch = NotificationChannel(
                CHANNEL_ID,
                "Screenshot Capture",
                NotificationManager.IMPORTANCE_LOW
            )
            nm.createNotificationChannel(ch)
        }

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        val notif = builder
            .setContentTitle("Daily Utility")
            .setContentText("Capturing screenshot for Snap Vault...")
            .setSmallIcon(android.R.drawable.ic_menu_camera)
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
        } else {
            startForeground(NOTIF_ID, notif)
        }
    }

    private fun captureScreen(resultCode: Int, data: Intent) {
        try {
            val metrics = resources.displayMetrics
            val width = metrics.widthPixels.coerceAtLeast(720)
            val height = metrics.heightPixels.coerceAtLeast(1280)
            val density = metrics.densityDpi

            val mgr = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
            val projection = mgr.getMediaProjection(resultCode, data) ?: run {
                cleanupAndStop()
                return
            }
            mediaProjection = projection

            val handler = Handler(Looper.getMainLooper())
            projection.registerCallback(object : MediaProjection.Callback() {
                override fun onStop() {
                    cleanupAndStop()
                }
            }, handler)

            val reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
            imageReader = reader

            reader.setOnImageAvailableListener({ r ->
                if (captured) return@setOnImageAvailableListener
                val img = r.acquireLatestImage() ?: return@setOnImageAvailableListener
                captured = true
                try {
                    val plane = img.planes[0]
                    val buffer = plane.buffer
                    val pixelStride = plane.pixelStride
                    val rowStride = plane.rowStride
                    val rowPadding = rowStride - pixelStride * width

                    val rawBmp = Bitmap.createBitmap(
                        width + rowPadding / pixelStride,
                        height,
                        Bitmap.Config.ARGB_8888
                    )
                    rawBmp.copyPixelsFromBuffer(buffer)
                    val cropped = Bitmap.createBitmap(rawBmp, 0, 0, width, height)
                    rawBmp.recycle()

                    val outDir = File(filesDir, "snap-vault").apply { mkdirs() }
                    val outFile = File(outDir, "capture_\${System.currentTimeMillis()}.png")
                    FileOutputStream(outFile).use { fos ->
                        cropped.compress(Bitmap.CompressFormat.PNG, 95, fos)
                    }
                    cropped.recycle()

                    val fileUri = Uri.fromFile(outFile).toString()
                    val deepLink = Uri.parse(
                        "dailyutility://snaps/new?uri=\${Uri.encode(fileUri)}"
                    )
                    val launch = Intent(Intent.ACTION_VIEW, deepLink).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                    }
                    startActivity(launch)
                } catch (_: Exception) {
                    // Fail gracefully without crashing system service
                } finally {
                    img.close()
                    cleanupAndStop()
                }
            }, handler)

            virtualDisplay = projection.createVirtualDisplay(
                "DailyUtilityCapture",
                width,
                height,
                density,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                reader.surface,
                null,
                handler
            )
        } catch (_: Exception) {
            cleanupAndStop()
        }
    }

    private fun cleanupAndStop() {
        try { virtualDisplay?.release() } catch (_: Exception) {}
        virtualDisplay = null
        try { imageReader?.close() } catch (_: Exception) {}
        imageReader = null
        try { mediaProjection?.stop() } catch (_: Exception) {}
        mediaProjection = null
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
        } catch (_: Exception) {}
        stopSelf()
    }
}
`;
}

function buildShareReceiverActivityKt(pkg) {
  return `package ${pkg}.screenshot

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import java.io.File
import java.io.FileOutputStream

class ShareReceiverActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        handleShareIntent(intent)
        finish()
    }

    private fun handleShareIntent(intent: Intent?) {
        if (intent == null) return
        val incoming = mutableListOf<Uri>()

        when (intent.action) {
            Intent.ACTION_SEND -> {
                @Suppress("DEPRECATION")
                val uri: Uri? = intent.getParcelableExtra(Intent.EXTRA_STREAM)
                if (uri != null) incoming.add(uri)
            }
            Intent.ACTION_SEND_MULTIPLE -> {
                @Suppress("DEPRECATION")
                val list: ArrayList<Uri>? = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
                if (list != null) incoming.addAll(list)
            }
        }

        if (incoming.isEmpty()) return

        val outDir = File(filesDir, "snap-vault").apply { mkdirs() }
        val savedUris = mutableListOf<String>()

        incoming.forEachIndexed { idx, uri ->
            try {
                contentResolver.openInputStream(uri)?.use { input ->
                    val outFile = File(outDir, "shared_\${System.currentTimeMillis()}_\$idx.jpg")
                    FileOutputStream(outFile).use { output ->
                        input.copyTo(output)
                    }
                    savedUris.add(Uri.fromFile(outFile).toString())
                }
            } catch (_: Exception) {
                // Skip unreadable URIs
            }
        }

        if (savedUris.isEmpty()) return

        val joined = savedUris.joinToString(",")
        val deepLink = Uri.parse("dailyutility://snaps/new?uris=\${Uri.encode(joined)}")
        val launch = Intent(Intent.ACTION_VIEW, deepLink).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        startActivity(launch)
    }
}
`;
}

function writeFileEnsureDir(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

function ensurePermission(manifest, name) {
  manifest['uses-permission'] = manifest['uses-permission'] || [];
  const exists = manifest['uses-permission'].some((p) => p.$ && p.$['android:name'] === name);
  if (!exists) {
    manifest['uses-permission'].push({ $: { 'android:name': name } });
  }
}

function withSystemScreenshot(config) {
  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    ensurePermission(manifest, 'android.permission.FOREGROUND_SERVICE');
    ensurePermission(manifest, 'android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION');

    const app = manifest.application?.[0];
    if (!app) return cfg;

    app.activity = app.activity || [];
    app.service = app.service || [];

    const captureActName = '.screenshot.ScreenshotCaptureActivity';
    if (!app.activity.some((a) => a.$ && a.$['android:name'] === captureActName)) {
      app.activity.push({
        $: {
          'android:name': captureActName,
          'android:exported': 'false',
          'android:theme': '@android:style/Theme.Translucent.NoTitleBar',
          'android:excludeFromRecents': 'true',
        },
      });
    }

    const shareActName = '.screenshot.ShareReceiverActivity';
    if (!app.activity.some((a) => a.$ && a.$['android:name'] === shareActName)) {
      app.activity.push({
        $: {
          'android:name': shareActName,
          'android:exported': 'true',
          'android:label': 'Save to Snap Vault',
          'android:theme': '@android:style/Theme.Translucent.NoTitleBar',
          'android:excludeFromRecents': 'true',
        },
        'intent-filter': [
          {
            action: [{ $: { 'android:name': 'android.intent.action.SEND' } }],
            category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
            data: [{ $: { 'android:mimeType': 'image/*' } }],
          },
          {
            action: [{ $: { 'android:name': 'android.intent.action.SEND_MULTIPLE' } }],
            category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
            data: [{ $: { 'android:mimeType': 'image/*' } }],
          },
        ],
      });
    }

    const captureSvcName = '.screenshot.ScreenshotCaptureService';
    if (!app.service.some((s) => s.$ && s.$['android:name'] === captureSvcName)) {
      app.service.push({
        $: {
          'android:name': captureSvcName,
          'android:exported': 'false',
          'android:foregroundServiceType': 'mediaProjection',
        },
      });
    }

    const tileSvcName = '.screenshot.QuickScreenshotTileService';
    if (!app.service.some((s) => s.$ && s.$['android:name'] === tileSvcName)) {
      app.service.push({
        $: {
          'android:name': tileSvcName,
          'android:exported': 'true',
          'android:icon': '@drawable/ic_quick_screenshot',
          'android:label': 'Snap Screenshot',
          'android:permission': 'android.permission.BIND_QUICK_SETTINGS_TILE',
        },
        'intent-filter': [
          {
            action: [{ $: { 'android:name': 'android.service.quicksettings.action.QS_TILE' } }],
          },
        ],
      });
    }

    const a11ySvcName = '.screenshot.QuickScreenshotAccessibilityService';
    if (!app.service.some((s) => s.$ && s.$['android:name'] === a11ySvcName)) {
      app.service.push({
        $: {
          'android:name': a11ySvcName,
          'android:exported': 'true',
          'android:label': 'Daily Utility Instant Snap',
          'android:permission': 'android.permission.BIND_ACCESSIBILITY_SERVICE',
        },
        'intent-filter': [
          {
            action: [{ $: { 'android:name': 'android.accessibilityservice.AccessibilityService' } }],
          },
        ],
        'meta-data': [
          {
            $: {
              'android:name': 'android.accessibilityservice',
              'android:resource': '@xml/quick_screenshot_a11y',
            },
          },
        ],
      });
    }

    return cfg;
  });

  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const androidRoot = cfg.modRequest.platformProjectRoot;
      const pkg = cfg.android?.package || 'com.svkarthi.dailyutility';
      const pkgPath = pkg.replace(/\./g, '/');
      const mainRoot = path.join(androidRoot, 'app', 'src', 'main');

      writeFileEnsureDir(
        path.join(
          mainRoot,
          'java',
          pkgPath,
          'screenshot',
          'QuickScreenshotAccessibilityService.kt',
        ),
        buildAccessibilityServiceKt(pkg),
      );
      writeFileEnsureDir(
        path.join(mainRoot, 'java', pkgPath, 'screenshot', 'QuickScreenshotTileService.kt'),
        buildQuickScreenshotTileKt(pkg),
      );
      writeFileEnsureDir(
        path.join(mainRoot, 'java', pkgPath, 'screenshot', 'ScreenshotCaptureActivity.kt'),
        buildScreenshotCaptureActivityKt(pkg),
      );
      writeFileEnsureDir(
        path.join(mainRoot, 'java', pkgPath, 'screenshot', 'ScreenshotCaptureService.kt'),
        buildScreenshotCaptureServiceKt(pkg),
      );
      writeFileEnsureDir(
        path.join(mainRoot, 'java', pkgPath, 'screenshot', 'ShareReceiverActivity.kt'),
        buildShareReceiverActivityKt(pkg),
      );
      writeFileEnsureDir(
        path.join(mainRoot, 'res', 'drawable', 'ic_quick_screenshot.xml'),
        ICON_DRAWABLE_XML,
      );
      writeFileEnsureDir(
        path.join(mainRoot, 'res', 'xml', 'quick_screenshot_a11y.xml'),
        ACCESSIBILITY_CONFIG_XML,
      );
      writeFileEnsureDir(
        path.join(mainRoot, 'res', 'values', 'daily_utility_a11y_strings.xml'),
        STRINGS_XML,
      );

      return cfg;
    },
  ]);

  return config;
}

module.exports = withSystemScreenshot;
