package com.rideoffercopilot.screenwatcher

import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.hardware.input.InputManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.widget.TextViewCompat

/**
 * The glanceable verdict card drawn over the Uber/Lyft driver app.
 *
 * vc13:
 * - NON-BLOCKING. The verdict window is not focusable and not touchable, AND its window
 *   opacity is kept at the system's "maximum obscuring opacity" (0.8 by default). Since
 *   Android 12 the system DROPS touches that pass through another app's overlay that is
 *   more opaque than that. vc12 drew the window fully opaque, so taps on Uber's ✕ or
 *   Accept under the verdict never arrived, even with FLAG_NOT_TOUCHABLE.
 * - The only touchable part is a small ✕ handle in a separate 48 dp window at the
 *   verdict's top-right corner: tap it to close the verdict, or drag it sideways to swipe
 *   the verdict away. Everything else passes through to the driver app.
 * - vc16: FOLLOWS THE OFFER. A live verdict (with cardSeq) stays while its offer is on
 *   screen and is taken down the moment the capture loop sees the offer leave
 *   (cardGone), whether accepted, declined, timed out or replaced by another Uber screen.
 *   The driver can still close it early with ✕. If the same offer is seen again within
 *   PARK_MS (e.g. the notification shade covered it), cardBack puts it back unless the
 *   driver closed it. A safety cap (MAX_LIVE_MS) takes down any live verdict that somehow
 *   outlives its offer. (vc13–vc15 kept the verdict until the driver dismissed it; device
 *   testing showed it lingering over other Uber screens.) Previews from the app (no
 *   cardSeq) keep the overlay-seconds timer.
 * - vc16: drawn at full opacity at once (no fade-in), and the ✕ handle is never shown
 *   without its verdict.
 * - Per-card identity: a verdict for a card older than the newest emitted card is never
 *   drawn (CardPresence.isLatest).
 * - vc17: shows GROSS $/hr and NET $/hr side by side as two equally big figures, each
 *   with its per-mile figure beneath (gross/mi, net/mi), plus the rider rating
 *   ("★ 4.94", vc12). Hourly figures are marked "≈" when the total time was not fully read.
 * - vc15 layout ("Cockpit"): dark graphite card outlined in the verdict colour; a solid
 *   verdict band on top (tier word + rating, ✕ handle at its right end); the two NET
 *   figures in a condensed face up to 66 sp; reason, meta, car-cost line, rate badge and
 *   amber flags below. Payload fields and every mechanic above are unchanged.
 * - vc18 design pass: the verdict word is the biggest element (44 sp); the two hourly heroes
 *   stay side by side (max 40 sp) with per-mile beneath; fare, total distance, total time
 *   and car cost sit in one separated details block; warnings appear only when triggered.
 *   Rows and colours come from src/state/verdictCard.ts, the same description the in-app
 *   panel renders. Every mechanic below (timing, pass-through, ✕, parking) is unchanged.
 * - Publishes its on-screen rectangle so the OCR loop can ignore its own text, and can be
 *   hidden for a single read when it covers a newly arrived card (suspendForRead).
 */
internal object OverlayController {
  private val main = Handler(Looper.getMainLooper())
  private var view: View? = null
  private var windowManager: WindowManager? = null
  private val hideRunnable = Runnable { hideNow() }
  private val clearRectRunnable = Runnable { screenRect = null }
  // vc16: safety cap for a live verdict whose offer was never seen leaving.
  private val liveCapRunnable = Runnable { clearParked(); hideNow() }

  // vc16: the live verdict on screen (to park it when its offer leaves) and the parked one.
  private var shownPayload: Map<String, Any?>? = null
  private var shownCtx: Context? = null
  private var parkedPayload: Map<String, Any?>? = null
  private var parkedCtx: Context? = null
  private var parkedSeq = 0L
  private var parkedAt = 0L

  // vc16: the ✕ handle, deferred while the verdict is hidden for a read.
  private var pendingHandle: (() -> Unit)? = null

  /** cardSeq of the verdict on screen; 0 for a preview or when nothing is shown. */
  private var shownSeq = 0L

  // vc13: the ✕ / swipe handle (a separate, touchable 48 dp window).
  private var handle: View? = null
  private var rootParams: WindowManager.LayoutParams? = null

  // vc13: hidden for one read of a new card that it covers.
  private var suspended = false
  private var savedRect: Rect? = null
  private val resumeRunnable = Runnable { resumeNow() }

  /** elapsedRealtime when the verdict was hidden for a read; 0 when not hidden. */
  @Volatile
  var suspendedAt: Long = 0L
    private set

  @Volatile
  private var screenRect: Rect? = null

  fun visibleScreenRect(): Rect? = screenRect

  fun show(ctx: Context, p: Map<String, Any?>): Boolean {
    val allowed = try { Settings.canDrawOverlays(ctx) } catch (_: Throwable) { false }
    if (!allowed) return false
    val seq = (p["cardSeq"] as? Number)?.toLong() ?: 0L
    // Per-card identity: a verdict for an older card never replaces a newer card's verdict.
    if (seq != 0L && !CardPresence.isLatest(seq)) return false
    // vc16: the offer already left before its verdict was ready (fast decline, slow read):
    // never draw it over whatever screen is up now. Park it in case the offer comes back.
    if (seq != 0L && !CardPresence.isOnScreen(seq)) {
      main.post { park(ctx.applicationContext, p, seq) }
      return false
    }
    if (Looper.myLooper() != Looper.getMainLooper()) {
      main.post { show(ctx, p) }
      return true
    }
    return try {
      hideNow()
      if (seq != parkedSeq) clearParked()
      main.removeCallbacks(clearRectRunnable)
      val wm = ctx.getSystemService(WindowManager::class.java) ?: return false
      val density = ctx.resources.displayMetrics.density
      fun dp(v: Int): Int = (v * density).toInt()

      // vc18 design pass. Same rows, order and words as the in-app verdict panel: both are
      // drawn from one description (src/state/verdictCard.ts), sent here as plain strings.
      // Hierarchy for a one-second glance: verdict word (biggest) → GROSS / HOUR | NET / HOUR
      // heroes → per-mile under each → one tidy details block → warnings only when triggered.
      val bg = color(p["background"], Color.parseColor("#32D74B")) // verdict colour
      val fg = color(p["foreground"], Color.parseColor("#00210A")) // ink on the verdict colour
      val surface = Color.parseColor("#0B0C0E")
      val inset = Color.parseColor("#17181B")
      val ink = Color.WHITE
      val ink2 = Color.parseColor("#C7C9CF")
      val ink3 = Color.parseColor("#8E9199")
      val hair = Color.argb(31, 255, 255, 255)
      val warn = Color.parseColor("#FFB340")
      val condensed = Typeface.create("sans-serif-condensed", Typeface.BOLD)
      val medium = Typeface.create("sans-serif-medium", Typeface.NORMAL)
      val mediumBold = Typeface.create("sans-serif-medium", Typeface.BOLD)
      val radiusPx = dp(CARD_RADIUS).toFloat()
      fun lines(key: String): List<String> =
        ((p[key] as? String) ?: "").split("\n").map { it.trim() }.filter { it.isNotEmpty() }

      val root = LinearLayout(ctx).apply {
        orientation = LinearLayout.VERTICAL
        background = GradientDrawable().apply {
          cornerRadius = radiusPx
          setColor(surface)
          setStroke(dp(2), bg)
        }
        clipToOutline = true
        elevation = dp(14).toFloat()
      }

      // 1) Verdict band: the tier word is the single biggest element on the card, with the
      //    one-line reason under it and the rider rating at the right. The right end is kept
      //    clear for the ✕ handle window (48 dp + margins).
      val band = LinearLayout(ctx).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        minimumHeight = dp(64)
        setPadding(dp(20), dp(14), dp(68), dp(16))
        background = GradientDrawable().apply {
          cornerRadii = floatArrayOf(radiusPx, radiusPx, radiusPx, radiusPx, 0f, 0f, 0f, 0f)
          setColor(bg)
        }
      }
      val words = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
      words.addView(TextView(ctx).apply {
        text = (p["verdict"] as? String) ?: ""
        setTextColor(fg)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, VERDICT_SP)
        typeface = condensed
        letterSpacing = 0.04f
        includeFontPadding = false
        maxLines = 1
      })
      val reasonText = (p["reason"] as? String) ?: ""
      if (reasonText.isNotBlank()) {
        words.addView(TextView(ctx).apply {
          text = reasonText
          setTextColor(Color.argb(214, Color.red(fg), Color.green(fg), Color.blue(fg)))
          setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
          typeface = mediumBold
          maxLines = 2
          ellipsize = android.text.TextUtils.TruncateAt.END
          setPadding(0, dp(4), 0, 0)
        })
      }
      band.addView(words, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
      // vc12: rider rating chip, e.g. "★ 4.94" (omitted when the card shows no rating).
      val ratingText = (p["rating"] as? String) ?: ""
      if (ratingText.isNotBlank()) {
        band.addView(TextView(ctx).apply {
          text = ratingText
          setTextColor(fg)
          setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
          typeface = condensed
          includeFontPadding = false
          maxLines = 1
          setPadding(dp(10), dp(6), dp(10), dp(6))
          background = GradientDrawable().apply {
            cornerRadius = dp(10).toFloat()
            setColor(Color.argb(41, 0, 0, 0))
          }
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
          marginStart = dp(10)
        })
      }
      root.addView(band, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))

      val body = LinearLayout(ctx).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(20), dp(16), dp(20), dp(18))
      }

      // 2) vc17 (approved, kept): the hourly rate in BOTH forms, side by side and equally
      //    prominent: GROSS / HOUR (fare ÷ total time) | NET / HOUR (after car cost), each
      //    with its per-mile figure beneath (left all gross, right all net). "≈" marks both
      //    hourly figures when the offer's total time was not fully read (hourEstimated).
      val est = p["hourEstimated"] == true
      val approx = { v: String -> if (est && v != "—") "≈$v" else v }
      val headline = LinearLayout(ctx).apply {
        orientation = LinearLayout.HORIZONTAL
      }
      val grossCol = headlineColumn(
        ctx, (p["grossHourLabel"] as? String) ?: "GROSS / HOUR", approx((p["grossHour"] as? String) ?: "—"),
        (p["grossMileLabel"] as? String) ?: "GROSS / MILE", p["grossMile"] as? String, ink, ink2, ink3, condensed, ::dp
      )
      val netCol = headlineColumn(
        ctx, (p["hourLabel"] as? String) ?: "NET / HOUR", approx((p["hour"] as? String) ?: "—"),
        (p["mileLabel"] as? String) ?: "NET / MILE", p["mile"] as? String, ink, ink2, ink3, condensed, ::dp
      )
      headline.addView(grossCol, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
      headline.addView(View(ctx).apply {
        setBackgroundColor(hair)
      }, LinearLayout.LayoutParams(dp(1), ViewGroup.LayoutParams.MATCH_PARENT).apply {
        marginStart = dp(16); marginEnd = dp(16)
      })
      headline.addView(netCol, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
      body.addView(headline)
      // Equal prominence: each figure shrinks to fit its column; then both are set to the
      // smaller of the two sizes so neither ever reads bigger than the other.
      // Runs once, after the first layout pass (when auto-size has picked each size).
      headline.viewTreeObserver.addOnGlobalLayoutListener(object : ViewTreeObserver.OnGlobalLayoutListener {
        override fun onGlobalLayout() {
          try {
            headline.viewTreeObserver.removeOnGlobalLayoutListener(this)
            val a = grossCol.findViewWithTag<TextView>(HERO_TAG)
            val b = netCol.findViewWithTag<TextView>(HERO_TAG)
            if (a != null && b != null && a.width > 0 && b.width > 0) {
              val px = minOf(a.textSize, b.textSize)
              for (tv in listOf(a, b)) {
                TextViewCompat.setAutoSizeTextTypeWithDefaults(tv, TextViewCompat.AUTO_SIZE_TEXT_TYPE_NONE)
                tv.setTextSize(TypedValue.COMPLEX_UNIT_PX, px)
              }
            }
          } catch (_: Throwable) {}
        }
      })

      // 3) Details: fare, total distance, total time, car cost (+ gas / wear split), in one
      //    separated block. Rows arrive as "label\tvalue\tnote" lines. A payload without
      //    rows (never sent since vc18) falls back to the vc17 text lines.
      val rows = lines("detailRows").map { it.split("\t") }
      val details = LinearLayout(ctx).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(4), dp(16), dp(4))
        background = GradientDrawable().apply {
          cornerRadius = dp(INSET_RADIUS).toFloat()
          setColor(inset)
        }
      }
      if (rows.isNotEmpty()) {
        rows.forEachIndexed { i, r ->
          if (i > 0) details.addView(View(ctx).apply { setBackgroundColor(hair) },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1)))
          details.addView(detailRow(ctx, r.getOrElse(0) { "" }, r.getOrElse(1) { "" }, r.getOrElse(2) { "" }, ink, ink2, ink3, condensed, medium, ::dp))
        }
      } else {
        val legacy = listOf((p["meta"] as? String) ?: "", (p["costLine"] as? String)?.takeIf { it.isNotBlank() } ?: ((p["netNote"] as? String) ?: ""))
          .filter { it.isNotBlank() }
        for (t in legacy) details.addView(TextView(ctx).apply {
          text = t
          setTextColor(ink2)
          setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
          typeface = medium
          maxLines = 2
          setPadding(0, dp(9), 0, dp(9))
        })
      }
      body.addView(details, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
        topMargin = dp(16)
      })
      // Which car-cost rate the net used (vc14 rate badge), as a quiet footnote.
      // vc20: a payload that carries "footnote" (every one since vc18) is taken as is, so a
      // CHECK card shows none; only an older payload without it falls back to the rate badge.
      val footnote = if (p.containsKey("footnote")) ((p["footnote"] as? String) ?: "") else ((p["rateBadge"] as? String) ?: "")
      if (footnote.isNotBlank()) {
        body.addView(TextView(ctx).apply {
          text = footnote
          setTextColor(ink3)
          setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
          typeface = medium
          maxLines = 2
          ellipsize = android.text.TextUtils.TruncateAt.END
          setPadding(dp(4), dp(8), dp(4), 0)
        })
      }

      // 4) Warnings, only when one was triggered (long pickup, figure not read…), in amber;
      //    good-to-know notes (hot-zone dropoff) in a neutral chip.
      val warnings = lines("warnings").ifEmpty {
        if (p.containsKey("warnings")) emptyList() else ((p["detail"] as? String) ?: "").split(" · ").map { it.trim() }.filter { it.isNotEmpty() }
      }
      val chips = warnings.take(3).map { "⚠  $it" to true } + lines("notes").take(2).map { it to false }
      for ((t, isWarn) in chips) {
        body.addView(TextView(ctx).apply {
          text = t
          setTextColor(if (isWarn) warn else ink2)
          setTextSize(TypedValue.COMPLEX_UNIT_SP, if (isWarn) 15f else 14f)
          typeface = mediumBold
          maxLines = 2
          ellipsize = android.text.TextUtils.TruncateAt.END
          setPadding(dp(14), dp(9), dp(14), dp(9))
          background = GradientDrawable().apply {
            cornerRadius = dp(CHIP_RADIUS).toFloat()
            setColor(if (isWarn) Color.argb(41, 255, 159, 10) else Color.argb(20, 255, 255, 255))
          }
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
          topMargin = dp(10)
        })
      }
      root.addView(body)

      val screenW = ctx.resources.displayMetrics.widthPixels
      val position = (p["position"] as? String) ?: "top"
      val params = WindowManager.LayoutParams(
        screenW - dp(24),
        WindowManager.LayoutParams.WRAP_CONTENT,
        WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
          WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
          WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
        PixelFormat.TRANSLUCENT
      ).apply {
        gravity = if (position == "center") Gravity.CENTER else (Gravity.TOP or Gravity.CENTER_HORIZONTAL)
        y = if (position == "center") 0 else dp(56)
        title = "RideOffer Copilot verdict"
        // vc13: at or under the system's max obscuring opacity, so touches pass through.
        alpha = passThroughOpacity(ctx)
      }

      // Conservative exclusion zone right away; refined after layout.
      screenRect = if (position == "center") {
        val h = ctx.resources.displayMetrics.heightPixels
        Rect(0, h / 2 - dp(230), screenW, h / 2 + dp(230))
      } else {
        // vc13: taller than vc12 (gross figures + net note). vc14: + cost line and rate badge.
        // vc15: + verdict band and the meta line. vc18: + the details block.
        Rect(0, dp(40), screenW, dp(56) + dp(480))
      }

      // vc16: full opacity at once. The 140 ms fade-in made the verdict feel late.
      wm.addView(root, params)
      view = root
      windowManager = wm
      rootParams = params
      shownSeq = seq
      shownPayload = if (seq != 0L) p else null
      shownCtx = if (seq != 0L) ctx.applicationContext else null
      root.post {
        if (view !== root) return@post
        try {
          val loc = IntArray(2)
          root.getLocationOnScreen(loc)
          val r = Rect(loc[0], loc[1] - dp(8), loc[0] + root.width, loc[1] + root.height + dp(8))
          val add = { addHandle(ctx, wm, root, loc, bg, fg, density) }
          if (suspended) {
            // vc16: hidden for a read before its layout finished. Adding the ✕ now would
            // leave a lone ✕ on screen with no verdict; add it when the verdict comes back.
            savedRect = r
            pendingHandle = add
          } else {
            screenRect = r
            add()
          }
        } catch (_: Throwable) {}
      }

      if (seq == 0L) {
        // Previews (Try the grader, Settings): unchanged, auto-dismiss after the overlay seconds.
        val duration = ((p["durationMs"] as? Number)?.toLong() ?: 6000L).coerceIn(1500L, 30000L)
        main.postDelayed(hideRunnable, duration)
      } else {
        // vc16: a live verdict comes down when its offer leaves (cardGone). This cap only
        // catches an offer that was never seen leaving.
        main.postDelayed(liveCapRunnable, MAX_LIVE_MS)
      }
      true
    } catch (t: Throwable) {
      hideNow()
      false
    }
  }

  fun hide() {
    if (Looper.myLooper() != Looper.getMainLooper()) {
      main.post { hideNow() }
    } else {
      hideNow()
    }
  }

  /**
   * vc16: the offer with this cardSeq left the screen. Its verdict is taken down at once
   * (front of the main queue) and parked for PARK_MS in case the same offer is seen again.
   * Called from the capture thread. A verdict for another card is not touched.
   */
  fun cardGone(seq: Long) {
    if (seq == 0L) return
    main.postAtFrontOfQueue {
      if (shownSeq != seq || view == null) return@postAtFrontOfQueue
      val p = shownPayload
      val c = shownCtx
      hideNow()
      if (p != null && c != null) park(c, p, seq)
    }
  }

  /**
   * vc20: the Uber / Lyft driver app is not in front (ForegroundApp). A live verdict (one
   * tied to an offer card) comes down at once and nothing stays parked, so no verdict can
   * reappear over another app. Previews shown from inside RideOffer (no cardSeq) stay.
   * Called from the capture thread on every frame while away; cheap when nothing is up.
   */
  fun notInDriverApp() {
    main.post {
      parkedPayload = null
      parkedCtx = null
      parkedSeq = 0L
      if (shownSeq != 0L && view != null) hideNow()
    }
  }

  private fun park(ctx: Context, p: Map<String, Any?>, seq: Long) {
    parkedPayload = p
    parkedCtx = ctx
    parkedSeq = seq
    parkedAt = SystemClock.elapsedRealtime()
  }

  /**
   * vc16: the same offer is on screen again shortly after cardGone (e.g. the notification
   * shade was pulled over it): put its verdict back. Never after the driver closed it,
   * after PARK_MS, or if a newer card has been emitted since.
   */
  fun cardBack(seq: Long) {
    if (seq == 0L) return
    main.post {
      val p = parkedPayload ?: return@post
      val c = parkedCtx ?: return@post
      val fresh = parkedSeq == seq && SystemClock.elapsedRealtime() - parkedAt <= PARK_MS
      clearParked()
      if (fresh && view == null && CardPresence.isLatest(seq) && CardPresence.isOnScreen(seq)) show(c, p)
    }
  }

  private fun clearParked() {
    parkedPayload = null
    parkedCtx = null
    parkedSeq = 0L
    parkedAt = 0L
  }

  /**
   * vc13: hide the verdict for one read, because it covers part of a newly arrived card.
   * Called from the capture thread. The new card's verdict replaces it; if no new card is
   * read, resumeAfterRead() (or a 2.5 s safety timer) puts it back.
   */
  fun suspendForRead() {
    main.postAtFrontOfQueue {
      val v = view ?: return@postAtFrontOfQueue
      if (suspended) return@postAtFrontOfQueue
      suspended = true
      v.visibility = View.INVISIBLE
      handle?.visibility = View.INVISIBLE
      main.removeCallbacks(clearRectRunnable)
      savedRect = screenRect
      screenRect = null
      suspendedAt = SystemClock.elapsedRealtime()
      main.postDelayed(resumeRunnable, 2_500L)
    }
  }

  /** vc13: put a verdict hidden by suspendForRead() back. Called from the capture thread. */
  fun resumeAfterRead() {
    main.post { resumeNow() }
  }

  private fun resumeNow() {
    main.removeCallbacks(resumeRunnable)
    suspendedAt = 0L
    if (!suspended) return
    suspended = false
    view?.visibility = View.VISIBLE
    handle?.visibility = View.VISIBLE
    if (view != null) screenRect = savedRect
    savedRect = null
    // vc16: the ✕ deferred while the verdict was hidden for a read.
    val ph = pendingHandle
    pendingHandle = null
    if (view != null && handle == null && ph != null) try { ph() } catch (_: Throwable) {}
  }

  /**
   * vc13: the only touchable part of the overlay. A 48 dp ✕ at the verdict's top-right
   * corner, in its own small window. Tap it to close the verdict, or drag it sideways to
   * swipe the verdict away (the verdict follows the finger). Every touch outside this
   * handle passes through to the driver app.
   */
  private fun addHandle(ctx: Context, wm: WindowManager, root: View, loc: IntArray, bg: Int, fg: Int, density: Float) {
    fun dp(v: Int): Int = (v * density).toInt()
    val size = dp(48)
    val h = TextView(ctx).apply {
      text = "✕"
      gravity = Gravity.CENTER
      setTextColor(fg)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
      typeface = Typeface.create("sans-serif-black", Typeface.BOLD)
      includeFontPadding = false
      contentDescription = "Close verdict"
      // vc15: sits inside the verdict band's reserved right end; a darker disc of the band.
      background = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(Color.argb(240, Color.red(bg) * 3 / 5, Color.green(bg) * 3 / 5, Color.blue(bg) * 3 / 5))
        setStroke(dp(2), fg)
      }
    }
    val hp = WindowManager.LayoutParams(
      size,
      size,
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
        WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
      PixelFormat.TRANSLUCENT
    ).apply {
      gravity = Gravity.TOP or Gravity.START
      x = loc[0] + root.width - size - dp(8)
      y = loc[1] + dp(8)
      title = "RideOffer Copilot verdict close"
    }
    var downX = 0f
    var moved = 0f
    val startX = rootParams?.x ?: 0
    h.setOnTouchListener { _, e ->
      when (e.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          downX = e.rawX
          moved = 0f
        }
        MotionEvent.ACTION_MOVE -> {
          moved = e.rawX - downX
          rootParams?.let { rp ->
            rp.x = startX + moved.toInt()
            try { wm.updateViewLayout(root, rp) } catch (_: Throwable) {}
          }
        }
        MotionEvent.ACTION_UP -> {
          val dist = Math.abs(moved)
          if (dist < dp(10) || dist >= dp(60)) {
            dismissByDriver() // tap on ✕, or a swipe
          } else {
            rootParams?.let { rp ->
              rp.x = startX
              try { wm.updateViewLayout(root, rp) } catch (_: Throwable) {}
            }
          }
        }
        MotionEvent.ACTION_CANCEL -> rootParams?.let { rp ->
          rp.x = startX
          try { wm.updateViewLayout(root, rp) } catch (_: Throwable) {}
        }
      }
      true
    }
    wm.addView(h, hp)
    handle = h
  }

  /** The driver closed or swiped the verdict away. */
  private fun dismissByDriver() {
    clearParked() // vc16: a verdict the driver closed never comes back
    hideNow()
  }

  /** Window opacity at which Android (12+) still lets touches through to the app below. */
  private fun passThroughOpacity(ctx: Context): Float {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return 1f
    val max = try {
      ctx.getSystemService(InputManager::class.java)?.maximumObscuringOpacityForTouch ?: 0.8f
    } catch (_: Throwable) {
      0.8f
    }
    return (max * 0.98f).coerceIn(0.1f, 0.8f)
  }

  private fun hideNow() {
    main.removeCallbacks(hideRunnable)
    main.removeCallbacks(resumeRunnable)
    main.removeCallbacks(liveCapRunnable)
    pendingHandle = null
    shownPayload = null
    shownCtx = null
    shownSeq = 0L
    suspended = false
    suspendedAt = 0L
    savedRect = null
    rootParams = null
    val hv = handle
    handle = null
    val v = view
    val wm = windowManager
    view = null
    windowManager = null
    if (hv != null && wm != null) try { wm.removeViewImmediate(hv) } catch (_: Throwable) {}
    if (v != null && wm != null) {
      try { wm.removeViewImmediate(v) } catch (_: Throwable) {}
      // Keep excluding the area briefly: a frame captured just before removal may still show it.
      main.postDelayed(clearRectRunnable, 1500)
    }
  }

  /**
   * vc15/vc17/vc18: an instrument-style overline label, a big condensed hourly figure that
   * shrinks to fit (e.g. "$22/hr", never bigger than the verdict word), and, beneath it,
   * the per-mile figure of the same kind (gross under gross, net under net). The column
   * label already says which kind, so the per-mile line shows just the figure ("$1.42/mi").
   */
  private fun headlineColumn(
    ctx: Context,
    label: String,
    value: String,
    subLabel: String,
    subValue: String?,
    ink: Int,
    ink2: Int,
    ink3: Int,
    numeric: Typeface,
    dp: (Int) -> Int,
  ): LinearLayout {
    val col = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL }
    col.addView(TextView(ctx).apply {
      text = label
      setTextColor(ink3)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f)
      typeface = Typeface.create("sans-serif-medium", Typeface.BOLD)
      letterSpacing = 0.12f
      maxLines = 1
    })
    col.addView(TextView(ctx).apply {
      tag = HERO_TAG
      text = value
      setTextColor(ink)
      typeface = numeric
      includeFontPadding = false
      maxLines = 1
      setTextSize(TypedValue.COMPLEX_UNIT_SP, HERO_MAX_SP.toFloat())
      TextViewCompat.setAutoSizeTextTypeUniformWithConfiguration(this, 22, HERO_MAX_SP, 1, TypedValue.COMPLEX_UNIT_SP)
    }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(50)).apply { topMargin = dp(2) })
    // vc20: no "—" placeholder under a dashed figure (CHECK card): the line is left out.
    if (!subValue.isNullOrBlank() && subValue.trim() != "—") {
      col.addView(TextView(ctx).apply {
        text = subValue
        contentDescription = "$subLabel $subValue"
        setTextColor(ink2)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
        typeface = numeric
        includeFontPadding = false
        maxLines = 1
      }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(4) })
    }
    return col
  }

  /** vc18: one row of the details block: label left, figure right, optional note beneath. */
  private fun detailRow(
    ctx: Context,
    label: String,
    value: String,
    note: String,
    ink: Int,
    ink2: Int,
    ink3: Int,
    numeric: Typeface,
    medium: Typeface,
    dp: (Int) -> Int,
  ): LinearLayout {
    val row = LinearLayout(ctx).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(0, dp(9), 0, dp(9))
    }
    val line = LinearLayout(ctx).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
    }
    line.addView(TextView(ctx).apply {
      text = label
      setTextColor(ink2)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
      typeface = medium
      maxLines = 1
      ellipsize = android.text.TextUtils.TruncateAt.END
    }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
    line.addView(TextView(ctx).apply {
      text = value
      setTextColor(ink)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
      typeface = numeric
      includeFontPadding = false
      maxLines = 1
    }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
      marginStart = dp(12)
    })
    row.addView(line)
    if (note.isNotBlank()) {
      row.addView(TextView(ctx).apply {
        text = note
        setTextColor(ink3)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
        typeface = medium
        maxLines = 2
        setPadding(0, dp(3), 0, 0)
      })
    }
    return row
  }

  // vc17: marks the big hourly figure in each headline column.
  private const val HERO_TAG = "roc_hero"

  // vc18 design pass: one type scale and corner set, the same numbers as the in-app panel
  // (src/ui/ds/tokens.ts, `card`). The verdict word is always bigger than the heroes.
  private const val VERDICT_SP = 44f
  private const val HERO_MAX_SP = 40
  private const val CARD_RADIUS = 24
  private const val INSET_RADIUS = 16
  private const val CHIP_RADIUS = 12

  // vc16 timing
  private const val PARK_MS = 6_000L
  private const val MAX_LIVE_MS = 90_000L

  private fun color(v: Any?, fallback: Int): Int = try {
    (v as? String)?.let { Color.parseColor(it) } ?: fallback
  } catch (_: Throwable) {
    fallback
  }
}
