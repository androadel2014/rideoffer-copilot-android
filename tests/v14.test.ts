import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  computeCostBasis,
  defaultBasis,
  periodRange,
  requestCost,
  summarizePeriod,
  type CostProfile,
  type DailyLogEntry,
  type ExpenseEntry,
} from '../src/engine/costEngine';
import { evaluateInput, gradeParsed } from '../src/engine/evaluate';
import { gradeOffer } from '../src/engine/grading';
import { parseCard } from '../src/ocr/parser';
import { costCardFields, rateBadge } from '../src/state/costCard';
import { grossNetFields } from '../src/state/grossNet';
import { buildBatch } from '../src/sync/payload';
import { DEFAULT_GRADING, DEFAULT_SETTINGS, DEFAULT_ZONES } from '../src/config/defaults';
import { card, VC12_TOTAL_LINE_CARD, VC13_UBERX_EXCLUSIVE_REAL } from './fixtures';
import { EU_UBER } from './fixtures-intl';

const ROOT = path.resolve(__dirname, '../..');
const NO_PROFILE: CostProfile = { typicalWeeklyMiles: null };
const near = (a: number, b: number, eps = 0.0005) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);

/** `n` consecutive days from 2026-11-01, `mi` miles and `$gas` each. */
function days(n: number, mi: number, gas: number, start = Date.UTC(2026, 10, 1)): DailyLogEntry[] {
  return Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    day: new Date(start + i * 86_400_000).toISOString().slice(0, 10),
    miles: mi,
    gas,
  }));
}

const OIL: ExpenseEntry = { id: 101, name: 'Oil change', category: 'oil', amount: 85, recurrence: { kind: 'miles', everyMiles: 5000 } };
const INSURANCE: ExpenseEntry = { id: 102, name: 'Insurance', category: 'insurance', amount: 180, recurrence: { kind: 'time', every: 1, unit: 'month' } };

// Spec fixture: logs totaling 1,000 mi / $130 over 20 days (= 1,500 mi per 30-day month),
// oil $85 / 5,000 mi, insurance $180 / month.
const SPEC_LOGS = days(20, 50, 6.5);
const SPEC_BASIS = computeCostBasis(SPEC_LOGS, [OIL, INSURANCE], NO_PROFILE, 0.3);

// --- The engine: spec fixtures ----------------------------------------------------------------

test('vc14 spec fixture: 1,000 mi / $130 + oil $85/5,000 mi + insurance $180/mo at 1,500 mi/mo → $0.267/mi', () => {
  const b = SPEC_BASIS;
  assert.equal(b.source, 'real');
  near(b.fuelPerMile, 0.13);
  near(b.parts.find((p) => p.id === OIL.id)!.perMile, 0.017);
  near(b.parts.find((p) => p.id === INSURANCE.id)!.perMile, 0.12);
  near(b.perMile, 0.267);
  assert.equal(b.loggedDays, 20);
  assert.equal(b.loggedMiles, 1000);
  assert.equal(b.loggedGas, 130);
  assert.equal(b.milesPerDayFrom, 'log');
  near((b.milesPerDay as number) * 30, 1500, 0.01);
});

test('vc14 fallback: no logs and no expenses → the fixed default (0.30), unchanged', () => {
  const b = computeCostBasis([], [], NO_PROFILE, 0.3);
  assert.equal(b.source, 'default');
  assert.equal(b.perMile, 0.3);
  assert.deepEqual(b, defaultBasis(0.3));
  // A driver who changed his fixed cost keeps exactly that number.
  assert.equal(computeCostBasis([], [], NO_PROFILE, 0.42).perMile, 0.42);
});

test('vc14 fallback: with no data the verdicts are identical to vc13 (no learned rate vs a default basis)', () => {
  const none = computeCostBasis([], [], NO_PROFILE, DEFAULT_SETTINGS.grading.costPerMile);
  for (const text of [VC13_UBERX_EXCLUSIVE_REAL, VC12_TOTAL_LINE_CARD]) {
    const a = evaluateInput(card(text), DEFAULT_SETTINGS, DEFAULT_ZONES);
    const b = evaluateInput(card(text), DEFAULT_SETTINGS, DEFAULT_ZONES, none);
    assert.deepEqual(b.grade, a.grade);
    assert.equal(b.cost.source, 'default');
    assert.equal(b.cost.perMile, 0.3);
  }
});

test('vc14 partial: gas logged, no expenses → real gas + default wear piece, flagged partial', () => {
  const b = computeCostBasis(days(5, 40, 5.2), [], NO_PROFILE, 0.3);
  assert.equal(b.source, 'partial');
  assert.equal(b.fuelFrom, 'log');
  assert.equal(b.wearFrom, 'default');
  near(b.fuelPerMile, 0.13);
  near(b.wearPerMile, 0.2);
  near(b.perMile, 0.33);
  assert.equal(rateBadge(b), 'Your rate $0.33/mi: gas from 5 logged days, wear is the default');
});

test('vc14 partial: expenses only, no log → default gas piece + the expenses', () => {
  const b = computeCostBasis([], [OIL], NO_PROFILE, 0.3);
  assert.equal(b.source, 'partial');
  assert.equal(b.fuelFrom, 'default');
  assert.equal(b.wearFrom, 'expenses');
  near(b.fuelPerMile, 0.1);
  near(b.perMile, 0.117);
  assert.equal(rateBadge(b), 'Your rate $0.12/mi: your expenses, gas is the default');
});

test('vc14: a time-based expense with no mileage yet is not guessed; alone it leaves the default', () => {
  const b = computeCostBasis([], [INSURANCE], NO_PROFILE, 0.3);
  assert.equal(b.source, 'default');
  assert.equal(b.perMile, 0.3);
  assert.deepEqual(b.skipped, [{ id: INSURANCE.id, name: 'Insurance', why: 'needs_mileage' }]);
});

test('vc14: short history uses the typical weekly miles (asked once); 14+ days of log replaces it', () => {
  const short = computeCostBasis(days(5, 60, 7.8), [INSURANCE], { typicalWeeklyMiles: 350 }, 0.3);
  assert.equal(short.milesPerDayFrom, 'weekly');
  near(short.parts[0].perMile, 180 / 1500); // 350/7 = 50 mi/day → 1,500 mi per month
  assert.equal(short.source, 'real');
  const long = computeCostBasis(days(14, 100, 13), [INSURANCE], { typicalWeeklyMiles: 350 }, 0.3);
  assert.equal(long.milesPerDayFrom, 'log');
  near(long.parts[0].perMile, 180 / 3000);
});

test('vc14: both pieces real but one expense uncounted → partial, and the badge says so', () => {
  const b = computeCostBasis(days(3, 50, 6.5), [OIL, INSURANCE], NO_PROFILE, 0.3);
  assert.equal(b.source, 'partial');
  near(b.perMile, 0.147);
  assert.match(rateBadge(b), /1 expense not counted yet/);
});

test('vc14: invalid log rows are ignored; days are counted once', () => {
  const logs: DailyLogEntry[] = [
    { id: 1, day: '2026-11-02', miles: 100, gas: 13 },
    { id: 2, day: '2026-11-02', miles: 20, gas: 0 },
    { id: 3, day: 'not a day', miles: 50, gas: 5 },
    { id: 4, day: '2026-11-03', miles: -4, gas: 2 },
  ];
  const b = computeCostBasis(logs, [], NO_PROFILE, 0.3);
  assert.equal(b.loggedDays, 1);
  assert.equal(b.loggedMiles, 120);
  near(b.fuelPerMile, 13 / 120);
});

// --- vc13 regression fixtures re-run against a learned rate --------------------------------------

test('vc14 regression (b) at the learned $0.267/mi: UberX Exclusive $19.06 still grades BAD on its TOTAL', () => {
  const ev = evaluateInput(card(VC13_UBERX_EXCLUSIVE_REAL), DEFAULT_SETTINGS, DEFAULT_ZONES, SPEC_BASIS);
  assert.equal(ev.cost.source, 'real');
  assert.equal(ev.grade.totalMi, 31.9);
  assert.equal(ev.grade.totalMin, 51);
  assert.equal(ev.grade.cost, 8.52); // 31.9 × 0.267
  assert.equal(ev.grade.net, 10.54);
  assert.equal(ev.grade.netPerHour, 12.4);
  assert.equal(ev.grade.netPerMile, 0.33);
  assert.equal(ev.grade.grossPerHour, 22.4, 'gross does not depend on the car cost');
  assert.equal(ev.grade.verdict, 'BAD');
});

test('vc14 regression (a) at the learned $0.267/mi: vc12 total-line card still grades BAD', () => {
  const ev = evaluateInput(card(VC12_TOTAL_LINE_CARD), DEFAULT_SETTINGS, DEFAULT_ZONES, SPEC_BASIS);
  assert.equal(ev.grade.totalMi, 7.8);
  assert.equal(ev.grade.totalMin, 22);
  assert.equal(ev.grade.cost, 2.08);
  assert.equal(ev.grade.net, 6.05);
  assert.equal(ev.grade.verdict, 'BAD');
});

test('vc14: grading is on NET with the vc13 thresholds; only the rate changes', () => {
  const p = parseCard(card(VC13_UBERX_EXCLUSIVE_REAL));
  const direct = gradeOffer(p, { ...DEFAULT_GRADING, costPerMile: SPEC_BASIS.perMile }, DEFAULT_ZONES);
  const viaEngine = gradeParsed(p, DEFAULT_SETTINGS, DEFAULT_ZONES, SPEC_BASIS).grade;
  assert.deepEqual(viaEngine, direct);
  assert.deepEqual(
    [DEFAULT_GRADING.greatMinNetPerMile, DEFAULT_GRADING.greatMinNetPerHour, DEFAULT_GRADING.badBelowNetPerMile, DEFAULT_GRADING.badBelowNetPerHour],
    [1.25, 30, 0.8, 18]
  );
  // A cheaper real rate can move a borderline ride up a tier, purely through NET.
  const offer = { ...p, fare: 34, surge: null };
  const atDefault = gradeParsed(offer, DEFAULT_SETTINGS, DEFAULT_ZONES).grade;
  const atReal = gradeParsed(offer, DEFAULT_SETTINGS, DEFAULT_ZONES, SPEC_BASIS).grade;
  assert.ok((atReal.net as number) > (atDefault.net as number));
  assert.equal(atReal.grossPerHour, atDefault.grossPerHour);
});

test('vc14: the learned rate (home currency) is not applied to an offer graded in another market', () => {
  const eur = evaluateInput(card(EU_UBER), DEFAULT_SETTINGS, DEFAULT_ZONES, SPEC_BASIS);
  assert.equal(eur.grade.gradable, true);
  assert.notEqual(eur.market, 'US');
  assert.equal(eur.cost.source, 'default');
});

// --- The verdict card: breakdown line + rate badge ------------------------------------------------

test('vc14 card: per-request breakdown and "Your real rate" badge', () => {
  const ev = evaluateInput(card(VC13_UBERX_EXCLUSIVE_REAL), DEFAULT_SETTINGS, DEFAULT_ZONES, SPEC_BASIS);
  const f = costCardFields(ev.grade, ev.cost, ev.fmt);
  assert.equal(f.costLine, 'gas ≈ $4.15 · wear & expenses ≈ $4.37 · total cost $8.52');
  assert.equal(f.rateBadge, 'Your real rate $0.27/mi (from 20 logged days)');
  assert.equal(f.rateSource, 'real');
  assert.equal(grossNetFields(ev.grade, ev.cost.perMile, ev.fmt).netNote, 'Net = after $0.27/mi car cost');
});

test('vc14 card: no data → "Default rate $0.30/mi (log your days to make it real)"', () => {
  const ev = evaluateInput(card(VC13_UBERX_EXCLUSIVE_REAL), DEFAULT_SETTINGS, DEFAULT_ZONES, null);
  const f = costCardFields(ev.grade, ev.cost, ev.fmt);
  assert.equal(f.rateBadge, 'Default rate $0.30/mi (log your days to make it real)');
  assert.equal(f.costLine, 'gas ≈ $3.19 · wear & expenses ≈ $6.38 · total cost $9.57');
});

test('vc14 card: gas + wear always add up to the cost NET used', () => {
  for (const total of [0.01, 1.99, 8.52, 9.57, 123.45]) {
    for (const b of [SPEC_BASIS, defaultBasis(0.3), computeCostBasis(days(2, 33, 4.1), [], NO_PROFILE, 0.3)]) {
      const c = requestCost(total, b);
      assert.equal(Math.round((c.gas + c.wear) * 100) / 100, total);
    }
  }
});

test('vc14 card: unreadable offers show the badge but no breakdown', () => {
  const ev = evaluateInput(card('nothing here'), DEFAULT_SETTINGS, DEFAULT_ZONES, SPEC_BASIS);
  const f = costCardFields(ev.grade, ev.cost, ev.fmt);
  assert.equal(f.costLine, '');
  assert.match(f.rateBadge, /^Your real rate/);
});

// --- Reports -----------------------------------------------------------------------------------

test('vc14 reports: week (Monday start) / month / year ranges and a period summary', () => {
  assert.deepEqual(periodRange('week', '2026-11-30'), { from: '2026-11-30', to: '2026-12-06' }); // Monday
  assert.deepEqual(periodRange('week', '2026-11-29'), { from: '2026-11-23', to: '2026-11-29' }); // Sunday
  assert.deepEqual(periodRange('month', '2026-02-11'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(periodRange('year', '2026-07-04'), { from: '2026-01-01', to: '2026-12-31' });
  const logs = days(20, 50, 6.5).map((l, i) => ({ ...l, trips: i % 2 ? 3 : 4 }));
  const s = summarizePeriod(logs, SPEC_BASIS, '2026-11-02', '2026-11-08');
  assert.equal(s.days, 7);
  assert.equal(s.miles, 350);
  assert.equal(s.gas, 45.5);
  assert.equal(s.trips, 24);
  assert.equal(s.expenses, 47.95); // 350 mi × $0.137/mi of expenses
  near(s.realPerMile as number, 0.267);
});

// --- Hard rules ---------------------------------------------------------------------------------

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

test('vc14 local-only: cost data never reaches sync or export', () => {
  for (const dir of ['src/sync', 'src/export', 'src/net']) {
    for (const f of walk(path.join(ROOT, dir))) {
      const src = readFileSync(f, 'utf8');
      assert.doesNotMatch(src, /costEngine|costStore|cost_log|cost_expenses|receipt/i, `${path.relative(ROOT, f)} must not touch cost data`);
    }
  }
  const ev = evaluateInput(card(VC13_UBERX_EXCLUSIVE_REAL), DEFAULT_SETTINGS, DEFAULT_ZONES, SPEC_BASIS);
  const rec: any = { id: 1, synced: false, ...ev.parsed, ...ev.grade, ts: 1, sessionId: null, flags: [], fallbackFields: [] };
  const json = JSON.stringify(buildBatch([rec], [], { driverId: '', appVersion: '1.4.0', now: 1 })!.payload);
  assert.doesNotMatch(json, /fuelPerMile|wearPerMile|loggedDays|receipt/);
});

/** vc20: the only additions to the consent / capture files (see the vc14 freeze test). */
const VC20_MODULE_BLOCK = "    // vc20: usage access (Settings → Usage access) lets the watcher tell when the Uber or\n    // Lyft driver app is in front; without it no offer is read (ForegroundApp).\n    Function(\"hasUsageAccess\") {\n      ForegroundApp.hasAccess(context)\n    }\n\n    AsyncFunction(\"openUsageAccessSettings\") {\n      try {\n        val intent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, Uri.parse(\"package:\" + context.packageName))\n          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)\n        context.startActivity(intent)\n        true\n      } catch (_: Throwable) {\n        try {\n          context.startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))\n          true\n        } catch (_: Throwable) {\n          false\n        }\n      }\n    }\n\n";
const VC20_SERVICE_BLOCK = "        // vc20: read offers only while the Uber or Lyft driver app is in front.\n        inDriverApp = { ForegroundApp.driverAppInFront(applicationContext) },\n";
const sha = (rel: string) => createHash('sha256').update(readFileSync(path.join(ROOT, rel))).digest('hex');

test('vc14: grading engine and the MediaProjection consent/capture code are byte-identical to vc13', () => {
  assert.equal(sha('src/engine/grading.ts'), 'f050e8aae78ead3fd0c57b22eabb29cc82ef4ddffb033c9b84cadd6c857262ea');
  const sw = 'modules/screen-watcher/android/src/main/java/com/rideoffercopilot/screenwatcher/';
  // vc20 added two blocks (usage-access functions; the foreground gate argument). With
  // exactly those removed, both files are still byte-identical to vc13: the consent and
  // capture code itself is untouched.
  const without = (f: string, blocks: string[]) => {
    let s = readFileSync(path.join(ROOT, sw + f), 'utf8');
    for (const b of blocks) {
      assert.equal(s.split(b).length, 2, `${f}: vc20 block present exactly once`);
      s = s.replace(b, '');
    }
    return createHash('sha256').update(s).digest('hex');
  };
  assert.equal(without('ScreenWatcherModule.kt', [VC20_MODULE_BLOCK]), 'fadc59bc0663ba9a1ed24c122e11244a2dd93bd94f41478a482e4d68398fbf20');
  assert.equal(without('ScreenWatchService.kt', [VC20_SERVICE_BLOCK]), '6bb84b0ae59da8bd1535770752e56f5691aa787009030a8a5927860878d62112');
});

test('vc14 native: overlay draws the cost line and the rate badge', () => {
  const ov = readFileSync(path.join(ROOT, 'modules/screen-watcher/android/src/main/java/com/rideoffercopilot/screenwatcher/OverlayController.kt'), 'utf8');
  assert.match(ov, /p\["costLine"\]/);
  assert.match(ov, /p\["rateBadge"\]/);
});

test('vc14 native: receipt picker is permission-free, has its own request code, never touches capture', () => {
  const base = 'modules/receipt-picker/android/src/main/';
  const kt = readFileSync(path.join(ROOT, base, 'java/com/rideoffercopilot/receiptpicker/ReceiptPickerModule.kt'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, ''); // code only, not comments
  assert.match(kt, /ACTION_PICK_IMAGES/);
  assert.match(kt, /ACTION_OPEN_DOCUMENT/);
  assert.doesNotMatch(kt, /MediaProjection|IMAGE_CAPTURE|CAMERA|READ_EXTERNAL_STORAGE|READ_MEDIA_IMAGES/);
  assert.match(kt, /if \(payload\.requestCode != REQUEST_RECEIPT\) return@OnActivityResult/);
  assert.doesNotMatch(kt, /23571/, 'must not reuse the screen-capture request code');
  const manifest = readFileSync(path.join(ROOT, base, 'AndroidManifest.xml'), 'utf8');
  assert.doesNotMatch(manifest, /uses-permission/);
  const app = JSON.parse(readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
  for (const p of ['android.permission.CAMERA', 'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.BIND_ACCESSIBILITY_SERVICE']) {
    assert.ok(app.expo.android.blockedPermissions.includes(p), `${p} stays blocked`);
  }
});

test('vc14 hard rule: no Accessibility Service anywhere', () => {
  const files = [...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'modules'))];
  for (const f of files) assert.doesNotMatch(readFileSync(f, 'utf8'), /AccessibilityService/);
  for (const m of ['modules/screen-watcher', 'modules/receipt-picker']) {
    assert.doesNotMatch(readFileSync(path.join(ROOT, m, 'android/src/main/AndroidManifest.xml'), 'utf8'), /BIND_ACCESSIBILITY_SERVICE|accessibilityservice/i);
  }
});

// vc16: the exact version check moved to tests/v16.test.ts (versionCode 16). This only checks
// the code never goes back below vc15, in all three places that set it.
test('vc15: versionCode is at least 15 (app config, gradle default and release workflow)', () => {
  const app = JSON.parse(readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
  assert.ok(app.expo.android.versionCode >= 15);
  assert.match(readFileSync(path.join(ROOT, 'plugins/withReleaseSigning.js'), 'utf8'), /\?: "(1[5-9]|[2-9]\d)"/);
  assert.match(readFileSync(path.join(ROOT, '.github/workflows/release-aab.yml'), 'utf8'), /ROC_VERSION_CODE: "(1[5-9]|[2-9]\d)"/);
});
