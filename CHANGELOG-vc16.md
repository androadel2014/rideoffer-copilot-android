# RideOffer Copilot vc16 (versionCode 16, versionName 1.6.0): changelog

An overlay timing fix plus delivery-offer parsing, built on vc15 as delivered. The grading math, cost engine, Cockpit design and every other screen are unchanged. Branch: `claude-build-v1`, one commit on top of the vc15 baseline commit.

## Test results
| Check | Result |
|---|---|
| `npm test` | **127 / 127 pass**: 110 from vc15 plus 17 new in `tests/v16.test.ts` |
| `npm run audit:network` | Pass |
| UI type check (with stand-in stubs, as before) | Pass |

**Your screenshot's verdict is reproduced exactly:** $8.07, 7.8 mi, 48 min at $0.30/mi → $2.34 cost, $5.73 net, $7/hr, 73¢/mi; gross $10/hr and $1.03/mi; "Long pickup (24 min)".

**Existing tests touched (assertions not loosened):**
- `v13.test.ts`: the test titled "verdict persists… card leaving never clears it" is **renamed**. Its rule is reversed by Defect B; its assertions still hold and are unchanged.
- `v14.test.ts`: the previous version test now checks "at least 15". The exact check for 16 is in `v16.test.ts`.
- `v15.test.ts`: the freeze hash for `src/ocr/parser.ts` was updated on purpose (Defect C). Every other logic file still matches vc14 byte for byte.

## Defect B: the verdict stayed after the offer left (fixed)
- **Cause:**
  - vc13 deliberately made the verdict stay until dismissed. Presence was tracked, but it never touched the overlay.
  - Presence also relied on sampling the offer's pixels *outside* our overlay. vc15's taller card can cover most of the offer, so there was too little left to judge.
- **Now the verdict follows the offer.** When the offer leaves the screen (accepted, declined, timed out, or replaced by Preferences, the map or a trip screen), the verdict is taken down immediately.
- **No Accessibility Service.** The app has none and must not gain one (a standing hard rule), so accessibility window events aren't available. Presence comes from the screen-capture frames the app already reads:
  1. **Primary signal: the offer's own Accept/Match button**, checked on every frame by its pixels (no OCR, a few ms).
     - Missing from its spot for 2 frames (about 120–200 ms) = gone.
     - Missing *and* its pixels clearly changed = gone on that frame. This matters because a static next screen sends no further frames.
     - The snapshot follows the countdown fill, and the signal abstains if our own verdict covers the button.
  2. **Pixels of the offer's box**, as before.
  3. **OCR**, for cards found without a recognisable button:
     - Re-checked every 350 ms while the screen changes (was 3 s).
     - A trip screen or the online/home screen also ends the card at once.
- **The verdict is never drawn for an offer that already left.** This covers a fast decline or a slow read.
- **Brief false "gone" is recovered.** If the same offer is seen again within 6 s (for example, the notification shade covered it), its verdict comes back, unless you closed it with ✕.
- **Safety cap:** any live verdict is taken down after 90 s.
- **Stopping Watching** now also takes the verdict down.

## Defect A: the verdict appeared late (fixed)
- **A stale verdict over each new offer is gone.** A lingering verdict forced a hide → wait 90 ms → re-read cycle on every new card. With Defect B fixed, that cycle no longer happens in normal use.
- **No back-off after one failed read.** A single failed read (offer text still drawing) used to push the card to the slow path for 3 s: 600 ms gaps and two OCR passes. Now it retries after 150 ms and only backs off after 3 failures in a row.
- **No fade-in.** The verdict is drawn at full opacity at once; the 140 ms fade is removed. The look is otherwise identical.
- **The lone ✕ can't happen any more.** One race could add the ✕ handle while its verdict was hidden for a read, leaving a lone ✕ on screen. The ✕ is now deferred until the verdict is visible. This may be the "only the X showed" symptom in Defect C.

## Defect C: delivery / catering offers got no verdict (fixed)
- **Native detector (`OfferDetector.kt`):**
  - It now also accepts time and distance on separate rows ("38 min" above "15.1 mi").
  - That stacked form requires the Accept/Match button, so earnings and trip-summary screens are never taken for offers.
- **Parser (`src/ocr/parser.ts`):**
  - **Delivery cards are recognised** by catering, delivery, Uber Eats, "N items", "Guaranteed", "incl. tip" or restaurant wording.
  - **Their single time + distance is the whole job.** Any of these forms works: "38 min (15.1 mi) total", "38 min · 15.1 mi", or stacked rows.
  - **The fare reads correctly next to the tip note.** "Guaranteed (incl. tip)" no longer hides the fare or gets misread as a bonus.
  - **The place shown is the restaurant,** so it becomes the pickup. The customer isn't shown before accepting, so there is no dropoff zone.
  - "3 items" and the tip note are never read as places.
  - The ride type shows as Catering, Uber Eats or Delivery.
- **Same net math as rides.** Your $19.01 / 38 min / 15.1 mi catering offer grades **OK**:
  - cost $4.53 → net $14.48
  - **$22.90/hr net** and 96¢/mi net
  - gross $30.00/hr and $1.26/mi
  - flagged "Graded on card total".
- **Layouts are an assumption.** The tests cover four layouts because the screenshot's exact OCR text isn't available here. If the card prints time and distance some other way, send its text and I'll add it.

## Version
`app.json` 16 / 1.6.0, gradle default 16, `ROC_VERSION_CODE: "16"` in `.github/workflows/release-aab.yml`, the sync app-version label 1.6.0, and the Settings footer "1.6.0 (16)".

## Not verified here (needs CI or a phone)
- **Kotlin compile:** `FrameProcessor.kt`, `OverlayController.kt`, `OfferDetector.kt` and `CardPresence.kt` changed and must pass CI's `android-compile` job. There is no Android SDK here.
- **On a phone:**
  - the verdict appears faster
  - it disappears within about 300 ms when an offer is accepted, declined, times out or switches to Preferences
  - it comes back after the notification shade is pulled over an offer
  - a catering offer gets its verdict.
- **Untouched:** `ScreenWatcherModule.kt` and `ScreenWatchService.kt` (the screen-capture consent and capture code) are byte-identical, checked by the existing hash test.
