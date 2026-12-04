import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * vc15 = complete redesign with ALL behaviour frozen at vc14.
 * vc16 = overlay timing fix + delivery-offer parsing. The only logic file allowed to
 * change was src/ocr/parser.ts; its hash below was updated on purpose.
 * vc17 = verdict-card hourly hero. src/engine/evaluate.ts and src/state/watchController.ts
 * changed on purpose (the ≈ estimate marker); their hashes were updated. Every other hash is
 * still vc14's.
 *
 * VC14_LOGIC is the SHA-256 of every logic file in vc14 (engine, state, storage, sync,
 * export, network, config, OCR, privacy, receipt picker). vc15 must match it exactly.
 * The only exception is the app-version label in syncService.ts, which is stripped
 * before hashing (it is bumped every release, as in vc14).
 */
const ROOT = path.resolve(__dirname, '../..');

const VC14_LOGIC: Record<string, string> = {
  'modules/receipt-picker/android/build.gradle': 'a56d3a2eba784344e9c77ce136daa5ac79a9ee76d04da214e45a1e351bf87db5',
  'modules/receipt-picker/android/src/main/AndroidManifest.xml': 'ca7dd7e99d532318e890ea57a13a359a8fe7c8da7442bc256e08ef301255437f',
  'modules/receipt-picker/android/src/main/java/com/rideoffercopilot/receiptpicker/ReceiptPickerModule.kt': '59f5523d4b53f5347d9aea88c9c75d0912f37300f0d28ee776fa766434a0cac7',
  'modules/receipt-picker/expo-module.config.json': '4ea279087adfdf04782b5713013736b8d24e605d2d0f53c3a903e5ac083caa2a',
  'modules/receipt-picker/index.ts': '78cb14f6f65927d024d7b12ff86d9fbc01c6ad12a5b87029f13503d2a320d1d3',
  'modules/receipt-picker/src/ReceiptPicker.ts': '771b58564e613fd1b4181c5d7f04e58a1fa7bc259523554d00b6e1262e33d658',
  'src/config/defaults.ts': '93b0298ca429c400383137d7e0bab372d9c3f9183732086b28a9f8c76813f6c5',
  'src/config/samples.ts': '562987ace13dbcd5e918239b0bee3f8407717bfdb8a650f0ce202eb222e12758',
  'src/config/validate.ts': '0263b1f705919821190402d5ecc194a023aa4c74b1ad863336ed9a0bc6f7589d',
  'src/db/database.ts': 'fac5949c4ac0e5a595e924edfb79174ea0d4175c9f34f305cc7664eb38695773',
  'src/engine/costEngine.ts': '3abe4067c58d8e177862c91e6c2485d3a8a14c0e0463eab35e2bb396e8a75d99',
  // vc17: deliberately changed (hourly figures marked ≈ when the total time was not fully read).
  // vc20: evaluate.ts deliberately changed (a card the parser marks unreadable is never graded; reason "Can't read this card").
  'src/engine/evaluate.ts': 'e65ccadd21ea961f6fbc1823a5473ef0c080d50ac05ca04a8fec94132d88a720',
  'src/engine/grading.ts': 'f050e8aae78ead3fd0c57b22eabb29cc82ef4ddffb033c9b84cadd6c857262ea',
  'src/engine/market.ts': '1c87a4467e9cc9d3ac4b6f8ba2dbd12694e0d32ec84137e35cf0ce94b3b872b9',
  // vc18: overlay.ts deliberately changed (display only: a stored x.5 $/hr is shown from the
  // unrounded figure, so $15.49/hr reads $15/hr like the reason line). Grading untouched.
  'src/engine/overlay.ts': 'a246c2c6265df53a9a28b135327782e79083d401183a39f293c4a73899cf0763',
  'src/engine/records.ts': '6ff9e2a6d9f9bea65e9ceb6241c9a918491b37e6501f0ab0aff44a346297d9c1',
  // vc20: types.ts deliberately changed (ParsedOffer.unreadable).
  'src/engine/types.ts': '3233fcb18652db0715091e2f89723dee8478448f67c9a0eced90f27222706aa6',
  'src/engine/waitTracker.ts': '25735c7fbefe5f83d760d00d1260638c33bbbedfde09e464161600445006ceeb',
  'src/engine/zones.ts': 'a088b71eb0aad3ae42fdb4761d647f8101506935261916e39f91d9d877141b7c',
  'src/export/exporter.ts': 'a3961e1d4badd0ae12438570ae79796c4ef37dc10ce54cd46f3d2b23a6a86d83',
  'src/export/format.ts': '6aba61fff89b2485f7b7fbc8ecd647110001bd6f7acb24d1e49ba6e5bce5feda',
  'src/net/installGate.ts': 'b47d2ee5bb40ee10bd232c65f613d216d350d95c25ec011151521c7e7e38e508',
  'src/net/networkGate.ts': '871bd275e46e2f17496295cd2159ff270635681ae77e00b4e038ed734d9dff15',
  'src/net/transport.ts': 'a47b393b9fd99334195649a66f86e6c4a2609a6fdb327786dddb52444731b607',
  'src/ocr/locale.ts': 'd6c54a7a36a22b4a888c4b558ab50d16ace9d48517f4a6c23fadd37e50f6c81b',
  // vc16: parser.ts deliberately changed (delivery / catering offers, Defect C).
  // vc18: parser.ts deliberately changed again (Trip Radar segment layout: header = total).
  // vc19: parser.ts deliberately changed again (segment rows split by OCR are joined; unit forms; segment decimal).
  // vc20: parser.ts deliberately changed again (only the two address rows are legs; own-card text rejected; exactly two rows required).
  'src/ocr/parser.ts': 'ceadde126b5567175050efdb865538e1b94e143586ee55def52ff13d49701fa7',
  'src/privacy/sanitize.ts': '5fe7f2a374c946f48f93eb69f5a94fe254de6a0d6878df128bea4383c394454b',
  // vc20: appStore.ts deliberately changed (usageAccess flag for the foreground gate).
  'src/state/appStore.ts': '8806d2357069104a17ecb097fd630b9e16966d5405def2bb5454e62a37c5a754',
  'src/state/costCard.ts': '8feac9f331f4bedf59323fa605fe41f07c2779850caeab3df7cf6a42a008f153',
  'src/state/costStore.ts': 'd58d44c7d5fd38c209c42948a496fbbd2eb0c1370b18aa6f992c7075a05c6cbd',
  'src/state/createStore.ts': '647c19ea75f14a25f565796b737cac79ea630c2e795889413fc52e1c836fcea6',
  // vc18: grossNet.ts deliberately changed (same display-only $/hr fix for GROSS / HOUR).
  'src/state/grossNet.ts': '1afcac0e213d539c343c5f3c31bb4d09f5fc24c00f1c21ebcacd647d6d00d0a0',
  'src/state/settingsStore.ts': 'b8d0ec234ab90a34b573a2a21baaca710b52c3d17a0b86cbb38a6ad1522fb807',
  // vc17: deliberately changed (hourly figures marked ≈ when the total time was not fully read).
  // vc18: watchController.ts deliberately changed (design pass: the overlay payload carries
  // the shared card rows and colours from verdictCard.ts). Display only.
  // vc20: watchController.ts deliberately changed (usage access refreshed with the overlay permission).
  'src/state/watchController.ts': '9fc253a22babe809d9aa107483ce152cc2b1a9068c93a0e05bc8f7e6e0bd5e71',
  // vc18: new display-only module, the one description of the verdict card.
  'src/state/verdictCard.ts': 'f9dac2b8bce7cbd85e63c17f2eb747f0d1de72f732616d630d40350c3fb13d4d',
  'src/sync/payload.ts': '640f3160252a6997a770480a21ff1186d2f32d1bc11cbc4d769a7248fdd736b7',
  'src/sync/syncService.ts': 'f7c876b96f8fff087b00deb929499d66f75430b59ecab16b24c94952006e4a91',
};

const LOGIC_DIRS = ['src/engine', 'src/state', 'src/db', 'src/sync', 'src/export', 'src/net', 'src/config', 'src/ocr', 'src/privacy', 'modules/receipt-picker'];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(path.join(ROOT, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(path.join(ROOT, rel)).isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
}

function logicHash(rel: string): string {
  let b = readFileSync(path.join(ROOT, rel), 'utf8');
  if (rel === 'src/sync/syncService.ts') b = b.replace(/const APP_VERSION = '[0-9.]+';\n/, '');
  return createHash('sha256').update(b).digest('hex');
}

test('vc15 freeze: every logic file is byte-identical to vc14 (only the sync app-version label may change)', () => {
  for (const [rel, h] of Object.entries(VC14_LOGIC)) assert.equal(logicHash(rel), h, `${rel} changed since vc14`);
});

test('vc15 freeze: no logic file was added or removed', () => {
  const now = LOGIC_DIRS.flatMap((d) => walk(d)).sort();
  assert.deepEqual(now, Object.keys(VC14_LOGIC).sort());
});

test('vc15 design system: screens use src/ui/ds only (the vc14 component library and theme are gone)', () => {
  const ui = walk('src/ui').filter((f) => /\.tsx?$/.test(f));
  assert.ok(ui.includes('src/ui/ds/tokens.ts'));
  for (const f of ui) {
    const s = readFileSync(path.join(ROOT, f), 'utf8');
    assert.doesNotMatch(s, /from '\.{1,2}\/(components|theme)'|from '\.\.\/\.\.\/ui\/(components|theme)'/, `${f} imports the vc14 library`);
  }
  for (const gone of ['src/ui/components.tsx', 'src/ui/theme.ts']) assert.throws(() => statSync(path.join(ROOT, gone)));
});

test('vc15 overlay: redesigned card still reads every payload field and keeps the vc13 mechanics', () => {
  const ov = readFileSync(path.join(ROOT, 'modules/screen-watcher/android/src/main/java/com/rideoffercopilot/screenwatcher/OverlayController.kt'), 'utf8');
  for (const k of ['verdict', 'hour', 'mile', 'hourLabel', 'mileLabel', 'grossHour', 'grossMile', 'grossHourLabel', 'grossMileLabel', 'reason', 'meta', 'rating', 'detail', 'netNote', 'costLine', 'rateBadge', 'background', 'foreground', 'position', 'cardSeq', 'durationMs']) {
    assert.match(ov, new RegExp(`p\\["${k}"\\]`), `payload field ${k}`);
  }
  // Verdict band reserves room for the 48 dp ✕ handle window at its right end.
  // (vc18 design pass: taller band for the bigger verdict word and its reason line.)
  assert.match(ov, /setPadding\(dp\(20\), dp\(14\), dp\(68\), dp\(16\)\)/);
  assert.match(ov, /minimumHeight = dp\(64\)/);
  // Mechanics unchanged.
  assert.match(ov, /FLAG_NOT_FOCUSABLE or\s+WindowManager\.LayoutParams\.FLAG_NOT_TOUCHABLE/);
  assert.match(ov, /alpha = passThroughOpacity\(ctx\)/);
  assert.match(ov, /val size = dp\(48\)/);
});
