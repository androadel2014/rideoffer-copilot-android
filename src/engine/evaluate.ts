import type { AppSettings } from '../config/defaults';
import { gradingFor } from '../config/validate';
import { parseCard } from '../ocr/parser';
import { defaultBasis, type CostBasis } from './costEngine';
import { gradeOffer } from './grading';
import { dollarCurrencyFor, formatFor, resolveMarket, type MarketCode, type MoneyFormat } from './market';
import type { OfferRecord } from './records';
import type { CardInput, GradeResult, ParsedOffer, Zone } from './types';

/**
 * Card text → parsed offer → market → grade. Pure, so the whole decision path (currency
 * detection, market choice, unit conversion, total-distance math) is unit-tested.
 */
export interface Evaluation {
  parsed: ParsedOffer;
  grade: GradeResult;
  /** Market whose settings graded this card. */
  market: MarketCode;
  /** How to show this offer's money and distances. */
  fmt: MoneyFormat;
  /** vc14: the car cost per mile this offer was graded with, and where it came from. */
  cost: CostBasis;
}

/**
 * `learned` (vc14) is the driver's real cost basis for his HOME market, from the Real
 * Cost Engine. It replaces the fixed car-cost setting only when it holds logged data
 * (source "real" or "partial") and the offer is graded in the home market (the log is in
 * the home currency). Otherwise the fixed setting is used exactly as in vc13.
 */
export function evaluateInput(input: CardInput, settings: AppSettings, zones: Zone[], learned?: CostBasis | null): Evaluation {
  const parsed = parseCard(input, {
    safeWords: zones.map((z) => z.keyword),
    dollarCurrency: dollarCurrencyFor(settings.market.home),
  });
  return gradeParsed(parsed, settings, zones, learned);
}

/** Grades an already-parsed (or hand-entered) offer with the right market's settings. */
export function gradeParsed(parsed: ParsedOffer, settings: AppSettings, zones: Zone[], learned?: CostBasis | null): Evaluation {
  const market = resolveMarket(settings.market, parsed.currency);
  const fmt = formatFor(market);
  const base = gradingFor(settings, market);
  const useLearned = learned != null && learned.source !== 'default' && market === settings.market.home;
  const cost = useLearned ? learned : defaultBasis(base.costPerMile);
  // NET = gross − miles × rate. Only the rate changes; thresholds and the engine do not.
  const grading = useLearned ? { ...base, costPerMile: cost.perMile } : base;
  const graded = gradeOffer(parsed, grading, zones, fmt);
  // vc20: a card that is not one complete offer is never graded; the driver sees why.
  const grade = parsed.unreadable ? { ...graded, gradable: false, verdict: null, reason: parsed.unreadable } : graded;
  // vc17: an hourly figure built on a time the card did not fully show is never silent.
  const flag = timeEstimateFlag(parsed, grade);
  const flagged = flag && !grade.flags.includes(flag) ? { ...grade, flags: [...grade.flags, flag] } : grade;
  return { parsed, grade: flagged, market, fmt, cost };
}

/**
 * vc17: true when the $/hr figures are NOT built on the offer's full, read total time
 * (pickup + trip, or the card's own total), so the card must show them as estimates (≈).
 * The grading math is unchanged; this only says how much to trust its hourly figures.
 *   - trip minutes were estimated from distance (grading flags "Trip minutes estimated");
 *   - only a card total in miles was read, so the time came from an assumed speed;
 *   - the pickup time was not read, so the hours cover the trip only (overstated $/hr).
 * $/hr is never built on a made-up 60 minutes: a card with no readable time at all is not
 * graded ("Couldn't read trip length").
 */
export function timeIsEstimated(parsed: ParsedOffer, grade: GradeResult): boolean {
  return timeEstimateFlag(parsed, grade) != null || (grade.gradable && grade.estimated.includes('tripMin'));
}

/**
 * vc17: the same answer as timeIsEstimated(), from a stored offer (History, Watch, offer
 * details), so the in-app verdict panel and the overlay never disagree. A stored record
 * keeps the parsed legs and the warnings, which is all the rule needs. (Records saved
 * before vc17 lack the "Time estimated from distance" warning, so that one case cannot be
 * recognised in old history.)
 */
export function recordTimeEstimated(
  r: Pick<OfferRecord, 'netPerHour' | 'pickupMi' | 'pickupMin' | 'tripMi' | 'tripMin' | 'flags'>
): boolean {
  if (r.netPerHour == null) return false; // not graded: no $/hr is shown at all
  const hasTrip = r.tripMi != null || r.tripMin != null;
  if (!hasTrip) return r.flags.includes('Time estimated from distance');
  if (r.tripMin == null) return true; // trip minutes estimated from distance
  return r.pickupMin == null; // hours cover the trip only
}

function timeEstimateFlag(parsed: ParsedOffer, grade: GradeResult): string | null {
  if (!grade.gradable) return null;
  const hasTrip = parsed.tripMi != null || parsed.tripMin != null;
  if (!hasTrip) {
    // Graded on the card's total: only an estimate if the total had no minutes.
    return parsed.totalMin == null ? 'Time estimated from distance' : null;
  }
  if (grade.estimated.includes('tripMin')) return null; // already flagged by grading
  if (parsed.pickupMin == null) {
    // "Pickup not read" is already flagged by grading when the whole pickup is missing.
    return parsed.pickupMi == null ? 'Pickup not read' : 'Pickup time not read';
  }
  return null;
}

/** The row saved to History. Rider rating is kept; a rider's name has no field to go in. */
export function toRecord(ev: Evaluation, ts: number, sessionId: number | null): Omit<OfferRecord, 'id' | 'synced'> {
  const { parsed: p, grade: g } = ev;
  return {
    sessionId,
    ts,
    platform: p.platform,
    fare: p.fare,
    surge: p.surge,
    surgeIncluded: p.surgeIncluded,
    total: g.total,
    pickupMi: p.pickupMi,
    pickupMin: p.pickupMin,
    tripMi: p.tripMi,
    tripMin: p.tripMin,
    totalMi: g.totalMi,
    totalMin: g.totalMin,
    pickupArea: p.pickupArea,
    dropoffArea: p.dropoffArea,
    riderRating: p.riderRating,
    offerType: p.offerType,
    currency: ev.fmt.currency,
    distanceUnit: ev.fmt.unit,
    market: ev.market,
    multiStop: p.multiStop,
    zoneClass: g.zone.zoneClass,
    zoneKeyword: g.zone.keyword,
    effMi: g.effMi,
    effMin: g.effMin,
    cost: g.cost,
    net: g.net,
    grossPerMile: g.grossPerMile,
    grossPerHour: g.grossPerHour,
    netPerMile: g.netPerMile,
    netPerHour: g.netPerHour,
    verdict: g.verdict,
    reason: g.reason,
    flags: g.flags,
    confidence: p.confidence,
    readPath: p.readPath,
    fallbackFields: p.fallbackFields,
    rawText: p.rawText,
  };
}
