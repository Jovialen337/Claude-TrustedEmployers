/**
 * Values derived from the contract. Kept in one place so that every rule agrees on what
 * "contracted hours" and "your hourly rate" mean.
 */
import type { Contract, DateStr, RuleParams, Shift } from './schemas';

/** Contracted weekly hours: the explicit figure if the contract states one, else stillingsprosent × full time. */
export function contractedHoursPerWeek(contract: Contract): number {
  if (contract.contractedHoursPerWeek !== null) return contract.contractedHoursPerWeek;
  return (contract.stillingsprosent / 100) * contract.fullTimeHoursPerWeek;
}

export function contractedHoursPerWeekExplanation(contract: Contract): string {
  if (contract.contractedHoursPerWeek !== null) {
    return 'Avtalt arbeidstid står direkte i kontrakten.';
  }
  return `${contract.stillingsprosent} % av ${contract.fullTimeHoursPerWeek} t full stilling`;
}

/**
 * The hourly rate used for money estimates.
 *
 * For a monthly salary we convert with 52 weeks a year: timelønn = månedslønn × 12 / (avtalt
 * uketimer × 52). For 37,5 t/uke that is the familiar ~1950 hours a year. See DECISIONS.md.
 */
export function effectiveHourlyRateOre(contract: Contract): number {
  if (contract.wage.kind === 'hourly') return contract.wage.amountOre;
  const weekly = contractedHoursPerWeek(contract);
  if (weekly <= 0) return 0;
  return Math.round((contract.wage.amountOre * 12) / (weekly * 52));
}

/** Whether a period lies wholly inside the time the contract covers (start date to end date). */
export function withinContract(contract: Contract, start: DateStr, end: DateStr): boolean {
  return start >= contract.startDate && (contract.endDate === null || end <= contract.endDate);
}

/**
 * Whether the contract's rate is known to be the one that applied to a pay period.
 *
 * - `gjelder`: yes — the period lies after the date the rate applies from.
 * - `delvis`: the rate changed inside the period.
 * - `for_satsen`: the period is before the rate's date; some other rate applied.
 * - `for_kontrakten`: the period is before this contract started.
 * - `udatert`: the rate has no date, so it is the rate *now*; whether it also applied then
 *   cannot be told from the contract.
 *
 * One undated rate used to be applied to every payslip ever entered: after a raise to 210 kr,
 * each earlier payslip correctly paid at 198,50 kr became a «sannsynlig feil».
 */
export type RateStatus = 'gjelder' | 'delvis' | 'for_satsen' | 'for_kontrakten' | 'udatert';

export function contractRateStatus(contract: Contract, start: DateStr, end: DateStr): RateStatus {
  if (end < contract.startDate) return 'for_kontrakten';
  if (contract.wageFrom === null) return 'udatert';
  if (end < contract.wageFrom) return 'for_satsen';
  if (start < contract.wageFrom) return 'delvis';
  return 'gjelder';
}

/**
 * How the hourly rate used in every money estimate was arrived at. Shown as evidence, because
 * for a monthly salary the rate is derived, and a derived number should never appear without
 * its derivation.
 */
export function hourlyRateExplanation(contract: Contract): string {
  if (contract.wage.kind === 'hourly') return 'fra kontrakten din';
  return `månedslønn × 12 / (${contractedHoursPerWeek(contract)} t/uke × 52 uker)`;
}

/**
 * When the contract says the break is paid, it counts as working time (which is also what
 * AML § 10-9 says when the worker cannot leave the workplace). Hours are then computed from
 * the full shift. The registered break is kept on the original shift record, so the breaks
 * rule can still see whether a break was actually taken.
 */
export function applyPaidBreak(contract: Contract, shifts: readonly Shift[]): Shift[] {
  if (!contract.paidBreak) return [...shifts];
  return shifts.map((shift) => (shift.breakMinutes === 0 ? shift : { ...shift, breakMinutes: 0 }));
}

function numberParam(params: RuleParams, key: string, fallback: number): number {
  const value = params[key];
  return typeof value === 'number' ? value : fallback;
}

/** Normal daily working-hours limit (AML § 10-4), or the agreed override from the contract. */
export function normalDailyLimitHours(contract: Contract, params: RuleParams): number {
  return contract.normalDailyLimitHours ?? numberParam(params, 'normal_daily_limit_hours', 9);
}

/** Normal weekly working-hours limit (AML § 10-4), or the agreed override from the contract. */
export function normalWeeklyLimitHours(contract: Contract, params: RuleParams): number {
  return contract.normalWeeklyLimitHours ?? numberParam(params, 'normal_weekly_limit_hours', 40);
}

export { numberParam };
