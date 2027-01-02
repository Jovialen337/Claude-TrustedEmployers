/** Small shared helpers for writing rules: flag construction, params, evidence. */
import { formatHours, formatKr, hoursTimesRate } from '../money';
import { CATEGORY_LABELS, type DateStr, type DocumentRef, type Evidence, type Flag, type Payslip, type PayslipCategory, type PayslipLine, type Rule, type Severity, type Shift } from '../schemas';
import type { Bucket, PayslipSummary, SegmentWithShift } from '../aggregate';
import { contractRateStatus } from '../derive';
import type { RuleContext } from './types';

export function numberParam(rule: Rule, key: string, fallback: number): number {
  const value = rule.params[key];
  return typeof value === 'number' ? value : fallback;
}

export interface FlagInput {
  key: string;
  severity?: Severity;
  title: string;
  periodLabel: string;
  periodStart: DateStr;
  periodEnd: DateStr;
  message: string;
  evidence?: Evidence[];
  calculation?: { expression: string; resultOre: number | null } | null;
  amountOre?: number | null;
  documentRefs?: DocumentRef[];
}

/** Build a flag, filling in the rule's id, default severity and legal sources. */
export function buildFlag(context: RuleContext, input: FlagInput): Flag {
  return {
    id: `${context.rule.id}:${input.key}`,
    ruleId: context.rule.id,
    severity: input.severity ?? context.rule.severity,
    title: input.title,
    periodLabel: input.periodLabel,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    message: input.message,
    evidence: input.evidence ?? [],
    calculation: input.calculation ?? null,
    amountOre: input.amountOre ?? null,
    sources: context.rule.sources,
    documentRefs: input.documentRefs ?? [],
  };
}

export function ev(label: string, value: string): Evidence {
  return { label, value };
}

/** "2,5 t × 198,50 kr = 496,25 kr" — the calculation shown next to a money amount. */
export function hoursTimesRateCalculation(
  hours: number,
  rateOre: number,
  options: { suffix?: string; factor?: number; factorLabel?: string } = {},
): { expression: string; resultOre: number } {
  const base = hoursTimesRate(hours, rateOre);
  const resultOre = options.factor === undefined ? base : Math.round(base * options.factor);
  const factorPart = options.factorLabel === undefined ? '' : ` × ${options.factorLabel}`;
  return {
    expression: `${formatHours(hours)} × ${formatKr(rateOre)}${factorPart} = ${formatKr(resultOre)}${options.suffix ?? ''}`,
    resultOre,
  };
}

export function refsFromShifts(shifts: readonly Shift[]): DocumentRef[] {
  const seen = new Map<string, DocumentRef>();
  for (const shift of shifts) {
    if (shift.documentRef) seen.set(`${shift.documentRef.docId}:${shift.documentRef.page ?? ''}`, shift.documentRef);
  }
  return [...seen.values()];
}

export function refsFromSegments(segments: readonly SegmentWithShift[]): DocumentRef[] {
  return refsFromShifts(segments.map((segment) => segment.shift));
}

export function refsFromPayslip(payslip: Payslip): DocumentRef[] {
  return payslip.documentRef ? [payslip.documentRef] : [];
}

/** Every payslip behind a pay period — more than one when overlapping payslips were merged. */
export function refsFromSummary(summary: PayslipSummary): DocumentRef[] {
  return summary.sources.flatMap(refsFromPayslip);
}

/**
 * When two payslips for the same dates both pay in a category a flag depends on, the flag
 * cannot be sure: the later payslip may add to the earlier one or replace it. Such a flag is
 * at most «bør sjekkes», and says which payslips it read together.
 */
export function overlapCaveat(
  summary: PayslipSummary,
  categories: readonly PayslipCategory[],
): { uncertain: boolean; evidence: Evidence[] } {
  const hit = summary.overlapCategories.filter((category) => categories.includes(category));
  if (hit.length === 0) return { uncertain: false, evidence: [] };
  return {
    uncertain: true,
    evidence: [
      ev(
        'Lønnsslipper lest sammen',
        `${summary.sources.map((p) => `${p.periodStart} – ${p.periodEnd}`).join(' og ')}. Begge betaler ` +
          `${hit.map((c) => CATEGORY_LABELS[c].toLowerCase()).join(' og ')}, og vi kan ikke se om den ene ` +
          `erstatter den andre eller kommer i tillegg. Vi har lagt dem sammen.`,
      ),
    ],
  };
}

export function contractRef(context: RuleContext): DocumentRef[] {
  return context.contract.documentRef ? [context.contract.documentRef] : [];
}

/** Whole weeks/months only: a bucket that sticks out past the data we have is skipped. */
export function isComplete(bucket: Bucket, range: { start: DateStr; end: DateStr } | null): boolean {
  if (!range) return false;
  return bucket.start >= range.start && bucket.end <= range.end;
}

/** Contracted hours for an arbitrary number of days, pro rata from the weekly figure. */
export function contractedHoursForDays(weeklyHours: number, days: number): number {
  return (weeklyHours * days) / 7;
}

/** Payslip lines a rate comparison looks at: hours paid at the base rate. */
const BASE_RATE_CATEGORIES: readonly PayslipCategory[] = ['ordinaer', 'merarbeid'];
/** Rates within half a krone of each other are the same rate, rounded differently. */
const SAME_RATE_ORE = 50;

/** A later pay period whose base-rate lines pay the contract's rate, if there is one. */
export function laterPeriodAtContractRate(context: RuleContext, periodEnd: DateStr): PayslipSummary | undefined {
  const atContractRate = (summary: PayslipSummary) =>
    summary.payslip.lines.some(
      (line) =>
        BASE_RATE_CATEGORIES.includes(line.category) &&
        line.rateOre !== null &&
        context.hourlyRateOre - line.rateOre <= SAME_RATE_ORE,
    );
  // A raise goes one way. If an earlier payslip already paid the contract's rate, a lower rate
  // after it is not an old rate but a lower one.
  if (context.summaries.some((earlier) => earlier.payslip.periodEnd < periodEnd && atContractRate(earlier))) {
    return undefined;
  }
  return context.summaries.find(
    (later) =>
      later.payslip.periodStart > periodEnd &&
      later.payslip.lines.some(
        (line) =>
          BASE_RATE_CATEGORIES.includes(line.category) &&
          line.rateOre !== null &&
          context.hourlyRateOre - line.rateOre <= SAME_RATE_ORE,
      ),
  );
}

/**
 * Whether the contract's rate is known to be the one that applied in a pay period: it has a
 * date before the period, or it has none and nothing in the payslips says it was a raise.
 */
export function contractRateApplies(context: RuleContext, summary: PayslipSummary): boolean {
  const { periodStart, periodEnd } = summary.payslip;
  const status = contractRateStatus(context.contract, periodStart, periodEnd);
  return status === 'gjelder' || (status === 'udatert' && laterPeriodAtContractRate(context, periodEnd) === undefined);
}

/**
 * The rate a base-rate line paid: as printed, or its amount over its hours. Null when neither
 * can be read.
 */
export function paidRateOre(line: PayslipLine): number | null {
  if (line.rateOre !== null && line.rateOre > 0) return line.rateOre;
  if (line.hours !== null && line.hours > 0 && line.amountOre > 0) return Math.round(line.amountOre / line.hours);
  return null;
}

export { BASE_RATE_CATEGORIES };

/**
 * The hourly rate to value a period's hours at.
 *
 * The contract's rate, when it is known to have applied (see `contractRateStatus`). For a
 * period before the contract or before the rate's date — or with an undated rate that a later
 * payslip shows was a raise — the rate in force then is unknown, and the lowest base rate the
 * payslip itself paid is used instead. That makes any amount a lower bound: if the real rate
 * was higher, more is owed, never less. Valuing May's overtime at a rate that only started in
 * July claimed kroner nobody was owed.
 */
export function rateForPeriod(
  context: RuleContext,
  summary: PayslipSummary,
): { rateOre: number; fromPayslip: boolean } {
  if (contractRateApplies(context, summary)) return { rateOre: context.hourlyRateOre, fromPayslip: false };
  const paid = summary.payslip.lines
    .filter((line) => BASE_RATE_CATEGORIES.includes(line.category) && line.rateOre !== null && line.rateOre > 0)
    .map((line) => line.rateOre!);
  const lowest = paid.length > 0 ? Math.min(...paid) : null;
  if (lowest === null || lowest >= context.hourlyRateOre) return { rateOre: context.hourlyRateOre, fromPayslip: false };
  return { rateOre: lowest, fromPayslip: true };
}

/** The evidence row saying which rate a period was valued at, when it was not the contract's. */
export function periodRateEvidence(rate: { rateOre: number; fromPayslip: boolean }): Evidence[] {
  return rate.fromPayslip
    ? [
        ev(
          'Timelønn brukt',
          `${formatKr(rate.rateOre)} — satsen lønnsslippen betalte. Kontraktens sats gjaldt ikke sikkert i ` +
            `denne perioden, så beløpet er et minimum.`,
        ),
      ]
    : [];
}
