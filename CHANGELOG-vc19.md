# RideOffer Copilot vc19 (versionCode 19, versionName 1.9.0): changelog

A parser fix for the Priority card that vc18 couldn't read, plus the version bump. Built on vc18; one commit on branch `claude-build-v1`. Not pushed. The remote is still `androadel2014/rideoffer-copilot-android`.

## Test results
| Check | Result |
|---|---|
| `npm test` | **172 / 172 pass**: 164 from vc18 plus 8 new in `tests/v19.test.ts` |
| `npm run audit:network` | Pass |
| UI type check (with stand-in stubs, as before) | Pass |
| Native Kotlin compiled (`OfferDetector.kt`, `OverlayController.kt`, Kotlin 2.0 with Android API stand-ins) | Pass: no errors |
| vc19 tests run against vc18's parser | 4 fail there, all pass in vc19 |

## The two field cards, at the default $0.30/mi

| | (a) Trip Radar | (b) Uber Priority (the field bug) |
|---|---|---|
| Fare | $10.48 | $21.24 (the +$3.96 priority is already included, so not added again) |
| Pickup segment | 11 min / 2.7 mi | 6 min / 0.9 mi |
| Trip segment | 21 mins / 4.7 mi | 44 mins / 11.1 mi |
| **Total (pickup + trip, computed by the app)** | **32 min / 7.4 mi** | **50 min / 12.0 mi** |
| Car cost · net | $2.22 · $8.26 | $3.60 · $17.64 |
| **Gross / hour** | **$20/hr** | **$25/hr** ($25.49) |
| **Net / hour** | **$15/hr** | **$21/hr** ($21.17) |
| **Verdict** | **BAD** (below the $18 floor) | **OK** (above the $18 floor, below the $30 GREAT line) |
| vc18 on the phone | correct | **CHECK, "Couldn't read trip length"** |

**About "GOOD":** the app's tiers are GREAT / OK / BAD. "OK" is the tier for an offer above the $18/hr net floor and below the $30/hr GREAT line, so it is the tier you described as GOOD. Both cards give the same answer with the "N min • X mi" header line present or removed.

## 1. What went wrong
"44 mins" (plural) was not the cause: as printed text, the Priority card parsed correctly on vc18. The failure was in what on-device OCR returned, and three realistic OCR faults each produce exactly the field result:

1. **The trip row split in two.** ML Kit sometimes returns one printed row as two lines when there is a gap in it: "44 mins" and "(11.1 mi)". The native offer detector already treated such a pair as one metric, but the parser never joined them. The trip segment was therefore lost, and under vc18's sums-only rule that means "Couldn't read trip length". (vc17 hid this by grading on Uber's header line.)
2. **A lost decimal point** in the trip distance ("111 mi" in 44 min is physically impossible, so the segment was rejected).
3. **"minute" (singular)** was not recognised as a time unit.

vc19 also closes a hole in vc18's sums-only rule. When **both** segment rows were split, vc18 took Uber's header as the trip (50 min / 12.0 mi). That is fixed (see section 2).

## 2. The fix (`src/ocr/parser.ts`, plus one line in `OfferDetector.kt`)
- **Same-row join:**
  - A time-only piece and a distance-only piece on the **same printed row**, left to right, are joined back into one line ("44 mins (11.1 mi)") before parsing.
  - Same row means the vertical centres are within 60% of the taller box.
  - Only real on-screen geometry triggers it. A distance to the left of the time, or on another row, is never joined.
- **Unit forms:**
  - Time: min / mins / minute / minutes ("rnin" for the OCR's "m" was already handled), and hr / hrs / hour / hours, alone or combined ("1 hr 4 mins", "1 hour 4 minutes").
  - Segments use the same "N mins (X mi)" pattern on Trip Radar and standard / Priority request cards.
- **Native detector:** the offer detector accepts the same unit forms, so a card written with "minute" or "hour" is still noticed.
- **Segment decimal:**
  - Uber prints segment distances with one decimal. A whole number that is impossible for the segment's own time ("111 mi" in 44 min) is read as tenths (11.1), but only when that gives a believable speed.
  - This uses the segment alone, never the header.
- **Sums-only rule, absolute:**
  - On an Uber card, the "N min • X mi" header is never a leg and never a total, even when no segment could be read.
  - Segments genuinely unreadable → **CHECK**. Trip segment unreadable → **CHECK**. Pickup segment unreadable → graded on the trip with ≈ and "Pickup not read", as before.
  - The total is always pickup + trip as computed by the app.

## 3. Tests (`tests/v19.test.ts`, 8 new)
- **(a) Trip Radar** card: text, on-screen geometry, header removed, trip row split. Each gives 32 min / 7.4 mi, $20/hr gross, $15/hr net, cost $2.22, net $8.26, BAD.
- **(b) Priority** card: text, on-screen geometry, header removed. Each gives 50 min / 12.0 mi, total pay $21.24, cost $3.60, net $17.64, $25/hr gross, $21/hr net, OK, not ≈, no warnings.
- **Eight OCR variants of the Priority card all grade identically:**
  - trip row split; both rows split
  - lost decimal ("111 mi")
  - "44 rnins"; "minutes"; "minute"
  - no product row; no priority line
- **Hour forms:** "1 hr 4 mins", "1 hour 4 minutes", "1 hrs 4 min", "1h 4m", "2 hrs".
- **Unreadable segments:** no readable segments → CHECK; trip unreadable → CHECK; pickup unreadable → trip only, ≈. The header is never used.
- **Row join limits:** a distance on another row or to the left of the time is not joined.
- **Native:** the offer detector's unit regexes accept every form.
- **Version:** exactly 19 / 1.9.0, including `ROC_VERSION_CODE` in the workflow, the sync version label and the Settings footer.

**Existing tests touched:**
- `v18.test.ts`: the version test now checks "at least 18".
- `v15.test.ts`: the `parser.ts` freeze hash was updated on purpose (comment "vc19").

No other existing test changed.

## 4. Frozen (verified byte-identical to vc18)
- `src/engine/` (including `grading.ts` and the cost engine), `src/state/`, `src/ui/ds/`, and every screen except the version label in the Settings footer.
- The vc18 design (overlay and in-app panel).
- `OverlayController.kt`, `FrameProcessor.kt`, `ScreenWatcherModule.kt`, `ScreenWatchService.kt`. Overlay timing and consent flow are untouched.
- **Hard rules:**
  - OCR stays on-device only, and rider names are never stored.
  - No Accessibility Services.
  - Sync stays off by default, with zero network calls when off.

## 5. Seen in the screenshot, left unchanged (vc18 design is frozen)
- **CHECK card footnote:** it shows "Default rate $0.30/mi (log your days to make it real)". The vc18 design meant to show no footnote on CHECK cards, and only the short "Default rate $0.30/mi" elsewhere. The overlay falls back to the long rate text when the shared footnote is empty.
- **Per-mile placeholders:** under the "—" hourly figures, a small "—" per-mile placeholder is drawn.

Both are one-line display fixes in `OverlayController.kt`. Say the word and they go into the next build.

## 5b. Not something to fix
The card in the screenshot is drawn see-through on purpose. Android only lets taps pass through to Uber's Accept button under an overlay that is at most 80% opaque, so the map shows through.

## 6. Version
versionCode **19**, versionName **1.9.0** in:
- `app.json`
- `plugins/withReleaseSigning.js`
- `android/app/build.gradle`
- `.github/workflows/release-aab.yml` (`ROC_VERSION_CODE: "19"`)
- `src/sync/syncService.ts`
- the Settings footer
