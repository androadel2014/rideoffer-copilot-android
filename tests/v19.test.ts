import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { evaluateInput, timeIsEstimated } from '../src/engine/evaluate';
import { buildOverlay } from '../src/engine/overlay';
import { grossNetFields } from '../src/state/grossNet';
import { DEFAULT_SETTINGS, DEFAULT_ZONES } from '../src/config/defaults';
import type { CardInput } from '../src/engine/types';
import { card } from './fixtures';

const ROOT = path.resolve(__dirname, '../..');
const evalInput = (input: CardInput) => evaluateInput(input, DEFAULT_SETTINGS, DEFAULT_ZONES);

/** A printed row: text, top (px), left (fraction of width), height (px). */
type Row = [text: string, topPx: number, x?: number, hPx?: number];
const onScreen = (rows: Row[], top: number, span: number): CardInput => {
  const lines = rows.map(([text, px, x = 0.08, h = 50]) => ({ text, x, y: (px - top) / span, w: 0.6, h: h / span }));
  return { text: lines.map((l) => l.text).join('\n'), lines, pass: 'crop' };
};
const setRow = (rows: Row[], from: string, to: string) => rows.map((r) => (r[0] === from ? ([to, r[1], r[2], r[3]] as Row) : r));
const dropRow = (rows: Row[], pred: (t: string) => boolean) => rows.filter((r) => !pred(r[0]));
/** ML Kit returning one printed row as two lines: "44 mins" + "(11.1 mi)". */
const splitRow = (rows: Row[], from: string, timePart: string, distPart: string) =>
  rows.flatMap((r) => (r[0] === from ? ([[timePart, r[1], r[2], r[3]], [distPart, r[1], (r[2] ?? 0.08) + 0.25, r[3]]] as Row[]) : [r]));

// --- Field card (a): Trip Radar (vc18 field report) ----------------------------------------

const TRIP_RADAR_TEXT = 'UberX\nTrip Radar\n$10.48\n32 min • 7.4 mi\n★ 4.95\n11 min (2.7 mi)\nFashion Blvd & Tysons Corner Ctr,\nMclean\n21 mins (4.7 mi)\nAnnandale Rd, Falls Church\nMatch';
const TRIP_RADAR_ROWS: Row[] = [
  ['UberX', 975], ['Trip Radar', 975, 0.4], ['$10.48', 1115, 0.08, 90], ['32 min • 7.4 mi', 1245], ['★ 4.95', 1330],
  ['11 min (2.7 mi)', 1470, 0.17], ['Fashion Blvd & Tysons Corner Ctr,', 1535, 0.17], ['Mclean', 1600, 0.17],
  ['21 mins (4.7 mi)', 1665, 0.17], ['Annandale Rd, Falls Church', 1730, 0.17], ['Match', 1885, 0.4],
];
const tripRadar = (rows = TRIP_RADAR_ROWS) => onScreen(rows, 930, 1030);

function assertTripRadar(input: CardInput, label: string) {
  const ev = evalInput(input);
  const { parsed: p, grade: g } = ev;
  assert.deepEqual([p.pickupMin, p.pickupMi, p.tripMin, p.tripMi], [11, 2.7, 21, 4.7], `${label}: legs`);
  assert.deepEqual([g.totalMin, g.totalMi], [32, 7.4], `${label}: total = sum of segments`);
  assert.ok(p.totalMin == null || p.totalMin === 32, `${label}: never Uber's figure`);
  assert.equal(p.fare, 10.48, label);
  assert.equal(g.verdict, 'BAD', label);
  assert.equal(grossNetFields(g, 0.3, ev.fmt).grossHour, '$20/hr', label);
  assert.equal(buildOverlay(g, p, DEFAULT_SETTINGS.overlay, ev.fmt).hour, '$15/hr', label);
  assert.equal(g.cost, 2.22, label);
  assert.equal(g.net, 8.26, label);
}

test('vc19 field card (a): Trip Radar → 32 min / 7.4 mi, gross $20/hr, net $15/hr, BAD', () => {
  assertTripRadar(card(TRIP_RADAR_TEXT), 'text');
  assertTripRadar(tripRadar(), 'on screen');
  assertTripRadar(tripRadar(dropRow(TRIP_RADAR_ROWS, (t) => t.includes('•'))), 'header removed');
  assertTripRadar(tripRadar(splitRow(TRIP_RADAR_ROWS, '21 mins (4.7 mi)', '21 mins', '(4.7 mi)')), 'trip row split by OCR');
});

// --- Field card (b): Uber Priority request (vc18 field bug) ----------------------------------

const PRIORITY_TEXT = [
  'UberX Priority', 'Exclusive', '$21.24', '50 min • 12.0 mi', '★ 4.83', '+$3.96 included for priority',
  '6 min (0.9 mi)', 'Brilyn Pl & N West St, Falls Church', '44 mins (11.1 mi)', '14th St NW & F St NW, Washington', 'Accept',
].join('\n');
const PRIORITY_ROWS: Row[] = [
  ['UberX Priority', 1000], ['Exclusive', 1000, 0.5], ['$21.24', 1075, 0.08, 90], ['50 min • 12.0 mi', 1195], ['★ 4.83', 1280],
  ['+$3.96 included for priority', 1425, 0.17], ['6 min (0.9 mi)', 1530, 0.17], ['Brilyn Pl & N West St, Falls Church', 1597, 0.17],
  ['44 mins (11.1 mi)', 1660, 0.17], ['14th St NW & F St NW, Washington', 1725, 0.17], ['Accept', 1885, 0.4],
];
const priority = (rows = PRIORITY_ROWS) => onScreen(rows, 1000, 1000);

function assertPriority(input: CardInput, label: string) {
  const ev = evalInput(input);
  const { parsed: p, grade: g } = ev;
  assert.deepEqual([p.pickupMin, p.pickupMi, p.tripMin, p.tripMi], [6, 0.9, 44, 11.1], `${label}: legs`);
  // The app's own total (pickup + trip), computed by grading from the segments.
  assert.deepEqual([g.totalMin, g.totalMi], [50, 12], `${label}: total = sum of segments`);
  assert.ok(p.totalMin == null || p.totalMin === 50, `${label}: never Uber's figure`);
  assert.equal(p.fare, 21.24, label);
  assert.equal(g.gradable, true, label);
  assert.equal(g.total, 21.24, `${label}: the +$3.96 priority is already in the fare`);
  assert.equal(g.effMin, 50, label);
  assert.equal(g.effMi, 12, label);
  assert.equal(g.cost, 3.6, `${label}: 12.0 mi × $0.30`);
  assert.equal(g.net, 17.64, label);
  assert.equal(grossNetFields(g, 0.3, ev.fmt).grossHour, '$25/hr', `${label}: $21.24 over 50 min = $25.49/hr`);
  assert.equal(buildOverlay(g, p, DEFAULT_SETTINGS.overlay, ev.fmt).hour, '$21/hr', `${label}: $17.64 over 50 min = $21.17/hr`);
  // Above the $18/hr net floor, below the $30/hr GREAT line: the middle tier, OK.
  assert.equal(g.verdict, 'OK', label);
  assert.ok(g.netPerHour! >= 18 && g.netPerHour! < 30, `${label}: between the $18 floor and the $30 GREAT line`);
  assert.equal(timeIsEstimated(p, g), false, `${label}: exact, not ≈`);
  // Washington is a hot zone in the default zones: a neutral note, not a warning.
  assert.deepEqual(g.flags.filter((f) => !/^Hot-zone dropoff/.test(f)), [], `${label}: no warnings`);
}

test('vc19 field card (b): Priority → 50 min / 12.0 mi, gross $25/hr, net $21/hr, OK (above the $18 floor)', () => {
  assertPriority(card(PRIORITY_TEXT), 'text');
  assertPriority(priority(), 'on screen');
  assertPriority(priority(dropRow(PRIORITY_ROWS, (t) => t.includes('•'))), 'header removed');
});

test('vc19: the OCR faults that left the Priority card unread now all grade identically', () => {
  const cases: Array<[string, Row[]]> = [
    // The field failure: ML Kit split the trip row into two lines → "Couldn't read trip length".
    ['trip row split into "44 mins" + "(11.1 mi)"', splitRow(PRIORITY_ROWS, '44 mins (11.1 mi)', '44 mins', '(11.1 mi)')],
    ['both rows split', splitRow(splitRow(PRIORITY_ROWS, '44 mins (11.1 mi)', '44 mins', '(11.1 mi)'), '6 min (0.9 mi)', '6 min', '(0.9 mi)')],
    ['decimal lost in the trip distance ("111 mi")', setRow(PRIORITY_ROWS, '44 mins (11.1 mi)', '44 mins (111 mi)')],
    ['"m" read as "rn" ("44 rnins")', setRow(PRIORITY_ROWS, '44 mins (11.1 mi)', '44 rnins (11.1 mi)')],
    ['"minutes"', setRow(PRIORITY_ROWS, '44 mins (11.1 mi)', '44 minutes (11.1 mi)')],
    ['"minute" on the pickup', setRow(PRIORITY_ROWS, '6 min (0.9 mi)', '6 minute (0.9 mi)')],
    ['no "Exclusive" / product row', dropRow(PRIORITY_ROWS, (t) => /Uber|Exclusive/.test(t))],
    ['no priority line', dropRow(PRIORITY_ROWS, (t) => t.startsWith('+$'))],
  ];
  for (const [label, rows] of cases) assertPriority(priority(rows), label);
});

test('vc19: hour forms (hr / hrs / hour / hours) in a segment', () => {
  for (const t of ['1 hr 4 mins (31.0 mi)', '1 hour 4 minutes (31.0 mi)', '1 hrs 4 min (31.0 mi)', '1h 4m (31.0 mi)']) {
    const ev = evalInput(priority(setRow(PRIORITY_ROWS, '44 mins (11.1 mi)', t)));
    assert.equal(ev.parsed.tripMin, 64, t);
    assert.equal(ev.parsed.tripMi, 31, t);
    assert.equal(ev.grade.totalMin, 70, t);
    assert.equal(ev.grade.totalMi, 31.9, t);
  }
  const two = evalInput(priority(setRow(PRIORITY_ROWS, '44 mins (11.1 mi)', '2 hrs (91.0 mi)')));
  assert.equal(two.parsed.tripMin, 120);
});

// --- Sums-only rule stays absolute ---------------------------------------------------------

test('vc19: segments genuinely unreadable → CHECK; the header is never the trip or the total', () => {
  const noSegs = evalInput(priority(dropRow(PRIORITY_ROWS, (t) => t.includes('('))));
  assert.equal(noSegs.parsed.tripMin, null, 'vc18 read the header as the trip here');
  assert.equal(noSegs.parsed.totalMin, null);
  assert.equal(noSegs.grade.gradable, false);
  assert.equal(buildOverlay(noSegs.grade, noSegs.parsed, DEFAULT_SETTINGS.overlay, noSegs.fmt).verdict, 'CHECK');
  const noTrip = evalInput(priority(dropRow(PRIORITY_ROWS, (t) => t.startsWith('44'))));
  assert.equal(noTrip.parsed.tripMin, null);
  assert.equal(noTrip.grade.gradable, false);
  // Pickup unread: graded on the trip only, ≈, never filled from "50 min • 12.0 mi".
  const noPickup = evalInput(priority(dropRow(PRIORITY_ROWS, (t) => t.startsWith('6 min'))));
  assert.equal(noPickup.parsed.pickupMin, null);
  assert.equal(noPickup.grade.effMin, 44);
  assert.equal(timeIsEstimated(noPickup.parsed, noPickup.grade), true);
});

test('vc19: row joining only joins a time piece and a distance piece on the same row', () => {
  // Rows from plain text never share a row: a separate "(2.7 mi)" line is not glued on.
  const ev = evalInput(card('UberX\n$9.00\n12 min\n(2.7 mi)\nAccept'));
  assert.equal(ev.parsed.pickupMi == null || ev.parsed.tripMi == null || ev.parsed.pickupMin == null, true);
  // A distance piece to the LEFT of the time is not joined.
  const left = evalInput(priority(PRIORITY_ROWS.flatMap((r) => (r[0] === '44 mins (11.1 mi)' ? ([['(11.1 mi)', r[1], 0.05], ['44 mins', r[1], 0.4]] as Row[]) : [r]))));
  assert.notEqual(left.parsed.tripMin, 44);
});

test('vc19 native: the offer detector accepts the same unit forms', () => {
  const od = readFileSync(path.join(ROOT, 'modules/screen-watcher/android/src/main/java/com/rideoffercopilot/screenwatcher/OfferDetector.kt'), 'utf8');
  const MIN = new RegExp((od.match(/private val MIN = Regex\("""(.+?)"""/) ?? [])[1], 'i');
  const HOUR = new RegExp((od.match(/private val HOUR = Regex\("""(.+?)"""/) ?? [])[1], 'i');
  for (const t of ['6 min', '44 mins', '1 minute', '12 minutes', '44 rnins']) assert.match(t, MIN, t);
  for (const t of ['1 hr', '2 hrs', '1 hour', '2 hours']) assert.match(t, HOUR, t);
});

// --- Frozen -------------------------------------------------------------------------------

test('vc19: versionCode 19, versionName 1.9.0 (app config, gradle default, release workflow, labels)', () => {
  const app = JSON.parse(readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
  assert.equal(app.expo.android.versionCode, 19);
  assert.equal(app.expo.version, '1.9.0');
  assert.match(readFileSync(path.join(ROOT, 'plugins/withReleaseSigning.js'), 'utf8'), /\?: "19"/);
  assert.match(readFileSync(path.join(ROOT, '.github/workflows/release-aab.yml'), 'utf8'), /ROC_VERSION_CODE: "19"/);
  assert.match(readFileSync(path.join(ROOT, 'src/sync/syncService.ts'), 'utf8'), /APP_VERSION = '1\.9\.0'/);
  assert.match(readFileSync(path.join(ROOT, 'src/ui/screens/SettingsScreen.tsx'), 'utf8'), /1\.9\.0 \(19\)/);
});
