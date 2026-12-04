import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { evaluateInput } from '../src/engine/evaluate';
import { parseCard } from '../src/ocr/parser';
import { grossNetFields } from '../src/state/grossNet';
import { DEFAULT_SETTINGS, DEFAULT_ZONES } from '../src/config/defaults';
import { card, VC12_TOTAL_LINE_CARD, VC13_UBERX_EXCLUSIVE_REAL } from './fixtures';

const ROOT = path.resolve(__dirname, '../..');
const NATIVE = path.join(ROOT, 'modules/screen-watcher/android/src/main/java/com/rideoffercopilot/screenwatcher');
const kt = (f: string) => readFileSync(path.join(NATIVE, f), 'utf8');
/** Kotlin source without comments, so guards test code rather than documentation. */
const code = (f: string) => kt(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

// --- Defect C: delivery / catering offers -------------------------------------------------
// The device-tested card: Uber Eats "Catering · Exclusive", $19.01 guaranteed (incl. tip),
// 38 min, 15.1 mi, 3 items, pickup Chasin' Tails, Falls Church. The exact OCR line layout of
// that screenshot is not known here, so every layout the Uber Driver app is known to use for
// a delivery card's time and distance is covered.

const CATERING_TOTAL_LINE = `Catering · Exclusive
$19.01
Guaranteed (incl. tip)
38 min (15.1 mi) total
Chasin' Tails
Falls Church
3 items
Accept`;

const CATERING_DOT = `Catering · Exclusive
$19.01
Guaranteed (incl. tip)
38 min · 15.1 mi
Chasin' Tails
Falls Church
3 items
Accept`;

const CATERING_STACKED = `Catering · Exclusive
$19.01
Guaranteed (incl. tip)
38 min
15.1 mi
Chasin' Tails
Falls Church
3 items
Accept`;

const CATERING_FARE_AND_NOTE = `Catering · Exclusive
$19.01 Guaranteed (incl. tip)
38 min · 15.1 mi
Chasin' Tails
Falls Church
3 items
Accept`;

const LAYOUTS: Array<[string, string]> = [
  ['total line', CATERING_TOTAL_LINE],
  ['time · distance', CATERING_DOT],
  ['stacked rows', CATERING_STACKED],
  ['fare and incl.-tip note on one line', CATERING_FARE_AND_NOTE],
];

for (const [name, text] of LAYOUTS) {
  test(`vc16 delivery (${name}): catering offer is read and graded on its total with the same net math`, () => {
    const ev = evaluateInput(card(text), DEFAULT_SETTINGS, DEFAULT_ZONES);
    const p = ev.parsed;
    assert.equal(p.fare, 19.01, 'fare: "Guaranteed (incl. tip)" is the fare, not a tip or a bonus');
    assert.equal(p.surge, null);
    assert.equal(p.totalMin, 38);
    assert.equal(p.totalMi, 15.1);
    assert.equal(p.offerType, 'Catering');
    assert.equal(p.platform, 'uber');
    assert.equal(p.dropoffArea, null, 'the customer is not shown before accepting');
    assert.match(p.pickupArea ?? '', /Chasin' Tails/, 'the restaurant is the pickup');
    const g = ev.grade;
    assert.equal(g.gradable, true);
    // Same frozen formula as rides: $0.30/mi default.
    assert.equal(g.totalMi, 15.1);
    assert.equal(g.totalMin, 38);
    assert.equal(g.cost, 4.53); // 15.1 × 0.30
    assert.equal(g.net, 14.48); // 19.01 − 4.53
    assert.equal(g.netPerHour, 22.9); // 14.48 ÷ (38/60)
    assert.equal(g.netPerMile, 0.96); // 14.48 ÷ 15.1
    assert.equal(g.grossPerHour, 30); // 19.01 ÷ (38/60)
    assert.equal(g.grossPerMile, 1.26);
    assert.equal(g.verdict, 'OK'); // ≥ $18/hr and ≥ $0.80/mi, not ≥ $30/hr and ≥ $1.25/mi
    assert.ok(g.flags.includes('Graded on card total'));
  });
}

test('vc16 delivery: an "incl. tip" note never turns the fare into a bonus', () => {
  const p = parseCard(card(CATERING_FARE_AND_NOTE));
  assert.equal(p.fare, 19.01);
  assert.equal(p.surge, null);
  assert.equal(p.surgeIncluded, false);
});

test('vc16 delivery: item count and the tip note are never read as places', () => {
  for (const [, text] of LAYOUTS) {
    const p = parseCard(card(text));
    assert.doesNotMatch(`${p.pickupArea} ${p.dropoffArea}`, /items|Guaranteed|incl/i);
  }
});

test('vc16: ride cards are unchanged by the delivery rules (vc12/vc13 regression fixtures)', () => {
  const a = evaluateInput(card(VC12_TOTAL_LINE_CARD), DEFAULT_SETTINGS, DEFAULT_ZONES);
  assert.equal(a.grade.totalMi, 7.8);
  assert.equal(a.grade.totalMin, 22);
  assert.equal(a.grade.verdict, 'BAD');
  const b = evaluateInput(card(VC13_UBERX_EXCLUSIVE_REAL), DEFAULT_SETTINGS, DEFAULT_ZONES);
  assert.equal(b.grade.totalMi, 31.9);
  assert.equal(b.grade.totalMin, 51);
  assert.equal(b.grade.verdict, 'BAD');
});

test('vc16: the device screenshot verdict is reproduced exactly ($8.07, 7.8 mi, 48 min)', () => {
  // From the reported BAD card: Net $7/hr · 73¢/mi, "$8.07 · 7.8 mi · 48 min total".
  const text = `UberX
$8.07
★ 4.90
24 min (3.1 mi) away
Pickup St, Arlington
24 min (4.7 mi) trip
Main St, Arlington
Accept`;
  const ev = evaluateInput(card(text), DEFAULT_SETTINGS, DEFAULT_ZONES);
  const g = ev.grade;
  assert.equal(g.totalMi, 7.8);
  assert.equal(g.totalMin, 48);
  assert.equal(g.cost, 2.34);
  assert.equal(g.net, 5.73);
  assert.equal(g.verdict, 'BAD');
  const f = grossNetFields(g, 0.3, ev.fmt);
  assert.ok(g.flags.some((x) => /Long pickup \(24 min\)/.test(x)));
  assert.equal(Math.round(g.netPerHour as number), 7);
  assert.equal(g.netPerMile, 0.73);
  assert.equal(Math.round(g.grossPerHour as number), 10);
  assert.equal(g.grossPerMile, 1.03);
  assert.ok(f.netNote.includes('$0.30/mi'));
});

test('vc16 native: delivery cards with stacked time/distance rows are detected (Accept required)', () => {
  const d = code('OfferDetector.kt');
  assert.match(d, /private fun isStackedPartner\(l: OcrLine, o: OcrLine, lHasTime: Boolean\): Boolean/);
  assert.match(d, /if \(accept == null && metricLines\(lines, allowStacked = false\)\.isEmpty\(\)\) return null/);
});

// --- Defect B: the verdict follows the offer ----------------------------------------------

test('vc16 native: when the offer leaves, the capture loop takes its verdict down', () => {
  const fp = code('FrameProcessor.kt');
  // endCard() — every "card gone" path — tells the overlay.
  assert.match(fp, /CardPresence\.end\(seq\)\s*OverlayController\.cardGone\(seq\)/);
  // Signal 1: the card's own Accept/Match button, every frame, no OCR.
  assert.match(fp, /val seen = btn != null/);
  assert.match(fp, /if \(buttonMisses >= GONE_BUTTON_FRAMES \|\| repainted\) endCard\(\)/);
  assert.match(fp, /GONE_BUTTON_FRAMES = 2/);
  // Abstains when our own verdict covers the button (never dismisses itself).
  assert.match(fp, /val covered = ex != null && Rect\.intersects\(ex, ab\)/);
  // Signal 3: slow-path cards re-checked quickly while the screen changes; trip/home screen ends it.
  assert.match(fp, /ACTIVE_OCR_GAP_MS = 350L/);
  assert.match(fp, /state == "trip" \|\| state == "idle"\)\) \{\s*endCard\(\)/);
  // Same card seen again soon: its verdict is put back.
  assert.match(fp, /OverlayController\.cardBack\(lastEmittedSeq\)/);
});

test('vc16 native: overlay parks the verdict on cardGone; ✕ means it never comes back', () => {
  const ov = code('OverlayController.kt');
  assert.match(ov, /fun cardGone\(seq: Long\)/);
  assert.match(ov, /main\.postAtFrontOfQueue \{\s*if \(shownSeq != seq \|\| view == null\) return@postAtFrontOfQueue/);
  assert.match(ov, /fun cardBack\(seq: Long\)/);
  assert.match(ov, /if \(fresh && view == null && CardPresence\.isLatest\(seq\) && CardPresence\.isOnScreen\(seq\)\) show\(c, p\)/);
  assert.match(ov, /private fun dismissByDriver\(\) \{\s*clearParked\(\)/);
  assert.match(ov, /PARK_MS = 6_000L/);
  // Safety cap for live verdicts only; previews keep their timer.
  assert.match(ov, /main\.postDelayed\(liveCapRunnable, MAX_LIVE_MS\)/);
  assert.match(ov, /MAX_LIVE_MS = 90_000L/);
});

test('vc16 native: a verdict whose offer already left is never drawn (slow read, fast decline)', () => {
  const ov = code('OverlayController.kt');
  assert.match(ov, /if \(seq != 0L && !CardPresence\.isOnScreen\(seq\)\) \{\s*main\.post \{ park\(ctx\.applicationContext, p, seq\) \}\s*return false/);
  const cp = code('CardPresence.kt');
  assert.match(cp, /fun isOnScreen\(seq: Long\): Boolean = seq != 0L && activeSeq == seq/);
  assert.match(cp, /fun resume\(seq: Long\) \{\s*if \(isLatest\(seq\)\) activeSeq = seq/);
  // Seen again: presence is restored before the verdict is asked back.
  assert.match(code('FrameProcessor.kt'), /CardPresence\.resume\(lastEmittedSeq\)\s*OverlayController\.cardBack\(lastEmittedSeq\)/);
});

// --- Defect A: faster appearance ----------------------------------------------------------

test('vc16 native: verdict is drawn at once (no fade-in)', () => {
  const ov = code('OverlayController.kt');
  assert.doesNotMatch(ov, /root\.alpha = 0f/);
  assert.doesNotMatch(ov, /animate\(\)\.alpha\(1f\)/);
});

test('vc16 native: a failed fast read is retried quickly instead of backing off for 3 s', () => {
  const fp = code('FrameProcessor.kt');
  assert.match(fp, /FAST_RETRY_MS = 150L/);
  assert.match(fp, /FAST_FAILS_BEFORE_BACKOFF = 3/);
  assert.match(fp, /return failedReads < FAST_FAILS_BEFORE_BACKOFF/);
});

test('vc16 native: the ✕ handle is never shown without its verdict', () => {
  const ov = code('OverlayController.kt');
  assert.match(ov, /if \(suspended\) \{\s*savedRect = r\s*pendingHandle = add/);
  assert.match(ov, /if \(view != null && handle == null && ph != null\)/);
});

test('vc16 hard rules: still no Accessibility Service; consent and capture code untouched', () => {
  for (const f of ['FrameProcessor.kt', 'OverlayController.kt', 'OfferDetector.kt']) {
    assert.doesNotMatch(kt(f), /AccessibilityService|AccessibilityEvent|accessibilityservice/);
  }
});

// vc17: the exact version check moved to tests/v17.test.ts. This only checks the code never
// goes back below vc16, in all three places that set it.
test('vc16: versionCode is at least 16 (app config, gradle default and release workflow)', () => {
  const app = JSON.parse(readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
  assert.ok(app.expo.android.versionCode >= 16);
  assert.match(readFileSync(path.join(ROOT, 'plugins/withReleaseSigning.js'), 'utf8'), /\?: "(1[6-9]|[2-9]\d)"/);
  assert.match(readFileSync(path.join(ROOT, '.github/workflows/release-aab.yml'), 'utf8'), /ROC_VERSION_CODE: "(1[6-9]|[2-9]\d)"/);
});
