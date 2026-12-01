import type { CostBasis } from '../engine/costEngine';
import { requestCost } from '../engine/costEngine';
import { money } from '../engine/grading';
import { formatDistance, formatPerDistance, US_FORMAT, type MoneyFormat } from '../engine/market';
import type { OfferRecord } from '../engine/records';
import type { GradeResult, ParsedOffer, Verdict } from '../engine/types';

/**
 * vc18 design pass: ONE description of the verdict card, rendered by both the on-screen
 * overlay (native, OverlayController.kt) and the in-app verdict panel (ds/data.tsx), so the
 * two always show the same rows in the same order with the same words.
 *
 *   ┌───────────────────────────────────────┐
 *   │ GREAT                         ★ 4.95  │  verdict band: the biggest thing on the card
 *   │ Clears $30/hr and $1.25/mi net        │  (reason, one line under the word)
 *   ├───────────────────┬───────────────────┤
 *   │ GROSS / HOUR      │ NET / HOUR        │  the two heroes, side by side (vc17 layout)
 *   │ $20/hr            │ $16/hr            │
 *   │ GROSS / MILE $1.42│ NET / MILE $1.12  │  per-mile, smaller, beneath each
 *   ├───────────────────┴───────────────────┤
 *   │ Fare                          $10.48  │  details: one tidy block
 *   │ Total distance                7.4 mi  │
 *   │ Total time                    32 min  │
 *   │ Car cost                       $2.22  │
 *   │   gas ≈ $0.80 · wear & expenses ≈ …   │
 *   │ Default rate $0.30/mi (…)             │  footnote: which cost rate was used
 *   │ ⚠ Long pickup (14 min)                │  warnings only when one is triggered
 *   └───────────────────────────────────────┘
 *
 * Display only. Every figure comes unchanged from the frozen grading engine / cost engine;
 * "≈" follows the existing rule (hourEstimated) and is shown on the total time as well as
 * on the two hourly figures, since that is the figure the estimate is about.
 */

export interface CardDetailRow {
  label: string;
  value: string;
  /** Small line under the row (e.g. the gas / wear split). */
  note?: string;
}

export interface CardExtras {
  details: CardDetailRow[];
  /** Amber: something the driver should notice (long pickup, figure not read…). */
  warnings: string[];
  /** Neutral: good-to-know, not a warning (hot-zone dropoff). */
  notes: string[];
  /** Which car-cost rate was used, or "". */
  footnote: string;
}

/** Verdict colours shared by the overlay and the app: bright fills with near-black ink (daylight contrast ≥ 5:1). */
export const CARD_TONES: Record<Verdict | 'CHECK', { solid: string; onSolid: string }> = {
  GREAT: { solid: '#32D74B', onSolid: '#00210A' },
  OK: { solid: '#FFD60A', onSolid: '#231C00' },
  BAD: { solid: '#FF453A', onSolid: '#2A0300' },
  CHECK: { solid: '#98989F', onSolid: '#111114' },
};

const NOTE_FLAG = /^Hot-zone dropoff/i;

/**
 * vc18: the hourly figure to DISPLAY. The grading engine (frozen) stores $/hr rounded to one
 * decimal, and the display then shows whole dollars, so a true $15.49/hr stored as 15.5
 * would show "$16/hr" while the reason line says "$15/hr". Only when the stored figure sits
 * exactly on .5 is it ambiguous; then it is recomputed from the stored amount and minutes
 * ($8.26 over 32 min = $15.49/hr). Grading, the verdict and stored values are unchanged.
 */
export function displayPerHour(perHour: number | null | undefined, amount: number | null | undefined, effMin: number | null | undefined): number | null {
  if (perHour == null) return null;
  const onHalf = Math.abs(Math.round(Math.abs(perHour) * 10) % 10) === 5;
  if (!onHalf || amount == null || effMin == null || !(effMin > 0)) return perHour;
  return amount / (effMin / 60);
}

export interface CardExtrasInput {
  gradable: boolean;
  /** Pay the rates are computed on (fare, plus a separate bonus when added). */
  pay: number | null;
  totalMi: number | null;
  totalMin: number | null;
  /** Distance the car cost is charged on (total + dead-zone return). */
  effMi: number | null;
  penaltyApplied: boolean;
  cost: number | null;
  /** Gas / wear split of the cost, when the cost basis is known (live offers). */
  split?: { gas: number; wear: number } | null;
  rateBadge?: string;
  flags: string[];
  hourEstimated: boolean;
  /** Not gradable: what to tell the driver. */
  checkNote?: string;
  fmt?: MoneyFormat;
}

export function cardExtras(i: CardExtrasInput): CardExtras {
  const fmt = i.fmt ?? US_FORMAT;
  const details: CardDetailRow[] = [];
  if (i.pay != null) details.push({ label: 'Fare', value: money(i.pay, fmt) });
  if (!i.gradable) {
    return { details, warnings: [i.checkNote || 'Check the card yourself'], notes: [], footnote: '' };
  }
  if (i.totalMi != null) {
    details.push({
      label: 'Total distance',
      value: formatDistance(i.totalMi, fmt),
      note: i.penaltyApplied && i.effMi != null ? `+ return trip: ${formatDistance(i.effMi, fmt)} all-in` : undefined,
    });
  }
  if (i.totalMin != null) {
    details.push({ label: 'Total time', value: `${i.hourEstimated ? '≈' : ''}${Math.round(i.totalMin)} min` });
  }
  if (i.cost != null) {
    let note: string | undefined;
    if (i.split) note = `gas ≈ ${money(i.split.gas, fmt)} · wear & expenses ≈ ${money(i.split.wear, fmt)}`;
    else if (i.effMi) note = `${formatDistance(i.effMi, fmt)} × ${formatPerDistance(i.cost / i.effMi, fmt)}`;
    details.push({ label: 'Car cost', value: money(i.cost, fmt), note });
  }
  return {
    details,
    warnings: i.flags.filter((f) => !NOTE_FLAG.test(f)),
    notes: i.flags.filter((f) => NOTE_FLAG.test(f)),
    // The card keeps just the rate ("Default rate $0.30/mi"); the "(log your days…)" hint
    // belongs to the cost screens, not a one-second glance.
    footnote: (i.rateBadge ?? '').replace(/\s*\([^)]*\)\s*$/, ''),
  };
}

/** A live evaluation (overlay, Try the grader). */
export function extrasFromGrade(
  grade: GradeResult,
  parsed: ParsedOffer,
  basis: CostBasis | null,
  rateBadge: string,
  hourEstimated: boolean,
  fmt: MoneyFormat = US_FORMAT
): CardExtras {
  return cardExtras({
    gradable: grade.gradable,
    pay: grade.gradable ? grade.total : parsed.fare,
    totalMi: grade.totalMi,
    totalMin: grade.totalMin,
    effMi: grade.effMi,
    penaltyApplied: grade.penaltyApplied,
    cost: grade.cost,
    split: basis && grade.cost != null ? requestCost(grade.cost, basis) : null,
    rateBadge: grade.gradable ? rateBadge : '',
    flags: grade.flags,
    hourEstimated,
    checkNote: grade.gradable ? undefined : grade.reason ? 'Check the card yourself' : undefined,
    fmt,
  });
}

/** A stored offer (Watch, offer details). */
export function extrasFromRecord(o: OfferRecord, hourEstimated: boolean, fmt: MoneyFormat = US_FORMAT): CardExtras {
  const gradable = o.netPerHour != null || o.verdict != null;
  return cardExtras({
    gradable,
    pay: gradable ? o.total ?? o.fare : o.fare,
    totalMi: o.totalMi ?? null,
    totalMin: o.totalMin ?? null,
    effMi: o.effMi,
    penaltyApplied: o.zoneClass === 'dead',
    cost: o.cost,
    flags: o.flags,
    hourEstimated,
    fmt,
  });
}

/**
 * Flattened for the native overlay (one string per list, so the bridge only carries
 * strings): rows are "label\tvalue\tnote", one per line.
 */
export function encodeExtras(x: CardExtras): { detailRows: string; warnings: string; notes: string; footnote: string } {
  const clean = (s: string) => s.replace(/[\t\n]+/g, ' ').trim();
  return {
    detailRows: x.details.map((r) => [clean(r.label), clean(r.value), clean(r.note ?? '')].join('\t')).join('\n'),
    warnings: x.warnings.map(clean).join('\n'),
    notes: x.notes.map(clean).join('\n'),
    footnote: clean(x.footnote),
  };
}
