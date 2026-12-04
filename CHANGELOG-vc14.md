# RideOffer Copilot vc14 (versionCode 14, versionName 1.4.0): changelog

Built on the vc13 source as delivered (`vc12-clone/`, versionCode 13). Two changes: the Real Cost Engine (FEATURE-real-cost-engine.md) and a design pass. Nothing else changes how the app behaves.

## Test results

| Check | Result |
|---|---|
| `npm test` (full existing suite + new vc14 tests) | **106 / 106 pass** (vc13 had 82; 24 new) |
| `npm run audit:network` | Pass: only `src/net/transport.ts` can reach the network, and only through the gate |
| Type check of the whole app (`src/`, `modules/`, `index.ts`) | Pass, with stand-in type stubs for React Native/Expo (see "Not verified here") |

Spec engine fixture: logs totalling 1,000 mi / $130, oil $85 every 5,000 mi, insurance $180 a month at 1,500 mi a month → fuel 0.130 + oil 0.017 + insurance 0.120 = **$0.267/mi**. The test passes exactly.

The vc13 regression fixtures, run again at the learned $0.267/mi, still grade **BAD**:
- (b) UberX Exclusive $19.06, 51 min / 31.9 mi: cost $8.52, net $10.54, $12.40/hr, $0.33/mi. Gross is $22.40/hr either way.
- (a) vc12 total-line card, 22 min / 7.8 mi: cost $2.08, net $6.05.

Both fixtures also still pass unchanged at the default $0.30.

One existing test was edited. `vc13: versionCode 13` became `vc13: versionCode is at least 13`, because the version is now 14. The exact version check is now in `v14.test.ts`. No verdict fixture, threshold or expected value was changed.

## 1. Real Cost Engine

### Engine (`src/engine/costEngine.ts`, new, pure TypeScript, unit-tested)
- **Fuel per mile** = total gas $ ÷ total miles over all logged days. The sample size (number of distinct days logged) is shown on the card.
- **Mile-based expense** = amount ÷ interval miles. Example: oil $85 every 5,000 mi = $0.017/mi.
- **Time-based expense** = amount ÷ miles driven in that period. Miles per day come from the daily log once it covers 14 calendar days. Before that, the driver's "typical weekly miles" is used (asked once).
- **Real cost per mile** = fuel + all expense parts. This replaces the fixed cost in `NET = gross − miles × rate`. Gross and net stay side by side. The verdict is still graded on NET with the vc13 thresholds.
- **Fallback rule:**
  - No logs and no expenses: the fixed default (Settings, $0.30 out of the box) is used exactly as before. A test checks that the grade is byte-for-byte the same as vc13.
  - Partial data: whatever was entered is used, and the default fills only the missing piece. The card says which piece.
- `src/engine/grading.ts` is **byte-identical** to vc13, and a test checks its hash. The rate is passed in through `gradeParsed()` (`src/engine/evaluate.ts`). `Evaluation` now carries `cost`, the rate used and where it came from.

### Verdict card
- New **cost line** for this request: `gas ≈ $4.15 · wear & expenses ≈ $4.37 · total cost $8.52`. Gas plus wear always equals the cost NET used.
- New **rate badge**, one of:
  - `Your real rate $0.27/mi (from 20 logged days)`
  - `Default rate $0.30/mi (log your days to make it real)`
  - Partial versions such as `Your rate $0.33/mi: gas from 5 logged days, wear is the default`
- Native overlay (`OverlayController.kt`): the cost line takes the place of the vc13 "Net = after $0.30/mi car cost" line, and the badge is drawn as a chip under it. The early screen-exclusion box is taller to fit them. Headline numbers, GROSS/NET labels, the ✕ handle and touch pass-through are unchanged.
- "Net = after …" (`src/state/grossNet.ts`) now shows the rate actually used.
- Try the grader shows the same cost line and badge.

### Storage (local only)
- SQLite migration v3 adds the `cost_log` and `cost_expenses` tables. "Typical weekly miles" is stored in the existing key-value table.
- Nothing here is synced or exported. A test checks that `src/sync`, `src/export` and `src/net` never reference cost data, and that a sync batch contains no cost fields.
- Settings → **Delete my car costs** erases the log, the expenses and the receipt photos.

### New "My car" tab (`src/ui/screens/CarScreen.tsx`)
- **Your cost per mile:** the rate offers are graded with right now, with gas and "wear and expenses" lines that each show whether they come from your data or from the default.
- **Log a day** (about 10 seconds): pick the day (defaults to today), enter miles driven and gas money spent, then Save. Optional extra fields: gallons, price per gallon and trips. If gas money is left blank but gallons and price are filled in, gas money is worked out from them. Tap a past day to edit or delete it.
- **Summary** for this week, this month or this year: miles driven, gas, trips, expenses spread over those miles, and real cost per mile.
- **Expenses book:** Oil change, Tires, Brakes, Insurance, Registration or Other. Each has an amount and repeats every N miles or every N days, weeks, months or years. Each shows its own cost per mile. An optional receipt photo can be attached.
- **Receipt photos** come from a new local native module, `modules/receipt-picker`, which uses Android's system Photo Picker (API 33+) or document picker (API 29–32). No permissions are needed: CAMERA and storage stay blocked. The picture is copied into private app storage, deleted when its expense is deleted, and covered by `allowBackup=false`.
- The Watch screen checklist shows the current car-cost rate. Settings shows a note when your real rate is replacing the fixed cost.

## 2. Design pass (same screens and flows)
- **Theme** (`src/ui/theme.ts`): neutral graphite surfaces instead of blue-tinted ones, a 1-px top highlight on cards instead of flat borders, one calm blue accent, and refined green, amber and red for verdicts only.
- **Type:** sentence-case labels instead of all-caps, weights 400–700 instead of 800–900, tabular numbers.
- **Components:** Buttons, segmented controls, inputs, chips, list rows, the tab bar (now four tabs with a car icon) and History rows were all re-tuned. The new `RateBadge` component is added.
- **Plain-English labels throughout.** Examples:
  - "Car cost" instead of "Vehicle cost"
  - "Average net per hour" instead of "Avg net/hr"
  - "Where you drive" instead of "Market and currency"
  - "Section by section / Whole offer at once" instead of "Card regions / Whole-card scan"
  - "Warnings on the verdict" instead of "Warnings"
- **Wrong copy corrected.** vc13 made the verdict stay until dismissed, but onboarding, the permission screen and Watch still said it "disappears after a few seconds". Settings' "Show verdict for" is now "Preview stays up for", because it only applies to previews. The version footer said "1.0.0 (11)".
- App background and splash colour changed from `#0A0C10` to `#08090B` to match.
- **Not changed:** the overlay's headline labels (`NET / HOUR`, `GROSS / MILE`…) and the verdict words. The owner approved them in vc13 and tests lock them.

## Hard rules: status
- MediaProjection consent flow: `ScreenWatcherModule.kt` and `ScreenWatchService.kt` are byte-identical to vc13, and a test checks their hashes. The receipt picker is a separate module that ignores every activity-result code except its own (23590, not capture's 23571).
- On-device OCR only: unchanged.
- No rider names: unchanged (all privacy tests pass).
- No Accessibility Service: a test scans all sources and both native manifests.
- Optional sync is off by default with zero network calls when off: unchanged, and the network audit passes.

## Choices made where the spec was open (each follows the fallback rule)
1. **What counts as "the missing piece".** The $0.30 default is split as gas 1/3 ($0.10) and wear 2/3 ($0.20), the same split as its derivation in `config/defaults.ts`. Gas logged with no expenses gives your real gas cost plus default wear. Expenses with no log give default gas plus your expenses. The split scales if you change the fixed cost.
2. **Period lengths:** month = 30 days, week = 7, year = 365. This reproduces the spec fixture ($180/mo at 1,500 mi/mo = $0.120) exactly.
3. **"Enough history"** means the log covers 14 or more calendar days. Miles per day = total miles ÷ days from the first to the last logged day.
4. **A time-based expense with no mileage yet** (no 14-day log and no weekly miles) is not guessed. It is listed as "not counted yet". If it is the only data, the default stays.
5. **Miles logged but no gas money ever entered:** gas stays at the default share. Real fuel cost needs gas money greater than $0.
6. **Other markets:** the learned rate applies to offers graded in your home market, because the log is in your home currency. An offer auto-detected in another currency uses that market's fixed cost.
7. **Expenses are standing recurring costs,** each counted once (one "Oil change" entry), not a list of every payment.
8. **"Trips count"** in the weekly summary is an optional field on the daily log. Offers seen are not the same as trips completed.
9. **Weeks run Monday to Sunday**, like Uber's pay week.
10. **The feature needs a home,** so it is a fourth tab, "My car". Every vc13 screen and flow is otherwise the same.
11. **km markets:** the log and expenses are entered in km and litres and converted internally (the engine works per mile).

## Fixed in passing (display only)
- In km markets the vc13 "Net = after …/km" line showed the per-mile number. It now shows the per-km rate.

## Not verified here (needs CI or a phone)
- **Android native compile:** there is no Android SDK in this environment. The Kotlin changes (`OverlayController.kt` cost line and badge, and the new `ReceiptPickerModule.kt`) need CI's `android-compile` job.
- **`npm run typecheck` with real types:** `node_modules` could not be installed here (no network). The app was type-checked with stand-in stubs for React Native and Expo instead. That checks the app's own types and props, not React Native's prop types. Tests ran with TypeScript 6.0.3 instead of the project's ~5.9.
- **Visual check:** the new look and the overlay's two new lines have not been rendered on a device or emulator.
- **No new npm dependencies,** so `package-lock.json` is unchanged. The receipt picker is a local module under `modules/` and is autolinked like `screen-watcher`.
- **EAS:** `eas.json` uses `appVersionSource: "remote"` with `autoIncrement`, so an EAS build takes its versionCode from EAS, not app.json. To publish exactly 14, run `eas build:version:set` (set Android to 14) first. Gradle/CI builds default to 14 unless `ROC_VERSION_CODE` overrides it.

## Files
New:
- `src/engine/costEngine.ts`
- `src/state/costStore.ts`
- `src/state/costCard.ts`
- `src/ui/screens/CarScreen.tsx`
- `modules/receipt-picker/` (whole module)
- `tests/v14.test.ts`
- `CHANGELOG-vc14.md`

Changed:
- Engine and state: `src/engine/evaluate.ts`, `src/state/watchController.ts`, `src/state/grossNet.ts`
- Storage and sync: `src/db/database.ts`, `src/sync/syncService.ts` (app version string only)
- App and UI: `src/App.tsx`, `src/ui/{theme,components,TabBar,navigation,format}.ts(x)`, every screen under `src/ui/screens/`
- Native: `modules/screen-watcher/src/ScreenWatcher.ts` (payload type), `modules/screen-watcher/.../OverlayController.kt`
- Version and config: `app.json`, `plugins/withReleaseSigning.js`, `android/app/build.gradle`
- Tests and docs: `tests/v13.test.ts` (version check only), `README.md`, `PRIVACY_POLICY.md`
