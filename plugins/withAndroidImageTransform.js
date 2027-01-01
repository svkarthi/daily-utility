const fs = require('fs');
const path = require('path');
const { withDangerousMod, withMainApplication } = require('expo/config-plugins');

const PACKAGE_NAME = 'com.svkarthi.dailyutility';

const IMAGE_TRANSFORM_MODULE_KT = `package ${PACKAGE_NAME}

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Matrix
import android.graphics.Paint
import android.media.ExifInterface
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.io.FileOutputStream
import java.net.URLDecoder
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * 100% offline Android image transform module for Doc Scanner:
 * - perspectiveCropAndStraighten: true 4-corner homography via Matrix.setPolyToPoly + optional fine tilt.
 * - adjustImage: native ColorMatrix brightness & contrast adjustment.
 */
class ImageTransformModule(
  private val reactCtx: ReactApplicationContext
) : ReactContextBaseJavaModule(reactCtx) {

  override fun getName(): String = "ImageTransform"

  private fun decodeOrientedBitmap(fileUri: String): Bitmap? {
    val rawPath = fileUri.removePrefix("file://")
    val decodedPath = try {
      URLDecoder.decode(rawPath, "UTF-8")
    } catch (_: Throwable) {
      rawPath
    }
    val file = File(decodedPath)
    if (!file.exists()) return null

    // Cap decode dimension at ~4096px to preserve crisp 12MP scans while staying memory-safe
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.absolutePath, bounds)
    var sampleSize = 1
    val maxDim = max(bounds.outWidth, bounds.outHeight)
    while (maxDim / sampleSize > 4096) {
      sampleSize *= 2
    }

    val opts = BitmapFactory.Options().apply {
      inSampleSize = sampleSize
      inPreferredConfig = Bitmap.Config.ARGB_8888
    }
    val raw = BitmapFactory.decodeFile(file.absolutePath, opts) ?: return null

    val exifDegrees = try {
      val exif = ExifInterface(file.absolutePath)
      when (exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
        ExifInterface.ORIENTATION_ROTATE_90 -> 90f
        ExifInterface.ORIENTATION_ROTATE_180 -> 180f
        ExifInterface.ORIENTATION_ROTATE_270 -> 270f
        else -> 0f
      }
    } catch (_: Throwable) {
      0f
    }

    if (exifDegrees == 0f) return raw
    val m = Matrix().apply { postRotate(exifDegrees) }
    val rotated = Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, m, true)
    if (rotated !== raw) raw.recycle()
    return rotated
  }

  private fun saveJpeg(bitmap: Bitmap, prefix: String): String {
    val dir = File(reactCtx.filesDir, "scanned-docs")
    if (!dir.exists()) dir.mkdirs()
    val outFile = File(dir, "\${prefix}_\${System.currentTimeMillis()}.jpg")
    FileOutputStream(outFile).use { fos ->
      bitmap.compress(Bitmap.CompressFormat.JPEG, 96, fos)
    }
    return "file://" + outFile.absolutePath
  }

  @ReactMethod
  fun perspectiveCropAndStraighten(
    fileUri: String,
    tlX: Double,
    tlY: Double,
    trX: Double,
    trY: Double,
    brX: Double,
    brY: Double,
    blX: Double,
    blY: Double,
    tiltDegrees: Double,
    promise: Promise
  ) {
    try {
      var srcBmp = decodeOrientedBitmap(fileUri)
      if (srcBmp == null) {
        promise.reject("ENOENT", "Source image could not be decoded")
        return
      }

      val w = srcBmp.width.toFloat()
      val h = srcBmp.height.toFloat()

      val x0 = (tlX.coerceIn(0.0, 1.0) * w).toFloat()
      val y0 = (tlY.coerceIn(0.0, 1.0) * h).toFloat()
      val x1 = (trX.coerceIn(0.0, 1.0) * w).toFloat()
      val y1 = (trY.coerceIn(0.0, 1.0) * h).toFloat()
      val x2 = (brX.coerceIn(0.0, 1.0) * w).toFloat()
      val y2 = (brY.coerceIn(0.0, 1.0) * h).toFloat()
      val x3 = (blX.coerceIn(0.0, 1.0) * w).toFloat()
      val y3 = (blY.coerceIn(0.0, 1.0) * h).toFloat()

      val topW = hypot((x1 - x0).toDouble(), (y1 - y0).toDouble())
      val botW = hypot((x2 - x3).toDouble(), (y2 - y3).toDouble())
      val leftH = hypot((x3 - x0).toDouble(), (y3 - y0).toDouble())
      val rightH = hypot((x2 - x1).toDouble(), (y2 - y1).toDouble())

      val outW = max(topW, botW).roundToInt().coerceIn(64, 2400)
      val outH = max(leftH, rightH).roundToInt().coerceIn(64, 3200)

      val srcPts = floatArrayOf(x0, y0, x1, y1, x2, y2, x3, y3)
      val dstPts = floatArrayOf(
        0f, 0f,
        outW.toFloat(), 0f,
        outW.toFloat(), outH.toFloat(),
        0f, outH.toFloat()
      )

      val polyMatrix = Matrix()
      val ok = polyMatrix.setPolyToPoly(srcPts, 0, dstPts, 0, 4)
      if (!ok) {
        srcBmp.recycle()
        promise.reject("INVALID_QUAD", "Selected corners cannot form a valid document quad")
        return
      }

      val warped = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(warped)
      canvas.drawColor(Color.WHITE)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
      canvas.drawBitmap(srcBmp, polyMatrix, paint)
      srcBmp.recycle()

      var finalBmp = warped
      if (kotlin.math.abs(tiltDegrees) >= 0.25) {
        val rotMatrix = Matrix().apply {
          postRotate(tiltDegrees.toFloat(), warped.width / 2f, warped.height / 2f)
        }
        val tilted = Bitmap.createBitmap(warped.width, warped.height, Bitmap.Config.ARGB_8888)
        val tCanvas = Canvas(tilted)
        tCanvas.drawColor(Color.WHITE)
        tCanvas.drawBitmap(warped, rotMatrix, paint)
        warped.recycle()
        finalBmp = tilted
      }

      val outUri = saveJpeg(finalBmp, "straightened")
      finalBmp.recycle()
      promise.resolve(outUri)
    } catch (e: Throwable) {
      promise.reject("TRANSFORM_FAILED", e.message ?: "Failed to crop and straighten image", e)
    }
  }

  @ReactMethod
  fun adjustImage(
    fileUri: String,
    brightness: Double,
    contrast: Double,
    promise: Promise
  ) {
    try {
      val srcBmp = decodeOrientedBitmap(fileUri)
      if (srcBmp == null) {
        promise.reject("ENOENT", "Source image could not be decoded")
        return
      }

      val c = contrast.coerceIn(0.5, 1.8).toFloat()
      val b = (brightness.coerceIn(-0.45, 0.45) * 255.0).toFloat()
      val translate = ((-0.5f * c + 0.5f) * 255f) + b

      val cm = ColorMatrix(
        floatArrayOf(
          c, 0f, 0f, 0f, translate,
          0f, c, 0f, 0f, translate,
          0f, 0f, c, 0f, translate,
          0f, 0f, 0f, 1f, 0f
        )
      )

      val outBmp = Bitmap.createBitmap(srcBmp.width, srcBmp.height, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(outBmp)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
        colorFilter = ColorMatrixColorFilter(cm)
      }
      canvas.drawBitmap(srcBmp, 0f, 0f, paint)
      srcBmp.recycle()

      val outUri = saveJpeg(outBmp, "adjusted")
      outBmp.recycle()
      promise.resolve(outUri)
    } catch (e: Throwable) {
      promise.reject("ADJUST_FAILED", e.message ?: "Failed to adjust image", e)
    }
  }

  /**
   * Fast offline document corner detector (Samsung/Adobe-style Auto-detect for Gallery photos).
   * Samples border background color and finds the 4 extreme corners of the foreground page.
   */
  @ReactMethod
  fun detectDocumentCorners(fileUri: String, promise: Promise) {
    try {
      val srcBmp = decodeOrientedBitmap(fileUri)
      if (srcBmp == null) {
        promise.reject("DECODE_FAILED", "Could not read image file")
        return
      }

      val maxSide = 280
      val scale = maxSide.toFloat() / max(srcBmp.width, srcBmp.height).coerceAtLeast(1)
      val w = (srcBmp.width * scale).roundToInt().coerceIn(32, maxSide)
      val h = (srcBmp.height * scale).roundToInt().coerceIn(32, maxSide)
      val small = Bitmap.createScaledBitmap(srcBmp, w, h, true)
      srcBmp.recycle()

      val pixels = IntArray(w * h)
      small.getPixels(pixels, 0, w, 0, 0, w, h)
      small.recycle()

      // Estimate background color from outer border strip
      var bgR = 0L
      var bgG = 0L
      var bgB = 0L
      var bgCount = 0L
      val border = max(2, (minOf(w, h) * 0.03f).roundToInt())
      for (y in 0 until h) {
        for (x in 0 until w) {
          if (x < border || x >= w - border || y < border || y >= h - border) {
            val c = pixels[y * w + x]
            bgR += Color.red(c)
            bgG += Color.green(c)
            bgB += Color.blue(c)
            bgCount++
          }
        }
      }
      val meanR = (bgR / bgCount.coerceAtLeast(1)).toInt()
      val meanG = (bgG / bgCount.coerceAtLeast(1)).toInt()
      val meanB = (bgB / bgCount.coerceAtLeast(1)).toInt()

      // Find extreme corners of pixels significantly distinct from border background
      var bestTl = Double.MAX_VALUE
      var bestTr = -Double.MAX_VALUE
      var bestBr = -Double.MAX_VALUE
      var bestBl = Double.MAX_VALUE
      var tlX = w * 0.04; var tlY = h * 0.04
      var trX = w * 0.96; var trY = h * 0.04
      var brX = w * 0.96; var brY = h * 0.96
      var blX = w * 0.04; var blY = h * 0.96
      var fgCount = 0

      val threshold = 48
      for (y in border until (h - border)) {
        val rowOff = y * w
        for (x in border until (w - border)) {
          val c = pixels[rowOff + x]
          val dr = kotlin.math.abs(Color.red(c) - meanR)
          val dg = kotlin.math.abs(Color.green(c) - meanG)
          val db = kotlin.math.abs(Color.blue(c) - meanB)
          if (dr + dg + db > threshold * 2) {
            fgCount++
            val s1 = (x + y).toDouble()
            val s2 = (x - y).toDouble()
            if (s1 < bestTl) { bestTl = s1; tlX = x.toDouble(); tlY = y.toDouble() }
            if (s2 > bestTr) { bestTr = s2; trX = x.toDouble(); trY = y.toDouble() }
            if (s1 > bestBr) { bestBr = s1; brX = x.toDouble(); brY = y.toDouble() }
            if (s2 < bestBl) { bestBl = s2; blX = x.toDouble(); blY = y.toDouble() }
          }
        }
      }

      val res = Arguments.createMap()
      val coverage = fgCount.toDouble() / (w * h).toDouble()
      val validQuad =
        coverage in 0.12..0.94 &&
        trX - tlX > w * 0.25 &&
        brX - blX > w * 0.25 &&
        blY - tlY > h * 0.25 &&
        brY - trY > h * 0.25

      if (validQuad) {
        res.putDouble("tlX", (tlX / w).coerceIn(0.0, 0.9))
        res.putDouble("tlY", (tlY / h).coerceIn(0.0, 0.9))
        res.putDouble("trX", (trX / w).coerceIn(0.1, 1.0))
        res.putDouble("trY", (trY / h).coerceIn(0.0, 0.9))
        res.putDouble("brX", (brX / w).coerceIn(0.1, 1.0))
        res.putDouble("brY", (brY / h).coerceIn(0.1, 1.0))
        res.putDouble("blX", (blX / w).coerceIn(0.0, 0.9))
        res.putDouble("blY", (blY / h).coerceIn(0.1, 1.0))
      } else {
        res.putDouble("tlX", 0.04); res.putDouble("tlY", 0.04)
        res.putDouble("trX", 0.96); res.putDouble("trY", 0.04)
        res.putDouble("brX", 0.96); res.putDouble("brY", 0.96)
        res.putDouble("blX", 0.04); res.putDouble("blY", 0.96)
      }
      promise.resolve(res)
    } catch (e: Throwable) {
      promise.reject("DETECT_FAILED", e.message ?: "Failed to detect corners", e)
    }
  }
}
`;

const IMAGE_TRANSFORM_PACKAGE_KT = `package ${PACKAGE_NAME}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class ImageTransformPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(ImageTransformModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;

function addImageTransformPackage(mainAppSrc) {
  if (mainAppSrc.includes('ImageTransformPackage()')) {
    return mainAppSrc;
  }
  return mainAppSrc.replace(
    /PackageList\(this\)\.packages\.apply\s*\{/,
    'PackageList(this).packages.apply {\n              add(ImageTransformPackage())',
  );
}

function withAndroidImageTransform(config) {
  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      const pkgDir = path.join(
        cfg.modRequest.platformProjectRoot,
        'app/src/main/java',
        ...PACKAGE_NAME.split('.'),
      );
      fs.mkdirSync(pkgDir, { recursive: true });
      fs.writeFileSync(path.join(pkgDir, 'ImageTransformModule.kt'), IMAGE_TRANSFORM_MODULE_KT);
      fs.writeFileSync(path.join(pkgDir, 'ImageTransformPackage.kt'), IMAGE_TRANSFORM_PACKAGE_KT);
      return cfg;
    },
  ]);

  config = withMainApplication(config, (cfg) => {
    if (cfg.modResults.language === 'kt') {
      cfg.modResults.contents = addImageTransformPackage(cfg.modResults.contents);
    }
    return cfg;
  });

  return config;
}

withAndroidImageTransform.addImageTransformPackage = addImageTransformPackage;

module.exports = withAndroidImageTransform;
