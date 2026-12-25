const fs = require('fs');
const path = require('path');
const { withDangerousMod, withMainApplication } = require('expo/config-plugins');

const PACKAGE_NAME = 'com.svkarthi.dailyutility';

const RICH_SHARE_MODULE_KT = `package ${PACKAGE_NAME}

import android.content.ClipData
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.net.URLDecoder

/**
 * Native Android share helper that attaches BOTH a local file (EXTRA_STREAM)
 * and caption/metadata text (EXTRA_TEXT + EXTRA_SUBJECT) in a single ACTION_SEND
 * chooser so WhatsApp, Gmail, Telegram, and Messages receive image + notes together.
 */
class RichShareModule(
  private val reactCtx: ReactApplicationContext
) : ReactContextBaseJavaModule(reactCtx) {

  override fun getName(): String = "RichShare"

  @ReactMethod
  fun shareFileWithText(
    fileUri: String,
    title: String,
    message: String,
    mimeType: String,
    promise: Promise
  ) {
    try {
      val contentUri: Uri = if (fileUri.startsWith("content://")) {
        Uri.parse(fileUri)
      } else {
        val rawPath = fileUri.removePrefix("file://")
        val decodedPath = try {
          URLDecoder.decode(rawPath, "UTF-8")
        } catch (_: Throwable) {
          rawPath
        }
        val file = File(decodedPath)
        if (!file.exists()) {
          promise.reject("ENOENT", "File not found: $decodedPath")
          return
        }
        FileProvider.getUriForFile(
          reactCtx,
          reactCtx.packageName + ".SharingFileProvider",
          file
        )
      }

      val resolvedMime = if (mimeType.isNotBlank()) mimeType else "image/*"
      val sendIntent = Intent(Intent.ACTION_SEND).apply {
        type = resolvedMime
        putExtra(Intent.EXTRA_STREAM, contentUri)
        if (title.isNotBlank()) {
          putExtra(Intent.EXTRA_SUBJECT, title)
        }
        if (message.isNotBlank()) {
          putExtra(Intent.EXTRA_TEXT, message)
        }
        clipData = ClipData.newRawUri(title.ifBlank { "Shared file" }, contentUri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }

      val chooser = Intent.createChooser(sendIntent, title.ifBlank { "Share" }).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }

      val activity = reactCtx.currentActivity
      if (activity != null) {
        activity.startActivity(chooser)
      } else {
        reactCtx.startActivity(chooser)
      }
      promise.resolve(true)
    } catch (e: Throwable) {
      promise.reject("SHARE_FAILED", e.message ?: "Unable to share file with text", e)
    }
  }
}
`;

const RICH_SHARE_PACKAGE_KT = `package ${PACKAGE_NAME}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class RichSharePackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(RichShareModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;

function addRichSharePackage(mainAppSrc) {
  if (mainAppSrc.includes('RichSharePackage()')) {
    return mainAppSrc;
  }
  return mainAppSrc.replace(
    /PackageList\(this\)\.packages\.apply\s*\{/,
    'PackageList(this).packages.apply {\n              add(RichSharePackage())',
  );
}

function withAndroidRichShare(config) {
  config = withMainApplication(config, (cfg) => {
    if (cfg.modResults.language === 'kt') {
      cfg.modResults.contents = addRichSharePackage(cfg.modResults.contents);
    }
    return cfg;
  });

  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const pkgDir = path.join(
        cfg.modRequest.platformProjectRoot,
        'app/src/main/java',
        ...PACKAGE_NAME.split('.'),
      );
      fs.mkdirSync(pkgDir, { recursive: true });
      fs.writeFileSync(path.join(pkgDir, 'RichShareModule.kt'), RICH_SHARE_MODULE_KT);
      fs.writeFileSync(path.join(pkgDir, 'RichSharePackage.kt'), RICH_SHARE_PACKAGE_KT);
      return cfg;
    },
  ]);

  return config;
}

withAndroidRichShare.addRichSharePackage = addRichSharePackage;

module.exports = withAndroidRichShare;
