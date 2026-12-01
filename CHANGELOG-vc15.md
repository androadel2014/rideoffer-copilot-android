# RideOffer Copilot vc15 (versionCode 15, versionName 1.5.0): changelog

Built on the vc14 source as delivered (versionCode 14, 1.4.0). One change: a **complete redesign** of every screen and surface, including the native verdict overlay, on a new design system. **All behaviour is frozen at vc14**: same cost engine, grading thresholds and verdict logic, storage and migrations, sync, export and network rules, and the same features and flows.

## Test results

| Check | Result |
|---|---|
| `npm test`: the 106 existing tests (vc14 suite) | **106 / 106 pass.** The only edit is the version test, as allowed (see below). |
| `npm test`: new `tests/v15.test.ts` (4 tests) | **4 / 4 pass** (110 / 110 in total) |
| `npm run audit:network` | Pass: only `src/net/transport.ts` can reach the network, and only through the gate |
| Type check of the whole app (`src/`, `modules/`, `index.ts`) | Pass, with stand-in type stubs for React Native and Expo. The check was confirmed to catch real mistakes: a misspelled prop and an invalid verdict both fail it. |

**Edited existing test (the version test only).** In `tests/v14.test.ts`, `vc14: versionCode 14, versionName 1.4.0` became `vc15: versionCode 15, versionName 1.5.0 …`. It now also checks `ROC_VERSION_CODE: "15"` in the release workflow. Nothing else in the 106 tests was touched: no fixture, threshold or expected value.

**New freeze tests (`tests/v15.test.ts`):**
1. **Logic is byte-identical to vc14.** The test holds the SHA-256 of all 36 logic files from vc14:
   - folders: `src/engine`, `src/state`, `src/db`, `src/sync`, `src/export`, `src/net`, `src/config`, `src/ocr`, `src/privacy`, `modules/receipt-picker`
   - vc15 must match every hash. The one allowed difference is the app-version label in `syncService.ts`, which is stripped before hashing.
   - It was checked against a planted change: altering one character in the cost engine makes it fail.
2. **No logic file was added or removed.**
3. **Screens use only the new design system.** The vc14 component library and theme are deleted.
4. **The redesigned overlay** still reads every payload field (21 of them) and keeps the vc13 mechanics: not touchable, pass-through opacity, the 48 dp ✕ handle.

**What changed outside the UI:** only version labels.
- `src/sync/syncService.ts`: `APP_VERSION '1.4.0'` → `'1.5.0'`, bumped exactly as vc14 did.
- `src/App.tsx`: imports the new design system, and each tab screen now owns its scroll page.
- Everything under `src/engine`, `src/state`, `src/db`, `src/export`, `src/net`, `src/config`, `src/ocr` and `src/privacy` is byte-identical to vc14.

## Version

- `app.json`: `versionCode 15`, `version "1.5.0"`.
- `plugins/withReleaseSigning.js` and `android/app/build.gradle`: gradle default `?: "15"`, `versionName "1.5.0"`.
- `.github/workflows/release-aab.yml`: `ROC_VERSION_CODE: "15"`.
  - **Correction to vc14.** The vc14 build did *not* update this line; it was still `"13"`. On the gradle path of that workflow, `ROC_VERSION_CODE` overrides the app config, so a gradle-built vc14 AAB would carry versionCode 13. If vc14 reached Play through the EAS path, this did not affect it.
  - vc15's version test now checks the workflow too, so this cannot slip again.
- **EAS:** `eas.json` still uses `appVersionSource: "remote"` with auto-increment. To publish exactly 15 through EAS, set the remote Android version first (`eas build:version:set`).

---

## The design system: "Cockpit" (`src/ui/ds/`)

Built for one job: a driver reading a phone in a car mount, at arm's length, in one glance, by day or night. Every screen imports only from `src/ui/ds`.

**Colour tokens (`tokens.ts`)**
- **Canvas:** OLED black `#000000`. Content sits on four graphite layers: `#0F1012`, `#17181B`, `#222327`, `#2D2E33`. Depth comes from lightness; hairlines are used only inside grouped lists.
- **Primary action:** solid **white with black ink**. It is the highest-contrast control there is, and no verdict uses white.
- **Verdict colours** are reserved for verdicts and nothing else: Great `#32D74B`, OK `#FFD60A`, Bad `#FF453A`, Check `#98989F`.
- **Other colours:** information/selection blue `#5AC8FA`, warning amber `#FF9F0A`, and three zone colours.

**Type scale**
- **Figures** use a condensed face (`sans-serif-condensed`, which is Roboto Condensed on Android), so big numbers fit more digits per line. Sizes: hero 76, figure 48, figureSm 32, stat 26, statSm 20, all tabular.
- **Verdict word:** condensed, extra-bold, letter-spaced.
- **Text:** title 34/800, heading 22, subheading 17, body 16, caption 13.5.
- **Overline:** 12/700, uppercase, letter-spaced. These are dashboard-style labels, the same voice as the overlay's `NET / HOUR`.

**Spacing, radius and sizes**
- **Spacing:** 4-pt grid (4, 8, 12, 16, 20, 24, 32, 40, 56). The page margin is 20.
- **Radius:** 8, 12, 18, 24, 32, plus pill.
- **Sizes:** minimum touch target 48 dp; default control 56; large 64; hero button 88; tab dock 76.

**Components**
- **Layout:**
  - `Page`: the one scroll container. It shows a large title on tabs, a nav bar with a back button on pushed screens, and can pin actions in a footer.
  - `Section`: an overline title, an optional caption and an optional text action.
  - `Panel`: a graphite surface. `List`: grouped rows with inset hairlines. `Row` and `Stack`.
- **Controls:**
  - `Btn` comes in six kinds (primary, secondary, danger, plain, go, stop) and four sizes up to 88 dp.
  - Pill `Segment` control, `ChoiceChips`, `NavRow`, `SwitchRow`.
  - `NumberRow`: vc14's exact commit-on-blur number parsing, including `12,50` and Arabic digits.
  - `TextBox`, the big `FigureInput` for fast logging, a day `Stepper` and `TextAction`.
- **Data:**
  - `VerdictPanel`: the in-app twin of the overlay card. Its sizes are hero, card and compact.
  - `VerdictTag`, `Metric`, `MetricTiles`, `KV`, `Tag`, `RateTag`, `DistanceBar`, `Stars`.
  - `Tally`: verdict counts plus a proportional mix bar.
- **Feedback:**
  - `Banner`: a message with a coloured edge. `Empty`, `Progress`, `Steps` (numbered), `Sheet` (the shared bottom sheet).
  - `StatusLamp` (LIVE / OFF with a pulse).
  - `Glyph`: dependency-free icons (play, stop, close, check, alert, plus, gauge, bars, car, sliders, lock, eye, layers), with `GlyphTile` to put one in a round tile.
  - `OverlayPreview`: a phone mock-up showing the new overlay card.

---

## Screen by screen

### Verdict overlay (native, `OverlayController.kt`)
**Before:** the whole card was filled with the verdict colour. NET figures sat on top, then a divider, then a verdict pill and the reason.

**After:**
- **Card:** a dark graphite card (`#0E0F11`) with a 2 dp outline in the verdict colour.
- **Verdict band:** a solid band across the top in the verdict colour. It carries the **verdict word at 34 sp** (condensed, extra-bold) and the rider rating chip. Its right end is kept clear for the ✕ handle (64 dp tall, 68 dp right padding).
- **Figures:** **NET per hour and NET per mile**, white, condensed, auto-sizing **up to 66 sp** (vc14: 60). Each has an instrument-style label above it, the **GROSS** figure beneath it, and a hairline divider between the two columns.
- **Below the figures:**
  - the reason (18 sp)
  - **the `meta` line (pay · total distance · total time).** The payload always carried it, but the native card never drew it until now.
  - a divider, then the vc14 cost line and rate badge
  - flags in a warning-amber pill with ⚠.
- **The ✕ handle** sits inside the band, as a darker disc of the band colour.
- **Unchanged:**
  - The JS payload, byte for byte: the same strings, labels and colours. These come from the frozen grading engine.
  - Window flags (not focusable, not touchable), pass-through opacity, the 48 dp ✕ handle's tap and swipe logic, the preview-only timer, per-card identity, and suspend/resume around new reads.
  - The early screen-exclusion estimate grew to fit the taller card (372 → 430 dp). As before, it is replaced by the measured rectangle right after layout.

### Watch (home)
**Before:** a header, a card holding the start button, a list of ready-rows, stats and the latest offer.

**After:** a cockpit layout.
- **Header:** large title ("Ready to drive" or "Watching") with a **LIVE / OFF status lamp**.
- **Not watching:**
  - One **88 dp white Start Watching button** with a play glyph.
  - Under it, a grouped readiness checklist. Each row has a green check or amber alert tile: overlay permission, screen capture, market, and car-cost rate.
- **Watching:** a live module outlined in green.
  - **The wait clock at hero size (76)**, with time online and the instruction beside it.
  - Stop Watching, as a large graphite button with a stop glyph.
- **Latest offer:** shown as a **hero-size VerdictPanel**: verdict band with rating, NET per hour and per mile up to 64, GROSS under each, reason and meta.
  - The footer shows platform · type · time · dropoff, and "Details ›".
- **Session:** the new `Tally`, with big counts and a Great/OK/Bad mix bar.
- **How it works:** numbered `Steps` (only when not watching).

### History
**Before:** stat rows in one card, then rows with a badge, the fare and the rates.

**After:**
- **Dashboard panel:** **average net per hour as the hero figure (48)** with net per mile beside it, then the verdict `Tally`, then total offered and time waiting.
- **Offers are day-grouped "tickets":**
  - a full-height verdict colour strip
  - **net per hour first (30, condensed)**, then net per mile
  - the verdict word in its colour · time · platform · type
  - a zone dot and the dropoff
  - on the right: fare, distance and rating.
- **Waiting:** a grouped list with the duration as a figure.
- **Export:** a grouped list of three rows (Offers, Waiting times, Everything) instead of three buttons. A row shows "Saving…" and is disabled while its export runs, as before.

### Offer detail
**Before:** a verdict card, three tiles, then key/value cards.

**After:**
- **Hero VerdictPanel** with gross figures, rating and flags as amber tags.
- **"How the net was worked out"** as a **receipt**: fare, bonus, total pay, then − car cost (with the rate in use), a rule, and **Net (what you keep) at 48**. Below it, a list of net and gross per hour and per mile.
- **Distance and time:** big total distance and total time, a proportional pickup/trip/return bar, then a list of legs with colour edges.
- **Rider:** large stars.
- **Ride, Places and "How well the offer was read":** grouped lists, with the raw text in a mono panel.
- Delete is at the bottom.

### Try the grader
**Before:** a result card, then one long card of number fields, then sample buttons.

**After:**
- **The live verdict leads** as a VerdictPanel that updates as you edit. It shows gross figures, the "total − car cost = net over …" line, this ride's cost line and the rate tag.
- "Show this verdict on top of the screen", with a layers glyph.
- **Inputs are grouped into four lists:** Pay, Pickup, Trip, and Rider and dropoff. They are the same fields with the same commit-on-blur behaviour.
- **Sample offers** are a list of rows. The sample result and "What was read" follow below.

### My car
**Before:** a rate card, the log form, metric tiles and lists, in vc14 styling.

**After:**
- **Rate gauge:**
  - **your cost per mile at hero size (76)**, with the rate tag
  - a **proportional bar splitting gas from wear and expenses**. Each part is coloured when it is your data and grey when it is the default.
  - two rows marked "yours" or "default".
- **Log a day:** a `Stepper` for the day, **two big figure inputs (32 sp) for miles and gas money**, optional fields at 20 sp, and a 64 dp Save button.
- **Summary:** week / month / year as a pill segment, then a **2×2 grid of tiles**.
- **Expenses:** a grouped list. The section header has an "Add" action and an Add button sits under the list. Each expense shows its own per-mile cost, or "Needs weekly miles".
- **Typical week:** the same "Set it" / "Change" row as vc14.
- **Daily log:** a grouped list with gas as a figure.
- A privacy line with a lock glyph.
- **The add/edit expense sheet** uses category pills, a big amount input, a pill segment for miles or time, the "asked once" weekly-miles question in an info panel, and receipt photo controls.
- **All logic is copied verbatim from vc14:** draft parsing, validation, gallons/price → gas, receipt clean-up when a photo is picked but not saved, and when the weekly-miles question is asked.

### Settings
**Before:** a long column of cards of number fields.

**After:**
- **Where you drive:** a grouped list with the market (opens the shared bottom sheet) and the currency auto-detect switch.
- **Your targets · market:**
  - opens with a **verdict ladder** (GREAT / OK / BAD tags, each with its threshold written out, e.g. "$30/hr and $1.25/mi or more")
  - then the fixed car cost, the learned-rate banner (when your real rate is in use), and Great and Bad threshold lists under coloured tier heads
  - "Other market" is a section action.
- **Dead-zone dropoffs** and **Warnings** are grouped lists. "Reset" moved from a ghost button to the Warnings section header; the handler and values are the same.
- **Verdict on top of offers:** a panel with the position segment, the permission lamp and the sample/permission button. Below it, a list with the preview seconds and "Try the grader".
- **About you** and **Sync:** grouped lists. The sync status sits in a panel.
- **Your data:** a list of destructive rows in red, with the same confirmation dialogs as before. The footer reads `1.5.0 (15)`.

### Zones
- The add form has a **three-way Hot / Neutral / Dead picker** with colour dots (56 dp tiles).
- The dropoff tester shows a **result tile outlined in the zone's colour**.
- Your zones are a grouped list with tinted "Make …" and "Remove" action chips (48 dp).

### Start Watching (permission flow)
- **The actions are pinned to a footer**, so the next step is always under the thumb: Continue, Open Android settings, Try again, Watch without it, Not now.
- The content scrolls: a progress bar, a title, the new overlay preview, numbered `Steps` for what to do in Android, and three points with glyph tiles.
- The error states use a large amber or red alert tile.

### Onboarding
- The same four steps and the same words, with a progress bar on top.
- **Art:** the new overlay preview, or large eye and lock glyph tiles.
- **Back and Next/Get started sit side by side** in a pinned footer.

### Tab bar and app shell
- **The tab bar is now a floating dock** (32 radius, layer 1). The selected tab gets a **white capsule behind a black icon**, and a green lamp on Watch shows watching is live from any tab. The four tabs are the same: Watch, History, My car, Settings.
- New view-drawn icons: gauge, bars, car, sliders.
- The error screen uses the new type and alert tile.

---

## Not verified here (needs CI or a phone)
- **Visual check:** the new design has **not been rendered** on a device or emulator. There is no Android SDK or React Native renderer in this environment, so spacing, auto-sizing and the condensed font need a look on a real phone, in daylight and at night.
- **Android native compile:** the redesigned `OverlayController.kt` must pass CI's `android-compile` job.
  - The compile-sensitive parts are the same kinds of calls vc14 already used (`GradientDrawable`, `TextViewCompat` auto-size), plus `cornerRadii` and `clipToOutline`. Both are standard API on minSdk 29.
- **`npm run typecheck` with real types:** `node_modules` could not be installed here (no network). The app was type-checked with stand-in stubs, which check the app's own props and types but not React Native's prop types.
- Tests ran with TypeScript 6.0.3 instead of the project's ~5.9, as in vc14.

## Files
**New:**
- `src/ui/ds/`: `tokens.ts`, `layout.tsx`, `controls.tsx`, `data.tsx`, `feedback.tsx`, `index.ts`
- `tests/v15.test.ts`
- `CHANGELOG-vc15.md`

**Rewritten:**
- `src/ui/TabBar.tsx`, `src/ui/ErrorBoundary.tsx`
- all nine screens in `src/ui/screens/`: Watch, History, OfferDetail, Grader, Car, Settings, Zones, Permission, Onboarding
- the view-building part of `modules/screen-watcher/.../OverlayController.kt`

**Deleted:** `src/ui/components.tsx`, `src/ui/theme.ts`

**Changed:**
- App shell: `src/App.tsx` (design system imports; each tab screen owns its scroll page)
- Version labels: `src/sync/syncService.ts` (app version only), `app.json`, `plugins/withReleaseSigning.js`, `android/app/build.gradle`, `.github/workflows/release-aab.yml`
- Tests: `tests/v14.test.ts` (the version test only)
- Docs: `README.md`

**Unchanged:** everything else, including `src/ui/format.ts`, `src/ui/navigation.tsx`, every logic folder, `modules/receipt-picker`, `ScreenWatcherModule.kt`, `ScreenWatchService.kt`, and every vc12–vc14 test file except the version test.
