import { CURRENCIES, KM_PER_MI, type CurrencyCode, type DistanceUnit } from '../engine/market';
import type { CardInput, OfferField, ParsedOffer, Platform } from '../engine/types';
import { RIDER_PLACEHOLDER, sanitizeLines } from '../privacy/sanitize';
import { detectCurrency, normalizeDecimalCommas, normalizeDigits, scanMoney } from './locale';

/**
 * Offer-card parser with two extraction paths:
 *
 *  1. PRIMARY — fixed card regions. The native layer hands us OCR lines with boxes
 *     normalized to the card. Each platform template splits the card into a header band
 *     (fare, bonus, product, rating), a pickup band and a trip band, and each field is
 *     read only from its band.
 *  2. FALLBACK — whole-card pattern scan. Any field that the region read left empty or
 *     implausible is re-read by pattern-matching the full card text (keywords such as
 *     "away"/"trip", ordering, "total" arithmetic).
 *
 * Every field records which path produced it, and the offer's readPath is "fallback"
 * if any field needed the fallback.
 *
 * vc16 delivery / catering offers (Uber Eats in the Uber Driver app): the card shows the
 * whole job only (one time and one distance, e.g. "38 min (15.1 mi) total", "38 min ·
 * 15.1 mi", or "38 min" and "15.1 mi" on separate rows), a fare that "includes tip"
 * ("$19.01 Guaranteed (incl. tip)"), an item count and the restaurant. Such a card is
 * graded on that total, exactly like a ride card's "Total" line, with the same net math.
 * The place on the card is the restaurant, so it is read as the pickup, not the dropoff.
 *
 * International cards: Arabic-Indic digits and decimal commas are normalized first,
 * money is read in any known currency (the card's currency is detected), distances in
 * km are converted to miles, and common Arabic unit/keyword spellings are understood.
 */

interface Line {
  idx: number;
  text: string;
  x: number;
  y: number;
  h: number;
  cy: number;
  /** The card's TOTAL (whole job) line: labelled "Total", or recognised by inferTotalLine(). */
  total: boolean;
}

export interface Region {
  from: number;
  to: number;
}

export interface CardTemplate {
  header: Region;
  pickup: Region;
  trip: Region;
}

export const TEMPLATES: Record<Platform, CardTemplate> = {
  // Uber: product + fare + rating on top, "N min (N mi) away" + pickup address,
  // then "N min (N mi) trip" + dropoff address, then Accept.
  uber: { header: { from: 0, to: 0.36 }, pickup: { from: 0.24, to: 0.62 }, trip: { from: 0.5, to: 0.96 } },
  // Lyft: similar stacking, fare band is slightly taller (bonus chips).
  lyft: { header: { from: 0, to: 0.4 }, pickup: { from: 0.26, to: 0.66 }, trip: { from: 0.52, to: 0.97 } },
  unknown: { header: { from: 0, to: 0.38 }, pickup: { from: 0.24, to: 0.64 }, trip: { from: 0.5, to: 0.97 } },
};

// ---------------------------------------------------------------------------------------
// Normalization & tokens
// ---------------------------------------------------------------------------------------

export function normalizeLine(s: string): string {
  return normalizeDecimalCommas(
    normalizeDigits(s ?? '')
      .replace(/[’‘`]/g, "'")
      .replace(/[•·∙]/g, ' · ')
      .replace(/(^|[^A-Za-z])S(\d{1,3}[.,]\d{2})(?!\d)/g, '$1$$$2') // OCR: "S12.50" -> "$12.50"
      .replace(/([$€£₹₺₦¥])\s+(\d)/g, '$1$2')
  )
    .replace(/\brnin(s?)\b/gi, 'min$1')
    .replace(/\s+/g, ' ')
    .trim();
}

const SURGE_WORDS =
  /\b(surge|boost|bonus|prime\s*time|incl(?:uded|\.)?|quest|streak|promo|extra|zuschlag|majoration|recargo|tarifa\s+dinámica)\b|مكافأة|مكافاة|زيادة|إضافي|اضافي|شامل/i;
const NOT_FARE_WORDS = /(\/\s*hr|per\s*hour|\/\s*mi|per\s*mile|\/\s*km|per\s*km|tip|est\.?\s*rate)/i;
// vc16: "Guaranteed (incl. tip)", "includes expected tip": a note that the fare already
// contains the tip. It is not a tip amount and not a bonus, so it is ignored when deciding
// whether a line holds the fare.
const TIP_NOTE_RE = /\(?\s*(?:guaranteed\s*)?\(?\s*(?:incl(?:\.|uding|udes|ude)?|includes?)\s*(?:expected\s+|est\.?\s+)?tips?\s*\)?|\bguaranteed\b/gi;
const withoutTipNote = (t: string) => t.replace(TIP_NOTE_RE, ' ');
// vc16: words that only appear on delivery / catering offers.
const DELIVERY_RE =
  /\b(catering|deliver(?:y|ies)|uber\s*eats|\d+\s+items?|order(?:s)?\s+(?:from|at)|guaranteed|incl\.?\s*tip|includes?\s+(?:expected\s+)?tips?|restaurant|pick\s*up\s+(?:from|at))\b/i;
const DELIVERY_NOISE_RE = /^\d+\s+items?$|guaranteed|incl\.?\s*tip|includes?\s+(?:expected\s+)?tips?|^(?:catering|delivery|deliveries|uber\s*eats)\b/i;
// Units end at a non-letter instead of \b: \b does not work next to Arabic letters.
const END = '(?![A-Za-z])';
const HOUR_UNIT = `(?:hours|hour|hrs|hr|h|std|ساعة|ساعات|ساعه)${END}`;
const MIN_UNIT_LONG = `(?:minutes|minute|mins|min|mn|دقيقة|دقائق|دقيقه|دقيقتين)${END}`;
const MIN_UNIT_SHORT = `(?:minutes|minute|mins|min|mn|m|دقيقة|دقائق|دقيقه)${END}`;
const TIME_RE = new RegExp(
  `(?:(\\d{1,2})\\s*${HOUR_UNIT}\\.?\\s*(?:(\\d{1,2})\\s*${MIN_UNIT_SHORT})?|(\\d{1,3})\\s*${MIN_UNIT_LONG})`,
  'gi'
);
/** Group 2 = unit. Kilometres, miles, and metres written out ("800 m" only inside brackets). */
const DIST_RE = new RegExp(
  `(\\d{1,4}(?:\\.\\d{1,3})?)\\s*(miles|mile|mi|kilometers|kilometres|kms|km|ميل|أميال|اميال|كيلومتر|كيلو|كم|meters|metres|متر|m(?=\\s*\\)))${END}`,
  'gi'
);
const TOTAL_WORDS = /\btotal\b|\bgesamt\b|\btotale\b|الإجمالي|إجمالي|الاجمالي|اجمالي|المجموع/i;
const RATING_RE = /(\d\.\d{1,2})\s*[★*✩☆⭐]|[★*✩☆⭐]\s*(\d\.\d{1,2})/;
const RATING_LOOSE = /(?:^|\s)([3-5]\.\d{2})(?:\s|$)/;
const BUTTON_RE = /^(accept|match|decline|tap to accept|reject|dismiss|confirm|x|قبول|اقبل|رفض|تأكيد)$/i;
const MULTISTOP_RE =
  /\b(\d)\s*stops?\b|multiple stops|multi-?\s*stop|\+\s*\d?\s*stops?\b|includes?\s+(?:a|an|\d)?\s*(?:extra\s+)?stops?\b|additional stops?|with stops?\b/i;

const OFFER_TYPES: Array<{ re: RegExp; label: string; platform: Platform }> = [
  // vc16: delivery offers in the Uber Driver app (listed first: "Catering · Exclusive" is Catering).
  { re: /\bcatering\b/i, label: 'Catering', platform: 'uber' },
  { re: /\buber\s*eats\b/i, label: 'Uber Eats', platform: 'uber' },
  { re: /\bdeliver(?:y|ies)\b/i, label: 'Delivery', platform: 'unknown' },
  { re: /\buber\s?x\s?share\b/i, label: 'UberX Share', platform: 'uber' },
  { re: /\bcomfort\s+electric\b/i, label: 'Comfort Electric', platform: 'uber' },
  { re: /\buber\s?xl\b/i, label: 'UberXL', platform: 'uber' },
  { re: /\bblack\s+suv\b/i, label: 'Uber Black SUV', platform: 'uber' },
  { re: /\buber\s+black\b/i, label: 'Uber Black', platform: 'uber' },
  { re: /\buber\s+green\b/i, label: 'Uber Green', platform: 'uber' },
  { re: /\buber\s+pet\b/i, label: 'Uber Pet', platform: 'uber' },
  { re: /\buber\s?x\s+priority\b/i, label: 'UberX Priority', platform: 'uber' },
  { re: /\buber\s+connect\b/i, label: 'Uber Connect', platform: 'uber' },
  { re: /\buber\s+reserve\b|\breserve\b/i, label: 'Reserve', platform: 'uber' },
  { re: /\bexclusive\b/i, label: 'Exclusive', platform: 'uber' },
  { re: /\b(?:uber\s+)?comfort\b/i, label: 'Comfort', platform: 'uber' },
  { re: /\buber\s?x\b/i, label: 'UberX', platform: 'uber' },
  { re: /\blux\s+black\s+xl\b/i, label: 'Lux Black XL', platform: 'lyft' },
  { re: /\blux\s+black\b/i, label: 'Lux Black', platform: 'lyft' },
  { re: /\blyft\s+lux\b|\blux\b/i, label: 'Lux', platform: 'lyft' },
  { re: /\blyft\s+xl\b/i, label: 'Lyft XL', platform: 'lyft' },
  { re: /\bextra\s+comfort\b/i, label: 'Extra Comfort', platform: 'lyft' },
  { re: /\bpreferred\b/i, label: 'Preferred', platform: 'lyft' },
  { re: /\bpriority\s+pickup\b/i, label: 'Priority Pickup', platform: 'lyft' },
  { re: /\bwait\s*&?\s*save\b/i, label: 'Wait & Save', platform: 'lyft' },
  { re: /\blyft\s+pet\b/i, label: 'Lyft Pet', platform: 'lyft' },
  { re: /\bshared?\s+(?:ride|saver)\b|\blyft\s+shared?\b/i, label: 'Shared', platform: 'lyft' },
  { re: /\bstandard\b/i, label: 'Standard', platform: 'lyft' },
  { re: /\bxl\b/i, label: 'XL', platform: 'unknown' },
  { re: /\bpriority\b/i, label: 'Priority', platform: 'unknown' },
  { re: /\bblack\b/i, label: 'Black', platform: 'unknown' },
  { re: /\bshare\b/i, label: 'Share', platform: 'unknown' },
];

interface Metric {
  min: number | null;
  mi: number | null;
}

interface TimeToken {
  index: number;
  minutes: number;
}
interface DistToken {
  index: number;
  miles: number;
  unit: DistanceUnit;
}

function timeTokens(s: string): TimeToken[] {
  const out: TimeToken[] = [];
  for (const m of s.matchAll(TIME_RE)) {
    let minutes: number;
    if (m[1] != null) minutes = parseInt(m[1], 10) * 60 + (m[2] ? parseInt(m[2], 10) : 0);
    else minutes = parseInt(m[3], 10);
    if (Number.isFinite(minutes)) out.push({ index: m.index ?? 0, minutes });
  }
  return out;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Distances on a line, converted to MILES (the app's canonical unit). */
function distTokens(s: string): DistToken[] {
  const out: DistToken[] = [];
  for (const m of s.matchAll(DIST_RE)) {
    const v = parseFloat(m[1]);
    if (!Number.isFinite(v)) continue;
    const u = m[2].toLowerCase();
    if (/^(mi|mile|miles|ميل|أميال|اميال)$/.test(u)) out.push({ index: m.index ?? 0, miles: v, unit: 'mi' });
    else if (/^(m|meters|metres|متر)$/.test(u)) out.push({ index: m.index ?? 0, miles: r3(v / 1000 / KM_PER_MI), unit: 'km' });
    else out.push({ index: m.index ?? 0, miles: r3(v / KM_PER_MI), unit: 'km' });
  }
  return out;
}

/** The distance unit the card is written in, or null if it shows no distance. */
function detectUnit(text: string): DistanceUnit | null {
  const units = distTokens(text).map((d) => d.unit);
  if (units.includes('km')) return 'km';
  return units.length ? 'mi' : null;
}

/** Time/distance pairs on one line, in reading order. "4 min (1.2 mi)" or "1.2 mi · 4 min". */
export function metricPairs(s: string): Metric[] {
  const times = timeTokens(s);
  const dists = distTokens(s);
  const used = new Set<number>();
  const pairs: Array<Metric & { index: number }> = [];
  for (const d of dists) {
    let best = -1;
    let bestGap = Infinity;
    times.forEach((t, i) => {
      if (used.has(i)) return;
      const gap = Math.abs(t.index - d.index);
      if (gap < bestGap && gap <= 28) {
        bestGap = gap;
        best = i;
      }
    });
    if (best >= 0) {
      used.add(best);
      pairs.push({ min: times[best].minutes, mi: d.miles, index: Math.min(times[best].index, d.index) });
    }
  }
  return pairs.sort((a, b) => a.index - b.index).map(({ min, mi }) => ({ min, mi }));
}

function lineMetric(s: string): Metric | null {
  const p = metricPairs(s);
  if (p.length > 0) return p[0];
  const t = timeTokens(s);
  const d = distTokens(s);
  if (t.length === 1 && d.length === 0) return { min: t[0].minutes, mi: null };
  if (d.length === 1 && t.length === 0) return { min: null, mi: d[0].miles };
  return null;
}

/** Currency a bare "$" means while parsing the current card (set per parseCard call). */
let dollarCurrency: CurrencyCode = 'USD';

function moneyAmounts(s: string): Array<{ value: number; plus: boolean }> {
  return scanMoney(s, dollarCurrency).map((m) => ({ value: m.value, plus: m.plus }));
}

// ---------------------------------------------------------------------------------------
// Plausibility
// ---------------------------------------------------------------------------------------

const inRange = (v: number | null, lo: number, hi: number) => v != null && Number.isFinite(v) && v >= lo && v <= hi;

/** Fare/bonus ranges are in US dollars and scale with the card's currency. */
const fxOf = (c: CurrencyCode | null | undefined) => (c ? CURRENCIES[c].perUsd : 1);

export const plausible = {
  fare: (v: number | null, c?: CurrencyCode | null) =>
    !c || c === 'USD' ? inRange(v, 2.5, 800) : inRange(v, 0.5 * fxOf(c), 800 * Math.max(1, fxOf(c))),
  surge: (v: number | null, c?: CurrencyCode | null) => inRange(v, 0.25 * Math.min(1, fxOf(c)), 300 * Math.max(1, fxOf(c))),
  pickupMi: (v: number | null) => inRange(v, 0, 30),
  pickupMin: (v: number | null) => inRange(v, 0, 75),
  tripMi: (v: number | null) => inRange(v, 0.1, 300),
  tripMin: (v: number | null) => inRange(v, 1, 420),
  rating: (v: number | null) => inRange(v, 1, 5),
  speed: (mi: number | null, min: number | null, lo: number, hi: number) => {
    if (mi == null || min == null || min <= 0) return true;
    const mph = mi / (min / 60);
    return mph >= lo && mph <= hi;
  },
};

// ---------------------------------------------------------------------------------------
// Field readers
// ---------------------------------------------------------------------------------------

function detectPlatform(text: string): Platform {
  if (/\blyft\b/i.test(text)) return 'lyft';
  if (/\buber|uberx|\buber\s?xl\b/i.test(text)) return 'uber';
  for (const t of OFFER_TYPES) if (t.platform !== 'unknown' && t.re.test(text)) return t.platform;
  return 'unknown';
}

function readOfferType(text: string): string | null {
  for (const t of OFFER_TYPES) if (t.re.test(text)) return t.label;
  return null;
}

function readFare(lines: Line[]): number | null {
  let best: { value: number; h: number; idx: number } | null = null;
  for (const l of lines) {
    const words = withoutTipNote(l.text); // vc16: "$19.01 Guaranteed (incl. tip)" is the fare
    if (SURGE_WORDS.test(words) || NOT_FARE_WORDS.test(words)) continue;
    for (const a of moneyAmounts(l.text)) {
      if (a.plus) continue;
      if (!best || l.h > best.h + 0.005 || (Math.abs(l.h - best.h) <= 0.005 && l.idx < best.idx)) {
        best = { value: a.value, h: l.h, idx: l.idx };
      }
    }
  }
  return best ? best.value : null;
}

function readSurge(lines: Line[]): { value: number | null; included: boolean } {
  for (const l of lines) {
    const amounts = moneyAmounts(l.text);
    const words = withoutTipNote(l.text); // vc16: "incl. tip" is not an included bonus
    const plus = amounts.find((a) => a.plus);
    if (plus) return { value: plus.value, included: /incl/i.test(words) };
    if (SURGE_WORDS.test(words) && amounts.length > 0) {
      return { value: amounts[0].value, included: /incl/i.test(words) };
    }
  }
  return { value: null, included: false };
}

function readRating(lines: Line[]): number | null {
  for (const l of lines) {
    const m = l.text.match(RATING_RE);
    if (m) {
      const v = parseFloat(m[1] ?? m[2]);
      if (plausible.rating(v)) return v;
    }
  }
  for (const l of lines) {
    if (moneyAmounts(l.text).length > 0 || /\$/.test(l.text) || /\b(mi|min|km|x)\b/i.test(l.text)) continue;
    const m = l.text.match(RATING_LOOSE);
    if (m) {
      const v = parseFloat(m[1]);
      if (plausible.rating(v)) return v;
    }
  }
  return null;
}

function isAreaLike(text: string): boolean {
  const t = text.trim();
  if (t.length < 3 || t === RIDER_PLACEHOLDER) return false;
  if (BUTTON_RE.test(t)) return false;
  if (moneyAmounts(t).length > 0) return false;
  if (lineMetric(t)) return false;
  if (RATING_RE.test(t) || /^[\d.\s★*]+$/.test(t)) return false;
  if (MULTISTOP_RE.test(t) && t.split(/\s+/).length <= 3) return false;
  if (/^(trip|pickup|pick up|dropoff|drop off|away|verified|new rider|long trip|exclusive|upfront fare)$/i.test(t)) return false;
  if (TOTAL_WORDS.test(t) && t.split(/\s+/).length <= 2) return false;
  if (readOfferType(t) && t.split(/\s+/).length <= 3) return false;
  if (DELIVERY_NOISE_RE.test(t)) return false; // vc16: item counts and the incl.-tip note
  return /[A-Za-z\u00C0-\u024F\u0621-\u064A]{3,}/.test(t);
}

/** Area text displayed after a metric line, up to the next metric/button. */
function readAreaAfter(all: Line[], afterIdx: number, maxDy = 0.3): string | null {
  const anchor = all.find((l) => l.idx === afterIdx);
  if (!anchor) return null;
  const parts: string[] = [];
  for (const l of all) {
    if (l.idx <= afterIdx) continue;
    if (l.cy - anchor.cy > maxDy) break;
    if (lineMetric(l.text) || BUTTON_RE.test(l.text.trim())) break;
    if (isAreaLike(l.text)) {
      parts.push(l.text.replace(/\s*\[rider\]\s*/g, ' ').trim());
      if (parts.length === 2) break;
    } else if (parts.length > 0) {
      break;
    }
  }
  if (parts.length === 0) return null;
  // Second line only if it looks like a continuation (city/state or short locality).
  if (parts.length === 2 && !(parts[1].length <= 40 && /^[A-Z]/.test(parts[1]))) parts.pop();
  return parts.join(', ').replace(/\s+,/g, ',').replace(/,(?:\s*,)+/g, ',').slice(0, 160);
}

function inRegion(l: Line, r: Region) {
  return l.cy >= r.from && l.cy < r.to;
}

interface Extract {
  fare: number | null;
  surge: number | null;
  surgeIncluded: boolean;
  pickupMi: number | null;
  pickupMin: number | null;
  tripMi: number | null;
  tripMin: number | null;
  pickupArea: string | null;
  dropoffArea: string | null;
  riderRating: number | null;
  offerType: string | null;
  totalMi: number | null;
  totalMin: number | null;
}

const isTotalLine = (l: Line) => l.total;

function readTotal(lines: Line[]): Metric | null {
  for (const l of lines) {
    if (!isTotalLine(l)) continue;
    const m = lineMetric(l.text);
    if (m) return m;
  }
  return null;
}

function primaryRead(lines: Line[], tpl: CardTemplate): Extract {
  const header = lines.filter((l) => inRegion(l, tpl.header));
  const surge = readSurge(header);
  // A line that names the other leg ("… trip" in the pickup band) is never taken for this one.
  const saysTrip = (l: Line) => TRIP_WORDS.test(l.text) && !PICKUP_WORDS.test(l.text);
  const saysPickup = (l: Line) => PICKUP_WORDS.test(l.text) && !TRIP_WORDS.test(l.text);
  const pickupLine = lines.find(
    (l) => inRegion(l, tpl.pickup) && !isTotalLine(l) && !saysTrip(l) && metricPairs(l.text).length > 0
  );
  const tripLine = lines.find(
    (l) =>
      inRegion(l, tpl.trip) &&
      !isTotalLine(l) &&
      !saysPickup(l) &&
      metricPairs(l.text).length > 0 &&
      (!pickupLine || l.idx > pickupLine.idx)
  );
  const totalM = readTotal(lines);
  const pm = pickupLine ? metricPairs(pickupLine.text)[0] : null;
  const tm = tripLine ? metricPairs(tripLine.text)[0] : null;
  return {
    fare: readFare(header),
    surge: surge.value,
    surgeIncluded: surge.included,
    pickupMi: pm?.mi ?? null,
    pickupMin: pm?.min ?? null,
    tripMi: tm?.mi ?? null,
    tripMin: tm?.min ?? null,
    pickupArea: pickupLine ? readAreaAfter(lines, pickupLine.idx) : null,
    dropoffArea: tripLine ? readAreaAfter(lines, tripLine.idx) : null,
    riderRating: readRating(header),
    offerType: readOfferType(header.map((l) => l.text).join(' ')),
    totalMi: totalM?.mi ?? null,
    totalMin: totalM?.min ?? null,
  };
}

const PICKUP_WORDS = /\b(away|pickup|pick up|to pickup|to rider|abholung|recogida|prise en charge)\b|بعيد|على بعد|الالتقاط|التقاط|استلام/i;
const TRIP_WORDS = /\b(trip|ride|drop ?off|destination|fahrt|viaje|trajet|course)\b|رحلة|الرحلة|الوجهة|توصيل/i;

function fallbackRead(lines: Line[]): Extract {
  const surge = readSurge(lines);
  type Found = { line: Line; m: Metric; kind: 'pickup' | 'trip' | 'total' | 'unknown' };
  const found: Found[] = [];
  for (const l of lines) {
    for (const m of metricPairs(l.text)) {
      // The total line is checked first: it is the whole job and never a leg.
      const kind = l.total
        ? 'total'
        : PICKUP_WORDS.test(l.text)
          ? 'pickup'
          : TRIP_WORDS.test(l.text)
            ? 'trip'
            : 'unknown';
      found.push({ line: l, m, kind });
    }
  }
  let pickup = found.find((f) => f.kind === 'pickup') ?? null;
  let trip = found.find((f) => f.kind === 'trip') ?? null;
  const total = found.find((f) => f.kind === 'total') ?? null;
  const unknown = found.filter((f) => f.kind === 'unknown');
  if (!pickup && !trip && unknown.length >= 2) {
    pickup = unknown[0];
    trip = unknown[1];
  } else if (!pickup && unknown.length >= 1 && trip && unknown[0].line.idx < trip.line.idx) {
    pickup = unknown[0];
  } else if (!trip && unknown.length >= 1) {
    trip = unknown.find((u) => !pickup || u.line.idx > pickup.line.idx) ?? null;
  }

  let tripMi = trip?.m.mi ?? null;
  let tripMin = trip?.m.min ?? null;
  if (!trip && total && pickup) {
    // "Total 26 min (12.4 mi)" + pickup leg => trip = total - pickup
    tripMi = total.m.mi != null && pickup.m.mi != null ? Math.max(0, +(total.m.mi - pickup.m.mi).toFixed(1)) : null;
    tripMin = total.m.min != null && pickup.m.min != null ? Math.max(0, total.m.min - pickup.m.min) : null;
  }

  return {
    fare: readFare(lines),
    surge: surge.value,
    surgeIncluded: surge.included,
    pickupMi: pickup?.m.mi ?? null,
    pickupMin: pickup?.m.min ?? null,
    tripMi,
    tripMin,
    pickupArea: pickup ? readAreaAfter(lines, pickup.line.idx, 0.4) : null,
    dropoffArea: trip ? readAreaAfter(lines, trip.line.idx, 0.4) : total ? readAreaAfter(lines, total.line.idx, 0.4) : null,
    riderRating: readRating(lines),
    offerType: readOfferType(lines.map((l) => l.text).join(' ')),
    totalMi: total?.m.mi ?? null,
    totalMin: total?.m.min ?? null,
  };
}

/**
 * vc16: a delivery card shows the whole job as its only time + distance. When the card
 * has exactly one metric line and no "Total" line, that line is the total.
 */
function markDeliveryTotal(lines: Line[]): void {
  if (lines.some((l) => l.total && metricPairs(l.text).length > 0)) return;
  const metric = lines.filter((l) => metricPairs(l.text).length > 0);
  if (metric.length === 1) metric[0].total = true;
}

/**
 * vc16: time and distance on separate rows ("38 min" above "15.1 mi"), as delivery cards
 * can show them. Returns the pair when the card has no line with both, and exactly one
 * time-only line and one distance-only line within two rows of each other.
 */
function stackedMetric(lines: Line[]): { line: Line; m: Metric } | null {
  if (lines.some((l) => metricPairs(l.text).length > 0)) return null;
  const only = (want: 'min' | 'mi') =>
    lines.filter((l) => {
      const m = lineMetric(l.text);
      return m != null && (want === 'min' ? m.min != null && m.mi == null : m.mi != null && m.min == null);
    });
  const timeOnly = only('min');
  const distOnly = only('mi');
  if (timeOnly.length !== 1 || distOnly.length !== 1) return null;
  const t = timeOnly[0];
  const d = distOnly[0];
  if (Math.abs(t.idx - d.idx) > 2) return null;
  const min = lineMetric(t.text)?.min ?? null;
  const mi = lineMetric(d.text)?.mi ?? null;
  if (min == null || mi == null) return null;
  return { line: t.idx > d.idx ? t : d, m: { min, mi } };
}

/**
 * vc18: Uber's segment layout (Trip Radar and the standard request card).
 *
 *   $10.48
 *   32 min • 7.4 mi          <- header: the WHOLE job (total)
 *   11 min (2.7 mi)          <- segment 1: pickup
 *   Fashion Blvd …, Mclean
 *   21 mins (4.7 mi)         <- segment 2: trip
 *   Annandale Rd, Falls Church
 *
 * The header sits inside the pickup template band, so before vc18 it was only kept out of
 * the legs when the sum rule recognised it. When one read slipped (a dropped decimal
 * "74 mi", or the pickup segment unread) the header time became the pickup and the trip
 * was added on top of it.
 *
 * Rule (owner's order, vc18): Uber's aggregate header is NEVER an input to the math, whether
 * it is shown or not. The legs come from the segments and the app computes the totals
 * itself: total time = pickup time + trip time, total miles = pickup miles + trip miles.
 * The header is only recognised so that it can never be read as a leg. When a segment
 * cannot be read, that leg stays unread and the existing estimation rules apply (≈ hours,
 * "Pickup not read"); the header is not substituted.
 */
const SEGMENT_PAREN_RE = /\(\s*\d/;
const TRIP_RADAR_RE = /\btrip\s*radar\b/i;

interface SegmentLayout {
  header: Line | null;
  segments: Array<{ line: Line; m: { min: number; mi: number } }>;
}

function segmentLayout(lines: Line[], uberHeader = false): SegmentLayout | null {
  const segments: SegmentLayout['segments'] = [];
  for (const l of lines) {
    if (l.total) continue;
    const p = metricPairs(l.text)[0];
    if (p && p.min != null && p.mi != null && SEGMENT_PAREN_RE.test(l.text)) {
      let mi = p.mi;
      // vc19: Uber prints segment distances with one decimal ("(11.1 mi)"). A whole number
      // that is physically impossible for the segment's own time ("111 mi" in 44 min) lost
      // its decimal point in OCR: read it as tenths when that gives a believable speed.
      // Uses only the segment itself, never the header.
      const d = distTokens(l.text)[0];
      const noDecimal = d != null && !/\d[.,]\d/.test(l.text.slice(d.index));
      if (noDecimal && mi >= 10 && !plausible.speed(mi, p.min, 1, 85) && plausible.speed(mi / 10, p.min, 1, 85)) mi = r3(mi / 10);
      segments.push({ line: l, m: { min: p.min, mi } });
    }
  }
  // A line labelled "Total" on a ride card (one with segment legs) is Uber's aggregate too:
  // it is never an input either.
  const labelled = lines.find((l) => l.total && lineMetric(l.text));
  if (labelled) return segments.length > 0 ? { header: labelled, segments } : null;
  const tripRadar = TRIP_RADAR_RE.test(lines.map((l) => l.text).join('\n'));
  const firstSeg = segments.length ? segments[0].line.idx : Infinity;
  let header: Line | null = null;
  let hm: Metric | null = null;
  for (const l of lines) {
    if (l.idx >= firstSeg) break;
    if (SEGMENT_PAREN_RE.test(l.text) || PICKUP_WORDS.test(l.text) || TRIP_WORDS.test(l.text)) continue;
    if (timeTokens(l.text).length !== 1) continue;
    const m = lineMetric(l.text) ?? { min: timeTokens(l.text)[0].minutes, mi: null };
    if (m.min == null) continue;
    header = l;
    hm = m;
    break;
  }
  if (!header || !hm || hm.min == null) return tripRadar && segments.length > 0 ? { header: null, segments } : null;
  // vc19: an Uber card whose segments could not be read at all still has its aggregate
  // header ("50 min • 12.0 mi", time · distance, no brackets). It is never taken for a leg:
  // the card goes to the honest "couldn't read" path instead.
  if (segments.length === 0 && uberHeader && hm.mi != null && / · /.test(header.text)) {
    header.total = true;
    return { header, segments };
  }
  // Without the Trip Radar label: with both segments read, any time line above them can only
  // be the aggregate. With one segment, only a header longer than it is (so an unlabelled
  // pickup line above a lone trip segment is never mistaken for the aggregate).
  if (!tripRadar && segments.length !== 2) {
    if (segments.length === 0) return null;
    const longer = segments.every((sg) => hm!.min! > sg.m.min && (hm!.mi == null || hm!.mi >= sg.m.mi));
    if (!longer) return null;
  }
  // Marked so no read takes it as a leg. Its numbers are discarded in parseCard.
  header.total = true;
  return { header, segments };
}

/**
 * Finds the card's TOTAL line when OCR did not put the word "Total" on it (vc12 fix).
 *
 * The total line is the whole job (pickup + trip) exactly as the card shows it. If it is
 * mistaken for the pickup leg, the trip gets added on top of it a second time
 * ("22 min / 7.8 mi" total + "17 min (6.7 mi) trip" graded as 39 min / 14.5 mi).
 * A metric line is the total when:
 *   1. a line that only says "Total" sits right above it (or right below it), or
 *   2. it equals the sum of two other metric lines (pickup + trip), or
 *   3. the card also has a labelled pickup ("away") AND a labelled trip line, so this
 *      unlabelled line can only be the total, or
 *   4. it is the only other metric line, sits above a labelled trip line and is longer
 *      than that trip in both time and distance, with a believable pickup left over.
 * At most one line is marked. Lines already labelled "Total" are left as they are.
 */
function inferTotalLine(lines: Line[]): void {
  if (lines.some((l) => l.total && metricPairs(l.text).length > 0)) return;
  type M = { line: Line; min: number; mi: number };
  const metrics: M[] = [];
  for (const l of lines) {
    const p = metricPairs(l.text)[0];
    if (p && p.min != null && p.mi != null) metrics.push({ line: l, min: p.min, mi: p.mi });
  }
  if (metrics.length < 2) return;
  const mark = (m: M) => {
    m.line.total = true;
  };
  const says = (re: RegExp, m: M) => re.test(m.line.text);
  const unlabelled = (m: M) => !says(PICKUP_WORDS, m) && !says(TRIP_WORDS, m);

  // 1) "Total" printed as its own line next to the numbers.
  for (const label of lines) {
    if (!TOTAL_WORDS.test(label.text) || metricPairs(label.text).length > 0) continue;
    if (label.text.trim().split(/\s+/).length > 3) continue;
    const next = metrics.find((m) => m.line.idx === label.idx + 1);
    const prev = metrics.find((m) => m.line.idx === label.idx - 1);
    const hit = (next && unlabelled(next) ? next : null) ?? (prev && unlabelled(prev) ? prev : null) ?? next ?? null;
    if (hit) return mark(hit);
  }

  // 2) One line is the sum of two others.
  const sumMatch = (c: M, a: M, b: M) =>
    Math.abs(c.min - (a.min + b.min)) <= 1 && Math.abs(c.mi - (a.mi + b.mi)) <= Math.max(0.15, 0.02 * c.mi);
  if (metrics.length >= 3) {
    for (const c of metrics) {
      const others = metrics.filter((m) => m !== c);
      for (let i = 0; i < others.length; i++) {
        for (let j = i + 1; j < others.length; j++) {
          if (sumMatch(c, others[i], others[j])) return mark(c);
        }
      }
    }
  }

  const free = metrics.filter(unlabelled);
  const pickups = metrics.filter((m) => says(PICKUP_WORDS, m) && !says(TRIP_WORDS, m));
  const trips = metrics.filter((m) => says(TRIP_WORDS, m) && !says(PICKUP_WORDS, m));

  // 3) Both legs are labelled; the remaining unlabelled line is the total.
  if (pickups.length >= 1 && trips.length >= 1 && free.length === 1) {
    const u = free[0];
    if (u.min >= trips[0].min && u.mi >= trips[0].mi) return mark(u);
  }

  // 4) Total + labelled trip only: the unlabelled line above the trip is longer than it.
  if (metrics.length === 2 && free.length === 1 && trips.length === 1) {
    const u = free[0];
    const t = trips[0];
    const leftMin = u.min - t.min;
    const leftMi = u.mi - t.mi;
    if (
      u.line.idx < t.line.idx &&
      leftMin > 0 &&
      leftMi > 0 &&
      plausible.pickupMin(leftMin) &&
      plausible.pickupMi(leftMi) &&
      plausible.speed(leftMi, leftMin, 1, 75)
    ) {
      return mark(u);
    }
  }
}

// ---------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------

export interface ParseOptions {
  /** Words that must never be stripped as names (zone keywords). */
  safeWords?: Iterable<string>;
  /** What a bare "$" means on this driver's cards (home market's dollar). Default USD. */
  dollarCurrency?: CurrencyCode;
}

/**
 * vc19: OCR (ML Kit) sometimes returns one printed row as two lines when there is a gap
 * in it: "44 mins" and "(11.1 mi)". The native detector already treats such a pair as one
 * metric; the parser now joins them back into "44 mins (11.1 mi)" so the segment is read.
 * Only a time-only piece and a distance-only piece on the SAME row (vertical centres
 * within 60 % of the taller box), left to right, are joined. Rows from plain text never
 * share a row, so this only ever applies to real on-screen geometry.
 */
function joinRowFragments(rows: CardInput['lines']): CardInput['lines'] {
  const kind = (t: string): 'time' | 'dist' | null => {
    const s = normalizeLine(t);
    const tt = timeTokens(s).length;
    const dd = distTokens(s).length;
    if (tt === 1 && dd === 0) return 'time';
    if (dd === 1 && tt === 0) return 'dist';
    return null;
  };
  const out = rows.map((l) => ({ ...l }));
  const used = new Set<number>();
  for (let i = 0; i < out.length; i++) {
    if (used.has(i) || kind(out[i].text) !== 'time') continue;
    const a = out[i];
    const cy = a.y + a.h / 2;
    let best = -1;
    for (let j = 0; j < out.length; j++) {
      if (j === i || used.has(j) || kind(out[j].text) !== 'dist') continue;
      const b = out[j];
      const tol = 0.6 * Math.max(a.h, b.h);
      if (Math.abs(b.y + b.h / 2 - cy) > tol || b.x <= a.x) continue;
      if (best < 0 || b.x < out[best].x) best = j;
    }
    if (best < 0) continue;
    const b = out[best];
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    out[i] = { ...a, text: `${a.text.trim()} ${b.text.trim()}`, x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
    used.add(best);
  }
  return out.filter((_, k) => !used.has(k));
}

/** vc20: the reason shown when a card's structure is not a complete, consistent offer. */
export const CANT_READ = "Can't read this card";

/**
 * vc20: words that only appear on RideOffer's own verdict card (overlay, in-app panel, or a
 * screenshot of either). Never part of a driver app's offer.
 */
const OWN_CARD_RE = new RegExp(
  [
    String.raw`\b(?:gross|net)\s*\/\s*(?:hour|mile|km)\b`,
    String.raw`^total (?:distance|time)\b`,
    String.raw`^car cost\b`,
    String.raw`wear & expenses`,
    String.raw`^default rate \$`,
    String.raw`^your (?:real )?rate\b`,
    String.raw`^pickup not read$`,
    String.raw`is under your \$\d+\/hr`,
    String.raw`^clears (?:your )?\$\d+\/hr`,
    String.raw`^fair ride:`,
    String.raw`^net = after`,
    String.raw`^(?:≈)?\$?\d+(?:\.\d+)?\/hr$`,
    String.raw`^\d+¢\/(?:mi|km)$`,
  ].join('|'),
  'i'
);

/**
 * vc20: the card's two ADDRESS ROWS (pickup row, then dropoff row), the only lines a ride is
 * graded on. A row has a time and a distance and is either
 *   - Uber's segment form "N min (X mi)", or labelled as a leg ("away", "trip", "pickup"…),
 *   - or (not on Uber, which always uses the segment form) directly followed by an address.
 * Uber's header "38 min • 18.2 mi" is none of these. A row equal to the sum of two others is
 * a total line and is dropped. The caller requires exactly two rows.
 */
function addressRows(lines: Line[], platform: string): Array<{ line: Line; m: { min: number; mi: number } }> {
  const rows: Array<{ line: Line; m: { min: number; mi: number } }> = [];
  for (const l of lines) {
    if (l.total) continue;
    const pairs = metricPairs(l.text);
    if (pairs.length !== 1) continue;
    const p = pairs[0];
    if (p.min == null || p.mi == null) continue;
    const segment = SEGMENT_PAREN_RE.test(l.text);
    const labelled = PICKUP_WORDS.test(l.text) || TRIP_WORDS.test(l.text);
    let row = segment || labelled;
    if (!row && platform !== 'uber') {
      for (const n of lines) {
        if (n.idx <= l.idx) continue;
        if (MULTISTOP_RE.test(n.text) && n.text.split(/\s+/).length <= 4) continue;
        row = !lineMetric(n.text) && isAreaLike(n.text);
        break;
      }
    }
    if (!row) continue;
    let mi = p.mi;
    // Segment distance that lost its decimal point (vc19 rule, from the row's own time).
    const d = distTokens(l.text)[0];
    const noDecimal = d != null && !/\d[.,]\d/.test(l.text.slice(d.index));
    if (segment && noDecimal && mi >= 10 && !plausible.speed(mi, p.min, 1, 85) && plausible.speed(mi / 10, p.min, 1, 85)) mi = r3(mi / 10);
    rows.push({ line: l, m: { min: p.min, mi } });
  }
  if (rows.length < 3) return rows;
  const near = (x: number, y: number, tol: number) => Math.abs(x - y) <= tol;
  return rows.filter((r) =>
    !rows.some((a) => a !== r && rows.some((b) => b !== r && b !== a && near(a.m.min + b.m.min, r.m.min, 1) && near(a.m.mi + b.m.mi, r.m.mi, 0.15)))
  );
}

export function parseCard(input: CardInput, opts?: ParseOptions): ParsedOffer {
  // Lines: prefer boxed lines from native; fall back to plain text with synthetic geometry.
  let raw = input.lines.length > 0 ? input.lines : textToLines(input.text);
  raw = joinRowFragments([...raw].sort((a, b) => a.y - b.y || a.x - b.x));
  // vc20: never read RideOffer's own verdict card (a stale overlay frame, or a screenshot /
  // thumbnail of one inside another app). Its lines are dropped; two or more of them mean
  // the screen shows our card, so nothing on it can be trusted as an offer.
  const ownLines = raw.filter((l) => OWN_CARD_RE.test(normalizeLine(l.text)));
  if (ownLines.length > 0) raw = raw.filter((l) => !OWN_CARD_RE.test(normalizeLine(l.text)));
  const ownCard = ownLines.length >= 2;

  // Privacy first: strip rider names before anything is parsed or kept.
  const sanitized = sanitizeLines(
    raw.map((l) => normalizeLine(l.text)),
    { safeWords: opts?.safeWords }
  ).lines;

  const lines: Line[] = raw.map((l, idx) => ({
    idx,
    text: sanitized[idx],
    x: l.x,
    y: l.y,
    h: l.h,
    cy: l.y + l.h / 2,
    total: TOTAL_WORDS.test(sanitized[idx]),
  }));
  // vc16: delivery / catering offers show only the whole job.
  const delivery = DELIVERY_RE.test(lines.map((l) => l.text).join('\n'));
  if (delivery) markDeliveryTotal(lines);
  const stacked = delivery ? stackedMetric(lines) : null;
  const layout = delivery ? null : segmentLayout(lines, detectPlatform(lines.map((l) => l.text).join('\n')) === 'uber');
  inferTotalLine(lines);
  const fullText = lines.map((l) => l.text).join('\n');
  dollarCurrency = opts?.dollarCurrency ?? 'USD';
  const currency = detectCurrency(
    lines.map((l) => l.text),
    dollarCurrency
  );
  const distanceUnit = detectUnit(fullText);
  const platform = detectPlatform(fullText);
  const tpl = TEMPLATES[platform];

  const p = primaryRead(lines, tpl);
  const fb = fallbackRead(lines);
  const fallbackFields: OfferField[] = [];

  const pick = <K extends keyof Extract>(
    field: OfferField,
    key: K,
    ok: (v: Extract[K]) => boolean
  ): Extract[K] => {
    if (ok(p[key])) return p[key];
    if (ok(fb[key])) {
      fallbackFields.push(field);
      return fb[key];
    }
    return null as Extract[K];
  };

  // Pair-level checks: a pickup/trip read must also have a believable speed.
  const pickupSpeedOk = plausible.speed(p.pickupMi, p.pickupMin, 1, 75);
  if (!pickupSpeedOk) {
    p.pickupMi = null;
    p.pickupMin = null;
  }
  const tripSpeedOk = plausible.speed(p.tripMi, p.tripMin, 3, 85);
  if (!tripSpeedOk) {
    p.tripMi = null;
    p.tripMin = null;
  }
  if (!plausible.speed(fb.tripMi, fb.tripMin, 3, 85)) {
    fb.tripMi = null;
    fb.tripMin = null;
  }

  const fare = pick('fare', 'fare', (v) => plausible.fare(v as number | null, currency));
  const surge = pick('surge', 'surge', (v) => plausible.surge(v as number | null, currency));
  const surgeIncluded = surge == null ? false : fallbackFields.includes('surge') ? fb.surgeIncluded : p.surgeIncluded;
  let pickupMi = pick('pickupMi', 'pickupMi', (v) => plausible.pickupMi(v as number | null));
  let pickupMin = pick('pickupMin', 'pickupMin', (v) => plausible.pickupMin(v as number | null));
  let tripMi = pick('tripMi', 'tripMi', (v) => plausible.tripMi(v as number | null));
  let tripMin = pick('tripMin', 'tripMin', (v) => plausible.tripMin(v as number | null));
  let totalMi = pick('totalMi', 'totalMi', (v) => plausible.tripMi(v as number | null));
  let totalMin = pick('totalMin', 'totalMin', (v) => plausible.tripMin(v as number | null));
  // vc16: delivery card with time and distance on separate rows.
  if (stacked && totalMi == null && totalMin == null && plausible.tripMi(stacked.m.mi) && plausible.tripMin(stacked.m.min)) {
    totalMi = stacked.m.mi;
    totalMin = stacked.m.min;
    fallbackFields.push('totalMi', 'totalMin');
  }

  // A card "Total" line fills in a leg that could not be read: leg = total − other leg.
  const fill = (field: OfferField, total: number | null, other: number | null, ok: (v: number) => boolean, dp: number) => {
    if (total == null || other == null || total <= other) return null;
    const v = Math.round((total - other) * 10 ** dp) / 10 ** dp;
    if (!ok(v)) return null;
    if (!fallbackFields.includes(field)) fallbackFields.push(field);
    return v;
  };
  // vc18: segment layout. Legs come only from the segments; totals are computed here as
  // their sums. Uber's aggregate header is never an input, present or not.
  let segPickupLine: Line | null = null;
  let segTripLine: Line | null = null;
  if (layout) {
    const okPickup = (m: { min: number; mi: number }) =>
      plausible.pickupMin(m.min) && plausible.pickupMi(m.mi) && plausible.speed(m.mi, m.min, 1, 75);
    const okTrip = (m: { min: number; mi: number }) =>
      plausible.tripMin(m.min) && plausible.tripMi(m.mi) && plausible.speed(m.mi, m.min, 3, 85);
    const segs = layout.segments;
    let pu: (typeof segs)[number] | null = null;
    let tr: (typeof segs)[number] | null = null;
    if (segs.length === 2) {
      pu = segs[0];
      tr = segs[1];
    } else if (segs.length === 1) {
      // One segment read: it is the trip when an address sits above it (the pickup's), else the pickup.
      const s0 = segs[0];
      const from = layout.header ? layout.header.idx : -1;
      const addrAbove = lines.some((l) => l.idx > from && l.idx < s0.line.idx && isAreaLike(l.text) && !readOfferType(l.text) && !TRIP_RADAR_RE.test(l.text));
      if (addrAbove) tr = s0;
      else pu = s0;
    }
    if (segs.length === 1 || segs.length === 2) {
      pickupMin = pu && okPickup(pu.m) ? pu.m.min : null;
      pickupMi = pu && okPickup(pu.m) ? pu.m.mi : null;
      tripMin = tr && okTrip(tr.m) ? tr.m.min : null;
      tripMi = tr && okTrip(tr.m) ? tr.m.mi : null;
      segPickupLine = pickupMin != null ? pu!.line : null;
      segTripLine = tripMin != null ? tr!.line : null;
    }
    // Computed totals only. A missing leg leaves the total unset (never the header's figure),
    // so grading sums the legs it has and the existing ≈ rules mark the estimate.
    totalMin = pickupMin != null && tripMin != null ? pickupMin + tripMin : null;
    totalMi = pickupMi != null && tripMi != null ? r3(pickupMi + tripMi) : null;
  }
  if (!layout) {
    if (tripMi == null) tripMi = fill('tripMi', totalMi, pickupMi, (v) => plausible.tripMi(v), 3);
    if (tripMin == null) tripMin = fill('tripMin', totalMin, pickupMin, (v) => plausible.tripMin(v), 0);
    if (pickupMi == null) pickupMi = fill('pickupMi', totalMi, tripMi, (v) => plausible.pickupMi(v), 3);
    if (pickupMin == null) pickupMin = fill('pickupMin', totalMin, tripMin, (v) => plausible.pickupMin(v), 0);
  }
  let pickupArea = pick('pickupArea', 'pickupArea', (v) => typeof v === 'string' && v.length >= 3);
  let dropoffArea = pick('dropoffArea', 'dropoffArea', (v) => typeof v === 'string' && v.length >= 3);
  if (layout) {
    // vc18: areas follow the segment they are printed under.
    if (segPickupLine) pickupArea = readAreaAfter(lines, segPickupLine.idx) ?? pickupArea;
    // Pickup segment unread: the address printed between the header and the trip segment is the pickup's.
    else if (segTripLine) pickupArea = layout.header ? readAreaAfter(lines, layout.header.idx, 0.45) : null;
    if (segTripLine) dropoffArea = readAreaAfter(lines, segTripLine.idx) ?? dropoffArea;
    else if (segPickupLine) dropoffArea = null;
  }
  if (delivery && pickupMi == null && pickupMin == null && tripMi == null && tripMin == null) {
    // vc16: the place on a delivery card (after the total) is the restaurant: the pickup.
    // The customer's address is not shown before accepting, so there is no dropoff zone.
    if (pickupArea == null && dropoffArea != null) pickupArea = dropoffArea;
    else if (pickupArea == null && stacked) pickupArea = readAreaAfter(lines, stacked.line.idx, 0.4);
    dropoffArea = null;
  }
  // vc20: ride cards are graded ONLY from their two address rows (see addressRows). A line
  // equal to their sum is the card's total and is ignored; anything other than exactly two
  // rows, a missing fare, or our own card on screen → "Can't read this card".
  let unreadable: string | null = null;
  if (!delivery) {
    const rows = addressRows(lines, platform);
    if (ownCard || fare == null || rows.length !== 2) {
      unreadable = CANT_READ;
    } else {
      const [a, b] = rows;
      const swap = TRIP_WORDS.test(a.line.text) && !PICKUP_WORDS.test(a.line.text) && PICKUP_WORDS.test(b.line.text);
      const [pu, tr] = swap ? [b, a] : [a, b];
      const okPu = plausible.pickupMin(pu.m.min) && plausible.pickupMi(pu.m.mi) && plausible.speed(pu.m.mi, pu.m.min, 1, 75);
      const okTr = plausible.tripMin(tr.m.min) && plausible.tripMi(tr.m.mi) && plausible.speed(tr.m.mi, tr.m.min, 3, 85);
      if (!okPu || !okTr) {
        unreadable = CANT_READ;
      } else {
        pickupMin = pu.m.min;
        pickupMi = pu.m.mi;
        tripMin = tr.m.min;
        tripMi = tr.m.mi;
        // Totals are the app's own sum. A total read from the card is kept only when it
        // agrees (it is never an input), otherwise replaced by the sum.
        const sumMin = pickupMin + tripMin;
        const sumMi = r3(pickupMi + tripMi);
        if (layout || (totalMin != null && Math.abs(totalMin - sumMin) > 0.5) || (totalMi != null && Math.abs(totalMi - sumMi) > 0.05)) {
          totalMin = sumMin;
          totalMi = sumMi;
        }
        pickupArea = readAreaAfter(lines, pu.line.idx) ?? pickupArea;
        dropoffArea = readAreaAfter(lines, tr.line.idx) ?? dropoffArea;
      }
    }
    if (unreadable) {
      pickupMin = pickupMi = tripMin = tripMi = totalMin = totalMi = null;
    }
  }
  const riderRating = pick('riderRating', 'riderRating', (v) => plausible.rating(v as number | null));
  const offerType = pick('offerType', 'offerType', (v) => typeof v === 'string' && v.length > 0);

  const ms = fullText.match(MULTISTOP_RE);
  const multiStop = !!ms;
  const countMatch = fullText.match(/\b(\d)\s*(?:extra\s+|additional\s+)?stops?\b/i);
  const stopCount = multiStop ? (countMatch ? parseInt(countMatch[1], 10) : 1) : null;

  // Confidence: weighted coverage of the fields grading depends on, discounted for
  // fallback reads and for the lower-quality full-frame pass.
  const weights: Array<[unknown, number]> = [
    [fare, 0.3],
    [tripMi, 0.15],
    [tripMin, 0.15],
    [pickupMi, 0.1],
    [pickupMin, 0.1],
    [dropoffArea, 0.1],
    [platform !== 'unknown' ? platform : null, 0.05],
    [offerType, 0.05],
  ];
  let confidence = weights.reduce((acc, [v, w]) => acc + (v != null ? w : 0), 0);
  const coreFallbacks = fallbackFields.filter(
    (f) => f !== 'riderRating' && f !== 'offerType' && f !== 'surge' && f !== 'totalMi' && f !== 'totalMin'
  ).length;
  confidence *= Math.max(0.5, 1 - 0.08 * coreFallbacks);
  if (input.pass === 'frame') confidence *= 0.9;
  confidence = Math.round(Math.min(1, Math.max(0, confidence)) * 100) / 100;

  return {
    platform,
    fare,
    surge,
    surgeIncluded,
    pickupMi,
    pickupMin,
    tripMi,
    tripMin,
    totalMi,
    totalMin,
    pickupArea,
    dropoffArea,
    riderRating,
    offerType,
    currency,
    distanceUnit,
    multiStop,
    stopCount,
    readPath: fallbackFields.length > 0 ? 'fallback' : 'primary',
    fallbackFields,
    confidence,
    rawText: fullText,
    unreadable,
  };
}

/** Builds evenly spaced pseudo-boxes from plain text (used for tests / simulated offers). */
export function textToLines(text: string): CardInput['lines'] {
  const rows = text.split(/\r?\n/).map((t) => t.trim()).filter(Boolean);
  const n = Math.max(rows.length, 1);
  return rows.map((t, i) => ({ text: t, x: 0.05, y: i / n, w: 0.9, h: 0.8 / n }));
}
