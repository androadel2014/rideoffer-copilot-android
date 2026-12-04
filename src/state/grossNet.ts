import { formatPerHour, formatPerMile, money } from '../engine/grading';
import { ratePerUnit, US_FORMAT, type MoneyFormat } from '../engine/market';
import type { GradeResult } from '../engine/types';
import { displayPerHour } from './verdictCard';

/**
 * vc13 (owner's decision): the verdict shows GROSS and NET side by side.
 *
 * Display only. Both figures come straight from the locked grading engine's result
 * (grossPerHour / grossPerMile / netPerHour / netPerMile). The verdict is still graded on
 * the net figures, exactly as before. Net = after the cost-per-mile setting.
 */
export interface GrossNetFields {
  grossHour: string;
  grossMile: string;
  grossHourLabel: string;
  grossMileLabel: string;
  /** e.g. "Net = after $0.30/mi car cost". */
  netNote: string;
}

export function grossNetFields(grade: GradeResult, costPerMile: number, fmt: MoneyFormat = US_FORMAT): GrossNetFields {
  const unit = fmt.unit === 'km' ? 'km' : 'mi';
  const gradable = grade.gradable;
  return {
    // vc18: see displayPerHour (a stored x.5 is shown from the unrounded figure).
    grossHour: gradable ? formatPerHour(displayPerHour(grade.grossPerHour, grade.total, grade.effMin), fmt) : '—',
    grossMile: gradable ? formatPerMile(grade.grossPerMile, fmt) : '—',
    grossHourLabel: 'GROSS / HOUR',
    grossMileLabel: unit === 'km' ? 'GROSS / KM' : 'GROSS / MILE',
    // vc14: the rate actually used (real or default), shown per km in km markets.
    netNote: `Net = after ${money(ratePerUnit(costPerMile, fmt.unit), fmt)}/${unit} car cost`,
  };
}
