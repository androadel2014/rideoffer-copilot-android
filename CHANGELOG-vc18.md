# RideOffer Copilot vc18 (versionCode 18, versionName 1.8.0): changelog

**Revised build.** It includes Andrew's two additions: totals are always computed by the app (section 2), and a design pass on the verdict card and the app (section 3). Built on vc17; one commit on branch `claude-build-v1` that replaces the first vc18 commit. Not pushed. The remote is still `androadel2014/rideoffer-copilot-android`.

## Test results
| Check | Result |
|---|---|
| `npm test` | **164 / 164 pass**: 143 from vc17, plus 1 new in `v12.test.ts` and 20 new in `tests/v18.test.ts` |
| `npm run audit:network` | Pass |
| UI type check (with stand-in stubs, as before) | Pass |
| Overlay Kotlin compiled (Kotlin 2.0, against Android API stand-ins) | Pass: no errors |
| New card tests run against vc17's parser | Fail there, pass in vc18 (proves they catch the bug) |

**Your Trip Radar card at the default $0.30/mi.** Identical with the "32 min • 7.4 mi" header line present or removed:

| | vc17 (wrong) | vc18 |
|---|---|---|
| Pickup | 32 min, miles unread | **11 min / 2.7 mi** |
| Trip | 21 min / 4.7 mi | **21 min / 4.7 mi** |
| Total (computed by the app) | 53 min / 4.7 mi | **32 min / 7.4 mi** |
| Cost / net | — | **$2.22 / $8.26** |
| Gross / hour · net / hour | $12/hr · $10/hr | **$20/hr · $15/hr** |
| Gross / mile · net / mile | $2.23 · $1.93 | **$1.42 · $1.12** |
| Warnings | "Long pickup (32 min)" | **none** |

## 1. What went wrong in vc17
The header line ("32 min • 7.4 mi") sits where the Uber template looks for the pickup. vc17 only recognised it as the total when the header and both segments were read cleanly by OCR.

On the device, two OCR faults together produced exactly the numbers you saw (53 min, pickup 32, $12 / $10 per hour, $2.23 / $1.93 per mile, "Long pickup"):
- The pickup segment "11 min (2.7 mi)" was not read.
- The header distance lost its decimal point ("74 mi").

The header's 32 minutes then became the pickup, and the trip was added on top.

## 2. Parser: totals are always computed from the segments (`src/ocr/parser.ts`)
- **Uber's aggregate is never an input**, whether it is shown or not. Total time = pickup time + trip time; total miles = pickup miles + trip miles.
- **The header is only recognised so that it can never be read as a leg.** Its numbers are discarded, and the decimal repair from the first vc18 pass is gone.
- **A labelled "Total" line on a ride card is treated the same way.** Andrew's order was "not at all".
- **A segment that can't be read is never filled in from the header.** The existing estimation rules apply instead:
  - **Pickup segment unread:** graded on the trip, hourly figures marked ≈, "Pickup not read".
  - **Trip segment unread:** not graded.
  - **Trip Radar card with no segment lines:** not graded, rather than graded on Uber's figure.
- **Delivery and catering cards are unchanged.** They show only the whole job and no legs, so there is nothing to sum.
- **Small tidy-up:** an address ending in a comma no longer shows as "Ctr,, Mclean".

**One existing test changed meaning (by order).** `v12.test.ts` had a card whose pickup line was unread, with the pickup derived from Uber's "22 min / 7.8 mi" line. That is exactly the fallback Andrew removed. That variant now asserts the new behaviour: graded on the trip, ≈, "Pickup not read". The other vc12 variants are unchanged.

## 3. Design pass: verdict card (overlay and in-app panel) and the app
**One card, two surfaces.** A new display-only module, `src/state/verdictCard.ts`, describes the card's rows. Both surfaces render that same description: the overlay (`OverlayController.kt`) and the in-app panel (`ds/data.tsx`, used on Watch, offer details and Try the grader). They share:
- the same rows, order and wording
- the same verdict colours
- the same type scale and corner radii (the Kotlin constants equal the `card` tokens, and a test enforces that)

**Hierarchy, top to bottom:**
1. **Verdict band:** the verdict word at 44 sp, the single biggest element, with the one-line reason under it and the rider rating at the right.
2. **GROSS / HOUR | NET / HOUR** side by side (the approved vc17 layout), capped at 40 sp so the verdict word always leads. Each column shows its per-mile figure beneath ("$1.42/mi"); the column label already says gross or net.
3. **One details block:** Fare · Total distance · Total time · Car cost (with the gas / wear split), in a separate inset panel with hairline rows. Total time also shows ≈ when the time is estimated.
4. **Footnote:** the car-cost rate used ("Default rate $0.30/mi").
5. **Warnings only when triggered**, as amber chips (long pickup, pickup not read, shared ride…). Hot-zone dropoff is good news, so it gets a neutral note chip, not a warning.

**Readability and consistency:**
- **Daylight contrast:** bright verdict fills with near-black ink (≥ 5:1), and the secondary grey text is lifted (#C7C9CF / #8E9199).
- **Corners:** one set everywhere: 8 tags · 12 chips · 16 insets, tiles and buttons · 24 cards.
- **Spacing:** consistent 20 dp card padding and 16 dp gaps, with no overlapping or cramped text.

**Rest of the app:** every screen takes the cleaned-up tokens (secondary inks, corner set, verdict colours). The onboarding "what you'll see" picture is redrawn in the new card design. The offer-details screen no longer repeats the flags under the card, because they are now in it.

**Display fix for net / hour:** the card now shows **$15/hr**, where it showed $16/hr. The grading engine stores $/hr rounded to 0.1, so $15.49 is stored as 15.5, and the whole-dollar display used to round that up. The new card put the reason line ("Net $15/hr is under your $18/hr floor") right above a "$16/hr" hero, contradicting your spec.

Only a stored figure that lands exactly on .5 is now shown from the unrounded value (net ÷ minutes). The grading math, the verdict and the stored values are unchanged. This touches the display files `overlay.ts` and `grossNet.ts`, plus the hourly displays on the in-app screens.

**A preview of the card,** drawn from the real payloads for five cases including your Trip Radar card, is attached separately (`vc18-card-preview.png`). It is a faithful browser rendering of the same spec, not a device screenshot; please confirm on the phone.

## 4. Frozen, and verified unchanged
- **Engine:** grading math (`grading.ts`), cost engine, ≈ rules (`evaluate.ts`), and every other file under `src/engine` except `overlay.ts`'s display line. Byte-identical to vc17.
- **Overlay mechanics:** timing, parking, live cap, touch pass-through opacity, the ✕ handle, hide-for-read. No line touching them changed; only view construction did.
- **Capture and consent:** `ScreenWatcherModule.kt`, `ScreenWatchService.kt`, `FrameProcessor.kt`, `CardPresence.kt` are untouched.
- **Hard rules:**
  - OCR stays on-device only, and rider names are never stored.
  - No Accessibility Services.
  - Sync stays off by default, with zero network calls when off.

**Test housekeeping:**
- `v15.test.ts` freeze hashes were updated on purpose for `parser.ts`, `watchController.ts`, `overlay.ts` and `grossNet.ts`, and the new `verdictCard.ts` was added. Each carries a "vc18" comment.
- The vc15 overlay test's band-padding pattern was updated for the taller band; the ✕ reservation (68 dp) is still asserted.
- `v17.test.ts`: the version test now checks "at least 17".

## 5. Version
versionCode **18**, versionName **1.8.0** in:
- `app.json`
- `plugins/withReleaseSigning.js`
- `android/app/build.gradle`
- `.github/workflows/release-aab.yml` (`ROC_VERSION_CODE: "18"`)
- `src/sync/syncService.ts`
- the Settings footer
