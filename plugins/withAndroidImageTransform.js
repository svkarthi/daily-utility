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
import android.graphics.Path
import android.graphics.RectF
import android.media.ExifInterface
import android.net.Uri
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin

/**
 * 100% offline Android image transform & rasterizer module for Doc Scanner:
 * - perspectiveCropAndStraighten: convex 4-corner homography (Matrix.setPolyToPoly) with
 *   proportional aspect-ratio scaling and preview-matched inverse-tilt mapping.
 * - adjustImage: native ColorMatrix brightness & contrast adjustment.
 * - detectDocumentCorners: noise-filtered offline border-contrast corner detector.
 * - renderEditedPage: authoritative pixel burn-in renderer (rotation, filters, opaque redaction,
 *   whiteout, highlights, vector signatures) so exports never leak hidden underlying pixels.
 */
class ImageTransformModule(
  private val reactCtx: ReactApplicationContext
) : ReactContextBaseJavaModule(reactCtx) {

  override fun getName(): String = "ImageTransform"

  private val worker = Executors.newSingleThreadExecutor()

  override fun invalidate() {
    super.invalidate()
    worker.shutdownNow()
  }

  private fun openUriStream(fileUri: String): InputStream? {
    if (fileUri.startsWith("content://")) {
      return try {
        reactCtx.contentResolver.openInputStream(Uri.parse(fileUri))
      } catch (_: Throwable) {
        null
      }
    }
    val parsedPath = try {
      if (fileUri.startsWith("file://")) {
        Uri.parse(fileUri).path
      } else {
        fileUri.substringBefore("?").substringBefore("#")
      }
    } catch (_: Throwable) {
      fileUri.removePrefix("file://").substringBefore("?").substringBefore("#")
    }
    if (parsedPath.isNullOrBlank()) return null
    val file = File(parsedPath)
    if (!file.exists()) return null
    return file.inputStream()
  }

  private fun decodeOrientedBitmap(fileUri: String, maxDecodeDim: Int = 3072): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    val boundsStream = openUriStream(fileUri) ?: return null
    boundsStream.use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

    var sampleSize = 1
    val maxDim = max(bounds.outWidth, bounds.outHeight)
    while (maxDim / sampleSize > maxDecodeDim) {
      sampleSize *= 2
    }

    val opts = BitmapFactory.Options().apply {
      inSampleSize = sampleSize
      inPreferredConfig = Bitmap.Config.ARGB_8888
    }
    val raw = openUriStream(fileUri)?.use { BitmapFactory.decodeStream(it, null, opts) } ?: return null

    val orientation = try {
      openUriStream(fileUri)?.use { stream ->
        ExifInterface(stream).getAttributeInt(
          ExifInterface.TAG_ORIENTATION,
          ExifInterface.ORIENTATION_NORMAL
        )
      } ?: ExifInterface.ORIENTATION_NORMAL
    } catch (_: Throwable) {
      ExifInterface.ORIENTATION_NORMAL
    }

    val m = Matrix()
    var needsTransform = true
    when (orientation) {
      ExifInterface.ORIENTATION_ROTATE_90 -> m.postRotate(90f)
      ExifInterface.ORIENTATION_ROTATE_180 -> m.postRotate(180f)
      ExifInterface.ORIENTATION_ROTATE_270 -> m.postRotate(270f)
      ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> m.postScale(-1f, 1f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> m.postScale(1f, -1f)
      ExifInterface.ORIENTATION_TRANSPOSE -> {
        m.postRotate(90f)
        m.postScale(-1f, 1f)
      }
      ExifInterface.ORIENTATION_TRANSVERSE -> {
        m.postRotate(270f)
        m.postScale(-1f, 1f)
      }
      else -> needsTransform = false
    }

    if (!needsTransform) return raw
    val transformed = Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, m, true)
    if (transformed !== raw) raw.recycle()
    return transformed
  }

  private fun saveBitmap(
    bitmap: Bitmap,
    dir: File,
    prefix: String,
    format: String = "jpeg",
    jpegQuality: Int = 96
  ): String {
    if (!dir.exists()) dir.mkdirs()
    val isPng = format.equals("png", ignoreCase = true)
    val ext = if (isPng) "png" else "jpg"
    val outFile = File(dir, "\${prefix}_\${System.currentTimeMillis()}_\${(Math.random() * 10000).toInt()}.\${ext}")
    val ok = FileOutputStream(outFile).use { fos ->
      if (isPng) {
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, fos)
      } else {
        bitmap.compress(Bitmap.CompressFormat.JPEG, jpegQuality.coerceIn(40, 100), fos)
      }
    }
    if (!ok) {
      outFile.delete()
      throw IOException("Failed to write compressed image")
    }
    return "file://" + outFile.absolutePath
  }

  private fun isConvexClockwise(
    x0: Float, y0: Float,
    x1: Float, y1: Float,
    x2: Float, y2: Float,
    x3: Float, y3: Float
  ): Boolean {
    val xs = floatArrayOf(x0, x1, x2, x3)
    val ys = floatArrayOf(y0, y1, y2, y3)
    for (i in 0 until 4) {
      val ox = xs[i]; val oy = ys[i]
      val ax = xs[(i + 1) % 4]; val ay = ys[(i + 1) % 4]
      val bx = xs[(i + 2) % 4]; val by = ys[(i + 2) % 4]
      val cross = (ax - ox) * (by - oy) - (ay - oy) * (bx - ox)
      if (cross <= 1e-3f) return false
    }
    return true
  }

  private fun quadPixelArea(
    x0: Float, y0: Float,
    x1: Float, y1: Float,
    x2: Float, y2: Float,
    x3: Float, y3: Float
  ): Float {
    val sum = (x0 * y1 - x1 * y0) +
      (x1 * y2 - x2 * y1) +
      (x2 * y3 - x3 * y2) +
      (x3 * y0 - x0 * y3)
    return abs(sum) * 0.5f
  }

  private fun buildFilterColorMatrix(filter: String): ColorMatrix? {
    if (filter == "document") {
      // Match Preview & CSS filter order: contrast(1.38) brightness(1.06) saturate(0.82)
      val c = 1.38f
      val bFactor = 1.06f
      val scale = bFactor * c
      val t = bFactor * ((-0.5f * c + 0.5f) * 255f)
      val cm = ColorMatrix(
        floatArrayOf(
          scale, 0f, 0f, 0f, t,
          0f, scale, 0f, 0f, t,
          0f, 0f, scale, 0f, t,
          0f, 0f, 0f, 1f, 0f
        )
      )
      val sat = ColorMatrix()
      sat.setSaturation(0.82f)
      cm.postConcat(sat)
      return cm
    }
    if (filter == "bw") {
      // Match Preview & CSS filter order: grayscale(1) contrast(1.65) brightness(1.10)
      val cm = ColorMatrix()
      cm.setSaturation(0f)
      val c = 1.65f
      val bFactor = 1.10f
      val scale = bFactor * c
      val t = bFactor * ((-0.5f * c + 0.5f) * 255f)
      cm.postConcat(
        ColorMatrix(
          floatArrayOf(
            scale, 0f, 0f, 0f, t,
            0f, scale, 0f, 0f, t,
            0f, 0f, scale, 0f, t,
            0f, 0f, 0f, 1f, 0f
          )
        )
      )
      return cm
    }
    return null
  }

  private fun drawSignatureSvg(canvas: Canvas, svgMarkup: String, box: RectF, opacity: Float = 1f) {
    val vbRegex = Regex("""viewBox\\s*=\\s*["']\\s*([0-9.-]+)\\s+([0-9.-]+)\\s+([0-9.-]+)\\s+([0-9.-]+)\\s*["']""")
    val vbMatch = vbRegex.find(svgMarkup)
    val vbX = vbMatch?.groupValues?.get(1)?.toFloatOrNull() ?: 0f
    val vbY = vbMatch?.groupValues?.get(2)?.toFloatOrNull() ?: 0f
    val vbW = (vbMatch?.groupValues?.get(3)?.toFloatOrNull() ?: 320f).coerceAtLeast(1f)
    val vbH = (vbMatch?.groupValues?.get(4)?.toFloatOrNull() ?: 170f).coerceAtLeast(1f)

    // Aspect-ratio contain inside box (matches Preview & PDF object-fit: contain)
    val scale = min(box.width() / vbW, box.height() / vbH)
    val drawW = vbW * scale
    val drawH = vbH * scale
    val offsetX = box.left + (box.width() - drawW) / 2f
    val offsetY = box.top + (box.height() - drawH) / 2f

    val pathRegex = Regex("""<path\\b([^>]*)/?>""")
    val dAttrRegex = Regex("""\\bd\\s*=\\s*["']([^"']+)["']""")
    val strokeAttrRegex = Regex("""\\bstroke\\s*=\\s*["']([^"']+)["']""")
    val widthAttrRegex = Regex("""\\bstroke-width\\s*=\\s*["']([0-9.]+)["']""")
    val cmdRegex = Regex("""([ML])\\s*([0-9.-]+)[,\\s]+([0-9.-]+)""")

    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
    }

    for (tag in pathRegex.findAll(svgMarkup)) {
      val attrs = tag.groupValues[1]
      val d = dAttrRegex.find(attrs)?.groupValues?.get(1) ?: continue
      val strokeHex = strokeAttrRegex.find(attrs)?.groupValues?.get(1) ?: "#111827"
      val strokeW = widthAttrRegex.find(attrs)?.groupValues?.get(1)?.toFloatOrNull() ?: 3.2f

      paint.color = try {
        Color.parseColor(strokeHex)
      } catch (_: Throwable) {
        Color.BLACK
      }
      paint.alpha = (opacity.coerceIn(0.05f, 1f) * 255f).roundToInt().coerceIn(10, 255)
      paint.strokeWidth = (strokeW * scale).coerceAtLeast(1.5f)

      val path = Path()
      var hasMove = false
      for (cmd in cmdRegex.findAll(d)) {
        val op = cmd.groupValues[1]
        val px = cmd.groupValues[2].toFloatOrNull() ?: continue
        val py = cmd.groupValues[3].toFloatOrNull() ?: continue
        val sx = offsetX + (px - vbX) * scale
        val sy = offsetY + (py - vbY) * scale
        if (op == "M" || !hasMove) {
          path.moveTo(sx, sy)
          hasMove = true
        } else {
          path.lineTo(sx, sy)
        }
      }
      if (hasMove) {
        canvas.drawPath(path, paint)
      }
    }
  }

  private fun boxBlurRgb(pixels: IntArray, w: Int, h: Int, radius: Int): IntArray {
    val tmp = IntArray(w * h)
    val out = IntArray(w * h)
    // Horizontal pass
    for (y in 0 until h) {
      val rowOff = y * w
      for (x in 0 until w) {
        var rSum = 0; var gSum = 0; var bSum = 0; var count = 0
        val x0 = max(0, x - radius)
        val x1 = min(w - 1, x + radius)
        for (kx in x0..x1) {
          val c = pixels[rowOff + kx]
          rSum += Color.red(c); gSum += Color.green(c); bSum += Color.blue(c)
          count++
        }
        tmp[rowOff + x] = Color.rgb(rSum / count, gSum / count, bSum / count)
      }
    }
    // Vertical pass
    for (y in 0 until h) {
      val y0 = max(0, y - radius)
      val y1 = min(h - 1, y + radius)
      for (x in 0 until w) {
        var rSum = 0; var gSum = 0; var bSum = 0; var count = 0
        for (ky in y0..y1) {
          val c = tmp[ky * w + x]
          rSum += Color.red(c); gSum += Color.green(c); bSum += Color.blue(c)
          count++
        }
        out[y * w + x] = Color.rgb(rSum / count, gSum / count, bSum / count)
      }
    }
    return out
  }

  private fun dilate3x3Rgb(pixels: IntArray, w: Int, h: Int): IntArray {
    val out = IntArray(w * h)
    for (y in 0 until h) {
      val y0 = max(0, y - 1)
      val y1 = min(h - 1, y + 1)
      for (x in 0 until w) {
        val x0 = max(0, x - 1)
        val x1 = min(w - 1, x + 1)
        var maxR = 0; var maxG = 0; var maxB = 0
        for (ky in y0..y1) {
          val rowOff = ky * w
          for (kx in x0..x1) {
            val c = pixels[rowOff + kx]
            val r = Color.red(c); val g = Color.green(c); val b = Color.blue(c)
            if (r > maxR) maxR = r
            if (g > maxG) maxG = g
            if (b > maxB) maxB = b
          }
        }
        out[y * w + x] = Color.rgb(maxR, maxG, maxB)
      }
    }
    return out
  }

  private fun computeDeshadowedBitmap(srcBmp: Bitmap, strength: Float): Bitmap {
    val w = srcBmp.width
    val h = srcBmp.height
    val s = strength.coerceIn(0f, 1f)
    if (s < 0.01f) {
      return srcBmp.copy(Bitmap.Config.ARGB_8888, true)
    }

    // 1. Downscale to ~1/16 width to estimate local paper illumination map B(x, y)
    val smallW = (w / 16).coerceIn(24, 160)
    val smallH = (h / 16).coerceIn(24, 160)
    val small = Bitmap.createScaledBitmap(srcBmp, smallW, smallH, true)
    var smallPx = IntArray(smallW * smallH)
    try {
      small.getPixels(smallPx, 0, smallW, 0, 0, smallW, smallH)
    } finally {
      if (small !== srcBmp) small.recycle()
    }
    // Remove dark text strokes via 3x3 max filter, then smooth with 2x box blur
    smallPx = dilate3x3Rgb(smallPx, smallW, smallH)
    smallPx = boxBlurRgb(smallPx, smallW, smallH, 3)
    smallPx = boxBlurRgb(smallPx, smallW, smallH, 3)
    val illumSmall = Bitmap.createBitmap(smallPx, smallW, smallH, Bitmap.Config.ARGB_8888)

    // 2. Upscale B(x, y) smoothly with bilinear filtering
    val illumFull = try {
      Bitmap.createScaledBitmap(illumSmall, w, h, true)
    } finally {
      if (smallW != w || smallH != h) illumSmall.recycle()
    }

    // 3. Normalize each pixel in-place to reduce peak ART heap allocations:
    //    out = clamp(255 * orig / max(B, 1)) blended by strength
    val origPx = IntArray(w * h)
    val bgPx = IntArray(w * h)
    try {
      srcBmp.getPixels(origPx, 0, w, 0, 0, w, h)
      illumFull.getPixels(bgPx, 0, w, 0, 0, w, h)
    } finally {
      if (!illumFull.isRecycled) illumFull.recycle()
    }

    val invS = 1f - s
    for (i in origPx.indices) {
      val oc = origPx[i]
      val bc = bgPx[i]
      val r = Color.red(oc); val g = Color.green(oc); val b = Color.blue(oc)
      val br = Color.red(bc).coerceAtLeast(1)
      val bg = Color.green(bc).coerceAtLeast(1)
      val bb = Color.blue(bc).coerceAtLeast(1)

      val nr = (r * 255 / br).coerceIn(0, 255)
      val ng = (g * 255 / bg).coerceIn(0, 255)
      val nb = (b * 255 / bb).coerceIn(0, 255)

      val fr = (r * invS + nr * s).roundToInt().coerceIn(0, 255)
      val fg = (g * invS + ng * s).roundToInt().coerceIn(0, 255)
      val fb = (b * invS + nb * s).roundToInt().coerceIn(0, 255)
      origPx[i] = Color.argb(Color.alpha(oc), fr, fg, fb)
    }

    return Bitmap.createBitmap(origPx, w, h, Bitmap.Config.ARGB_8888)
  }

  private fun medianFromHistogram(hist: IntArray, total: Int): Int {
    if (total <= 0) return 255
    val half = total / 2
    var acc = 0
    for (v in 0 until 256) {
      acc += hist[v]
      if (acc >= half) return v
    }
    return 255
  }

  private fun applyPaperHealRect(bitmap: Bitmap, canvas: Canvas, rect: RectF) {
    val w = bitmap.width
    val h = bitmap.height
    val left = rect.left.roundToInt().coerceIn(0, w - 1)
    val top = rect.top.roundToInt().coerceIn(0, h - 1)
    val right = rect.right.roundToInt().coerceIn(left + 1, w)
    val bottom = rect.bottom.roundToInt().coerceIn(top + 1, h)

    val ring = max(8, min(16, (min(w, h) * 0.012f).roundToInt()))
    val rHist = IntArray(256)
    val gHist = IntArray(256)
    val bHist = IntArray(256)
    var count = 0

    val x0 = max(0, left - ring)
    val y0 = max(0, top - ring)
    val x1 = min(w - 1, right + ring - 1)
    val y1 = min(h - 1, bottom + ring - 1)

    for (y in y0..y1) {
      for (x in x0..x1) {
        if (x in left until right && y in top until bottom) continue
        val c = bitmap.getPixel(x, y)
        rHist[Color.red(c)]++
        gHist[Color.green(c)]++
        bHist[Color.blue(c)]++
        count++
      }
    }

    val medR = if (count > 0) medianFromHistogram(rHist, count) else 255
    val medG = if (count > 0) medianFromHistogram(gHist, count) else 255
    val medB = if (count > 0) medianFromHistogram(bHist, count) else 255

    // Soft feathered outer halo (2px) + solid matched paper fill
    val featherPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.FILL
      color = Color.argb(140, medR, medG, medB)
    }
    val expanded = RectF(
      (rect.left - 2f).coerceAtLeast(0f),
      (rect.top - 2f).coerceAtLeast(0f),
      (rect.right + 2f).coerceAtMost(w.toFloat()),
      (rect.bottom + 2f).coerceAtMost(h.toFloat())
    )
    canvas.drawRoundRect(expanded, 4f, 4f, featherPaint)

    val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.FILL
      color = Color.rgb(medR, medG, medB)
    }
    canvas.drawRoundRect(rect, 3f, 3f, fillPaint)
  }

  private fun decodeStampBitmap(imageUri: String): Bitmap? {
    if (imageUri.startsWith("data:")) {
      val comma = imageUri.indexOf(',')
      if (comma < 0) return null
      val b64 = imageUri.substring(comma + 1)
      return try {
        val bytes = Base64.decode(b64, Base64.DEFAULT)
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
      } catch (_: Throwable) {
        null
      }
    }
    return decodeOrientedBitmap(imageUri, 1600)
  }

  private fun drawStampImage(canvas: Canvas, imageUri: String, box: RectF, opacity: Float = 1f) {
    val stampBmp = decodeStampBitmap(imageUri) ?: return
    try {
      val sw = stampBmp.width.toFloat().coerceAtLeast(1f)
      val sh = stampBmp.height.toFloat().coerceAtLeast(1f)
      val scale = min(box.width() / sw, box.height() / sh)
      val drawW = sw * scale
      val drawH = sh * scale
      val dx = box.left + (box.width() - drawW) / 2f
      val dy = box.top + (box.height() - drawH) / 2f
      val dst = RectF(dx, dy, dx + drawW, dy + drawH)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
        alpha = (opacity.coerceIn(0.05f, 1f) * 255f).roundToInt().coerceIn(10, 255)
      }
      canvas.drawBitmap(stampBmp, null, dst, paint)
    } finally {
      stampBmp.recycle()
    }
  }

  private fun parseColorSafe(hex: String?, fallback: Int): Int {
    if (hex.isNullOrBlank()) return fallback
    val raw = hex.trim()
    return try {
      if (raw.startsWith("#")) {
        Color.parseColor(raw)
      } else {
        val lower = raw.lowercase()
        if (lower.startsWith("rgba(") || lower.startsWith("rgb(")) {
          val inner = lower.substringAfter("(").substringBefore(")")
          val parts = inner.split(",").map { it.trim() }
          if (parts.size >= 3) {
            fun channel(part: String): Int {
              val value = if (part.endsWith("%")) {
                part.dropLast(1).toFloat() * 2.55f
              } else {
                part.toFloat()
              }
              return value.roundToInt().coerceIn(0, 255)
            }
            val r = channel(parts[0])
            val g = channel(parts[1])
            val b = channel(parts[2])
            val a = if (parts.size >= 4) {
              val alphaValue = parts[3].toFloat()
              (if (alphaValue <= 1f) alphaValue * 255f else alphaValue).roundToInt().coerceIn(0, 255)
            } else {
              255
            }
            Color.argb(a, r, g, b)
          } else {
            Color.parseColor(raw)
          }
        } else {
          Color.parseColor(raw)
        }
      }
    } catch (_: Throwable) {
      fallback
    }
  }

  private fun drawFreehandPath(canvas: Canvas, obj: JSONObject, outW: Int, outH: Int) {
    val pts = obj.optJSONArray("points") ?: return
    if (pts.length() == 0) return
    val color = parseColorSafe(obj.optString("color"), Color.parseColor("#1D4ED8"))
    val opacity = obj.optDouble("opacity", 1.0).coerceIn(0.05, 1.0)
    val strokeNorm = obj.optDouble("strokeWidth", 0.006).coerceIn(0.001, 0.08)
    val strokePx = (strokeNorm * min(outW, outH)).toFloat().coerceAtLeast(2f)

    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
      this.color = color
      alpha = (opacity * 255).roundToInt().coerceIn(10, 255)
      strokeWidth = strokePx
    }

    val path = Path()
    for (i in 0 until pts.length()) {
      val pair = pts.optJSONArray(i) ?: continue
      val px = (pair.optDouble(0, 0.0).coerceIn(0.0, 1.0) * outW).toFloat()
      val py = (pair.optDouble(1, 0.0).coerceIn(0.0, 1.0) * outH).toFloat()
      if (i == 0) path.moveTo(px, py) else path.lineTo(px, py)
    }
    if (pts.length() == 1) {
      val pair = pts.optJSONArray(0) ?: return
      val px = (pair.optDouble(0, 0.0).coerceIn(0.0, 1.0) * outW).toFloat()
      val py = (pair.optDouble(1, 0.0).coerceIn(0.0, 1.0) * outH).toFloat()
      path.lineTo(px + 0.5f, py + 0.5f)
    }
    canvas.drawPath(path, paint)
  }

  private fun drawShapeAnnotation(canvas: Canvas, obj: JSONObject, rect: RectF, outW: Int, outH: Int) {
    val shape = obj.optString("shape", "rect")
    val color = parseColorSafe(obj.optString("color"), Color.parseColor("#DC2626"))
    val opacity = obj.optDouble("opacity", 1.0).coerceIn(0.05, 1.0)
    val strokeNorm = obj.optDouble("strokeWidth", 0.007).coerceIn(0.001, 0.05)
    val strokePx = (strokeNorm * min(outW, outH)).toFloat().coerceAtLeast(2f)
    val lineDir = (((obj.optInt("lineRotation", 0) % 360) + 360) % 360)

    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
      this.color = color
      alpha = (opacity * 255).roundToInt().coerceIn(10, 255)
      strokeWidth = strokePx
    }

    when (shape) {
      "ellipse" -> canvas.drawOval(rect, paint)
      "line" -> {
        val sx = if (lineDir == 180 || lineDir == 270) rect.right else rect.left
        val sy = if (lineDir == 0 || lineDir == 270) rect.bottom else rect.top
        val ex = if (lineDir == 180 || lineDir == 270) rect.left else rect.right
        val ey = if (lineDir == 0 || lineDir == 270) rect.top else rect.bottom
        canvas.drawLine(sx, sy, ex, ey, paint)
      }
      "arrow" -> {
        val sx = if (lineDir == 180 || lineDir == 270) rect.right else rect.left
        val sy = if (lineDir == 0 || lineDir == 270) rect.bottom else rect.top
        val ex = if (lineDir == 180 || lineDir == 270) rect.left else rect.right
        val ey = if (lineDir == 0 || lineDir == 270) rect.top else rect.bottom
        canvas.drawLine(sx, sy, ex, ey, paint)
        val angle = atan2((ey - sy).toDouble(), (ex - sx).toDouble())
        val headLen = max(12f, min(rect.width(), rect.height()) * 0.22f)
        val x1 = (ex - headLen * cos(angle - 0.52)).toFloat()
        val y1 = (ey - headLen * sin(angle - 0.52)).toFloat()
        val x2 = (ex - headLen * cos(angle + 0.52)).toFloat()
        val y2 = (ey - headLen * sin(angle + 0.52)).toFloat()
        canvas.drawLine(ex, ey, x1, y1, paint)
        canvas.drawLine(ex, ey, x2, y2, paint)
      }
      else -> canvas.drawRect(rect, paint)
    }
  }

  private fun drawTextAnnotation(canvas: Canvas, obj: JSONObject, rect: RectF) {
    val label = if (obj.isNull("text")) "" else obj.optString("text", "").trim()
    if (label.isEmpty()) return
    val colorHex = if (obj.isNull("color")) null else obj.optString("color")
    val color = parseColorSafe(colorHex, Color.parseColor("#1D4ED8"))
    val bgHex = if (obj.isNull("bgColor")) "" else obj.optString("bgColor", "")
    val opacity = obj.optDouble("opacity", 1.0).coerceIn(0.05, 1.0)
    val alphaInt = (opacity * 255).roundToInt().coerceIn(10, 255)

    if (bgHex.isNotBlank()) {
      val bgColor = parseColorSafe(bgHex, Color.WHITE)
      val bgAlpha = (Color.alpha(bgColor) * opacity).roundToInt().coerceIn(10, 255)
      val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
        this.color = Color.rgb(Color.red(bgColor), Color.green(bgColor), Color.blue(bgColor))
        alpha = bgAlpha
      }
      canvas.drawRoundRect(rect, 6f, 6f, bgPaint)
    }

    val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.FILL
      this.color = color
      alpha = alphaInt
      isFakeBoldText = true
      textAlign = Paint.Align.CENTER
      textSize = (rect.height() * 0.58f).coerceAtLeast(12f)
    }
    val measured = textPaint.measureText(label)
    if (measured > rect.width() * 0.92f && measured > 0f) {
      textPaint.textSize = (textPaint.textSize * (rect.width() * 0.92f / measured)).coerceAtLeast(10f)
    }
    val fm = textPaint.fontMetrics
    val baseline = rect.centerY() - (fm.ascent + fm.descent) / 2f
    canvas.drawText(label, rect.centerX(), baseline, textPaint)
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
      val srcBmp = decodeOrientedBitmap(fileUri)
      if (srcBmp == null) {
        promise.reject("ENOENT", "Source image could not be decoded")
        return
      }

      val w = srcBmp.width.toFloat()
      val h = srcBmp.height.toFloat()

      val sx0 = (tlX.coerceIn(0.0, 1.0) * w).toFloat()
      val sy0 = (tlY.coerceIn(0.0, 1.0) * h).toFloat()
      val sx1 = (trX.coerceIn(0.0, 1.0) * w).toFloat()
      val sy1 = (trY.coerceIn(0.0, 1.0) * h).toFloat()
      val sx2 = (brX.coerceIn(0.0, 1.0) * w).toFloat()
      val sy2 = (brY.coerceIn(0.0, 1.0) * h).toFloat()
      val sx3 = (blX.coerceIn(0.0, 1.0) * w).toFloat()
      val sy3 = (blY.coerceIn(0.0, 1.0) * h).toFloat()

      if (!isConvexClockwise(sx0, sy0, sx1, sy1, sx2, sy2, sx3, sy3) ||
        quadPixelArea(sx0, sy0, sx1, sy1, sx2, sy2, sx3, sy3) < (w * h * 0.008f)
      ) {
        srcBmp.recycle()
        promise.reject("INVALID_QUAD", "Selected corners must form a valid convex document area")
        return
      }

      val topW = hypot((sx1 - sx0).toDouble(), (sy1 - sy0).toDouble())
      val botW = hypot((sx2 - sx3).toDouble(), (sy2 - sy3).toDouble())
      val leftH = hypot((sx3 - sx0).toDouble(), (sy3 - sy0).toDouble())
      val rightH = hypot((sx2 - sx1).toDouble(), (sy2 - sy1).toDouble())

      // Single proportional scale factor preserves exact aspect ratio for landscape, portrait & panoramic crops
      val rawW = max(topW, botW).coerceAtLeast(64.0)
      val rawH = max(leftH, rightH).coerceAtLeast(64.0)
      val maxOutDim = 4096.0
      val downScale = if (max(rawW, rawH) > maxOutDim) maxOutDim / max(rawW, rawH) else 1.0
      val outW = (rawW * downScale).roundToInt().coerceAtLeast(64)
      val outH = (rawH * downScale).roundToInt().coerceAtLeast(64)

      // Preview rotates the image by +tiltDegrees around its center beneath upright handles.
      // Mapping screen-space corners inversely by -tiltDegrees yields the exact unrotated source
      // coordinates in ONE crisp perspective pass with zero double-resampling or corner clipping.
      val cx = w / 2f
      val cy = h / 2f
      val rad = Math.toRadians(-tiltDegrees.coerceIn(-15.0, 15.0))
      val cosT = cos(rad).toFloat()
      val sinT = sin(rad).toFloat()
      fun unrotateX(sx: Float, sy: Float): Float = cx + (sx - cx) * cosT - (sy - cy) * sinT
      fun unrotateY(sx: Float, sy: Float): Float = cy + (sx - cx) * sinT + (sy - cy) * cosT

      val srcPts = floatArrayOf(
        unrotateX(sx0, sy0), unrotateY(sx0, sy0),
        unrotateX(sx1, sy1), unrotateY(sx1, sy1),
        unrotateX(sx2, sy2), unrotateY(sx2, sy2),
        unrotateX(sx3, sy3), unrotateY(sx3, sy3)
      )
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

      val outUri = saveBitmap(warped, File(reactCtx.filesDir, "scanned-docs"), "straightened", "jpeg", 96)
      warped.recycle()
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
    worker.execute {
      try {
        val srcBmp = decodeOrientedBitmap(fileUri)
        if (srcBmp == null) {
          promise.reject("ENOENT", "Source image could not be decoded")
          return@execute
        }

        val c = contrast.coerceIn(0.5, 1.8).toFloat()
        val bFactor = (1.0 + brightness.coerceIn(-0.45, 0.45)).toFloat().coerceAtLeast(0.4f)
        // Match RN/CSS filter order: contrast(c) then brightness(bFactor)
        // out = bFactor * (c * (v - 127.5) + 127.5) = (bFactor * c) * v + bFactor * (-0.5 * c + 0.5) * 255
        val scale = bFactor * c
        val translate = bFactor * ((-0.5f * c + 0.5f) * 255f)

        val cm = ColorMatrix(
          floatArrayOf(
            scale, 0f, 0f, 0f, translate,
            0f, scale, 0f, 0f, translate,
            0f, 0f, scale, 0f, translate,
            0f, 0f, 0f, 1f, 0f
          )
        )

        val outBmp = Bitmap.createBitmap(srcBmp.width, srcBmp.height, Bitmap.Config.ARGB_8888)
        try {
          val canvas = Canvas(outBmp)
          canvas.drawColor(Color.WHITE)
          val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
            colorFilter = ColorMatrixColorFilter(cm)
          }
          canvas.drawBitmap(srcBmp, 0f, 0f, paint)
          srcBmp.recycle()

          val outUri = saveBitmap(outBmp, File(reactCtx.filesDir, "scanned-docs"), "adjusted", "jpeg", 96)
          promise.resolve(outUri)
        } finally {
          if (!srcBmp.isRecycled) srcBmp.recycle()
          outBmp.recycle()
        }
      } catch (e: Throwable) {
        promise.reject("ADJUST_FAILED", e.message ?: "Failed to adjust image", e)
      }
    }
  }

  /**
   * 100% offline Shadow & Uneven Lighting Removal ("De-Shadow" / Flat Paper).
   * Estimates local illumination B(x,y) and normalizes paper brightness while keeping ink & photos vivid.
   */
  @ReactMethod
  fun deshadowImage(
    fileUri: String,
    strength: Double,
    promise: Promise
  ) {
    worker.execute {
      try {
        val srcBmp = decodeOrientedBitmap(fileUri)
        if (srcBmp == null) {
          promise.reject("ENOENT", "Source image could not be decoded")
          return@execute
        }
        val outBmp = try {
          computeDeshadowedBitmap(srcBmp, strength.toFloat().coerceIn(0f, 1f))
        } finally {
          srcBmp.recycle()
        }
        val outUri = try {
          saveBitmap(outBmp, File(reactCtx.filesDir, "scanned-docs"), "deshadowed", "jpeg", 96)
        } finally {
          outBmp.recycle()
        }
        promise.resolve(outUri)
      } catch (e: Throwable) {
        promise.reject("DESHADOW_FAILED", e.message ?: "Failed to remove shadows", e)
      }
    }
  }

  /**
   * 100% offline Real Ink Signature & Rubber Stamp Extractor.
   * Converts near-white paper background to alpha=0 with anti-aliased edges and auto-crops transparent padding.
   */
  @ReactMethod
  fun extractInkStamp(
    fileUri: String,
    threshold: Double,
    promise: Promise
  ) {
    worker.execute {
      try {
        val srcBmp = decodeOrientedBitmap(fileUri, 1600)
        if (srcBmp == null) {
          promise.reject("ENOENT", "Source image could not be decoded")
          return@execute
        }
        val w = srcBmp.width
        val h = srcBmp.height
        val pixels = IntArray(w * h)
        try {
          srcBmp.getPixels(pixels, 0, w, 0, 0, w, h)
        } finally {
          srcBmp.recycle()
        }

        val t = threshold.coerceIn(0.4, 0.95)
        val softStart = (t - 0.14).coerceAtLeast(0.15)
        var minX = w; var minY = h; var maxX = -1; var maxY = -1

        for (y in 0 until h) {
          val rowOff = y * w
          for (x in 0 until w) {
            val c = pixels[rowOff + x]
            val origAlpha = Color.alpha(c)
            val r = Color.red(c)
            val g = Color.green(c)
            val b = Color.blue(c)
            val lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0
            val maxC = max(r, max(g, b))
            val minC = min(r, min(g, b))
            val sat = if (maxC == 0) 0.0 else (maxC - minC).toDouble() / maxC.toDouble()

            val alpha = when {
              origAlpha < 16 || (lum >= t && sat < 0.30) -> 0
              lum > softStart && sat < 0.30 -> {
                val frac = ((t - lum) / (t - softStart)).coerceIn(0.0, 1.0)
                (origAlpha * frac).roundToInt().coerceIn(0, 255)
              }
              else -> origAlpha
            }

            pixels[rowOff + x] = Color.argb(alpha, r, g, b)
            if (alpha > 12) {
              if (x < minX) minX = x
              if (x > maxX) maxX = x
              if (y < minY) minY = y
              if (y > maxY) maxY = y
            }
          }
        }

        if (maxX < minX || maxY < minY) {
          promise.reject("NO_INK_DETECTED", "No ink or stamp detected. Try photographing darker ink on bright paper.")
          return@execute
        }

        val fullOut = Bitmap.createBitmap(pixels, w, h, Bitmap.Config.ARGB_8888)
        val pad = 4
        val cx = max(0, minX - pad)
        val cy = max(0, minY - pad)
        val cw = min(w - cx, (maxX - minX + 1) + pad * 2).coerceAtLeast(1)
        val ch = min(h - cy, (maxY - minY + 1) + pad * 2).coerceAtLeast(1)
        val finalBmp = try {
          Bitmap.createBitmap(fullOut, cx, cy, cw, ch)
        } finally {
          fullOut.recycle()
        }

        val outUri = try {
          saveBitmap(finalBmp, File(reactCtx.filesDir, "signatures"), "ink_stamp", "png", 100)
        } finally {
          finalBmp.recycle()
        }
        promise.resolve(outUri)
      } catch (e: Throwable) {
        promise.reject("EXTRACT_STAMP_FAILED", e.message ?: "Failed to extract ink signature or stamp", e)
      }
    }
  }

  /**
   * 100% offline Book Spread Auto-Split (2-in-1 -> 2 Clean Pages).
   * Splits vertically or horizontally at splitRatio and optionally cleans the center spine shadow.
   */
  @ReactMethod
  fun splitSpreadImage(
    fileUri: String,
    orientation: String,
    splitRatio: Double,
    deshadowGutter: Boolean,
    promise: Promise
  ) {
    worker.execute {
      try {
        val srcBmp = decodeOrientedBitmap(fileUri)
        if (srcBmp == null) {
          promise.reject("ENOENT", "Source image could not be decoded")
          return@execute
        }
        val w = srcBmp.width
        val h = srcBmp.height
        val ratio = splitRatio.coerceIn(0.2, 0.8)
        val isHorizontal = orientation.equals("horizontal", ignoreCase = true)

        var firstBmp: Bitmap
        var secondBmp: Bitmap
        try {
          if (isHorizontal) {
            val minSlice = min(32, max(1, h / 4))
            val splitY = (h * ratio).roundToInt().coerceIn(minSlice, max(minSlice, h - minSlice))
            firstBmp = Bitmap.createBitmap(srcBmp, 0, 0, w, splitY)
            secondBmp = Bitmap.createBitmap(srcBmp, 0, splitY, w, max(1, h - splitY))
          } else {
            val minSlice = min(32, max(1, w / 4))
            val splitX = (w * ratio).roundToInt().coerceIn(minSlice, max(minSlice, w - minSlice))
            firstBmp = Bitmap.createBitmap(srcBmp, 0, 0, splitX, h)
            secondBmp = Bitmap.createBitmap(srcBmp, splitX, 0, max(1, w - splitX), h)
          }
        } finally {
          srcBmp.recycle()
        }

        try {
          if (deshadowGutter) {
            val cleanFirst = computeDeshadowedBitmap(firstBmp, 0.65f)
            firstBmp.recycle()
            firstBmp = cleanFirst
            val cleanSecond = computeDeshadowedBitmap(secondBmp, 0.65f)
            secondBmp.recycle()
            secondBmp = cleanSecond
          }

          val outDir = File(reactCtx.filesDir, "scanned-docs")
          val firstUri = saveBitmap(firstBmp, outDir, "split_a", "jpeg", 96)
          val secondUri = saveBitmap(secondBmp, outDir, "split_b", "jpeg", 96)

          val res = Arguments.createMap()
          res.putString("firstUri", firstUri)
          res.putString("secondUri", secondUri)
          promise.resolve(res)
        } finally {
          if (!firstBmp.isRecycled) firstBmp.recycle()
          if (!secondBmp.isRecycled) secondBmp.recycle()
        }
      } catch (e: Throwable) {
        promise.reject("SPLIT_FAILED", e.message ?: "Failed to split spread", e)
      }
    }
  }

  /**
   * Computes a 64-bin luminance histogram + shadow/highlight clipping percentages.
   */
  @ReactMethod
  fun computeHistogram(fileUri: String, promise: Promise) {
    try {
      val bmp = decodeOrientedBitmap(fileUri, 512)
      if (bmp == null) {
        promise.reject("ENOENT", "Source image could not be decoded")
        return
      }
      val w = bmp.width
      val h = bmp.height
      val px = IntArray(w * h)
      bmp.getPixels(px, 0, w, 0, 0, w, h)
      bmp.recycle()

      val bins = IntArray(64)
      var clipLow = 0
      var clipHigh = 0
      for (c in px) {
        val lum = (0.299 * Color.red(c) + 0.587 * Color.green(c) + 0.114 * Color.blue(c)).roundToInt().coerceIn(0, 255)
        bins[(lum / 4).coerceIn(0, 63)]++
        if (lum <= 4) clipLow++
        if (lum >= 251) clipHigh++
      }
      val maxBin = bins.maxOrNull()?.coerceAtLeast(1) ?: 1
      val normBins = Arguments.createArray()
      for (v in bins) {
        normBins.pushDouble(v.toDouble() / maxBin.toDouble())
      }
      val total = px.size.coerceAtLeast(1).toDouble()
      val res = Arguments.createMap()
      res.putArray("bins", normBins)
      res.putDouble("clipLowPct", (clipLow / total) * 100.0)
      res.putDouble("clipHighPct", (clipHigh / total) * 100.0)
      promise.resolve(res)
    } catch (e: Throwable) {
      promise.reject("HISTOGRAM_FAILED", e.message ?: "Failed to compute histogram", e)
    }
  }

  /**
   * 100% offline Tone Lab: Levels (black/midtone gamma/white), curve presets,
   * White Balance (temp/tint + grey-world Auto WB), saturation, De-Shadow, and Unsharp Mask.
   */
  @ReactMethod
  fun applyToneRecipe(fileUri: String, recipeJson: String, promise: Promise) {
    worker.execute {
      try {
        var bmp = decodeOrientedBitmap(fileUri)
        if (bmp == null) {
          promise.reject("ENOENT", "Source image could not be decoded")
          return@execute
        }
        val cfg = JSONObject(recipeJson)
        val deshadow = cfg.optDouble("deshadow", 0.0).toFloat().coerceIn(0f, 1f)
        if (deshadow >= 0.01f) {
          val ds = try {
            computeDeshadowedBitmap(bmp, deshadow)
          } finally {
            bmp.recycle()
          }
          bmp = ds
        }

        val blackPt = cfg.optDouble("blackPoint", 0.0).coerceIn(0.0, 100.0)
        val whitePt = cfg.optDouble("whitePoint", 255.0).coerceIn(blackPt + 16.0, 255.0)
        val gamma = cfg.optDouble("gamma", 1.0).coerceIn(0.4, 2.5)
        val curvePreset = cfg.optString("curvePreset", "none")
        val temp = cfg.optDouble("temperature", 0.0).coerceIn(-50.0, 50.0)
        val tint = cfg.optDouble("tint", 0.0).coerceIn(-50.0, 50.0)
        val autoWb = cfg.optBoolean("autoWhiteBalance", false)
        val saturation = cfg.optDouble("saturation", 1.0).coerceIn(0.0, 2.0)
        val sharpen = cfg.optDouble("sharpen", 0.0).coerceIn(0.0, 1.0)

        val lut = IntArray(256)
        val span = (whitePt - blackPt).coerceAtLeast(1.0)
        val invGamma = 1.0 / gamma
        for (i in 0 until 256) {
          var t = ((i - blackPt) / span).coerceIn(0.0, 1.0)
          t = t.pow(invGamma)
          t = when (curvePreset) {
            "sCurve" -> t * t * (3.0 - 2.0 * t)
            "liftShadows" -> t.pow(0.78)
            "crispInk" -> when {
              t < 0.35 -> t * 0.72
              t <= 0.72 -> 0.252 + ((t - 0.35) / 0.37) * (0.72 - 0.252)
              else -> min(1.0, 0.72 + (t - 0.72) * 1.45)
            }
            else -> t
          }
          lut[i] = (t * 255.0).roundToInt().coerceIn(0, 255)
        }

        val w = bmp.width
        val h = bmp.height
        val px = IntArray(w * h)
        try {
          bmp.getPixels(px, 0, w, 0, 0, w, h)
        } finally {
          bmp.recycle()
        }

      var wbR = 1.0
      var wbG = 1.0
      var wbB = 1.0
      if (autoWb) {
        var sumR = 0L; var sumG = 0L; var sumB = 0L; var cnt = 0L
        val step = max(1, px.size / 12000)
        var i = 0
        while (i < px.size) {
          val c = px[i]
          sumR += Color.red(c); sumG += Color.green(c); sumB += Color.blue(c); cnt++
          i += step
        }
        val avgR = (sumR.toDouble() / cnt.coerceAtLeast(1)).coerceAtLeast(1.0)
        val avgG = (sumG.toDouble() / cnt.coerceAtLeast(1)).coerceAtLeast(1.0)
        val avgB = (sumB.toDouble() / cnt.coerceAtLeast(1)).coerceAtLeast(1.0)
        val gray = (avgR + avgG + avgB) / 3.0
        wbR = (gray / avgR).coerceIn(0.75, 1.35)
        wbG = (gray / avgG).coerceIn(0.75, 1.35)
        wbB = (gray / avgB).coerceIn(0.75, 1.35)
      }

      val rShift = temp * 0.9
      val bShift = -temp * 0.9
      val gShift = tint * 0.7

      for (i in px.indices) {
        val c = px[i]
        var r = (Color.red(c) * wbR + rShift).roundToInt().coerceIn(0, 255)
        var g = (Color.green(c) * wbG + gShift).roundToInt().coerceIn(0, 255)
        var b = (Color.blue(c) * wbB + bShift).roundToInt().coerceIn(0, 255)

        r = lut[r]; g = lut[g]; b = lut[b]

        if (abs(saturation - 1.0) > 0.01) {
          val lum = 0.299 * r + 0.587 * g + 0.114 * b
          r = (lum + (r - lum) * saturation).roundToInt().coerceIn(0, 255)
          g = (lum + (g - lum) * saturation).roundToInt().coerceIn(0, 255)
          b = (lum + (b - lum) * saturation).roundToInt().coerceIn(0, 255)
        }
        px[i] = Color.argb(Color.alpha(c), r, g, b)
      }

      if (sharpen >= 0.02) {
        val blurred = boxBlurRgb(px, w, h, 1)
        val amt = sharpen * 1.35
        for (i in px.indices) {
          val oc = px[i]
          val bc = blurred[i]
          val r = (Color.red(oc) + (Color.red(oc) - Color.red(bc)) * amt).roundToInt().coerceIn(0, 255)
          val g = (Color.green(oc) + (Color.green(oc) - Color.green(bc)) * amt).roundToInt().coerceIn(0, 255)
          val b = (Color.blue(oc) + (Color.blue(oc) - Color.blue(bc)) * amt).roundToInt().coerceIn(0, 255)
          px[i] = Color.argb(Color.alpha(oc), r, g, b)
        }
      }

        val outBmp = Bitmap.createBitmap(px, w, h, Bitmap.Config.ARGB_8888)
        val outUri = try {
          saveBitmap(outBmp, File(reactCtx.filesDir, "scanned-docs"), "toned", "jpeg", 96)
        } finally {
          outBmp.recycle()
        }
        promise.resolve(outUri)
      } catch (e: Throwable) {
        promise.reject("TONE_FAILED", e.message ?: "Failed to apply Tone Lab recipe", e)
      }
    }
  }

  /**
   * 100% offline Scanner Restoration Suite:
   * bleed-through removal, despeckle, and warm-paper-preserving shadow flattening.
   */
  @ReactMethod
  fun restoreDocumentImage(fileUri: String, optionsJson: String, promise: Promise) {
    worker.execute {
      try {
        val origBmp = decodeOrientedBitmap(fileUri)
        if (origBmp == null) {
          promise.reject("ENOENT", "Source image could not be decoded")
          return@execute
        }
      val cfg = JSONObject(optionsJson)
      val removeBleed = cfg.optBoolean("removeBleedThrough", false)
      val despeckle = cfg.optBoolean("despeckle", false)
      val preserveWarm = cfg.optBoolean("preserveWarmPaper", false)
      val strength = cfg.optDouble("strength", 0.75).toFloat().coerceIn(0f, 1f)

      val w = origBmp.width
      val h = origBmp.height
      // Sample original warm paper tint from outer border if requested
      var warmR = 255; var warmG = 255; var warmB = 255
      if (preserveWarm) {
        val rH = IntArray(256); val gH = IntArray(256); val bH = IntArray(256); var cnt = 0
        val step = max(1, min(w, h) / 40)
        for (x in 0 until w step step) {
          val c1 = origBmp.getPixel(x, min(h - 1, 6))
          val c2 = origBmp.getPixel(x, max(0, h - 7))
          rH[Color.red(c1)]++; gH[Color.green(c1)]++; bH[Color.blue(c1)]++; cnt++
          rH[Color.red(c2)]++; gH[Color.green(c2)]++; bH[Color.blue(c2)]++; cnt++
        }
        warmR = medianFromHistogram(rH, cnt).coerceAtLeast(210)
        warmG = medianFromHistogram(gH, cnt).coerceAtLeast(205)
        warmB = medianFromHistogram(bH, cnt).coerceAtLeast(195)
      }

      val flatBmp = computeDeshadowedBitmap(origBmp, strength)
      origBmp.recycle()

      val px = IntArray(w * h)
      flatBmp.getPixels(px, 0, w, 0, 0, w, h)
      flatBmp.recycle()

      if (removeBleed) {
        for (i in px.indices) {
          val c = px[i]
          val r = Color.red(c); val g = Color.green(c); val b = Color.blue(c)
          val lum = 0.299 * r + 0.587 * g + 0.114 * b
          val sat = (max(r, max(g, b)) - min(r, min(g, b)))
          // Suppress faint grey show-through from reverse side of thin paper
          if (lum > 182.0 && sat < 28) {
            val lift = ((lum - 182.0) / 73.0).coerceIn(0.0, 1.0)
            val nr = (r + (255 - r) * lift).roundToInt().coerceIn(0, 255)
            val ng = (g + (255 - g) * lift).roundToInt().coerceIn(0, 255)
            val nb = (b + (255 - b) * lift).roundToInt().coerceIn(0, 255)
            px[i] = Color.rgb(nr, ng, nb)
          }
        }
      }

      if (despeckle && w > 4 && h > 4) {
        val copy = px.clone()
        for (y in 1 until h - 1) {
          val row = y * w
          for (x in 1 until w - 1) {
            val c = copy[row + x]
            val lum = (Color.red(c) + Color.green(c) + Color.blue(c)) / 3
            if (lum < 170) {
              // Count bright orthogonal neighbors; isolated dark speck has >=3 bright neighbors
              var brightN = 0
              val n1 = copy[row + x - 1]
              val n2 = copy[row + x + 1]
              val n3 = copy[row - w + x]
              val n4 = copy[row + w + x]
              if ((Color.red(n1) + Color.green(n1) + Color.blue(n1)) / 3 > 215) brightN++
              if ((Color.red(n2) + Color.green(n2) + Color.blue(n2)) / 3 > 215) brightN++
              if ((Color.red(n3) + Color.green(n3) + Color.blue(n3)) / 3 > 215) brightN++
              if ((Color.red(n4) + Color.green(n4) + Color.blue(n4)) / 3 > 215) brightN++
              if (brightN >= 3) {
                px[row + x] = Color.rgb(
                  (Color.red(n1) + Color.red(n2) + Color.red(n3) + Color.red(n4)) / 4,
                  (Color.green(n1) + Color.green(n2) + Color.green(n3) + Color.green(n4)) / 4,
                  (Color.blue(n1) + Color.blue(n2) + Color.blue(n3) + Color.blue(n4)) / 4
                )
              }
            }
          }
        }
      }

      if (preserveWarm) {
        val tr = warmR / 255.0
        val tg = warmG / 255.0
        val tb = warmB / 255.0
        for (i in px.indices) {
          val c = px[i]
          px[i] = Color.rgb(
            (Color.red(c) * tr).roundToInt().coerceIn(0, 255),
            (Color.green(c) * tg).roundToInt().coerceIn(0, 255),
            (Color.blue(c) * tb).roundToInt().coerceIn(0, 255)
          )
        }
      }

        val outBmp = Bitmap.createBitmap(px, w, h, Bitmap.Config.ARGB_8888)
        val outUri = try {
          saveBitmap(outBmp, File(reactCtx.filesDir, "scanned-docs"), "restored", "jpeg", 96)
        } finally {
          outBmp.recycle()
        }
        promise.resolve(outUri)
      } catch (e: Throwable) {
        promise.reject("RESTORE_FAILED", e.message ?: "Failed to restore document", e)
      }
    }
  }

  /**
   * 100% offline Canvas Expand / Paper Extension to A4, Letter, or Square using border-matched paper tone.
   */
  @ReactMethod
  fun expandCanvasImage(
    fileUri: String,
    targetAspect: String,
    offsetX: Double,
    offsetY: Double,
    scale: Double,
    promise: Promise
  ) {
    worker.execute {
      try {
        val srcBmp = decodeOrientedBitmap(fileUri)
        if (srcBmp == null) {
          promise.reject("ENOENT", "Source image could not be decoded")
          return@execute
        }
        val sw = srcBmp.width
        val sh = srcBmp.height

        // Sample all 4 outer border strips evenly for seamless paper extension at any resolution
        val rH = IntArray(256); val gH = IntArray(256); val bH = IntArray(256); var cnt = 0
        val ring = min(12, max(2, min(sw, sh) / 20))
        val xStep = max(1, sw / 64)
        val yStep = max(1, sh / 64)
        val stripStep = max(1, ring / 3)
        fun samplePixel(px: Int, py: Int) {
          val c = srcBmp.getPixel(px.coerceIn(0, sw - 1), py.coerceIn(0, sh - 1))
          rH[Color.red(c)]++; gH[Color.green(c)]++; bH[Color.blue(c)]++; cnt++
        }
        for (y in 0 until ring step stripStep) {
          for (x in 0 until sw step xStep) {
            samplePixel(x, y)
            samplePixel(x, sh - 1 - y)
          }
        }
        for (x in 0 until ring step stripStep) {
          for (y in 0 until sh step yStep) {
            samplePixel(x, y)
            samplePixel(sw - 1 - x, y)
          }
        }
        val paperColor = Color.rgb(
          medianFromHistogram(rH, cnt),
          medianFromHistogram(gH, cnt),
          medianFromHistogram(bH, cnt)
        )

      val ratio = when (targetAspect) {
        "letter" -> 8.5 / 11.0
        "square" -> 1.0
        else -> 210.0 / 297.0 // A4
      }
      val safeScale = scale.coerceIn(0.5, 1.0)
      val minW = (sw / safeScale).roundToInt()
      val minH = (sh / safeScale).roundToInt()
      var outW = minW
      var outH = (outW / ratio).roundToInt()
      if (outH < minH) {
        outH = minH
        outW = (outH * ratio).roundToInt()
      }
      val maxDim = 3200.0
      if (max(outW, outH) > maxDim) {
        val ds = maxDim / max(outW, outH)
        outW = (outW * ds).roundToInt().coerceAtLeast(64)
        outH = (outH * ds).roundToInt().coerceAtLeast(64)
      }

      val drawScale = min(outW.toDouble() / sw, outH.toDouble() / sh) * safeScale
      val drawW = (sw * drawScale).toFloat()
      val drawH = (sh * drawScale).toFloat()
      val ox = offsetX.coerceIn(-0.45, 0.45).toFloat()
      val oy = offsetY.coerceIn(-0.45, 0.45).toFloat()
      val left = ((outW - drawW) / 2f) + ox * (outW - drawW)
      val top = ((outH - drawH) / 2f) + oy * (outH - drawH)

      val outBmp = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(outBmp)
      canvas.drawColor(paperColor)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
      canvas.drawBitmap(srcBmp, null, RectF(left, top, left + drawW, top + drawH), paint)
      srcBmp.recycle()

        val outUri = saveBitmap(outBmp, File(reactCtx.filesDir, "scanned-docs"), "expanded", "jpeg", 96)
        outBmp.recycle()
        promise.resolve(outUri)
      } catch (e: Throwable) {
        promise.reject("EXPAND_FAILED", e.message ?: "Failed to expand page canvas", e)
      }
    }
  }

  /**
   * On-device ML Kit OCR returning normalized [0..1] line bounding boxes for Offline Auto-Redact.
   */
  @ReactMethod
  fun recognizeTextBlocks(fileUri: String, promise: Promise) {
    worker.execute {
      var bmp: Bitmap? = null
      var recognizer: com.google.mlkit.vision.text.TextRecognizer? = null
      try {
        bmp = decodeOrientedBitmap(fileUri, 2048)
        if (bmp == null) {
          promise.reject("ENOENT", "Source image could not be decoded")
          return@execute
        }
        val activeBmp = bmp
        val w = activeBmp.width.toDouble().coerceAtLeast(1.0)
        val h = activeBmp.height.toDouble().coerceAtLeast(1.0)
        val image = InputImage.fromBitmap(activeBmp, 0)
        val activeRecognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        recognizer = activeRecognizer
        activeRecognizer.process(image)
          .addOnSuccessListener(worker) { visionText ->
            try {
              val arr = Arguments.createArray()
              for (block in visionText.textBlocks) {
                for (line in block.lines) {
                  val box = line.boundingBox ?: continue
                  val left = (box.left / w).coerceIn(0.0, 1.0)
                  val top = (box.top / h).coerceIn(0.0, 1.0)
                  val right = (box.right / w).coerceIn(0.0, 1.0)
                  val bottom = (box.bottom / h).coerceIn(0.0, 1.0)
                  val bw = (right - left).coerceIn(0.0, 1.0)
                  val bh = (bottom - top).coerceIn(0.0, 1.0)
                  if (bw <= 0.0 || bh <= 0.0) continue
                  val item = Arguments.createMap()
                  item.putString("text", line.text)
                  item.putDouble("x", left)
                  item.putDouble("y", top)
                  item.putDouble("width", bw)
                  item.putDouble("height", bh)
                  arr.pushMap(item)
                }
              }
              promise.resolve(arr)
            } finally {
              if (!activeBmp.isRecycled) activeBmp.recycle()
              activeRecognizer.close()
            }
          }
          .addOnFailureListener(worker) { err ->
            if (!activeBmp.isRecycled) activeBmp.recycle()
            activeRecognizer.close()
            promise.reject("OCR_BOX_FAILED", err.message ?: "On-device text detection failed", err)
          }
          .addOnCanceledListener(worker) {
            if (!activeBmp.isRecycled) activeBmp.recycle()
            activeRecognizer.close()
            promise.reject("OCR_BOX_CANCELED", "On-device text detection was canceled")
          }
      } catch (e: Throwable) {
        if (bmp != null && !bmp.isRecycled) bmp.recycle()
        try { recognizer?.close() } catch (_: Throwable) {}
        promise.reject("OCR_BOX_FAILED", e.message ?: "On-device text detection failed", e)
      }
    }
  }

  /**
   * Authoritative offline page rasterizer used by ALL exports (JPG, PNG, PDF, Word, Folder).
   * Permanently burns rotation, color filter, opaque black redaction, opaque whiteout,
   * translucent highlight, and vector signatures directly into the exported bitmap pixels.
   */
  @ReactMethod
  fun renderEditedPage(
    fileUri: String,
    rotationDegrees: Int,
    filter: String,
    annotationsJson: String,
    maxWidth: Int,
    format: String,
    jpegQuality: Int,
    promise: Promise
  ) {
    worker.execute {
      try {
        var bmp = decodeOrientedBitmap(fileUri)
        if (bmp == null) {
          promise.reject("ENOENT", "Source image could not be decoded")
          return@execute
        }

        val rot = ((rotationDegrees % 360) + 360) % 360
        if (rot != 0) {
          val m = Matrix().apply { postRotate(rot.toFloat()) }
          val rotated = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, m, true)
          if (rotated !== bmp) bmp.recycle()
          bmp = rotated
        }

        // Downscale proportionally ONLY when maxWidth > 0 and source is wider (never upscale)
        if (maxWidth > 0 && bmp.width > maxWidth) {
          val scale = maxWidth.toFloat() / bmp.width.toFloat()
          val targetH = (bmp.height * scale).roundToInt().coerceAtLeast(1)
          val scaled = Bitmap.createScaledBitmap(bmp, maxWidth, targetH, true)
          if (scaled !== bmp) bmp.recycle()
          bmp = scaled
        }

        val outW = bmp.width
        val outH = bmp.height
        val outBmp = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888)
        try {
          val canvas = Canvas(outBmp)
          canvas.drawColor(Color.WHITE)

          val imgPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
          val filterCm = buildFilterColorMatrix(filter)
          if (filterCm != null) {
            imgPaint.colorFilter = ColorMatrixColorFilter(filterCm)
          }
          canvas.drawBitmap(bmp, 0f, 0f, imgPaint)
          bmp.recycle()

          if (annotationsJson.isNotBlank() && annotationsJson != "[]") {
            val arr = JSONArray(annotationsJson)
            val boxPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
            for (i in 0 until arr.length()) {
              val obj = arr.optJSONObject(i) ?: continue
              val type = obj.optString("type")
              val ax = obj.optDouble("x", 0.0).coerceIn(0.0, 1.0).toFloat()
              val ay = obj.optDouble("y", 0.0).coerceIn(0.0, 1.0).toFloat()
              val aw = obj.optDouble("width", 0.0).coerceIn(0.0, 1.0).toFloat()
              val ah = obj.optDouble("height", 0.0).coerceIn(0.0, 1.0).toFloat()
              val annOpacity = obj.optDouble("opacity", 1.0).coerceIn(0.05, 1.0).toFloat()
              val rect = RectF(
                ax * outW,
                ay * outH,
                ((ax + aw).coerceAtMost(1f)) * outW,
                ((ay + ah).coerceAtMost(1f)) * outH
              )

              when (type) {
                "redact" -> {
                  boxPaint.color = Color.BLACK
                  canvas.drawRect(rect, boxPaint)
                }
                "whiteout" -> {
                  boxPaint.color = Color.WHITE
                  canvas.drawRect(rect, boxPaint)
                }
                "heal" -> {
                  applyPaperHealRect(outBmp, canvas, rect)
                }
                "highlight" -> {
                  val hlAlpha = (97f * annOpacity).roundToInt().coerceIn(10, 255)
                  boxPaint.color = Color.argb(hlAlpha, 250, 204, 21)
                  canvas.drawRect(rect, boxPaint)
                }
                "signature" -> {
                  val svg = if (obj.isNull("svgMarkup")) "" else obj.optString("svgMarkup", "")
                  if (svg.isNotBlank()) {
                    drawSignatureSvg(canvas, svg, rect, annOpacity)
                  }
                }
                "stamp" -> {
                  val imgUri = if (obj.isNull("imageUri")) "" else obj.optString("imageUri", "")
                  if (imgUri.isNotBlank()) {
                    drawStampImage(canvas, imgUri, rect, annOpacity)
                  }
                }
                "path" -> {
                  drawFreehandPath(canvas, obj, outW, outH)
                }
                "shape" -> {
                  drawShapeAnnotation(canvas, obj, rect, outW, outH)
                }
                "text" -> {
                  drawTextAnnotation(canvas, obj, rect)
                }
              }
            }
          }

          val outUri = saveBitmap(outBmp, reactCtx.cacheDir, "rendered_page", format, jpegQuality)
          promise.resolve(outUri)
        } finally {
          if (!bmp.isRecycled) bmp.recycle()
          outBmp.recycle()
        }
      } catch (e: Throwable) {
        promise.reject("RENDER_FAILED", e.message ?: "Failed to render edited page", e)
      }
    }
  }

  /**
   * Fast offline document corner detector (Samsung/Adobe-style Auto-detect for Gallery photos).
   * Uses a 4-neighbor foreground filter to ignore isolated table specks and returns
   * { detected: false } when no clear page borders exist (preserving manual user corners).
   */
  @ReactMethod
  fun detectDocumentCorners(fileUri: String, promise: Promise) {
    worker.execute {
      try {
        val srcBmp = decodeOrientedBitmap(fileUri, 1200)
        if (srcBmp == null) {
          promise.reject("DECODE_FAILED", "Could not read image file")
          return@execute
        }

        val maxSide = 280
        val scale = maxSide.toFloat() / max(srcBmp.width, srcBmp.height).coerceAtLeast(1)
        val w = (srcBmp.width * scale).roundToInt().coerceIn(32, maxSide)
        val h = (srcBmp.height * scale).roundToInt().coerceIn(32, maxSide)
        val small = Bitmap.createScaledBitmap(srcBmp, w, h, true)
        if (small !== srcBmp) srcBmp.recycle()

        val pixels = IntArray(w * h)
        try {
          small.getPixels(pixels, 0, w, 0, 0, w, h)
        } finally {
          small.recycle()
        }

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

      val threshold = 96
      val fgMask = BooleanArray(w * h)
      for (y in border until (h - border)) {
        val rowOff = y * w
        for (x in border until (w - border)) {
          val c = pixels[rowOff + x]
          val diff = abs(Color.red(c) - meanR) + abs(Color.green(c) - meanG) + abs(Color.blue(c) - meanB)
          if (diff > threshold) {
            fgMask[rowOff + x] = true
          }
        }
      }

      // Find extreme corners of noise-filtered foreground pixels (>= 2 orthogonal neighbors)
      var bestTl = Double.MAX_VALUE
      var bestTr = -Double.MAX_VALUE
      var bestBr = -Double.MAX_VALUE
      var bestBl = Double.MAX_VALUE
      var tlX = 0.0; var tlY = 0.0
      var trX = 0.0; var trY = 0.0
      var brX = 0.0; var brY = 0.0
      var blX = 0.0; var blY = 0.0
      var fgCount = 0

      for (y in (border + 1) until (h - border - 1)) {
        val rowOff = y * w
        for (x in (border + 1) until (w - border - 1)) {
          if (!fgMask[rowOff + x]) continue
          var neighbors = 0
          if (fgMask[rowOff + x - 1]) neighbors++
          if (fgMask[rowOff + x + 1]) neighbors++
          if (fgMask[rowOff - w + x]) neighbors++
          if (fgMask[rowOff + w + x]) neighbors++
          if (neighbors < 2) continue

          fgCount++
          val s1 = (x + y).toDouble()
          val s2 = (x - y).toDouble()
          if (s1 < bestTl) { bestTl = s1; tlX = x.toDouble(); tlY = y.toDouble() }
          if (s2 > bestTr) { bestTr = s2; trX = x.toDouble(); trY = y.toDouble() }
          if (s1 > bestBr) { bestBr = s1; brX = x.toDouble(); brY = y.toDouble() }
          if (s2 < bestBl) { bestBl = s2; blX = x.toDouble(); blY = y.toDouble() }
        }
      }

      val res = Arguments.createMap()
      val coverage = fgCount.toDouble() / (w * h).toDouble()
      val validQuad =
        coverage in 0.12..0.94 &&
        isConvexClockwise(
          tlX.toFloat(), tlY.toFloat(),
          trX.toFloat(), trY.toFloat(),
          brX.toFloat(), brY.toFloat(),
          blX.toFloat(), blY.toFloat()
        ) &&
        trX - tlX > w * 0.25 &&
        brX - blX > w * 0.25 &&
        blY - tlY > h * 0.25 &&
        brY - trY > h * 0.25

      if (validQuad) {
        res.putBoolean("detected", true)
        res.putDouble("tlX", (tlX / w).coerceIn(0.0, 0.9))
        res.putDouble("tlY", (tlY / h).coerceIn(0.0, 0.9))
        res.putDouble("trX", (trX / w).coerceIn(0.1, 1.0))
        res.putDouble("trY", (trY / h).coerceIn(0.0, 0.9))
        res.putDouble("brX", (brX / w).coerceIn(0.1, 1.0))
        res.putDouble("brY", (brY / h).coerceIn(0.1, 1.0))
        res.putDouble("blX", (blX / w).coerceIn(0.0, 0.9))
        res.putDouble("blY", (blY / h).coerceIn(0.1, 1.0))
      } else {
        res.putBoolean("detected", false)
      }
      promise.resolve(res)
      } catch (e: Throwable) {
        promise.reject("DETECT_FAILED", e.message ?: "Failed to detect corners", e)
      }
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
