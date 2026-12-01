import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { evaluateInput, timeIsEstimated, toRecord } from '../src/engine/evaluate';
import { formatPerHour } from '../src/engine/grading';
import { CARD_TONES, displayPerHour, encodeExtras, extrasFromGrade, extrasFromRecord } from '../src/state/verdictCard';
import { costCardFields } from '../src/state/costCard';
import { buildOverlay } from '../src/engine/overlay';
import { grossNetFields } from '../src/state/grossNet';
import { DEFAULT_SETTINGS, DEFAULT_ZONES } from '../src/config/defaults';
import type { CardInput } from '../src/engine/types';
import { card } from './fixtures';

const ROOT = path.resolve(__dirname, '../..');

/**
 * vc18: the Trip Radar card from the owner's screenshot, exactly as shown.
 * Header "32 min • 7.4 mi" is the TOTAL; the segment lines are pickup (11 min / 2.7 mi)
 * and trip (21 min / 4.7 mi).
 */
const TRIP_RADAR_CARD = [
  'UberX',
  'Trip Radar',
  '$10.48',
  '32 min • 7.4 mi',
  '★ 4.95',
  '11 min (2.7 mi)',
  'Fashion Blvd & Tysons Corner Ctr,',
  'Mclean',
  '21 mins (4.7 mi)',
  'Annandale Rd, Falls Church',
  'Match',
].join('\n');

/** Same card with the on-screen geometry (card panel ~930–1960 px on the device). */
type Row = [text: string, topPx: number, heightPx?: number];
const SCREEN_ROWS: Row[] = [
  ['UberX', 975],
  ['Trip Radar', 975],
  ['$10.48', 1115, 90],
  ['32 min • 7.4 mi', 1245],
  ['★ 4.95', 1330],
  ['11 min (2.7 mi)', 1470],
  ['Fashion Blvd & Tysons Corner Ctr,', 1535],
  ['Mclean', 1600],
  ['21 mins (4.7 mi)', 1665],
  ['Annandale Rd, Falls Church', 1730],
  ['Match', 1885],
];
const onScreen = (rows: Row[]): CardInput => {
  const lines = rows.map(([text, px, h = 50]) => ({ text, x: 0.08, y: (px - 930) / 1030, w: 0.8, h: h / 1030 }));
  return { text: lines.map((l) => l.text).join('\n'), lines, pass: 'crop' };
};
/** Replace / drop rows of the on-screen card to simulate an OCR fault. */
const variant = (edit: (rows: Row[]) => Row[]) => onScreen(edit(SCREEN_ROWS.map((r) => [...r] as Row)));
const setRow = (rows: Row[], from: string, to: string) => rows.map((r) => (r[0] === from ? ([to, r[1], r[2]] as Row) : r));
const dropRow = (rows: Row[], text: string) => rows.filter((r) => r[0] !== text);

const evalInput = (input: CardInput) => evaluateInput(input, DEFAULT_SETTINGS, DEFAULT_ZONES);

/** Every figure the owner listed for this card at the default $0.30/mi. */
function assertCorrect(input: CardInput, label: string) {
  const ev = evalInput(input);
  const p = ev.parsed;
  const g = ev.grade;
  assert.equal(p.pickupMin, 11, `${label}: pickup minutes come from the pickup segment`);
  assert.equal(p.pickupMi, 2.7, `${label}: pickup miles`);
  assert.equal(p.tripMin, 21, `${label}: trip minutes come from the trip segment`);
  assert.equal(p.tripMi, 4.7, `${label}: trip miles`);
  assert.equal(p.totalMin, 32, `${label}: total minutes = 11 + 21`);
  assert.equal(p.totalMi, 7.4, `${label}: total miles = 2.7 + 4.7`);
  assert.equal(g.gradable, true, label);
  assert.equal(g.effMin, 32, `${label}: graded on 32 min, never 53`);
  assert.equal(g.effMi, 7.4, `${label}: graded on 7.4 mi`);
  assert.equal(g.cost, 2.22, `${label}: cost $2.22`);
  assert.equal(g.net, 8.26, `${label}: net $8.26`);
  assert.equal(g.grossPerHour, 19.7, `${label}: gross ≈ $19.65/hr`);
  assert.equal(g.netPerHour, 15.5, `${label}: net ≈ $15.49/hr`);
  assert.equal(g.grossPerMile, 1.42, `${label}: gross $1.42/mi`);
  assert.equal(g.netPerMile, 1.12, `${label}: net $1.12/mi`);
  assert.ok(!g.flags.some((f) => /long pickup/i.test(f)), `${label}: no long-pickup warning (${g.flags.join('; ')})`);
  assert.ok(!g.flags.some((f) => /pickup.*not read/i.test(f)), `${label}: pickup was read`);
  assert.equal(timeIsEstimated(p, g), false, `${label}: exact, not ≈`);
  assert.equal(p.dropoffArea, 'Annandale Rd, Falls Church', `${label}: dropoff follows the trip segment`);
  return ev;
}

// --- The exact card ------------------------------------------------------------------------

test('vc18: exact Trip Radar card text → pickup 11 min / 2.7 mi, trip 21 min / 4.7 mi, total 32 min / 7.4 mi', () => {
  const ev = assertCorrect(card(TRIP_RADAR_CARD), 'card text');
  assert.equal(ev.parsed.fare, 10.48);
  assert.equal(ev.parsed.pickupArea, 'Fashion Blvd & Tysons Corner Ctr, Mclean');
});

test('vc18: exact card with on-screen geometry gives the same figures', () => {
  assertCorrect(onScreen(SCREEN_ROWS), 'on-screen');
});

test('vc18: displayed heroes are GROSS $20/hr and NET $15/hr, $1.42/mi and $1.12/mi', () => {
  for (const input of [card(TRIP_RADAR_CARD), onScreen(SCREEN_ROWS)]) {
    const ev = evalInput(input);
    const gn = grossNetFields(ev.grade, 0.3, ev.fmt);
    const ov = buildOverlay(ev.grade, ev.parsed, DEFAULT_SETTINGS.overlay, ev.fmt);
    assert.equal(gn.grossHour, '$20/hr');
    assert.equal(gn.grossMile, '$1.42/mi');
    assert.equal(ov.hour, '$15/hr', 'net $8.26 over 32 min = $15.49/hr');
    assert.equal(ov.mile, '$1.12/mi');
    // The grading engine's stored figure is unchanged (display-only fix).
    assert.equal(ev.grade.netPerHour, 15.5);
    // The reason line and the hero now agree.
    assert.match(ev.grade.reason, /\$15\/hr/);
    // The in-app panel is handed the same figure (Watch / offer details use the stored record).
    const r = toRecord(ev, 1, null);
    assert.equal(formatPerHour(displayPerHour(r.netPerHour, r.net, r.effMin)), '$15/hr');
  }
});

test('vc18: displayPerHour only resolves a stored x.5; every other figure is shown as stored', () => {
  assert.equal(displayPerHour(15.5, 8.26, 32)! < 15.5, true);
  assert.equal(displayPerHour(15.4, 8.26, 32), 15.4);
  assert.equal(displayPerHour(7.2, 5.79, 48), 7.2);
  assert.equal(displayPerHour(null, 5, 10), null);
  assert.equal(displayPerHour(15.5, null, 32), 15.5);
  assert.equal(displayPerHour(10.5, 7, 40), 10.5, 'true value $10.50/hr stays 10.5');
});

// --- Owner's rule: totals are always computed from the segments ---------------------------

test('vc18 (a)/(b): the card WITH the header line and WITHOUT it give identical totals and $/hr', () => {
  const withHeader = evalInput(card(TRIP_RADAR_CARD));
  const withoutHeader = evalInput(card(TRIP_RADAR_CARD.replace('32 min • 7.4 mi\n', '')));
  assert.ok(!card(TRIP_RADAR_CARD.replace('32 min • 7.4 mi\n', '')).text.includes('32 min'), 'aggregate removed');
  for (const [label, input] of [
    ['(a) header present', card(TRIP_RADAR_CARD)],
    ['(b) header removed', card(TRIP_RADAR_CARD.replace('32 min • 7.4 mi\n', ''))],
    ['(a) on screen', onScreen(SCREEN_ROWS)],
    ['(b) on screen', variant((r) => dropRow(r, '32 min • 7.4 mi'))],
  ] as Array<[string, CardInput]>) {
    assertCorrect(input, label);
  }
  for (const k of ['totalMin', 'totalMi', 'effMin', 'effMi', 'cost', 'net', 'grossPerHour', 'netPerHour', 'grossPerMile', 'netPerMile'] as const) {
    assert.equal(withHeader.grade[k], withoutHeader.grade[k], k);
  }
  assert.equal(withHeader.parsed.totalMin, withoutHeader.parsed.totalMin);
  assert.equal(withHeader.parsed.totalMi, withoutHeader.parsed.totalMi);
  const a = grossNetFields(withHeader.grade, 0.3, withHeader.fmt);
  const b = grossNetFields(withoutHeader.grade, 0.3, withoutHeader.fmt);
  assert.deepEqual(a, b);
  assert.deepEqual(
    buildOverlay(withHeader.grade, withHeader.parsed, DEFAULT_SETTINGS.overlay, withHeader.fmt),
    buildOverlay(withoutHeader.grade, withoutHeader.parsed, DEFAULT_SETTINGS.overlay, withoutHeader.fmt)
  );
});

test('vc18: the header is never an input — any header value, or none, gives the same answer', () => {
  const headers = ['32 min • 7.4 mi', '32 min • 74 mi', '32 min • 7 mi', '82 min • 7.4 mi', '35 min • 8.0 mi', '32 min e 7.4 mi', '32 min •', '7.4 mi', '53 min • 4.7 mi'];
  for (const h of headers) {
    assertCorrect(variant((r) => setRow(r, '32 min • 7.4 mi', h)), `header "${h}"`);
    assertCorrect(card(TRIP_RADAR_CARD.replace('32 min • 7.4 mi', h)), `text header "${h}"`);
  }
  assertCorrect(variant((r) => [...dropRow(r, '32 min • 7.4 mi'), ['32 min •', 1245], ['7.4 mi', 1250]]), 'header split over two rows');
});

test('vc18: other OCR variants of the segments still read both legs', () => {
  const cases: Array<[string, CardInput]> = [
    ['pickup segment closing bracket lost', variant((r) => setRow(r, '11 min (2.7 mi)', '11 min (2.7 mi'))],
    ['no "Trip Radar" label', variant((r) => dropRow(r, 'Trip Radar'))],
    ['no product name', variant((r) => dropRow(r, 'UberX'))],
    ['"min" instead of "mins" on the trip', variant((r) => setRow(r, '21 mins (4.7 mi)', '21 min (4.7 mi)'))],
  ];
  for (const [label, input] of cases) assertCorrect(input, label);
});

test('vc18: the vc17 misread input (pickup segment unread + header "74 mi") no longer becomes a 32-min pickup', () => {
  // Under vc17 this input gave 53 min / 4.7 mi with a 32-minute pickup and "Long pickup".
  // Now the header is ignored: graded on the trip segment only, marked ≈, "Pickup not read".
  const ev = evalInput(variant((r) => setRow(dropRow(r, '11 min (2.7 mi)'), '32 min • 7.4 mi', '32 min • 74 mi')));
  assert.equal(ev.parsed.pickupMin, null);
  assert.equal(ev.parsed.pickupMi, null);
  assert.equal(ev.parsed.tripMin, 21);
  assert.equal(ev.parsed.tripMi, 4.7);
  assert.equal(ev.parsed.totalMin, null);
  assert.equal(ev.grade.effMin, 21);
  assert.equal(ev.grade.effMi, 4.7);
  assert.ok(ev.grade.flags.includes('Pickup not read'));
  assert.ok(!ev.grade.flags.some((f) => /long pickup/i.test(f)));
  assert.equal(timeIsEstimated(ev.parsed, ev.grade), true, 'shown as ≈');
});

test('vc18: a segment that cannot be read is never replaced by the header (≈ per the existing rules)', () => {
  const cases: Array<[string, CardInput]> = [
    ['pickup segment unread', variant((r) => dropRow(r, '11 min (2.7 mi)'))],
    ['pickup segment split in two', variant((r) => [...dropRow(r, '11 min (2.7 mi)'), ['11 min', 1470], ['(2.7 mi)', 1470]])],
    ['pickup unread, header time only', variant((r) => setRow(dropRow(r, '11 min (2.7 mi)'), '32 min • 7.4 mi', '32 min'))],
  ];
  for (const [label, input] of cases) {
    const ev = evalInput(input);
    assert.equal(ev.parsed.pickupMin, null, `${label}: no pickup derived from the header`);
    assert.equal(ev.parsed.totalMin, null, `${label}: no total taken from the header`);
    assert.equal(ev.grade.effMin, 21, label);
    assert.equal(ev.grade.effMi, 4.7, label);
    assert.equal(timeIsEstimated(ev.parsed, ev.grade), true, `${label}: ≈`);
    assert.ok(ev.grade.flags.includes('Pickup not read'), label);
  }
  // Trip segment unread: nothing to grade the trip on, and the header is not used instead.
  const noTrip = evalInput(variant((r) => dropRow(r, '21 mins (4.7 mi)')));
  assert.equal(noTrip.parsed.tripMin, null);
  assert.equal(noTrip.parsed.totalMin, null);
  assert.equal(noTrip.grade.gradable, false);
});

test('vc18: a Trip Radar card with no segment lines is not graded on the header', () => {
  const ev = evalInput(card(['UberX', 'Trip Radar', '$10.48', '32 min • 7.4 mi', '★ 4.95', 'Match'].join('\n')));
  assert.equal(ev.parsed.pickupMin, null);
  assert.equal(ev.parsed.tripMin, null);
  assert.equal(ev.parsed.totalMin, null);
  assert.equal(ev.parsed.totalMi, null);
  assert.equal(ev.grade.gradable, false);
});

test('vc18: a labelled "Total" line on a ride card is not an input either', () => {
  const ev = evalInput(card('UberX\n$8.13\nTotal 40 min (12.0 mi)\n5 min (1.1 mi) away\nFair Lakes Pkwy, Fairfax\n17 min (6.7 mi) trip\nWilson Blvd, Arlington\nAccept'));
  assert.equal(ev.parsed.totalMin, 22);
  assert.equal(ev.parsed.totalMi, 7.8);
  assert.equal(ev.grade.effMin, 22);
});

test('vc18: delivery cards (which show only the whole job, no legs) are still graded as in vc16', () => {
  const ev = evalInput(card('Catering · Exclusive\n$24.50\n38 min (15.1 mi)\nPanera Bread, Fairfax\nAccept'));
  assert.equal(ev.grade.gradable, true);
  assert.equal(ev.grade.effMin, 38);
  assert.equal(ev.grade.effMi, 15.1);
});

// --- Other card layouts are unaffected ---------------------------------------------------

test('vc18: an unlabelled pickup line above a trip segment is still the pickup, not a total', () => {
  const ev = evalInput(card('UberX\n$9.10\n5 min · 1.2 mi\nPickup St, Arlington\n17 min (6.7 mi) trip\nMain St, Arlington\nAccept'));
  assert.equal(ev.parsed.pickupMin, 5);
  assert.equal(ev.parsed.pickupMi, 1.2);
  assert.equal(ev.parsed.tripMin, 17);
  assert.equal(ev.parsed.tripMi, 6.7);
  assert.equal(ev.grade.effMin, 22);
});

test('vc18: the standard "away / trip" card is unchanged', () => {
  const ev = evalInput(card('UberX\n$8.07\n24 min (3.1 mi) away\nPickup St, Arlington\n24 min (4.7 mi) trip\nMain St, Arlington\nAccept'));
  assert.equal(ev.grade.effMin, 48);
  assert.equal(ev.grade.effMi, 7.8);
  assert.equal(ev.grade.grossPerHour, 10.1);
  assert.equal(ev.grade.netPerHour, 7.2);
});

// --- Design pass: overlay and in-app panel are one card ----------------------------------

const KT = readFileSync(path.join(ROOT, 'modules/screen-watcher/android/src/main/java/com/rideoffercopilot/screenwatcher/OverlayController.kt'), 'utf8');
const TOKENS = readFileSync(path.join(ROOT, 'src/ui/ds/tokens.ts'), 'utf8');
const DATA = readFileSync(path.join(ROOT, 'src/ui/ds/data.tsx'), 'utf8');
const ktConst = (name: string) => Number((KT.match(new RegExp(`const val ${name} = ([0-9.]+)f?`)) ?? [])[1]);
const tok = (name: string) => Number((TOKENS.match(new RegExp(`\\b${name}: ([0-9.]+),`)) ?? [])[1]);

test('vc18 design: the verdict word is the biggest element, on the overlay and in the app', () => {
  assert.equal(ktConst('VERDICT_SP'), 44);
  assert.equal(ktConst('HERO_MAX_SP'), 40);
  assert.ok(ktConst('VERDICT_SP') > ktConst('HERO_MAX_SP'));
  assert.ok(tok('verdictSize') > tok('heroMax'));
  // Heroes auto-size up to HERO_MAX_SP only.
  assert.match(KT, /setAutoSizeTextTypeUniformWithConfiguration\(this, 22, HERO_MAX_SP, 1, TypedValue\.COMPLEX_UNIT_SP\)/);
  assert.match(DATA, /const maxSize = Math\.round\(card\.heroMax \* k\)/);
  assert.match(DATA, /fontSize: card\.verdictSize \* k/);
});

test('vc18 design: overlay and app share one type scale, corner set and verdict colours', () => {
  assert.equal(ktConst('VERDICT_SP'), tok('verdictSize'));
  assert.equal(ktConst('HERO_MAX_SP'), tok('heroMax'));
  assert.equal(ktConst('CARD_RADIUS'), tok('radius'));
  assert.equal(ktConst('INSET_RADIUS'), tok('insetRadius'));
  assert.equal(ktConst('CHIP_RADIUS'), tok('chipRadius'));
  for (const c of ['#0B0C0E', '#17181B', '#C7C9CF', '#8E9199', '#FFB340']) {
    assert.ok(KT.includes(`"${c}"`), `overlay uses ${c}`);
    assert.ok(TOKENS.includes(`'${c}'`), `app uses ${c}`);
  }
  // Verdict colours: the overlay is sent CARD_TONES; the app's verdictTone reads CARD_TONES.
  const wc = readFileSync(path.join(ROOT, 'src/state/watchController.ts'), 'utf8');
  assert.match(wc, /background: tone\.solid,\s*foreground: tone\.onSolid/);
  assert.match(TOKENS, /const t = CARD_TONES\[key\]/);
});

test('vc18 design: overlay rows and in-app rows are the same rows, same order, same words', () => {
  for (const text of [TRIP_RADAR_CARD, 'UberX Share\n$7.10\n★ 4.62\n16 min (5.8 mi) away\nPickup St, Arlington\n19 min (6.1 mi) trip\nMain St, Fairfax\nAccept', 'UberX\n$9.80\n18 min (6.0 mi) trip\nMain St, Arlington\nAccept']) {
    const ev = evalInput(card(text));
    const est = timeIsEstimated(ev.parsed, ev.grade);
    const { rateBadge } = costCardFields(ev.grade, ev.cost, ev.fmt);
    const live = extrasFromGrade(ev.grade, ev.parsed, ev.cost, rateBadge, est, ev.fmt);
    const stored = extrasFromRecord({ ...toRecord(ev, 1, null), id: 1, synced: false }, est, ev.fmt);
    assert.deepEqual(live.details.map((r) => [r.label, r.value]), stored.details.map((r) => [r.label, r.value]), text);
    assert.deepEqual(live.warnings, stored.warnings);
    assert.deepEqual(live.notes, stored.notes);
    // The overlay is sent exactly the live rows.
    const enc = encodeExtras(live);
    assert.deepEqual(enc.detailRows.split('\n').map((l) => l.split('\t').slice(0, 2)), live.details.map((r) => [r.label, r.value]));
  }
});

test('vc18 design: details block = fare, total distance, total time, car cost; warnings only when triggered', () => {
  const ev = evalInput(card(TRIP_RADAR_CARD));
  const { rateBadge } = costCardFields(ev.grade, ev.cost, ev.fmt);
  const x = extrasFromGrade(ev.grade, ev.parsed, ev.cost, rateBadge, false, ev.fmt);
  assert.deepEqual(x.details.map((r) => [r.label, r.value]), [
    ['Fare', '$10.48'],
    ['Total distance', '7.4 mi'],
    ['Total time', '32 min'],
    ['Car cost', '$2.22'],
  ]);
  assert.match(x.details[3].note ?? '', /^gas ≈ \$\d+\.\d\d · wear & expenses ≈ \$\d+\.\d\d$/);
  assert.deepEqual(x.warnings, [], 'nothing triggered on this card → no warning chip');
  assert.equal(x.footnote, 'Default rate $0.30/mi');
  assert.equal(encodeExtras(x).warnings, '');
  const bad = evalInput(card('UberX Share\n$7.10\n★ 4.62\n16 min (5.8 mi) away\nPickup St, Arlington\n19 min (6.1 mi) trip\nMain St, Fairfax\nAccept'));
  const bx = extrasFromGrade(bad.grade, bad.parsed, bad.cost, '', false, bad.fmt);
  assert.ok(bx.warnings.includes('Long pickup (16 min)'));
  // Estimated time: the ≈ rule shows on the total time row too.
  const est = evalInput(card('UberX\n$9.80\n18 min (6.0 mi) trip\nMain St, Arlington\nAccept'));
  const ex = extrasFromGrade(est.grade, est.parsed, est.cost, '', timeIsEstimated(est.parsed, est.grade), est.fmt);
  assert.equal(ex.details.find((r) => r.label === 'Total time')?.value, '≈18 min');
});

test('vc18 design: overlay draws the shared rows, footnote, warnings and notes from the payload', () => {
  for (const k of ['detailRows', 'warnings', 'notes', 'footnote']) assert.match(KT, new RegExp(`"${k}"`), k);
  assert.match(KT, /private fun detailRow\(/);
  // Colours come from the same table as the app.
  const ev = evalInput(card(TRIP_RADAR_CARD));
  assert.equal(CARD_TONES[ev.grade.verdict!].solid, CARD_TONES.BAD.solid);
});

// --- Version -----------------------------------------------------------------------------

test('vc18: versionCode 18, versionName 1.8.0 (app config, gradle default, release workflow, labels)', () => {
  const app = JSON.parse(readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
  assert.equal(app.expo.android.versionCode, 18);
  assert.equal(app.expo.version, '1.8.0');
  assert.match(readFileSync(path.join(ROOT, 'plugins/withReleaseSigning.js'), 'utf8'), /\?: "18"/);
  assert.match(readFileSync(path.join(ROOT, '.github/workflows/release-aab.yml'), 'utf8'), /ROC_VERSION_CODE: "18"/);
  assert.match(readFileSync(path.join(ROOT, 'src/sync/syncService.ts'), 'utf8'), /APP_VERSION = '1\.8\.0'/);
  assert.match(readFileSync(path.join(ROOT, 'src/ui/screens/SettingsScreen.tsx'), 'utf8'), /1\.8\.0 \(18\)/);
});
