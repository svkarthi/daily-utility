const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

function buildPdfOpenReceiverActivityKt(pkg) {
  return `package ${pkg}.pdfreader

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import java.io.File
import java.io.FileOutputStream

class PdfOpenReceiverActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        handleIncomingPdf(intent)
        finish()
    }

    private fun resolveDisplayName(uri: Uri): String {
        try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) {
                        val name = cursor.getString(idx)
                        if (!name.isNullOrBlank()) return name
                    }
                }
            }
        } catch (_: Exception) {}
        return uri.lastPathSegment?.substringAfterLast('/') ?: "Document.pdf"
    }

    private fun handleIncomingPdf(intent: Intent?) {
        if (intent == null) return
        val uri: Uri? = when (intent.action) {
            Intent.ACTION_VIEW -> intent.data
            Intent.ACTION_SEND -> {
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(Intent.EXTRA_STREAM)
            }
            else -> null
        }
        if (uri == null) return

        try {
            val displayName = resolveDisplayName(uri)
            val safeName = displayName.replace(Regex("[^a-zA-Z0-9._ -]+"), "_").ifBlank { "Document.pdf" }
            val outDir = File(filesDir, "pdf-library").apply { mkdirs() }
            val outFile = File(outDir, "open_\${System.currentTimeMillis()}_\$safeName")

            contentResolver.openInputStream(uri)?.use { input ->
                FileOutputStream(outFile).use { output ->
                    input.copyTo(output)
                }
            } ?: return

            val fileUri = Uri.fromFile(outFile).toString()
            val deepLink = Uri.parse(
                "dailyutility://pdf/open?uri=\${Uri.encode(fileUri)}&name=\${Uri.encode(displayName)}"
            )
            val launch = Intent(Intent.ACTION_VIEW, deepLink).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            }
            startActivity(launch)
        } catch (_: Exception) {
            // Ignore unreadable external PDF URIs
        }
    }
}
`;
}

function withPdfOpenWith(config) {
  config = withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (!app) return cfg;

    app.activity = app.activity || [];
    const actName = '.pdfreader.PdfOpenReceiverActivity';
    if (!app.activity.some((a) => a.$ && a.$['android:name'] === actName)) {
      app.activity.push({
        $: {
          'android:name': actName,
          'android:exported': 'true',
          'android:label': 'Daily Utility PDF Reader',
          'android:theme': '@android:style/Theme.Translucent.NoTitleBar',
          'android:excludeFromRecents': 'true',
        },
        'intent-filter': [
          {
            action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
            category: [
              { $: { 'android:name': 'android.intent.category.DEFAULT' } },
              { $: { 'android:name': 'android.intent.category.BROWSABLE' } },
            ],
            data: [{ $: { 'android:mimeType': 'application/pdf' } }],
          },
          {
            action: [{ $: { 'android:name': 'android.intent.action.SEND' } }],
            category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
            data: [{ $: { 'android:mimeType': 'application/pdf' } }],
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
      const targetFile = path.join(
        androidRoot,
        'app',
        'src',
        'main',
        'java',
        pkgPath,
        'pdfreader',
        'PdfOpenReceiverActivity.kt',
      );
      fs.mkdirSync(path.dirname(targetFile), { recursive: true });
      fs.writeFileSync(targetFile, buildPdfOpenReceiverActivityKt(pkg), 'utf8');
      return cfg;
    },
  ]);

  return config;
}

module.exports = withPdfOpenWith;
