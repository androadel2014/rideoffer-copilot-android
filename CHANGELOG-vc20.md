# RideOffer Copilot vc20 (versionCode 20, versionName 1.9.1): changelog

Fixes for the two bugs from Andrew's live test of vc19, plus the two CHECK-card display fixes carried from vc19. Built on top of the **shipped** vc19 commit (`9f70596`, including Kiko's gate fix), on branch `claude-build-v1`.

Unchanged: the $18/hr net floor, the $30/hr GREAT line, the $0.30/mi default rate, and `grading.ts` (byte-identical, hash-pinned).

## Test results
| Check | Result |
|---|---|
| `npm test` | **184 / 184 pass**: 172 from vc19 plus 12 new in `tests/v20.test.ts` |
| `npm run audit:network` | Pass |
| UI type check (with stand-in stubs, as before) | Pass |
| Native Kotlin compiled (`ForegroundApp.kt`, `OverlayController.kt`, `OfferDetector.kt`; Kotlin 2.0 with Android API stand-ins) | Pass: no errors |
| Bug A sweep: all 2,047 combinations of what OCR could read on screenshot 1's card | vc19: **76 combinations gave 76 min / 36.4 mi**. vc20: every combination grades exactly 38 min / 18.2 mi or shows "Can't read this card" |

## Bug A: header total read as both legs (screenshot 1)
**Cause, reproduced exactly:**
- The overlay covered the top of the card, and in some frames OCR missed both segment rows ("5 min (1.1 mi)", "33 mins (17.1 mi)") and the "UberX" label.
- With only the header "38 min • 18.2 mi" left, the parser's pickup and trip template bands overlap, so the **same line was taken as the pickup and as the trip**.
- Result: 38 + 38 = 76 min, 18.2 + 18.2 = 36.4 mi, "Long pickup (38 min)", $9/hr gross, $1/hr net, exactly as on the phone.
- vc19's "header is never a leg" rule didn't fire, because it only applied once the card was recognised as Uber, and the label wasn't read.

**Fix: only the two address rows are legs.** (`parseCard` in `src/ocr/parser.ts`, final validation step for every ride card)
- **What counts as an address row:** a line with a time and a distance that is either Uber's segment form "N min (X mi)", labelled as a leg (away / trip / pickup), or, on Lyft, directly followed by the address.
  - On Uber only the segment form counts, because Uber always prints its rows that way and allowing anything else is what let the header in.
- **The total line is ignored:** a line whose time and distance equal the sum of two rows is the card's total and is never summed.
- **Totals are the app's own sum** of the two rows. A total read off the card is never an input.
- **Segment decimals:** the vc19 lost-decimal repair now applies to every Uber row. One old test that expected an impossible "136 mi" row to be dropped now expects the repaired 13.6 mi.

**Screenshot 1's card now gives:** 38 min / 18.2 mi, cost $5.46, net $6.24, **$18/hr gross, $10/hr net, BAD**, no long-pickup warning.

**Screenshot 2 (the reference) is unchanged:** 34 min / 12.5 mi, cost $3.75, net $8.10, **$21/hr gross (95¢/mi), $14/hr net (65¢/mi), BAD**.

## Bug B: phantom verdict over another app (screenshot 3)
**Cause:** the overlay was drawn over a chat app. Its "offer" was built from screenshots of our own earlier cards on that screen: "$10.92" (a car cost) taken as the fare, and "2.9 mi" / "10 min" from another thumbnail. That gave GREAT ≈$66/hr.

**1) Foreground gate (native).**
- **What it does:** every frame first checks which app is in front. Only the **Uber Driver** (`com.ubercab.driver`) or **Lyft Driver** (`com.lyft.android.driver`) app passes. Anywhere else, no OCR runs, any verdict on screen comes down at once, and nothing is parked to reappear.
- **Previews:** previews from inside RideOffer (Try the grader, Settings sample) are unaffected.
- **How:** Android's **Usage access** permission (`UsageStatsManager`). It reads only the package name of the app in front and nothing on screen. It is **not an Accessibility Service**; the existing no-Accessibility tests and the network audit still pass.
- **Fails closed:** without Usage access, no offer is read. The Watch screen has a new "Reads only Uber and Lyft" row that opens the setting, and Settings shows its on/off state with a button.
- **Files:** `ForegroundApp.kt` (new); `FrameProcessor.kt` (gate at the top of every frame); `OverlayController.notInDriverApp()`; `ScreenWatchService.kt` and `ScreenWatcherModule.kt` (one small addition each); the `PACKAGE_USAGE_STATS` manifest entry; JS store, Watch and Settings.
- **Consent flow:** `ScreenWatcherModule.kt` and `ScreenWatchService.kt` were changed only by the two added blocks. The vc14 test now removes exactly those blocks and checks both files are byte-identical to vc13, so the MediaProjection consent flow is provably untouched.

**2) Structure validation.** A verdict needs a fare line and **both** address rows from the card. Anything missing (no fare, a row unread, rows without distance) shows **"Can't read this card"** (CHECK). Stray amounts are never assembled into an offer.

**3) Consistency guard.**
- A third segment row means the read is discarded and shows "Can't read this card". The next clean frame re-reads it.
- A total-line row is ignored, never summed.
- Our own card's wording on screen (GROSS / HOUR, Total distance, Car cost, Default rate, …) is stripped. Two or more such lines mean the screen shows our card, and nothing on it is read as an offer.

## Behaviour that changed by this order (tests updated)
Since vc17 / vc18, a ride card with one row unread was graded on the trip alone and marked ≈. Under "a verdict requires both address rows" it is now "Can't read this card". Older rules that derived a leg from the card's total, or graded a ride card on its total alone, go the same way.

**Updated tests, each renamed to say vc20 and why:**
- `parser.test.ts` (impossible row distance now repaired to 13.6 mi)
- `v11.test.ts` (2), `v12.test.ts` (1), `v17.test.ts` (2), `v18.test.ts` (4), `v19.test.ts` (1)

**Delivery and catering cards keep the vc16 behaviour.** They print only the whole job, with no address rows, so the two-row rule doesn't apply to them.

## Also in this build
- **CHECK card (carried from vc19):** no "Default rate…" line and no "—" placeholders under the dashed figures. Fixed on both the overlay and the in-app panel.
- **Kotlin comment trap:** Kiko's gate has had to fix "image/*" inside a block comment in `ReceiptPickerModule.kt` in every build since vc14. Kotlin comments nest, so that file never closed and would not compile. My working copy never had the fix; vc20 is built on the shipped file, and a new test fails on any "/*" inside a Kotlin block comment in the project.
- **Latent test bug:** the vc13 "versionCode at least 13" check couldn't match 20+. Widened to its intended meaning.
- **Freeze hashes:** updated in `v15.test.ts`, each with a "vc20" note, for `parser.ts`, `evaluate.ts`, `types.ts`, `appStore.ts` and `watchController.ts`.

## To know before testing on the phone
- **Usage access must be turned on once** (Watch → "Reads only Uber and Lyft", or Settings). Until it is, the app reads no offers. That is the fail-closed behaviour the order asks for.
- **Offers shown over another app:** if Uber ever shows an offer as a pop-up while another app, such as Google Maps, is in front, the gate will skip it, because Uber isn't the app in front then. Worth one deliberate check on the road.

## Version
versionCode **20**, versionName **1.9.1** in:
- `app.json`
- `plugins/withReleaseSigning.js`
- `android/app/build.gradle`
- `.github/workflows/release-aab.yml` (`ROC_VERSION_CODE: "20"`)
- `src/sync/syncService.ts`
- the Settings footer
