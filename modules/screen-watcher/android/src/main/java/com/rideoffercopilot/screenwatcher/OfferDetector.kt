package com.rideoffercopilot.screenwatcher

import android.graphics.Rect

internal data class OcrLine(val text: String, val rect: Rect)

internal data class DetectedCard(val rect: Rect, val signature: String, val fareKey: String)

/**
 * Cheap, text-only detector that decides whether the current frame shows a ride-offer
 * card and where it is. It never extracts fields — parsing and grading happen in the
 * TypeScript engine (src/ocr, src/engine) so they can be unit-tested and tuned.
 *
 * An offer card is: a headline dollar amount + at least one "N min … N.N mi" metric,
 * plus either an Accept/Match button or a second metric line (pickup + trip).
 *
 * vc16: delivery / catering offers (Uber Eats in the Uber Driver app) can show the job's
 * time and distance on separate rows ("38 min" above "15.1 mi"). Such a stacked pair now
 * counts as a metric too (same column, rows next to each other), so those cards are
 * emitted and graded instead of being ignored.
 */
internal object OfferDetector {
  private val FARE = Regex("""(?:\$|(?<![A-Za-z])S)\s?\d{1,3}[.,]\d{2}""")
  // vc19: every unit form the parser accepts: min / mins / minute / minutes ("rnin" is the
  // OCR's "m"), hr / hrs / hour / hours.
  private val MIN = Regex("""\b\d{1,3}\s*(?:min|mins|minute|minutes|rnin|rnins)\b""", RegexOption.IGNORE_CASE)
  private val HOUR = Regex("""\b\d{1,2}\s*(?:hr|hrs|hour|hours|h)\b""", RegexOption.IGNORE_CASE)
  private val MI = Regex("""\b\d{1,3}(?:[.,]\d{1,2})?\s*(?:mi|miles?)\b""", RegexOption.IGNORE_CASE)
  private val ACCEPT = Regex("""\b(accept|match|tap to accept)\b""", RegexOption.IGNORE_CASE)

  private val TRIP_WORDS = listOf(
    "complete trip", "complete uber", "complete lyft", "start uber", "start trip", "start ride",
    "swipe to start", "swipe to complete", "drop off", "dropping off", "drop-off", "picking up",
    "you've arrived", "you’ve arrived", "waiting for rider", "rider notified", "end ride",
    "confirm arrival", "arrived at pickup", "heading to"
  )
  private val IDLE_WORDS = listOf(
    "you're online", "you’re online", "finding trips", "finding rides", "looking for rides",
    "looking for trips", "go offline", "you're offline", "you’re offline", "go online",
    "waiting for requests", "searching for riders", "finding requests"
  )

  private fun isTimeLike(t: String) = MIN.containsMatchIn(t) || HOUR.containsMatchIn(t)

  private fun metricLines(lines: List<OcrLine>, allowStacked: Boolean = true): List<OcrLine> {
    val out = ArrayList<OcrLine>()
    for (l in lines) {
      val hasTime = isTimeLike(l.text)
      val hasMi = MI.containsMatchIn(l.text)
      if (hasTime && hasMi) {
        out.add(l)
      } else if (hasTime || hasMi) {
        // "4 min" and "(1.2 mi)" recognized as separate lines on the same row.
        val partner = lines.firstOrNull { o ->
          o !== l && Math.abs(o.rect.centerY() - l.rect.centerY()) < l.rect.height() &&
            (if (hasTime) MI.containsMatchIn(o.text) else isTimeLike(o.text))
        }
        if (partner != null && out.none { it.rect.centerY() == partner.rect.centerY() }) {
          out.add(l)
        } else if (partner == null && allowStacked) {
          // vc16: "38 min" above "15.1 mi" (or the other way round) on a delivery card.
          val stacked = lines.firstOrNull { o -> o !== l && isStackedPartner(l, o, hasTime) }
          if (stacked != null && out.none { it === stacked }) out.add(l)
        }
      }
    }
    return out
  }

  /** vc16: [o] is the other half of a time/distance pair stacked in the same column as [l]. */
  private fun isStackedPartner(l: OcrLine, o: OcrLine, lHasTime: Boolean): Boolean {
    val oTime = isTimeLike(o.text)
    val oMi = MI.containsMatchIn(o.text)
    if (lHasTime && !(oMi && !oTime)) return false
    if (!lHasTime && !(oTime && !oMi)) return false
    val lh = maxOf(l.rect.height(), o.rect.height(), 1)
    val dy = Math.abs(o.rect.centerY() - l.rect.centerY())
    if (dy < lh / 2 || dy > lh * 3) return false
    // Same column: left edges close, or the boxes overlap horizontally.
    val overlapX = minOf(l.rect.right, o.rect.right) - maxOf(l.rect.left, o.rect.left)
    return Math.abs(o.rect.left - l.rect.left) <= lh * 2 || overlapX > 0
  }

  fun detect(lines: List<OcrLine>, width: Int, height: Int): DetectedCard? {
    if (lines.isEmpty() || width <= 0 || height <= 0) return null
    val fares = lines.filter { FARE.containsMatchIn(it.text) }
    if (fares.isEmpty()) return null
    val metrics = metricLines(lines)
    if (metrics.isEmpty()) return null

    val fare = fares.maxByOrNull { it.rect.height() } ?: return null
    val accept = lines
      .filter { ACCEPT.containsMatchIn(it.text) && it.rect.top >= fare.rect.top }
      .maxByOrNull { it.rect.bottom }
    if (accept == null && metrics.size < 2) return null
    // vc16: a card whose only metrics are stacked rows must have its Accept/Match button,
    // so earnings or trip-summary screens (fare, "38 min", "15.1 mi") are never offers.
    if (accept == null && metricLines(lines, allowStacked = false).isEmpty()) return null

    val lh = fare.rect.height().coerceAtLeast(16)
    val metricTop = metrics.minOf { it.rect.top }
    val metricBottom = metrics.maxOf { it.rect.bottom }
    var top = minOf(fare.rect.top - (lh * 2.5f).toInt(), metricTop - lh)
    var bottom = maxOf(accept?.rect?.bottom ?: 0, metricBottom + lh * 3)
    top = top.coerceIn(0, height - 2)
    bottom = bottom.coerceIn(top + 1, height)
    if (bottom - top < height * 0.08f) return null

    val fareKey = digits(fare.text)
    val signature = fareKey + "|" + metrics.joinToString(",") { digits(it.text) }
    return DetectedCard(Rect(0, top, width, bottom), signature, fareKey)
  }

  /**
   * vc12: a card that is still sliding in (fare plus a metric or the Accept button is
   * already readable, but detect() does not pass yet). The next frame is read quickly
   * instead of waiting for the normal cadence.
   */
  fun looksPartial(lines: List<OcrLine>): Boolean {
    if (lines.none { FARE.containsMatchIn(it.text) }) return false
    return lines.any { ACCEPT.containsMatchIn(it.text) || (isTimeLike(it.text) && MI.containsMatchIn(it.text)) } ||
      metricLines(lines).isNotEmpty() // vc16: stacked delivery metrics
  }

  /**
   * vc12: is the card that was emitted still on screen? The overlay may cover the fare
   * (its text is excluded from OCR), so the card is tracked by its lower part: the
   * Accept/Match button or a time + distance line inside the card's box.
   */
  fun stillShowsCard(lines: List<OcrLine>, card: Rect): Boolean =
    lines.any { l ->
      Rect.intersects(card, l.rect) &&
        (ACCEPT.containsMatchIn(l.text) || (isTimeLike(l.text) && MI.containsMatchIn(l.text)) || FARE.containsMatchIn(l.text))
    }

  fun classifyState(lines: List<OcrLine>): String {
    if (lines.isEmpty()) return "other"
    val text = lines.joinToString(" ") { it.text }.lowercase()
    if (TRIP_WORDS.any { text.contains(it) }) return "trip"
    if (IDLE_WORDS.any { text.contains(it) }) return "idle"
    return "other"
  }

  private fun digits(s: String): String = s.filter { it.isDigit() || it == '.' }
}
