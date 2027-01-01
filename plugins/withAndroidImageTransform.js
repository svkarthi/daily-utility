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
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import org.json.JSONArray
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.net.URLDecoder
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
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

  private fun openUriStream(fileUri: String): InputStream? {
    if (fileUri.startsWith("content://")) {
      return try {
        reactCtx.contentResolver.openInputStream(Uri.parse(fileUri))
      } catch (_: Throwable) {
        null
      }
    }
    val rawPath = fileUri.removePrefix("file://")
    val decodedPath = try {
      URLDecoder.decode(rawPath, "UTF-8")
    } catch (_: Throwable) {
      rawPath
    }
    val file = File(decodedPath)
    if (!file.exists()) return null
    return file.inputStream()
  }

  private fun decodeOrientedBitmap(fileUri: String, maxDecodeDim: Int = 4096): Bitmap? {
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

    val exifDegrees = try {
      val orientation = openUriStream(fileUri)?.use { stream ->
        ExifInterface(stream).getAttributeInt(
          ExifInterface.TAG_ORIENTATION,
          ExifInterface.ORIENTATION_NORMAL
        )
      } ?: ExifInterface.ORIENTATION_NORMAL
      when (orientation) {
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
    FileOutputStream(outFile).use { fos ->
      if (isPng) {
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, fos)
      } else {
        bitmap.compress(Bitmap.CompressFormat.JPEG, jpegQuality.coerceIn(40, 100), fos)
      }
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
      val cm = ColorMatrix()
      cm.setSaturation(0.82f)
      val c = 1.38f
      val b = 0.06f * 255f
      val t = ((-0.5f * c + 0.5f) * 255f) + b
      cm.postConcat(
        ColorMatrix(
          floatArrayOf(
            c, 0f, 0f, 0f, t,
            0f, c, 0f, 0f, t,
            0f, 0f, c, 0f, t,
            0f, 0f, 0f, 1f, 0f
          )
        )
      )
      return cm
    }
    if (filter == "bw") {
      val cm = ColorMatrix()
      cm.setSaturation(0f)
      val c = 1.65f
      val b = 0.10f * 255f
      val t = ((-0.5f * c + 0.5f) * 255f) + b
      cm.postConcat(
        ColorMatrix(
          floatArrayOf(
            c, 0f, 0f, 0f, t,
            0f, c, 0f, 0f, t,
            0f, 0f, c, 0f, t,
            0f, 0f, 0f, 1f, 0f
          )
        )
      )
      return cm
    }
    return null
  }

  private fun drawSignatureSvg(canvas: Canvas, svgMarkup: String, box: RectF) {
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
    try {
      val srcBmp = decodeOrientedBitmap(fileUri)
      if (srcBmp == null) {
        promise.reject("ENOENT", "Source image could not be decoded")
        return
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
      val canvas = Canvas(outBmp)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
        colorFilter = ColorMatrixColorFilter(cm)
      }
      canvas.drawBitmap(srcBmp, 0f, 0f, paint)
      srcBmp.recycle()

      val outUri = saveBitmap(outBmp, File(reactCtx.filesDir, "scanned-docs"), "adjusted", "jpeg", 96)
      outBmp.recycle()
      promise.resolve(outUri)
    } catch (e: Throwable) {
      promise.reject("ADJUST_FAILED", e.message ?: "Failed to adjust image", e)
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
    try {
      var bmp = decodeOrientedBitmap(fileUri)
      if (bmp == null) {
        promise.reject("ENOENT", "Source image could not be decoded")
        return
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
            "highlight" -> {
              boxPaint.color = Color.argb(97, 250, 204, 21)
              canvas.drawRect(rect, boxPaint)
            }
            "signature" -> {
              val svg = obj.optString("svgMarkup", "")
              if (svg.isNotBlank()) {
                drawSignatureSvg(canvas, svg, rect)
              }
            }
          }
        }
      }

      val outUri = saveBitmap(outBmp, reactCtx.cacheDir, "rendered_page", format, jpegQuality)
      outBmp.recycle()
      promise.resolve(outUri)
    } catch (e: Throwable) {
      promise.reject("RENDER_FAILED", e.message ?: "Failed to render edited page", e)
    }
  }

  /**
   * Fast offline document corner detector (Samsung/Adobe-style Auto-detect for Gallery photos).
   * Uses a 4-neighbor foreground filter to ignore isolated table specks and returns
   * { detected: false } when no clear page borders exist (preserving manual user corners).
   */
  @ReactMethod
  fun detectDocumentCorners(fileUri: String, promise: Promise) {
    try {
      val srcBmp = decodeOrientedBitmap(fileUri, 1200)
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
