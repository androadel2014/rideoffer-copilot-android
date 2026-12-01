import { requestCost, type CostBasis } from '../engine/costEngine';
import { money } from '../engine/grading';
import { ratePerUnit, US_FORMAT, type MoneyFormat } from '../engine/market';
import type { GradeResult } from '../engine/types';

/**
 * vc14: the cost lines on the verdict card (display only; NET and the verdict come from
 * the grading engine, which used `basis.perMile` as its car cost).
 *
 *   costLine:  "gas ≈ $3.12 · wear & expenses ≈ $5.40 · total cost $8.52"
 *   rateBadge: "Your real rate $0.27/mi (from 23 logged days)"
 *              "Default rate $0.30/mi (log your days to make it real)"
 *              "Your rate $0.31/mi: gas from 3 logged days, wear is the default"
 */
export interface CostCardFields {
  costLine: string;
  rateBadge: string;
  /** Which rate was used, for styling: real | partial | default. */
  rateSource: CostBasis['source'];
}

const days = (n: number) => `${n} logged day${n === 1 ? '' : 's'}`;

export function rateText(basis: CostBasis, fmt: MoneyFormat = US_FORMAT): string {
  const unit = fmt.unit === 'km' ? 'km' : 'mi';
  return `${money(ratePerUnit(basis.perMile, fmt.unit), fmt)}/${unit}`;
}

export function rateBadge(basis: CostBasis, fmt: MoneyFormat = US_FORMAT): string {
  const rate = rateText(basis, fmt);
  if (basis.source === 'default') return `Default rate ${rate} (log your days to make it real)`;
  if (basis.source === 'real') return `Your real rate ${rate} (from ${days(basis.loggedDays)})`;
  // Partial: say which piece is still the default.
  if (basis.fuelFrom === 'log' && basis.wearFrom === 'default') return `Your rate ${rate}: gas from ${days(basis.loggedDays)}, wear is the default`;
  if (basis.fuelFrom === 'default' && basis.wearFrom === 'expenses') return `Your rate ${rate}: your expenses, gas is the default`;
  // Both pieces real, but an expense could not be counted yet (needs typical weekly miles).
  const n = basis.skipped.length;
  return `Your rate ${rate} (from ${days(basis.loggedDays)}; ${n} expense${n === 1 ? '' : 's'} not counted yet)`;
}

export function costCardFields(grade: GradeResult, basis: CostBasis, fmt: MoneyFormat = US_FORMAT): CostCardFields {
  const badge = rateBadge(basis, fmt);
  if (!grade.gradable || grade.cost == null) return { costLine: '', rateBadge: badge, rateSource: basis.source };
  const c = requestCost(grade.cost, basis);
  return {
    costLine: `gas ≈ ${money(c.gas, fmt)} · wear & expenses ≈ ${money(c.wear, fmt)} · total cost ${money(c.total, fmt)}`,
    rateBadge: badge,
    rateSource: basis.source,
  };
}
