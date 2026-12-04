import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { evaluateInput, recordTimeEstimated, timeIsEstimated, toRecord } from '../src/engine/evaluate';
import { buildOverlay } from '../src/engine/overlay';
import { grossNetFields } from '../src/state/grossNet';
import { DEFAULT_SETTINGS, DEFAULT_ZONES } from '../src/config/defaults';
import { card } from './fixtures';

const ROOT = path.resolve(__dirname, '../..');
const NATIVE = path.join(ROOT, 'modules/screen-watcher/android/src/main/java/com/rideoffercopilot/screenwatcher');
const code = (f: string) =>
  readFileSync(path.join(NATIVE, f), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
const grade = (text: string) => evaluateInput(card(text), DEFAULT_SETTINGS, DEFAULT_ZONES);

/** A ride card: pickup + trip legs (minutes, miles). */
const ride = (fare: string, puMin: number, puMi: number, tripMin: number, tripMi: number) =>
  `UberX\n${fare}\n${puMin} min (${puMi} mi) away\nPickup St, Arlington\n${tripMin} min (${tripMi} mi) trip\nMain St, Arlington\nAccept`;

// --- The three cases the owner asked for ----------------------------------------------------

test('vc17: $6.00 over 20 minutes total grades at $18.00/hr gross', () => {
  const ev = grade(ride('$6.00', 8, 2.1, 12, 3.0));
  assert.equal(ev.grade.totalMin, 20, 'total time = pickup 8 + trip 12');
  assert.equal(ev.grade.grossPerHour, 18);
  assert.equal(grossNetFields(ev.grade, 0.3, ev.fmt).grossHour, '$18/hr');
  assert.equal(timeIsEstimated(ev.parsed, ev.grade), false);
});

test('vc17: $6.00 over 60 minutes total grades at $6.00/hr gross', () => {
  const ev = grade(ride('$6.00', 20, 6, 40, 12));
  assert.equal(ev.grade.totalMin, 60);
  assert.equal(ev.grade.grossPerHour, 6);
  assert.equal(grossNetFields(ev.grade, 0.3, ev.fmt).grossHour, '$6/hr');
});

test('vc17: device screenshot case ($8.07 / 7.8 mi / 48 min) still shows gross $10/hr and net $7/hr', () => {
  const ev = grade(ride('$8.07', 24, 3.1, 24, 4.7));
  assert.equal(ev.grade.totalMin, 48);
  assert.equal(ev.grade.totalMi, 7.8);
  assert.equal(ev.grade.grossPerHour, 10.1);
  assert.equal(ev.grade.netPerHour, 7.2);
  assert.equal(grossNetFields(ev.grade, 0.3, ev.fmt).grossHour, '$10/hr');
  assert.equal(buildOverlay(ev.grade, ev.parsed, DEFAULT_SETTINGS.overlay, ev.fmt).hour, '$7/hr');
  assert.equal(ev.grade.verdict, 'BAD');
});

// --- Sanity: $/hr always uses the TOTAL time, never a made-up 60 minutes ------------------

test('vc17: gross $/hr equals the fare only when the total time is exactly 60 minutes', () => {
  for (let total = 4; total <= 150; total += 1) {
    const pu = Math.min(10, Math.floor(total / 3));
    // Realistic speeds (~18 mph pickup, ~24 mph trip) so every card passes the parser's
    // speed sanity check; the point here is the time arithmetic.
    const ev = grade(ride('$6.00', pu, Math.max(0.1, +(pu * 0.3).toFixed(1)), total - pu, Math.max(0.5, +((total - pu) * 0.4).toFixed(1))));
    assert.equal(ev.grade.totalMin, total, `total ${total}`);
    const expected = Math.round((6 / (total / 60)) * 10) / 10;
    assert.equal(ev.grade.grossPerHour, expected, `gross/hr for ${total} min`);
    if (total < 60) assert.ok((ev.grade.grossPerHour as number) > 6, `${total} min must beat $6/hr`);
    if (total > 60) assert.ok((ev.grade.grossPerHour as number) < 6, `${total} min must be under $6/hr`);
  }
});

test('vc17: hours on the card are read as minutes of total time (1 hr 2 min = 62)', () => {
  const ev = grade('UberX\n$6.00\n8 min (2.1 mi) away\n1 hr 2 min (30 mi) trip\nAccept');
  assert.equal(ev.grade.totalMin, 70);
  assert.equal(ev.grade.grossPerHour, 5.1);
});

test('vc17: no readable time at all → not graded, no $/hr (never a 60-minute guess)', () => {
  const ev = grade('UberX\n$6.00\n2.1 mi away\n3.0 mi trip\nAccept');
  assert.equal(ev.grade.gradable, false);
  assert.equal(ev.grade.grossPerHour, null);
  assert.equal(ev.grade.netPerHour, null);
  assert.equal(grossNetFields(ev.grade, 0.3, ev.fmt).grossHour, '—');
});

// --- Honest degrade: an hourly figure on an incomplete time is marked, never silent ---------

test('vc17: card total in miles only → time estimated, flagged, shown as ≈', () => {
  const ev = grade('Catering\n$6.00\nGuaranteed (incl. tip)\n15.1 mi total\nAccept');
  assert.equal(ev.grade.gradable, true);
  assert.ok(ev.grade.flags.includes('Time estimated from distance'), 'was silent before vc17');
  assert.equal(timeIsEstimated(ev.parsed, ev.grade), true);
});

test('vc17 → vc20: pickup row not read → not graded at all ("Can\'t read this card"), never a trip-only $/hr', () => {
  // vc17 graded this on the trip only, marked ≈. vc20 (owner's order): both rows required.
  const ev = grade('UberX\n$6.00\n12 min (3.0 mi) trip\nAccept');
  assert.equal(ev.grade.gradable, false);
  assert.equal(ev.grade.grossPerHour, null);
  assert.equal(ev.grade.reason, "Can't read this card");
  assert.equal(timeIsEstimated(ev.parsed, ev.grade), false, 'nothing to estimate: no figures shown');
});

test('vc17: trip minutes estimated from distance → shown as ≈ (existing warning kept)', () => {
  const ev = grade('UberX\n$6.00\n8 min (2.1 mi) away\n3.0 mi trip\nAccept');
  if (ev.grade.gradable && ev.grade.estimated.includes('tripMin')) {
    assert.ok(ev.grade.flags.includes('Trip minutes estimated'));
    assert.equal(timeIsEstimated(ev.parsed, ev.grade), true);
  } else {
    assert.equal(ev.grade.grossPerHour, null, 'otherwise not graded at all');
  }
});

test('vc17: complete cards are never marked as estimates and gain no warning', () => {
  for (const ev of [grade(ride('$8.07', 24, 3.1, 24, 4.7)), grade(ride('$19.80', 5, 1.4, 21, 11))]) {
    assert.equal(timeIsEstimated(ev.parsed, ev.grade), false);
    assert.ok(!ev.grade.flags.some((f) => /estimated|not read/i.test(f)));
  }
  const delivery = grade('Catering · Exclusive\n$19.01\nGuaranteed (incl. tip)\n38 min (15.1 mi) total\nAccept');
  assert.equal(timeIsEstimated(delivery.parsed, delivery.grade), false, 'vc16 delivery parsing unchanged');
  assert.equal(delivery.grade.netPerHour, 22.9);
});

// --- The card layout -------------------------------------------------------------------------

test('vc17 native: GROSS / HOUR and NET / HOUR are the two hero figures, per-mile beneath each', () => {
  const ov = code('OverlayController.kt');
  assert.match(
    ov,
    /val grossCol = headlineColumn\(\s*ctx, \(p\["grossHourLabel"\] as\? String\) \?: "GROSS \/ HOUR", approx\(\(p\["grossHour"\] as\? String\) \?: "—"\),\s*\(p\["grossMileLabel"\] as\? String\) \?: "GROSS \/ MILE", p\["grossMile"\] as\? String/
  );
  assert.match(
    ov,
    /val netCol = headlineColumn\(\s*ctx, \(p\["hourLabel"\] as\? String\) \?: "NET \/ HOUR", approx\(\(p\["hour"\] as\? String\) \?: "—"\),\s*\(p\["mileLabel"\] as\? String\) \?: "NET \/ MILE", p\["mile"\] as\? String/
  );
  // Gross on the left, net on the right.
  assert.ok(ov.indexOf('headline.addView(grossCol') < ov.indexOf('headline.addView(netCol'));
  // Equally prominent: both set to the same (smaller) size after the first layout.
  assert.match(ov, /val px = minOf\(a\.textSize, b\.textSize\)/);
  assert.match(ov, /addOnGlobalLayoutListener/);
  // ≈ for estimated hours.
  assert.match(ov, /val est = p\["hourEstimated"\] == true/);
});

test('vc17: payload labels are unchanged and the hourEstimated flag is sent', () => {
  const ev = grade(ride('$8.07', 24, 3.1, 24, 4.7));
  const gn = grossNetFields(ev.grade, 0.3, ev.fmt);
  assert.equal(gn.grossHourLabel, 'GROSS / HOUR');
  assert.equal(buildOverlay(ev.grade, ev.parsed, DEFAULT_SETTINGS.overlay, ev.fmt).hourLabel, 'NET / HOUR');
  const wc = readFileSync(path.join(ROOT, 'src/state/watchController.ts'), 'utf8');
  assert.match(wc, /const hourEstimated = timeIsEstimated\(ev\.parsed, ev\.grade\);/);
  assert.match(wc, /costLine, rateBadge, hourEstimated \}/);
});

// --- In-app verdict panel aligned with the overlay ---------------------------------------

test('vc17 panel: a stored offer gives the same "≈" answer as the live evaluation (app and overlay agree)', () => {
  const texts = [
    ride('$6.00', 8, 2.1, 12, 3.0),
    ride('$8.07', 24, 3.1, 24, 4.7),
    'UberX\n$6.00\n12 min (3.0 mi) trip\nAccept',
    'UberX\n$6.00\n8 min (2.1 mi) away\n3.0 mi trip\nAccept',
    'UberX\n$6.00\n2.1 mi away\n12 min (3.0 mi) trip\nAccept',
    'UberX\n$6.00\n2.1 mi away\n3.0 mi trip\nAccept',
    'Catering\n$6.00\nGuaranteed (incl. tip)\n15.1 mi total\nAccept',
    'Catering · Exclusive\n$19.01\nGuaranteed (incl. tip)\n38 min (15.1 mi) total\nAccept',
    'Catering · Exclusive\n$19.01\nGuaranteed (incl. tip)\n38 min\n15.1 mi\nAccept',
    'nothing readable',
  ];
  let estimates = 0;
  for (const t of texts) {
    const ev = grade(t);
    const live = timeIsEstimated(ev.parsed, ev.grade);
    assert.equal(recordTimeEstimated(toRecord(ev, 1, null)), live, t);
    if (live) estimates++;
  }
  // vc20: ride cards with a row missing are no longer graded, so only the delivery card
  // whose time comes from its distance is still an estimate.
  assert.ok(estimates >= 1, 'the fixture set covers the estimated cases');
});

const ui = (f: string) => readFileSync(path.join(ROOT, 'src/ui', f), 'utf8');

test('vc17 panel: GROSS / HOUR and NET / HOUR side by side at one shared size, per-mile beneath', () => {
  const d = ui('ds/data.tsx');
  const gross = d.indexOf('label="Gross / hour"');
  const net = d.indexOf('label="Net / hour"');
  assert.ok(gross > 0 && net > gross, 'gross on the left, net on the right');
  assert.match(d, /subLabel=\{`Gross \/ \$\{unit\}`\}\s*sub=\{formatPerMile\(grossPerMile \?\? null, fmt\)\}\s*size=\{heroSize\}/);
  assert.match(d, /subLabel=\{`Net \/ \$\{unit\}`\} sub=\{formatPerMile\(netPerMile, fmt\)\} size=\{heroSize\}/);
  // One size for both hour figures, fitted to the longer of the two.
  assert.match(d, /const longest = Math\.max\(grossHour\.length, netHour\.length, 1\)/);
  assert.match(d, /const approx = \(v: string\) => \(hourEstimated && v !== '—' \? `≈\$\{v\}` : v\)/);
});

test('vc17 panel: Watch, offer details and Try the grader pass the "≈" flag', () => {
  assert.match(ui('screens/WatchScreen.tsx'), /hourEstimated=\{recordTimeEstimated\(lastOffer\)\}/);
  assert.match(ui('screens/OfferDetailScreen.tsx'), /hourEstimated=\{recordTimeEstimated\(o\)\}/);
  assert.match(ui('screens/GraderScreen.tsx'), /hourEstimated=\{timeIsEstimated\(ev\.parsed, grade\)\}/);
});

test('vc17: versionCode is at least 17 (app config, gradle default and release workflow)', () => {
  const app = JSON.parse(readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
  assert.ok(app.expo.android.versionCode >= 17);
  assert.match(readFileSync(path.join(ROOT, 'plugins/withReleaseSigning.js'), 'utf8'), /\?: "(1[7-9]|[2-9]\d)"/);
  assert.match(readFileSync(path.join(ROOT, '.github/workflows/release-aab.yml'), 'utf8'), /ROC_VERSION_CODE: "(1[7-9]|[2-9]\d)"/);
});
