/**
 * vc14 — Real Cost Engine (محرك التكلفة الحقيقية).
 *
 * Learns the driver's real car cost per mile from what he logs, and falls back to the
 * fixed default (Settings → car cost per mile, 0.30 out of the box) when he logs nothing.
 *
 *   fuel/mi       = Σ gas spent ÷ Σ miles driven, over every logged day
 *   per-mile cost = amount ÷ interval miles                 (oil $85 every 5,000 mi)
 *   per-time cost = amount ÷ miles driven in that period    (insurance $180 / month)
 *                   miles in the period = average miles/day × days in the period, where
 *                   miles/day comes from the daily log once it spans ENOUGH_HISTORY_DAYS,
 *                   and from the driver's stated typical weekly miles before that.
 *   real cost/mi  = fuel/mi + Σ expense components
 *
 * Fallback rule (the owner's exact condition):
 *   - nothing logged and no expenses → the fixed default, unchanged (source "default");
 *   - partial data → use what was entered, the default only for the missing piece, and
 *     say so (source "partial"). The default is split into a gas piece and a wear piece
 *     (DEFAULT_FUEL_SHARE) so that a missing piece can be filled from it.
 *
 * Pure TypeScript, no React Native: unit-tested in plain Node. All amounts are in the
 * home market's currency; all distances are MILES (the UI converts km markets).
 */

export type ExpenseCategory = 'oil' | 'tires' | 'brakes' | 'insurance' | 'registration' | 'other';
export type TimeUnit = 'day' | 'week' | 'month' | 'year';

export type Recurrence =
  | { kind: 'miles'; everyMiles: number }
  | { kind: 'time'; every: number; unit: TimeUnit };

/** One day of driving, as the driver logged it. `day` is a local calendar date, YYYY-MM-DD. */
export interface DailyLogEntry {
  id: number;
  day: string;
  miles: number;
  /** Gas money spent that day (0 on a day without a fill-up). */
  gas: number;
  gallons?: number | null;
  pricePerGallon?: number | null;
  /** Optional: rides completed that day (for the weekly summary). */
  trips?: number | null;
}

/** A recurring car expense: an amount that repeats every N miles or every N days/weeks/months/years. */
export interface ExpenseEntry {
  id: number;
  name: string;
  category: ExpenseCategory;
  amount: number;
  recurrence: Recurrence;
  /** Optional date last paid, YYYY-MM-DD (informational). */
  paidOn?: string | null;
  /** Optional receipt photo, a file:// URI inside the app's private storage. */
  receiptUri?: string | null;
}

export interface CostProfile {
  /** "About how many miles do you drive in a typical week?" Asked once; null until answered. */
  typicalWeeklyMiles: number | null;
}

export type ExpenseBasis = 'miles' | 'log' | 'weekly';

export interface ExpensePart {
  id: number;
  name: string;
  perMile: number;
  basis: ExpenseBasis;
}

export interface SkippedExpense {
  id: number;
  name: string;
  why: 'needs_mileage' | 'invalid';
}

export type CostSource = 'default' | 'real' | 'partial';

export interface CostBasis {
  source: CostSource;
  /** The rate that replaces the fixed default in NET = gross − miles × rate. */
  perMile: number;
  fuelPerMile: number;
  wearPerMile: number;
  fuelFrom: 'log' | 'default';
  wearFrom: 'expenses' | 'default';
  /** Distinct calendar days in the log (the sample size shown on the card). */
  loggedDays: number;
  loggedMiles: number;
  loggedGas: number;
  /** Average miles per calendar day used for time-based expenses, or null. */
  milesPerDay: number | null;
  milesPerDayFrom: 'log' | 'weekly' | null;
  parts: ExpensePart[];
  skipped: SkippedExpense[];
  /** The fixed default it falls back to (per mile). */
  defaultPerMile: number;
}

/**
 * Share of the fixed default that is fuel. From the default's own derivation
 * (config/defaults.ts): fuel ≈ $0.10 of the $0.30; tires, maintenance and wear ≈ $0.20.
 */
export const DEFAULT_FUEL_SHARE = 1 / 3;

/** The daily log must span this many calendar days before it replaces the stated weekly miles. */
export const ENOUGH_HISTORY_DAYS = 14;

/** Days per period for time-based expenses. A month is 30 days (the spec's fixture: $180/mo at 1,500 mi/mo = $0.120/mi). */
export const DAYS_PER: Record<TimeUnit, number> = { day: 1, week: 7, month: 30, year: 365 };

export const MAX_DAY_MILES = 2000;
export const MAX_AMOUNT = 100_000;

const r4 = (n: number) => Math.round(n * 10_000) / 10_000;
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** YYYY-MM-DD → whole days since the epoch (calendar arithmetic, no time zones). */
export function dayNumber(day: string): number | null {
  const m = DAY_RE.exec(day);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(t) ? Math.round(t / 86_400_000) : null;
}

/** Local calendar date of a timestamp as YYYY-MM-DD. */
export function toDay(ts: number): string {
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export function isValidLog(e: Pick<DailyLogEntry, 'day' | 'miles' | 'gas'>): boolean {
  return (
    dayNumber(e.day) != null &&
    finite(e.miles) &&
    e.miles > 0 &&
    e.miles <= MAX_DAY_MILES &&
    finite(e.gas) &&
    e.gas >= 0 &&
    e.gas <= MAX_AMOUNT
  );
}

export function isValidExpense(e: Pick<ExpenseEntry, 'amount' | 'recurrence'>): boolean {
  if (!finite(e.amount) || !(e.amount > 0) || e.amount > MAX_AMOUNT) return false;
  const r = e.recurrence;
  if (!r) return false;
  if (r.kind === 'miles') return finite(r.everyMiles) && r.everyMiles >= 1;
  return finite(r.every) && r.every >= 1 && r.unit in DAYS_PER;
}

/** Calendar days from the first to the last logged day, inclusive (0 with no logs). */
export function logSpanDays(logs: Array<Pick<DailyLogEntry, 'day'>>): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (const l of logs) {
    const n = dayNumber(l.day);
    if (n == null) continue;
    lo = Math.min(lo, n);
    hi = Math.max(hi, n);
  }
  return Number.isFinite(lo) ? hi - lo + 1 : 0;
}

/** The fixed default as a cost basis (what vc13 always used). */
export function defaultBasis(defaultPerMile: number): CostBasis {
  return {
    source: 'default',
    perMile: defaultPerMile,
    fuelPerMile: r4(defaultPerMile * DEFAULT_FUEL_SHARE),
    wearPerMile: r4(defaultPerMile - r4(defaultPerMile * DEFAULT_FUEL_SHARE)),
    fuelFrom: 'default',
    wearFrom: 'default',
    loggedDays: 0,
    loggedMiles: 0,
    loggedGas: 0,
    milesPerDay: null,
    milesPerDayFrom: null,
    parts: [],
    skipped: [],
    defaultPerMile,
  };
}

/**
 * The engine. `defaultPerMile` is the driver's fixed car-cost setting for his home market
 * (per mile). Returns the default basis, unchanged, when nothing usable was entered.
 */
export function computeCostBasis(
  logs: DailyLogEntry[],
  expenses: ExpenseEntry[],
  profile: CostProfile,
  defaultPerMile: number
): CostBasis {
  const valid = logs.filter(isValidLog);
  const loggedMiles = valid.reduce((a, l) => a + l.miles, 0);
  const loggedGas = valid.reduce((a, l) => a + l.gas, 0);
  const loggedDays = new Set(valid.map((l) => l.day)).size;
  const span = logSpanDays(valid);

  // Miles per calendar day, for time-based expenses.
  let milesPerDay: number | null = null;
  let milesPerDayFrom: CostBasis['milesPerDayFrom'] = null;
  const weekly = profile.typicalWeeklyMiles;
  if (span >= ENOUGH_HISTORY_DAYS && loggedMiles > 0) {
    milesPerDay = loggedMiles / span;
    milesPerDayFrom = 'log';
  } else if (finite(weekly) && weekly > 0) {
    milesPerDay = weekly / 7;
    milesPerDayFrom = 'weekly';
  }

  const parts: ExpensePart[] = [];
  const skipped: SkippedExpense[] = [];
  for (const e of expenses) {
    if (!isValidExpense(e)) {
      skipped.push({ id: e.id, name: e.name, why: 'invalid' });
      continue;
    }
    const r = e.recurrence;
    if (r.kind === 'miles') {
      parts.push({ id: e.id, name: e.name, perMile: e.amount / r.everyMiles, basis: 'miles' });
    } else if (milesPerDay != null && milesPerDay > 0) {
      const milesInPeriod = milesPerDay * r.every * DAYS_PER[r.unit];
      parts.push({ id: e.id, name: e.name, perMile: e.amount / milesInPeriod, basis: milesPerDayFrom as ExpenseBasis });
    } else {
      skipped.push({ id: e.id, name: e.name, why: 'needs_mileage' });
    }
  }

  const fuelFromLog = loggedMiles > 0 && loggedGas > 0;
  const wearFromExpenses = parts.length > 0;
  if (!fuelFromLog && !wearFromExpenses) {
    // Andrew's condition: no usable data → the fixed default, exactly as before.
    return { ...defaultBasis(defaultPerMile), loggedDays, loggedMiles: r4(loggedMiles), loggedGas: r4(loggedGas), skipped };
  }

  const def = defaultBasis(defaultPerMile);
  const fuelPerMile = fuelFromLog ? r4(loggedGas / loggedMiles) : def.fuelPerMile;
  const wearPerMile = wearFromExpenses ? r4(parts.reduce((a, p) => a + p.perMile, 0)) : def.wearPerMile;
  const complete = fuelFromLog && wearFromExpenses && skipped.length === 0;
  return {
    source: complete ? 'real' : 'partial',
    perMile: r4(fuelPerMile + wearPerMile),
    fuelPerMile,
    wearPerMile,
    fuelFrom: fuelFromLog ? 'log' : 'default',
    wearFrom: wearFromExpenses ? 'expenses' : 'default',
    loggedDays,
    loggedMiles: r4(loggedMiles),
    loggedGas: r4(loggedGas),
    milesPerDay: milesPerDay == null ? null : r4(milesPerDay),
    milesPerDayFrom,
    parts: parts.map((p) => ({ ...p, perMile: r4(p.perMile) })),
    skipped,
    defaultPerMile,
  };
}

// ---------------------------------------------------------------------------------------
// This request's cost, split for the verdict card
// ---------------------------------------------------------------------------------------

export interface RequestCost {
  gas: number;
  wear: number;
  total: number;
}

/**
 * Splits the graded cost of one request into gas and wear & expenses. `total` is the
 * engine's own (rounded) cost, so gas + wear always add up to exactly what NET used.
 */
export function requestCost(totalCost: number, basis: CostBasis): RequestCost {
  const share = basis.perMile > 0 ? basis.fuelPerMile / basis.perMile : 0;
  const gas = Math.round(totalCost * share * 100) / 100;
  const wear = Math.round((totalCost - gas) * 100) / 100;
  return { gas, wear, total: totalCost };
}

// ---------------------------------------------------------------------------------------
// Summaries (daily log header, weekly rollup, week / month / year report)
// ---------------------------------------------------------------------------------------

export interface PeriodSummary {
  from: string;
  to: string;
  days: number;
  miles: number;
  gas: number;
  trips: number;
  /** Logged expenses spread over this period's miles (null when no expense could be converted). */
  expenses: number | null;
  /** (gas + expenses) ÷ miles for this period, or null without gas data. */
  realPerMile: number | null;
}

export type PeriodKind = 'week' | 'month' | 'year';

/** [from, to] (inclusive YYYY-MM-DD) of the week (Monday start, like Uber's pay week), month or year containing `day`. */
export function periodRange(kind: PeriodKind, day: string): { from: string; to: string } {
  const m = DAY_RE.exec(day);
  if (!m) throw new Error(`bad day ${day}`);
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  if (kind === 'year') return { from: `${y}-01-01`, to: `${y}-12-31` };
  if (kind === 'month') return { from: iso(Date.UTC(y, mo, 1)), to: iso(Date.UTC(y, mo + 1, 0)) };
  const t = Date.UTC(y, mo, d);
  const dow = (new Date(t).getUTCDay() + 6) % 7; // Monday = 0
  const start = t - dow * 86_400_000;
  return { from: iso(start), to: iso(start + 6 * 86_400_000) };
}

export function summarizePeriod(logs: DailyLogEntry[], basis: CostBasis, from: string, to: string): PeriodSummary {
  const lo = dayNumber(from) ?? -Infinity;
  const hi = dayNumber(to) ?? Infinity;
  const inRange = logs.filter((l) => {
    const n = dayNumber(l.day);
    return isValidLog(l) && n != null && n >= lo && n <= hi;
  });
  const miles = inRange.reduce((a, l) => a + l.miles, 0);
  const gas = inRange.reduce((a, l) => a + l.gas, 0);
  const trips = inRange.reduce((a, l) => a + (finite(l.trips) && l.trips > 0 ? l.trips : 0), 0);
  const expenses = basis.wearFrom === 'expenses' ? Math.round(basis.wearPerMile * miles * 100) / 100 : null;
  return {
    from,
    to,
    days: new Set(inRange.map((l) => l.day)).size,
    miles: Math.round(miles * 10) / 10,
    gas: Math.round(gas * 100) / 100,
    trips,
    expenses,
    realPerMile: miles > 0 && gas > 0 ? r4((gas + (expenses ?? 0)) / miles) : null,
  };
}

/** Per-mile value of one expense on its own (for the expenses list). */
export function expensePerMile(e: ExpenseEntry, basis: CostBasis): number | null {
  const p = basis.parts.find((x) => x.id === e.id);
  return p ? p.perMile : null;
}
