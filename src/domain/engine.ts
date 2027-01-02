/**
 * The rules engine.
 *
 * Builds the shared context once, runs every enabled rule over it, then sorts the flags and
 * adds up the money. Pure and synchronous: given the same workspace it always produces the
 * same result, which is what lets the demo be asserted to the øre in a unit test.
 */
import {
  effectiveShifts,
  monthBuckets,
  payslipSummary,
  comparePayslips,
  reconcilePayslips,
  type LineReading,
  plannedShifts,
  segmentsOf,
  spanTooLong,
  weekBuckets,
} from './aggregate';
import { applyPaidBreak, contractedHoursPerWeek, effectiveHourlyRateOre, withinContract } from './derive';
import { applyOverrides, DEFAULT_RULESET } from './ruleset';
import { overtimeSupplementPercent as resolveOvertimeSupplementPercent } from './thresholds';
import { actualHoursVsContract } from './rules/actualHours';
import { breaks } from './rules/breaks';
import { contractContents } from './rules/contractContents';
import { feriepenger } from './rules/feriepenger';
import { holiday } from './rules/holiday';
import { hoursVsStillingsprosent } from './rules/hoursVsStillingsprosent';
import { minimumWage } from './rules/minimumWage';
import { nightWork } from './rules/nightWork';
import { overtime } from './rules/overtime';
import { restPeriods } from './rules/rest';
import { scheduledVsPaid } from './rules/scheduledVsPaid';
import { sundayWork } from './rules/sundayWork';
import { supplements } from './rules/supplements';
import { temporaryEmployment } from './rules/temporaryEmployment';
import { wageDeductions } from './rules/wageDeductions';
import { EXEMPTED_RULE_IDS, workingTimeExemption } from './rules/workingTimeExemption';
import type { RuleContext, RuleFn } from './rules/types';
import { SEVERITY_ORDER, type DateStr, type Flag, type RuleId, type RuleSet, type Severity, type Workspace } from './schemas';
import { buildTimeline, type TimelineWeek } from './timeline';

export const RULE_IMPLEMENTATIONS: Record<RuleId, RuleFn> = {
  hours_vs_stillingsprosent: hoursVsStillingsprosent,
  overtime,
  rest_periods: restPeriods,
  breaks,
  sunday_work: sundayWork,
  night_work: nightWork,
  actual_hours_vs_contract: actualHoursVsContract,
  temporary_employment: temporaryEmployment,
  scheduled_vs_paid: scheduledVsPaid,
  wage_deductions: wageDeductions,
  minimum_wage: minimumWage,
  supplements,
  feriepenger,
  holiday,
  contract_contents: contractContents,
  working_time_exemption: workingTimeExemption,
};

/** Rules whose amounts are work you did but were not paid for. These make the headline total. */
export const MONEY_OWED_RULES: RuleId[] = ['scheduled_vs_paid', 'overtime', 'supplements', 'minimum_wage'];
/** Hours your stillingsprosent entitled you to but that you were never given — a separate figure. */
export const UNDER_SCHEDULED_RULES: RuleId[] = ['hours_vs_stillingsprosent'];

export interface CheckTotals {
  /**
   * Work you did but were not paid for, counted only from flags marked `sannsynlig_feil`. A
   * `bor_sjekkes` flag can carry an amount — what it would be worth if the question turns out
   * against you — but it is a question, not a claim, and the headline and the letter to the
   * employer are claims. Those amounts are `toCheckOre`, shown apart and never added in.
   */
  estimatedOwedOre: number;
  /** What the `bor_sjekkes` money flags would add up to. Never part of `estimatedOwedOre`. */
  toCheckOre: number;
  underScheduledOre: number;
  feriepengerToCheckOre: number;
  hoursShortVsContract: number;
  contractedWeeklyHours: number;
  averageWeeklyHours: number;
  weeksObserved: number;
  bySeverity: Record<Severity, number>;
  flagCount: number;
}

export interface CheckResult {
  generatedAt: string;
  ruleSet: { id: string; version: string; name: string };
  dataRange: { start: DateStr; end: DateStr } | null;
  flags: Flag[];
  totals: CheckTotals;
  timeline: TimelineWeek[];
  /** Why a check could not be run, in plain Norwegian, if that is the case. */
  blockers: string[];
  hourlyRateOre: number;
}

function dataRangeOf(workspace: Workspace): { start: DateStr; end: DateStr } | null {
  const dates: DateStr[] = [];
  for (const segment of segmentsOf(workspace.shifts)) dates.push(segment.date);
  for (const payslip of workspace.payslips) dates.push(payslip.periodStart, payslip.periodEnd);
  if (dates.length === 0) return null;
  dates.sort();
  return { start: dates[0]!, end: dates[dates.length - 1]! };
}

export function emptyTotals(contractedWeeklyHours = 0): CheckTotals {
  return {
    estimatedOwedOre: 0,
    toCheckOre: 0,
    underScheduledOre: 0,
    feriepengerToCheckOre: 0,
    hoursShortVsContract: 0,
    contractedWeeklyHours,
    averageWeeklyHours: 0,
    weeksObserved: 0,
    bySeverity: { sannsynlig_feil: 0, bor_sjekkes: 0, til_info: 0 },
    flagCount: 0,
  };
}

export interface RunCheckOptions {
  ruleSet?: RuleSet;
  now?: string;
}

export function runCheck(workspace: Workspace, options: RunCheckOptions = {}): CheckResult {
  const now = options.now ?? new Date().toISOString();
  const ruleSet = applyOverrides(options.ruleSet ?? DEFAULT_RULESET, workspace.ruleOverrides);
  const blockers: string[] = [];

  if (!workspace.contract) blockers.push('Vi mangler arbeidskontrakten din. Legg den inn for å få sjekket noe.');
  if (workspace.shifts.length === 0) blockers.push('Vi mangler vakter eller timer. Legg inn vaktplanen din.');
  if (workspace.payslips.length === 0) {
    blockers.push('Vi mangler lønnsslipper. Uten dem kan vi ikke sjekke om timene er betalt.');
  }

  const contract = workspace.contract;
  if (!contract) {
    return {
      generatedAt: now,
      ruleSet: { id: ruleSet.id, version: ruleSet.version, name: ruleSet.name },
      dataRange: dataRangeOf(workspace),
      flags: [],
      totals: emptyTotals(),
      timeline: [],
      blockers,
      hourlyRateOre: 0,
    };
  }

  const dataRange = dataRangeOf(workspace);

  /*
   * Umulige data skal stoppe sjekken, ikke bli til tall.
   *
   * Alle fire kommer av tastefeil, og alle fire så ut som funn før: en vakt fra 08:00 til
   * 08:00 ble til 24 timer og brøt § 10-6; en dato skrevet med feil årstall ga et spenn på
   * flere tiår, hundrevis av oppdiktede tomme uker og et sekssifret krav; en lønnsperiode
   * med sluttdato før startdato ga en periode uten timer, og dermed «ingenting er betalt».
   * Et verktøy som sier «dette kan ikke stemme» er til å stole på. Ett som regner videre på
   * det er det ikke.
   *
   * Dette er en annen slags blokker enn «vi mangler lønnsslipper». Manglende data er mykt:
   * sjekken kjører på det den har, og sier hva mer den trenger. Umulige data er harde —
   * de stopper sjekken, for alt den da regner ut er galt.
   */
  const impossible: string[] = [];
  for (const shift of workspace.shifts) {
    if (shift.start === shift.end) {
      impossible.push(
        `Vakta ${shift.date} starter og slutter ${shift.start}. Er den på 24 timer, eller er ` +
          `et av klokkeslettene feil? Rett den, så kan vi regne.`,
      );
    }
  }
  for (const segment of segmentsOf(workspace.shifts)) {
    if (segment.grossMinutes > 24.01 * 60) {
      impossible.push(
        `Vi finner mer enn 24 timer på ${segment.date}. Det er mer enn døgnet har, så noe i ` +
          `vaktene for den dagen må være feil.`,
      );
    }
  }
  for (const payslip of workspace.payslips) {
    if (payslip.periodEnd < payslip.periodStart) {
      impossible.push(
        `Lønnsslippen for ${payslip.periodStart} – ${payslip.periodEnd} slutter før den ` +
          `begynner. Bytt om datoene, så kan vi sammenligne.`,
      );
    }
  }
  if (dataRange && spanTooLong(dataRange)) {
    impossible.push(
      `Datoene spenner fra ${dataRange.start} til ${dataRange.end} — mer enn elleve år. Det ` +
        `er nesten alltid et årstall som er feiltastet. Rett det, så slipper du et regnestykke ` +
        `som ikke stemmer.`,
    );
  }
  if (impossible.length > 0) {
    return {
      generatedAt: now,
      ruleSet: { id: ruleSet.id, version: ruleSet.version, name: ruleSet.name },
      dataRange,
      flags: [],
      totals: emptyTotals(contractedHoursPerWeek(contract)),
      timeline: [],
      blockers: impossible,
      hourlyRateOre: effectiveHourlyRateOre(contract),
    };
  }

  // Hours are counted from these: identical to the stored shifts unless the contract says
  // breaks are paid, in which case the break is working time.
  const workTimeShifts = applyPaidBreak(contract, workspace.shifts);
  // Buckets span the whole data range, so a week or month with no shifts at all is still
  // visible instead of silently missing.
  const weeks = weekBuckets(workTimeShifts, dataRange);
  const months = monthBuckets(workTimeShifts, dataRange);
  const contractedWeeklyHours = contractedHoursPerWeek(contract);
  const hourlyRateOre = effectiveHourlyRateOre(contract);

  // Every rule reads a payslip's lines the same way: which overtime lines pay the whole hour
  // and which only the supplement depends on the supplement in force, so it is settled once.
  const overtimeRule = ruleSet.rules.find((rule) => rule.id === 'overtime');
  const reading: LineReading = {
    contractRateOre: hourlyRateOre,
    overtimeSupplementPercent: overtimeRule
      ? resolveOvertimeSupplementPercent(contract, overtimeRule).value
      : 40,
  };

  const baseContext: Omit<RuleContext, 'rule'> = {
    contract,
    shifts: workspace.shifts,
    workTimeShifts,
    payslips: workspace.payslips,
    effective: segmentsOf(effectiveShifts(workTimeShifts)),
    planned: segmentsOf(plannedShifts(workTimeShifts)),
    weeks,
    months,
    summaries: reconcilePayslips(workspace.payslips, reading),
    payslipSummaries: [...workspace.payslips].sort(comparePayslips).map((p) => payslipSummary(p, reading)),
    hourlyRateOre,
    contractedWeeklyHours,
    fullTimeHoursPerWeek: contract.fullTimeHoursPerWeek,
    dataRange,
    totalWeeksObserved: weeks.filter(
      (week) => dataRange !== null && week.start >= dataRange.start && week.end <= dataRange.end,
    ).length,
  };

  // AML § 10-12: a leading or particularly independent position is outside chapter 10, so the
  // working-time rules are not run at all rather than run and quietly ignored. The exemption
  // rule itself says which checks were switched off and how narrow the exemption is.
  const exempted =
    contract.workingTimeExemption === 'ingen' ? new Set<RuleId>() : new Set<RuleId>(EXEMPTED_RULE_IDS);

  const flags: Flag[] = [];
  for (const rule of ruleSet.rules) {
    if (!rule.enabled) continue;
    if (exempted.has(rule.id)) continue;
    const implementation = RULE_IMPLEMENTATIONS[rule.id];
    flags.push(...implementation({ ...baseContext, rule }));
  }

  flags.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      (b.amountOre ?? 0) - (a.amountOre ?? 0) ||
      a.periodStart.localeCompare(b.periodStart) ||
      a.id.localeCompare(b.id),
  );

  const completeWeeks = weeks.filter(
    (week) =>
      dataRange !== null &&
      week.start >= dataRange.start &&
      week.end <= dataRange.end &&
      withinContract(contract, week.start, week.end),
  );
  const workedInCompleteWeeks = completeWeeks.reduce((sum, week) => sum + week.workedHours, 0);

  const sumAmounts = (ruleIds: readonly RuleId[], severity?: Severity) =>
    flags
      .filter((flag) => ruleIds.includes(flag.ruleId) && (severity === undefined || flag.severity === severity))
      .reduce((sum, flag) => sum + (flag.amountOre ?? 0), 0);

  const totals: CheckTotals = {
    estimatedOwedOre: sumAmounts(MONEY_OWED_RULES, 'sannsynlig_feil'),
    toCheckOre: sumAmounts(MONEY_OWED_RULES, 'bor_sjekkes'),
    underScheduledOre: sumAmounts(UNDER_SCHEDULED_RULES),
    feriepengerToCheckOre: sumAmounts(['feriepenger']),
    hoursShortVsContract: Math.round(
      completeWeeks.reduce((sum, week) => sum + Math.max(0, contractedWeeklyHours - week.workedHours), 0) * 100,
    ) / 100,
    contractedWeeklyHours,
    averageWeeklyHours: completeWeeks.length > 0 ? workedInCompleteWeeks / completeWeeks.length : 0,
    weeksObserved: completeWeeks.length,
    bySeverity: {
      sannsynlig_feil: flags.filter((flag) => flag.severity === 'sannsynlig_feil').length,
      bor_sjekkes: flags.filter((flag) => flag.severity === 'bor_sjekkes').length,
      til_info: flags.filter((flag) => flag.severity === 'til_info').length,
    },
    flagCount: flags.length,
  };

  return {
    generatedAt: now,
    ruleSet: { id: ruleSet.id, version: ruleSet.version, name: ruleSet.name },
    dataRange,
    flags,
    totals,
    timeline: buildTimeline(weeks, workspace.payslips, flags, contractedWeeklyHours, dataRange),
    blockers,
    hourlyRateOre,
  };
}
