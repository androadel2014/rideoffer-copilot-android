import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { evaluateInput } from '../src/engine/evaluate';
import { buildOverlay } from '../src/engine/overlay';
import { grossNetFields } from '../src/state/grossNet';
import { CANT_READ } from '../src/ocr/parser';
import { DEFAULT_GRADING, DEFAULT_SETTINGS, DEFAULT_ZONES } from '../src/config/defaults';
import type { CardInput } from '../src/engine/types';
import { card } from './fixtures';

const ROOT = path.resolve(__dirname, '../..');
const NATIVE = path.join(ROOT, 'modules/screen-watcher/android/src/main/java/com/rideoffercopilot/screenwatcher');
const kt = (f: string) => readFileSync(path.join(NATIVE, f), 'utf8');
const evalInput = (input: CardInput) => evaluateInput(input, DEFAULT_SETTINGS, DEFAULT_ZONES);

/** A printed row: text, top (px of a 2048-px screen), left (fraction of width), height (px). */
type Row = [text: string, topPx: number, x?: number, hPx?: number];
const onScreen = (rows: Row[]): CardInput => {
  const s = [...rows].sort((a, b) => a[1] - b[1]);
  const top = Math.min(...s.map((r) => r[1]));
  const span = Math.max(...s.map((r) => r[1])) - top + 60;
  const lines = s.map(([text, px, x = 0.08, h = 50]) => ({ text, x, y: (px - top) / span, w: 0.3, h: h / span }));
  return { text: lines.map((l) => l.text).join('\n'), lines, pass: 'crop' };
};
const figures = (input: CardInput) => {
  const ev = evalInput(input);
  return {
    ev,
    gross: grossNetFields(ev.grade, 0.3, ev.fmt),
    ov: buildOverlay(ev.grade, ev.parsed, DEFAULT_SETTINGS.overlay, ev.fmt),
  };
};

// --- Bug A: Uber card, fare $11.70, rows 5 min (1.1 mi) + 33 mins (17.1 mi) ------------------

const BUG_A_TEXT = 'UberX\nExclusive\n$11.70\n38 min • 18.2 mi\n★ 4.83\nVerified\n5 min (1.1 mi)\nDeer Glen Ct & Deer Hollow Way,\nFairfax\n33 mins (17.1 mi)\nN Floyd St & N French St, Alexandria\nAccept';
const BUG_A_ROWS: Row[] = [
  ['UberX', 1005, 0.1], ['Exclusive', 1005, 0.36], ['$11.70', 1125, 0.08, 90], ['38 min • 18.2 mi', 1245], ['★ 4.83', 1330], ['Verified', 1330, 0.38],
  ['5 min (1.1 mi)', 1470, 0.17], ['Deer Glen Ct & Deer Hollow Way,', 1535, 0.17], ['Fairfax', 1600, 0.17],
  ['33 mins (17.1 mi)', 1662, 0.17], ['N Floyd St & N French St, Alexandria', 1727, 0.17], ['Accept', 1885, 0.4],
];

function assertBugA(input: CardInput, label: string) {
  const { ev, gross, ov } = figures(input);
  const { parsed: p, grade: g } = ev;
  assert.deepEqual([p.pickupMin, p.pickupMi, p.tripMin, p.tripMi], [5, 1.1, 33, 17.1], `${label}: legs are the two address rows`);
  assert.deepEqual([g.totalMin, g.totalMi], [38, 18.2], `${label}: 38 min / 18.2 mi, never 76 / 36.4`);
  assert.equal(g.total, 11.7, label);
  assert.equal(g.cost, 5.46, `${label}: 18.2 mi × $0.30`);
  assert.equal(g.net, 6.24, label);
  assert.equal(gross.grossHour, '$18/hr', `${label}: $11.70 over 38 min = $18.47/hr`);
  assert.equal(ov.hour, '$10/hr', `${label}: $6.24 over 38 min = $9.85/hr`);
  assert.equal(g.verdict, 'BAD', label);
  assert.ok(!g.flags.some((f) => /long pickup/i.test(f)), `${label}: pickup is 5 min`);
}

test('vc20 Bug A: the field card grades on its two rows → 38 min / 18.2 mi, $18/hr gross, $10/hr net, BAD', () => {
  assertBugA(card(BUG_A_TEXT), 'text');
  assertBugA(onScreen(BUG_A_ROWS), 'on screen');
  assertBugA(onScreen(BUG_A_ROWS.filter((r) => !r[0].includes('•'))), 'header removed');
});

test('vc20 Bug A reproduced: the header alone (rows unread) was read as BOTH legs → now "Can\'t read this card"', () => {
  // Under vc19 this exact read gave pickup 38/18.2 + trip 38/18.2 = 76 min / 36.4 mi,
  // "Long pickup (38 min)", $9/hr gross, $1/hr net: the screenshot.
  const read = onScreen(BUG_A_ROWS.filter((r) => ['$11.70', '38 min • 18.2 mi', '★ 4.83'].includes(r[0])));
  const { ev, ov } = figures(read);
  assert.equal(ev.parsed.pickupMin, null);
  assert.equal(ev.parsed.tripMin, null);
  assert.equal(ev.grade.gradable, false);
  assert.equal(ev.grade.reason, CANT_READ);
  assert.equal(ov.verdict, 'CHECK');
  assert.ok(!ev.grade.flags.some((f) => /long pickup/i.test(f)));
});

test('vc20 Bug A sweep: every subset of what OCR could read either grades exactly 38 / 18.2 or is not graded', () => {
  // The card's pieces plus the app's own overlay text (a stale frame of our verdict card):
  // 2^11 combinations. vc19 gave 76 min / 36.4 mi on 76 of them.
  const own: Row[] = [
    ['BAD', 165, 0.08, 90], ['Net $10/hr is under your $18/hr floor', 280], ['GROSS / HOUR', 462], ['NET / HOUR', 462, 0.54], ['$18/hr', 545, 0.08, 90], ['$10/hr', 545, 0.54, 90],
    ['Fare', 795, 0.12], ['$11.70', 795, 0.75], ['Total distance', 900, 0.12], ['18.2 mi', 900, 0.74], ['Total time', 1005, 0.12], ['38 min', 1005, 0.76],
    ['Car cost', 1112, 0.12], ['$5.46', 1112, 0.77], ['gas ≈ $1.82 · wear & expenses ≈ $3.64', 1172, 0.12], ['Default rate $0.30/mi', 1275, 0.09],
  ];
  const pick = (f: (t: string) => boolean) => BUG_A_ROWS.filter((r) => f(r[0]));
  const parts: Row[][] = [
    pick((t) => /Uber|Exclusive/.test(t)), pick((t) => t === '$11.70'), pick((t) => t.includes('•')), pick((t) => /4\.83|Verified/.test(t)),
    pick((t) => t.startsWith('5 min')), pick((t) => /Deer|Fairfax/.test(t)), pick((t) => t.startsWith('33')), pick((t) => /Floyd/.test(t)),
    pick((t) => t === 'Accept'), own, own.filter((r) => /Total|^18\.2|^38 min/.test(r[0])),
  ];
  let graded = 0;
  for (let m = 1; m < 1 << parts.length; m++) {
    const rows = parts.flatMap((p, i) => (m & (1 << i) ? p : []));
    const ev = evalInput(onScreen(rows));
    assert.notEqual(ev.grade.effMin, 76, `mask ${m}`);
    assert.notEqual(ev.parsed.pickupMin, 38, `mask ${m}`);
    if (ev.grade.gradable) {
      graded++;
      assert.deepEqual([ev.grade.totalMin, ev.grade.totalMi, ev.parsed.pickupMin, ev.parsed.tripMin], [38, 18.2, 5, 33], `mask ${m}`);
    } else {
      assert.equal(ev.grade.reason, CANT_READ, `mask ${m}`);
    }
  }
  assert.ok(graded > 0);
});

// --- Screenshot 2: the correct-behaviour reference ---------------------------------------------

test('vc20 reference card: $11.85, 10 min (2.9 mi) + 24 mins (9.6 mi) → 34 min / 12.5 mi, $21 / $14 per hour, BAD', () => {
  const text = 'UberX\nExclusive\n$11.85\n34 min • 12.5 mi\n★ 5.00\n10 min (2.9 mi)\nDemocracy Ln & Whitehead St, Fairfax\n24 mins (9.6 mi)\nHenderson Ct & Henderson Rd,\nClifton\nAccept';
  for (const t of [text, text.replace('34 min • 12.5 mi\n', '')]) {
    const { ev, gross, ov } = figures(card(t));
    assert.deepEqual([ev.grade.totalMin, ev.grade.totalMi], [34, 12.5]);
    assert.equal(ev.grade.cost, 3.75);
    assert.equal(ev.grade.net, 8.1);
    assert.equal(gross.grossHour, '$21/hr');
    assert.equal(gross.grossMile, '95¢/mi');
    assert.equal(ov.hour, '$14/hr');
    assert.equal(ov.mile, '65¢/mi');
    assert.equal(ev.grade.verdict, 'BAD');
  }
});

// --- Bug B: phantom verdict over another app -----------------------------------------------

test('vc20 Bug B: a screen showing thumbnails of our own cards is never read as an offer', () => {
  // Screenshot 3: a chat app with two thumbnails of earlier verdict cards. vc19 took the
  // thumbnail's "$10.92" (a CAR COST) as the fare and "2.9 mi" / "10 min" from the other
  // thumbnail, and drew GREAT ≈$66/hr.
  const chat: Row[] = [
    ['Publishing rescue story', 370, 0.3], ['Sign in · Google Account', 420, 0.08], ['play.google.com', 460, 0.08], ['Browser', 1400, 0.24], ['Working', 1450, 0.24],
    ['$9/hr', 1497, 0.08], ['$1/hr', 1497, 0.18], ['32¢/mi', 1522, 0.08], ['2¢/mi', 1522, 0.18], ['Fare', 1552, 0.09], ['$11.70', 1552, 0.24],
    ['Total distance', 1577, 0.09], ['36.4 mi', 1577, 0.24], ['Total time', 1601, 0.09], ['76 min', 1601, 0.24], ['Car cost', 1625, 0.09], ['$10.92', 1625, 0.24],
    ['$21/hr', 1497, 0.33], ['$14/hr', 1497, 0.44], ['Fare', 1552, 0.34], ['$11.85', 1552, 0.49], ['10 min (2.9 mi)', 1700, 0.35], ['Democracy Ln & Whitehead St, Fairfax', 1712, 0.35],
  ];
  const { ev, ov } = figures(onScreen(chat));
  assert.equal(ev.grade.gradable, false);
  assert.equal(ev.grade.reason, CANT_READ);
  assert.equal(ov.verdict, 'CHECK');
  // And the stray amounts alone (without our card's words) are not an offer either.
  const stray = figures(onScreen([['$10.92', 1625, 0.24], ['2.9 mi', 900, 0.7], ['≈10 min', 1005, 0.7], ['Pickup not read', 1330, 0.1]]));
  assert.equal(stray.ev.grade.gradable, false);
});

test('vc20 B.2: a verdict needs a fare and BOTH address rows from the card', () => {
  const full = 'UberX\n$11.85\n10 min (2.9 mi)\nDemocracy Ln, Fairfax\n24 mins (9.6 mi)\nHenderson Rd, Clifton\nAccept';
  assert.equal(evalInput(card(full)).grade.gradable, true);
  for (const [label, t] of [
    ['no fare', full.replace('$11.85\n', '')],
    ['no pickup row', full.replace('10 min (2.9 mi)\n', '')],
    ['no trip row', full.replace('24 mins (9.6 mi)\n', '')],
    ['rows without distance', full.replace(' (2.9 mi)', '').replace(' (9.6 mi)', '')],
  ] as const) {
    const ev = evalInput(card(t));
    assert.equal(ev.grade.gradable, false, label);
    assert.equal(ev.grade.reason, CANT_READ, label);
  }
});

test('vc20 B.3: a third segment row → discarded; a line equal to the two rows is the total and ignored', () => {
  const third = evalInput(card('UberX\n$11.85\n10 min (2.9 mi)\nDemocracy Ln, Fairfax\n24 mins (9.6 mi)\nHenderson Rd, Clifton\n7 min (3.0 mi)\nMain St, Burke\nAccept'));
  assert.equal(third.grade.gradable, false);
  assert.equal(third.grade.reason, CANT_READ);
  // "34 min (12.5 mi)" in segment form = 10 + 24 min, 2.9 + 9.6 mi: the total, never summed.
  const total = evalInput(card('UberX\n$11.85\n34 min (12.5 mi)\n10 min (2.9 mi)\nDemocracy Ln, Fairfax\n24 mins (9.6 mi)\nHenderson Rd, Clifton\nAccept'));
  assert.deepEqual([total.grade.totalMin, total.grade.totalMi], [34, 12.5]);
  assert.equal(total.parsed.pickupMin, 10);
});

test('vc20 B.1 native: offers are read only while the Uber or Lyft driver app is in front (fails closed)', () => {
  const fa = kt('ForegroundApp.kt');
  assert.match(fa, /DRIVER_APPS = setOf\("com\.ubercab\.driver", "com\.lyft\.android\.driver"\)/);
  assert.match(fa, /OPSTR_GET_USAGE_STATS/);
  assert.match(fa, /if \(!hasAccess\(ctx\)\) \{[\s\S]*?false/, 'no usage access → not the driver app');
  assert.doesNotMatch(fa, /AccessibilityService|AccessibilityEvent|accessibilityservice/);
  // The gate runs first in every frame, before any OCR, and takes a verdict down.
  const fp = kt('FrameProcessor.kt');
  const gate = fp.indexOf('if (!inDriverApp())');
  assert.ok(gate > 0 && gate < fp.indexOf('fastPath(frame, now, contentChanged)') && gate < fp.indexOf('recognize(frame)'));
  assert.match(fp.slice(gate, gate + 600), /endCard\(\)[\s\S]*OverlayController\.notInDriverApp\(\)[\s\S]*return/);
  assert.match(kt('ScreenWatchService.kt'), /inDriverApp = \{ ForegroundApp\.driverAppInFront\(applicationContext\) \}/);
  // Taken down, nothing parked; previews from inside the app (no cardSeq) untouched.
  assert.match(kt('OverlayController.kt'), /fun notInDriverApp\(\) \{[\s\S]*?parkedPayload = null[\s\S]*?if \(shownSeq != 0L && view != null\) hideNow\(\)/);
  const manifest = readFileSync(path.join(ROOT, 'modules/screen-watcher/android/src/main/AndroidManifest.xml'), 'utf8');
  assert.match(manifest, /android\.permission\.PACKAGE_USAGE_STATS/);
  assert.match(kt('ScreenWatcherModule.kt'), /Function\("hasUsageAccess"\)[\s\S]*AsyncFunction\("openUsageAccessSettings"\)/);
});

// --- Carried from vc19: CHECK-card display fixes -----------------------------------------------

test('vc20 CHECK card: no "Default rate" line and no "—" placeholders under the dashed figures', () => {
  const ov = kt('OverlayController.kt');
  assert.match(ov, /val footnote = if \(p\.containsKey\("footnote"\)\)/);
  assert.match(ov, /if \(!subValue\.isNullOrBlank\(\) && subValue\.trim\(\) != "—"\)/);
  assert.match(readFileSync(path.join(ROOT, 'src/ui/ds/data.tsx'), 'utf8'), /\{sub && sub !== '—' \? \(/);
});

// --- Build safety -------------------------------------------------------------------------------

test('vc20: no Kotlin block comment contains "/*" (Kotlin comments nest: the file would never close)', () => {
  // Kiko's gate fixed this by hand in every build since vc14 ("image/*" in a doc comment of
  // ReceiptPickerModule.kt). This test makes it impossible to ship again.
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const f = path.join(dir, n);
      if (n === 'node_modules' || n === 'build' || n.startsWith('.')) return [];
      return statSync(f).isDirectory() ? walk(f) : n.endsWith('.kt') ? [f] : [];
    });
  const files = walk(path.join(ROOT, 'modules'));
  assert.ok(files.length >= 9, 'all native sources scanned');
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/\/\*[\s\S]*?\*\//g)) {
      assert.ok(!m[0].slice(2).includes('/*'), `${path.relative(ROOT, f)}: "/*" inside a block comment near "${m[0].slice(0, 60)}"`);
    }
  }
});

// --- Unchanged ----------------------------------------------------------------------------------

test('vc20: the $18 net floor, the $30 GREAT line and the $0.30/mi default rate are unchanged', () => {
  assert.equal(DEFAULT_GRADING.badBelowNetPerHour, 18);
  assert.equal(DEFAULT_GRADING.greatMinNetPerHour, 30);
  assert.equal(DEFAULT_GRADING.costPerMile, 0.3);
});

test('vc20: versionCode 20, versionName 1.9.1 (app config, gradle default, release workflow, labels)', () => {
  const app = JSON.parse(readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
  assert.equal(app.expo.android.versionCode, 20);
  assert.equal(app.expo.version, '1.9.1');
  assert.match(readFileSync(path.join(ROOT, 'plugins/withReleaseSigning.js'), 'utf8'), /\?: "20"/);
  assert.match(readFileSync(path.join(ROOT, '.github/workflows/release-aab.yml'), 'utf8'), /ROC_VERSION_CODE: "20"/);
  assert.match(readFileSync(path.join(ROOT, 'src/sync/syncService.ts'), 'utf8'), /APP_VERSION = '1\.9\.1'/);
  assert.match(readFileSync(path.join(ROOT, 'src/ui/screens/SettingsScreen.tsx'), 'utf8'), /1\.9\.1 \(20\)/);
});
