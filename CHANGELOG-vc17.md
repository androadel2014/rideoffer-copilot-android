# RideOffer Copilot vc17 (versionCode 17, versionName 1.7.0): changelog

A display change inside the verdict card, plus a sanity check of the $/hr math. **Updated build:** the in-app verdict panel now matches the overlay (section 3). The version is still 17 / 1.7.0, and this build replaces the first vc17. Built on vc16; branch `claude-build-v1`, two commits on top of vc16 (the vc17 card, then the panel alignment).

## Test results
| Check | Result |
|---|---|
| `npm test` | **143 / 143 pass**: 127 from vc16 plus 16 new in `tests/v17.test.ts` |
| `npm run audit:network` | Pass |
| UI type check (with stand-in stubs, as before) | Pass |

**The cases you asked for:**
- $6.00 over 20 min total (8 min pickup + 12 min trip) → **$18.00/hr gross**.
- $6.00 over 60 min total → **$6.00/hr gross**.
- $8.07 / 7.8 mi / 48 min → **gross $10/hr, net $7/hr**, verdict BAD. Unchanged.

**Existing tests touched:**
- `v16.test.ts`: the version test now checks "at least 16". The exact check for 17 is in `v17.test.ts`.
- `v15.test.ts`: freeze hashes updated on purpose for the two logic files this change needs, `src/engine/evaluate.ts` and `src/state/watchController.ts`. `evaluate.ts` only gains functions; nothing in it was removed or altered.

## 1. Verdict card: both hourly rates, side by side
**Before:** NET / HOUR big, with GROSS small underneath it. On a $6 offer, "$6/hr" was ambiguous.

**After:**

```
 GROSS / HOUR       │  NET / HOUR
 $18/hr             │  $13/hr          ← two hero figures, same size
 GROSS / MILE $1.18 │  NET / MILE 88¢   ← per-mile, secondary row
```

- **GROSS / HOUR** (fare ÷ total time) on the left and **NET / HOUR** (after car cost) on the right, as **two equally prominent hero figures**. Each one shrinks to fit its column, then both are set to the smaller of the two sizes, so neither ever reads bigger.
- **Per-mile figures** are the secondary row: GROSS / MILE under GROSS / HOUR, NET / MILE under NET / HOUR. The left column is all gross and the right is all net.
- **Unchanged:** the verdict band and word, rating, reason (incl. the "under your floor" line), meta line, cost breakdown line, rate badge, warnings, Cockpit styling, and the payload strings and labels.
- **Native only** (`OverlayController.kt`). The vc16 timing and persistence code is byte-identical.

## 2. $/hr sanity check
**Result: no code path uses 60 minutes, or shows the raw fare as $/hr.** $/hr is always fare ÷ (total minutes / 60), with total = pickup + trip (or the card's own total).
- A sweep of every total from 4 to 150 minutes confirms gross $/hr equals a $6 fare only at exactly 60 minutes; it is higher below 60 and lower above.
- "1 hr 2 min" is read as 62 minutes.
- A card with no readable time is **not graded at all**: CHECK, with no $/hr.

**Fixed: hourly figures that silently rested on an incomplete time.** The math is unchanged and `grading.ts` is byte-identical. When the total time was not fully read, both hourly figures now show **"≈"** (e.g. "≈$30/hr") and a warning says why:
- **Card total in miles only** (no minutes): the time came from the assumed speed. This was **silent before**; it is now flagged "Time estimated from distance".
- **Pickup time not read**: $/hr covered the trip only, so it was overstated. The existing "Pickup not read" warning is kept; "Pickup time not read" is added when only the pickup miles were read.
- **Trip minutes estimated from distance**: the existing "Trip minutes estimated" warning is kept.

Complete cards are never marked, and the vc16 delivery/catering cards are unaffected.

## 3. In-app verdict panel matches the overlay
The panel on the **Watch screen** (latest offer), **offer details** and **Try the grader** now uses the same layout as the overlay, so the app and the overlay never disagree:
- **GROSS / HOUR on the left, NET / HOUR on the right,** as two equally prominent hero figures. They use one shared size: the largest at which the longer of the two fits its column.
- **Per-mile figures are the secondary row:** GROSS / MILE (or KM) under gross, NET / MILE under net.
- **"≈" on both hourly figures** when the total time was not fully read, decided by exactly the same rule as the overlay:
  - The Grader works from the live evaluation (`timeIsEstimated`).
  - The Watch screen and offer details work from the stored offer (`recordTimeEstimated`).
  - A parity test proves the two always agree across ride, partial-time and delivery cards.
  - One limit: offers saved *before* vc17 don't have the "Time estimated from distance" warning, so that single case can't be recognised in old history. Every other case can.
- **Unchanged:** the verdict band, rating, reason, meta line, flags and cost lines inside the panel.

**What changed:**
- `src/ui/ds/data.tsx` (the panel itself).
- One added `hourEstimated` prop (and its import) in each of `WatchScreen.tsx`, `OfferDetailScreen.tsx` and `GraderScreen.tsx`.
- `recordTimeEstimated()` added to `src/engine/evaluate.ts`.
- Nothing else in those screens.

## Version
`app.json` 17 / 1.7.0, gradle default 17, `ROC_VERSION_CODE: "17"` in the release workflow, the sync app-version label 1.7.0, and the Settings footer "1.7.0 (17)".

## Not changed (frozen)
- Grading math and cost engine.
- Parser, including the vc16 delivery parsing.
- vc16 overlay timing and persistence (`FrameProcessor`, `OfferDetector`, `CardPresence`, and the `cardGone`/`cardBack` code).
- The payload builders.
- Every screen except the version footer and the verdict panel on the three screens above.

The onboarding overlay picture is kept as it was, as agreed.

## Not verified here (needs CI or a phone)
- **Kotlin compile:** `OverlayController.kt` changed and must pass CI's `android-compile` job.
- **On a phone:** in both the overlay and the in-app panel, the two hourly figures render the same size and fit, and "≈" appears on an incomplete-time card.
