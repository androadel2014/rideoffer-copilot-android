package com.rideoffercopilot.receiptpicker

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

/**
 * vc14: optional receipt photo for an expense (GasApp parity), on-device only.
 *
 * - Android 13+ : the system Photo Picker (MediaStore.ACTION_PICK_IMAGES).
 * - Android 10–12: the system document picker (ACTION_OPEN_DOCUMENT, image mime types).
 * Both hand back one image the driver chose, with no permission. The bytes are copied
 * into the app's private files dir (receipts/), which is not backed up (allowBackup=false),
 * never exported and never synced.
 *
 * Kept in its own module so the MediaProjection consent flow in ScreenWatcherModule is
 * untouched. Its activity results are filtered by REQUEST_RECEIPT; every other request
 * code (including screen capture's) is ignored here.
 *
 * pick() never rejects: it resolves the file:// URI, or null when cancelled / failed.
 */
class ReceiptPickerModule : Module() {
  private var pending: PendingPick? = null

  private class PendingPick(val promise: Promise) {
    private val done = AtomicBoolean(false)
    fun resolve(uri: String?) {
      if (!done.compareAndSet(false, true)) return
      try {
        promise.resolve(uri)
      } catch (_: Throwable) {
      }
    }
  }

  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "React context unavailable" }

  override fun definition() = ModuleDefinition {
    Name("ReceiptPicker")

    OnDestroy {
      pending?.resolve(null)
      pending = null
    }

    AsyncFunction("pick") { promise: Promise ->
      launch(promise)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("remove") { uri: String ->
      try {
        val f = File(Uri.parse(uri).path ?: return@AsyncFunction false)
        val dir = receiptsDir().canonicalPath + File.separator
        // Only ever deletes our own copies.
        if (f.canonicalPath.startsWith(dir)) f.delete() else false
      } catch (_: Throwable) {
        false
      }
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode != REQUEST_RECEIPT) return@OnActivityResult
      val p = pending ?: return@OnActivityResult
      pending = null
      val src = payload.data?.data
      if (payload.resultCode != Activity.RESULT_OK || src == null) {
        p.resolve(null)
        return@OnActivityResult
      }
      val ctx = try { context.applicationContext } catch (_: Throwable) { p.resolve(null); return@OnActivityResult }
      // Copy off the main thread.
      Thread {
        p.resolve(copyIn(ctx, src))
      }.start()
    }
  }

  private fun launch(promise: Promise) {
    val p = PendingPick(promise)
    val activity = appContext.currentActivity
    if (activity == null || activity.isFinishing) {
      p.resolve(null)
      return
    }
    pending?.resolve(null)
    pending = p
    try {
      val intent = if (Build.VERSION.SDK_INT >= 33) {
        Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*")
      } else {
        Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*")
      }
      activity.startActivityForResult(intent, REQUEST_RECEIPT)
    } catch (_: Throwable) {
      pending = null
      p.resolve(null)
    }
  }

  private fun receiptsDir(): File = File(context.filesDir, "receipts").apply { mkdirs() }

  private fun copyIn(ctx: Context, src: Uri): String? {
    var out: File? = null
    return try {
      val dir = File(ctx.filesDir, "receipts").apply { mkdirs() }
      val mime = ctx.contentResolver.getType(src) ?: "image/jpeg"
      val ext = when {
        mime.contains("png") -> "png"
        mime.contains("webp") -> "webp"
        mime.contains("heic") || mime.contains("heif") -> "heic"
        else -> "jpg"
      }
      val target = File(dir, "receipt_${System.currentTimeMillis()}.$ext")
      out = target
      var total = 0L
      val input = ctx.contentResolver.openInputStream(src) ?: throw IllegalStateException("no stream")
      input.use { inp ->
        target.outputStream().use { o ->
          val buf = ByteArray(64 * 1024)
          while (true) {
            val n = inp.read(buf)
            if (n < 0) break
            total += n
            if (total > MAX_BYTES) throw IllegalStateException("too large")
            o.write(buf, 0, n)
          }
        }
      }
      Uri.fromFile(target).toString()
    } catch (_: Throwable) {
      try { out?.delete() } catch (_: Throwable) {}
      null
    }
  }

  companion object {
    private const val REQUEST_RECEIPT = 23590
    private const val MAX_BYTES = 20L * 1024 * 1024
  }
}
