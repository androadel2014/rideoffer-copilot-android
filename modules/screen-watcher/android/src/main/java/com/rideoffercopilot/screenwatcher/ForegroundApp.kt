package com.rideoffercopilot.screenwatcher

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.os.Build
import android.os.Process
import android.os.SystemClock

/**
 * vc20: which app is in front, so offers are read and verdicts drawn ONLY over the Uber or
 * Lyft driver app (field bug: a verdict was drawn over a chat app, built from numbers in a
 * screenshot of an earlier card).
 *
 * Uses Android's usage-access API (UsageStatsManager), which the driver grants once under
 * Settings → Usage access. It is NOT an Accessibility Service and reads no screen content:
 * only the package name of the app most recently brought to the front.
 *
 * Fails closed: without usage access, or if the answer can't be read, no app counts as the
 * driver app, so nothing is analysed and no verdict is drawn.
 */
internal object ForegroundApp {
  /** Uber Driver, Lyft Driver. */
  val DRIVER_APPS = setOf("com.ubercab.driver", "com.lyft.android.driver")

  private const val POLL_MS = 600L
  private const val FIRST_WINDOW_MS = 6L * 60 * 60 * 1000

  @Volatile private var lastPackage: String? = null
  @Volatile private var lastQueryWall = 0L
  @Volatile private var lastPollAt = 0L
  @Volatile private var lastAnswer = false

  fun hasAccess(ctx: Context): Boolean = try {
    val ops = ctx.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
    val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.packageName)
    } else {
      @Suppress("DEPRECATION")
      ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.packageName)
    }
    mode == AppOpsManager.MODE_ALLOWED
  } catch (_: Throwable) {
    false
  }

  /** True only while the Uber or Lyft driver app is the app in front. Cheap to call per frame. */
  fun driverAppInFront(ctx: Context): Boolean {
    val now = SystemClock.elapsedRealtime()
    if (now - lastPollAt < POLL_MS) return lastAnswer
    lastPollAt = now
    lastAnswer = try {
      if (!hasAccess(ctx)) {
        lastPackage = null
        lastQueryWall = 0L
        false
      } else {
        val pkg = current(ctx)
        pkg != null && pkg in DRIVER_APPS
      }
    } catch (_: Throwable) {
      false
    }
    return lastAnswer
  }

  /** The package most recently brought to the front, read incrementally from usage events. */
  private fun current(ctx: Context): String? {
    val usm = ctx.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager ?: return null
    val end = System.currentTimeMillis()
    val begin = if (lastQueryWall == 0L) end - FIRST_WINDOW_MS else lastQueryWall - 1000
    val events = usm.queryEvents(begin, end) ?: return lastPackage
    val e = UsageEvents.Event()
    while (events.hasNextEvent()) {
      events.getNextEvent(e)
      // MOVE_TO_FOREGROUND is ACTIVITY_RESUMED (1) on API 29+.
      @Suppress("DEPRECATION")
      if (e.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND) lastPackage = e.packageName
    }
    lastQueryWall = end
    return lastPackage
  }
}
