/**
 * Rule: overtime (AML § 10-4 and § 10-6), and the difference between overtime and merarbeid.
 *
 * Three things are checked:
 *  1. hours beyond the normal limits (9 t per arbeidsdøgn, 40 t per week) must be paid with
 *     at least a 40 % supplement;
 *  2. merarbeid — hours above your own contract but inside the normal limits — is explained,
 *     because it is paid at ordinary rate and people often expect overtime pay for it;
 *  3. the volume limits in § 10-6(4) (10 t per week, 25 t per 4 weeks, 200 t per 52 weeks).
 *
 * Money: this rule claims **only the supplement**. If the hours were not paid at all, the
 * base pay is claimed by `scheduled_vs_paid`, so the two never double count.
 */
import { effectiveShifts } from '../aggregate';
import { formatHours, formatKr, formatPercent, hoursTimesRate, roundHours } from '../money';
import {
  dailyLimit as resolveDailyLimit,
  maxOvertimePer4Weeks,
  maxOvertimePer52Weeks,
  maxOvertimePer7Days,
  overtimeSupplementPercent as resolveSupplementPercent,
  weeklyLimit as resolveWeeklyLimit,
  withSource,
} from '../thresholds';
import { OVERTIME_CATEGORIES, type DateStr, type Flag } from '../schemas';
import { doegnGroups, formatDateLong, isWithin, toEpochDay } from '../time';
import {
  buildFlag,
  contractRef,
  ev,
  isComplete,
  numberParam,
  overlapCaveat,
  periodRateEvidence,
  rateForPeriod,
  refsFromSummary,
  refsFromSegments,
  hoursTimesRateCalculation,
} from './helpers';
import type { RuleContext, RuleFn } from './types';

interface DoegnExcess {
  date: DateStr;
  workedHours: number;
  excessHours: number;
}

/** Overtime from working more than the daily limit, per arbeidsdøgn (24 h from work start). */
function dailyExcesses(context: RuleContext, dailyLimit: number, tolerance: number): DoegnExcess[] {
  const newPeriodAfterRestHours = numberParam(context.rule, 'new_period_after_rest_hours', 11);
  return doegnGroups(effectiveShifts(context.workTimeShifts), { newPeriodAfterRestHours })
    .map((group) => {
      const workedHours = group.workedMinutes / 60;
      return { date: group.date, workedHours, excessHours: roundHours(workedHours - dailyLimit) };
    })
    .filter((entry) => entry.excessHours > tolerance);
}

export const overtime: RuleFn = (context: RuleContext): Flag[] => {
  const flags: Flag[] = [];
  const range = context.dataRange;
  if (!range) return flags;

  // The contract governs; the law is the fallback and, for the supplement, the floor.
  const daily = resolveDailyLimit(context.contract, context.rule);
  const weekly = resolveWeeklyLimit(context.contract, context.rule);
  const supplement = resolveSupplementPercent(context.contract, context.rule);
  const dailyLimit = daily.value;
  const weeklyLimit = weekly.value;
  const supplementPercent = supplement.value;
  const tolerance = numberParam(context.rule, 'tolerance_hours', 0.25);

  const excesses = dailyExcesses(context, dailyLimit, tolerance);

  /* ----------------- kontraktsvilkår som er svakere enn loven tillater */
  if (supplement.belowStatutory) {
    flags.push(
      buildFlag(context, {
        key: 'tillegg-under-lovens-minimum',
        severity: 'bor_sjekkes',
        title: 'Kontrakten lover mindre overtidstillegg enn loven krever',
        periodLabel: 'Hele perioden',
        periodStart: range.start,
        periodEnd: range.end,
        message:
          `Kontrakten din oppgir ${formatPercent(supplement.belowStatutory.contractValue)} i overtidstillegg. ` +
          `Loven krever minst ${formatPercent(supplement.belowStatutory.statutory)}, og et dårligere vilkår i ` +
          `en arbeidsavtale er ikke gyldig. Vi har derfor regnet med ` +
          `${formatPercent(supplement.belowStatutory.statutory)}. Dette er verdt å ta opp uansett hva ` +
          `lønnsslippene viser.`,
        evidence: [
          ev('Tillegg i kontrakten', formatPercent(supplement.belowStatutory.contractValue)),
          ev('Lovens minimum', formatPercent(supplement.belowStatutory.statutory)),
          ev('Brukt i utregningene', formatPercent(supplementPercent)),
        ],
        amountOre: null,
        documentRefs: contractRef(context),
      }),
    );
  }

  /* ------------- kontraktsvilkår over grensen ingen avtale kan gå over */
  /*
   * §§ 10-5 og 10-6 setter ytre grenser: 12,5 timer i døgnet og 54 timer i uka selv med
   * gjennomsnittsberegning, 25 timer overtid i uka og 50 i fire uker etter avtale med
   * tillitsvalgte, 300 timer i året etter tillatelse fra Arbeidstilsynet. Grensene over dem
   * er «free» her, fordi en avtale lovlig kan heve dem, og da skal kontrakten gjelde — men
   * et vilkår over den ytre grensen er noe annet enn et høyt vilkår. Appen regner videre med
   * kontraktens tall og sier hva den ytre grensen er, og hvem som kan gå over den. Den
   * avgjør ikke om avtalen finnes; det er det bare du som kan sjekke.
   */
  for (const [what, threshold] of [
    ['grense per arbeidsdøgn', daily],
    ['grense per uke', weekly],
    ['overtid per sju dager', maxOvertimePer7Days(context.contract, context.rule)],
    ['overtid per fire uker', maxOvertimePer4Weeks(context.contract, context.rule)],
    ['overtid per 52 uker', maxOvertimePer52Weeks(context.contract, context.rule)],
  ] as const) {
    const outer = threshold.aboveOuterLimit;
    if (!outer) continue;
    flags.push(
      buildFlag(context, {
        key: `avtale-over-lovens-ytre-grense:${what}`,
        severity: 'bor_sjekkes',
        title: `Kontraktens ${what} er over grensen loven setter`,
        periodLabel: 'Hele perioden',
        periodStart: range.start,
        periodEnd: range.end,
        message:
          `Kontrakten din oppgir ${formatHours(outer.contractValue)} som ${what}. Loven setter en ` +
          `ytre grense på ${formatHours(outer.outerLimit)} — den kan ikke avtales bort, heller ikke ` +
          `med gjennomsnittsberegning. Vi har regnet med kontraktens tall, for den er det du har ` +
          `blitt enig om, men tallet bør sjekkes: står det riktig i avtalen, og finnes avtalen med ` +
          `tillitsvalgte eller tillatelsen fra Arbeidstilsynet som skal til?`,
        evidence: [
          ev('I kontrakten', formatHours(outer.contractValue)),
          ev('Lovens ytre grense', `${formatHours(outer.outerLimit)} (${outer.law})`),
          ev('Brukt i utregningene', formatHours(threshold.value)),
        ],
        amountOre: null,
        documentRefs: contractRef(context),
      }),
    );
  }

  /* --------- høyere arbeidstidsgrense enn loven, uten gjennomsnittsberegning */
  const statutoryDaily = numberParam(context.rule, 'normal_daily_limit_hours', 9);
  const statutoryWeekly = numberParam(context.rule, 'normal_weekly_limit_hours', 40);
  if (
    !context.contract.averagingAgreement &&
    ((daily.source === 'kontrakt' && daily.value > statutoryDaily) ||
      (weekly.source === 'kontrakt' && weekly.value > statutoryWeekly))
  ) {
    flags.push(
      buildFlag(context, {
        key: 'hoyere-grense-uten-avtale',
        severity: 'bor_sjekkes',
        title: 'Kontrakten har høyere arbeidstidsgrense enn lovens hovedregel',
        periodLabel: 'Hele perioden',
        periodStart: range.start,
        periodEnd: range.end,
        message:
          `Vi regner med ${formatHours(dailyLimit)} per døgn og ${formatHours(weeklyLimit)} per uke, fordi det ` +
          `er det kontrakten din sier. Lovens hovedregel er ${formatHours(statutoryDaily)} og ` +
          `${formatHours(statutoryWeekly)}. Høyere grenser krever som regel skriftlig avtale om ` +
          `gjennomsnittsberegning, og du har ikke krysset av for at kontrakten har en slik avtale. ` +
          `Sjekk om det står noe om gjennomsnittsberegning i avtalen din — det avgjør hvor mye som er overtid.`,
        evidence: [
          ev('Grense per døgn', withSource(formatHours(dailyLimit), daily)),
          ev('Grense per uke', withSource(formatHours(weeklyLimit), weekly)),
          ev('Lovens hovedregel', `${formatHours(statutoryDaily)} per døgn, ${formatHours(statutoryWeekly)} per uke`),
          ev('Gjennomsnittsberegning avtalt', 'Nei'),
        ],
        amountOre: null,
        documentRefs: contractRef(context),
      }),
    );
  }

  /** Extra overtime that only shows up when the whole week is added together. */
  const extraWeeklyByWeek = new Map<string, number>();
  const extraWeeklyByDate = new Map<DateStr, number>();
  const overtimeByWeek = new Map<string, number>();
  const merarbeidByWeek = new Map<string, number>();

  for (const week of context.weeks) {
    if (!isComplete(week, range)) continue;
    const dailyInWeek = excesses
      .filter((entry) => isWithin(entry.date, week.start, week.end))
      .reduce((sum, entry) => sum + entry.excessHours, 0);
    const weeklyExcess = Math.max(0, roundHours(week.workedHours - weeklyLimit));
    const total = Math.max(dailyInWeek, weeklyExcess);

    overtimeByWeek.set(week.key, total);
    const extra = roundHours(total - dailyInWeek);
    extraWeeklyByWeek.set(week.key, extra);

    /*
     * The hours over the weekly limit are the week's last hours, so they belong to the days
     * at the end of it. Counting them per day, not per week, keeps them when the week runs
     * across two pay periods: a week from Monday 30 March to Friday 3 April used to fall
     * outside both the March and the April payslip, and its overtime was never asked for.
     */
    let remaining = extra;
    const daysInWeek = [...new Set(
      context.effective.filter((s) => isWithin(s.date, week.start, week.end)).map((s) => s.date),
    )].sort().reverse();
    for (const date of daysInWeek) {
      if (remaining <= 0) break;
      const dayHours =
        context.effective.filter((s) => s.date === date).reduce((sum, s) => sum + s.workedMinutes, 0) / 60;
      const alreadyDaily = excesses.find((entry) => entry.date === date)?.excessHours ?? 0;
      const take = Math.min(remaining, Math.max(0, roundHours(dayHours - alreadyDaily)));
      if (take <= 0) continue;
      extraWeeklyByDate.set(date, roundHours((extraWeeklyByDate.get(date) ?? 0) + take));
      remaining = roundHours(remaining - take);
    }

    const withinNormal = Math.min(week.workedHours, weeklyLimit);
    const merarbeid = Math.max(0, roundHours(withinNormal - context.contractedWeeklyHours));
    if (merarbeid > tolerance) merarbeidByWeek.set(week.key, merarbeid);
  }

  /* --------------------------------- 1. manglende overtidstillegg per lønnsperiode */
  for (const summary of context.summaries) {
    const { periodStart, periodEnd } = summary.payslip;

    const dailyInPeriod = excesses
      .filter((entry) => isWithin(entry.date, periodStart, periodEnd))
      .reduce((sum, entry) => sum + entry.excessHours, 0);
    const extraWeekly = [...extraWeeklyByDate.entries()]
      .filter(([date]) => isWithin(date, periodStart, periodEnd))
      .reduce((sum, [, hours]) => sum + hours, 0);

    const computed = roundHours(dailyInPeriod + extraWeekly);
    if (computed <= tolerance) continue;

    const missing = roundHours(computed - summary.paidOvertimeHours);
    if (missing <= tolerance) continue;

    const overlap = overlapCaveat(summary, OVERTIME_CATEGORIES);
    const unknownOvertime = summary.hoursUnknown.filter((line) =>
      (OVERTIME_CATEGORIES as readonly string[]).includes(line.category),
    );
    const uncertain = overlap.uncertain || unknownOvertime.length > 0;

    const valued = rateForPeriod(context, summary);
    const calculation = hoursTimesRateCalculation(missing, valued.rateOre, {
      factor: supplementPercent / 100,
      factorLabel: formatPercent(supplementPercent),
    });

    const detail = excesses
      .filter((entry) => isWithin(entry.date, periodStart, periodEnd))
      .map((entry) =>
        ev(
          formatDateLong(entry.date),
          `${formatHours(entry.workedHours)} jobbet, ${formatHours(entry.excessHours)} over grensen på ${formatHours(dailyLimit)}`,
        ),
      );

    flags.push(
      buildFlag(context, {
        key: summary.payslip.id,
        ...(uncertain ? { severity: 'bor_sjekkes' as const } : {}),
        title: 'Overtidstillegg mangler',
        periodLabel: summary.label,
        periodStart,
        periodEnd,
        message:
          `Vi regner ${formatHours(computed)} som overtid i denne perioden, mens lønnsslippen viser ` +
          `${formatHours(summary.paidOvertimeHours)} overtid. Overtid skal ha ` +
          `${formatPercent(supplementPercent)} tillegg på toppen av vanlig timelønn ` +
          `(${supplement.label}). ` +
          `Her er bare selve tillegget regnet med — er timene heller ikke betalt som vanlige timer, ` +
          `kommer grunnlønna i tillegg (se «Er alle timene du jobbet betalt?»).` +
          (unknownOvertime.length > 0
            ? ` ${unknownOvertime.map((line) => `«${line.label}»`).join(', ')} har beløp, men ingen timer, ` +
              `så vi vet ikke hvor mange overtidstimer som er betalt der. Skriv inn timene for en sikker sjekk.`
            : ''),
        evidence: [
          ...unknownOvertime.map((line) => ev(`${line.label} (uten timer)`, formatKr(line.amountOre))),
          ...overlap.evidence,
          ev('Grense per arbeidsdøgn', withSource(formatHours(dailyLimit), daily)),
          ev('Grense per uke', withSource(formatHours(weeklyLimit), weekly)),
          ev('Overtid vi regner ut', formatHours(computed)),
          ev('Overtid på lønnsslippen', formatHours(summary.paidOvertimeHours)),
          ev('Mangler', formatHours(missing)),
          ev('Timelønn', formatKr(valued.rateOre)),
          ...periodRateEvidence(valued),
          ev('Tillegg', withSource(formatPercent(supplementPercent), supplement)),
          ...detail,
        ],
        calculation,
        amountOre: calculation.resultOre,
        documentRefs: [...refsFromSummary(summary), ...contractRef(context)],
      }),
    );
  }

  /* ------------------------- 1b. overtidstimer betalt med for lav sats */
  const rateTolerance = numberParam(context.rule, 'rate_tolerance_ore', 50);

  for (const summary of context.summaries) {
    const valued = rateForPeriod(context, summary);
    const requiredOvertimeRate = Math.round(valued.rateOre * (1 + supplementPercent / 100));
    for (const line of summary.payslip.lines) {
      if (!OVERTIME_CATEGORIES.includes(line.category as (typeof OVERTIME_CATEGORIES)[number])) continue;
      if (line.rateOre === null || line.hours === null || line.hours <= 0) continue;
      const shortfallPerHour = requiredOvertimeRate - line.rateOre;
      if (shortfallPerHour <= rateTolerance) continue;

      const amountOre = hoursTimesRate(line.hours, shortfallPerHour);
      flags.push(
        buildFlag(context, {
          key: `sats:${summary.payslip.id}:${line.id}`,
          title: 'Overtiden er betalt med for lav sats',
          periodLabel: summary.label,
          periodStart: summary.payslip.periodStart,
          periodEnd: summary.payslip.periodEnd,
          message:
            `Med timelønn ${formatKr(valued.rateOre)} og ${formatPercent(supplementPercent)} tillegg ` +
            `(${supplement.label}) skal overtidstimene betales med ${formatKr(requiredOvertimeRate)}. ` +
            `Linja «${line.label}» er betalt med ${formatKr(line.rateOre)}. Differansen er ` +
            `${formatKr(shortfallPerHour)} per time for ${formatHours(line.hours)}.`,
          evidence: [
            ev('Timelønn', formatKr(valued.rateOre)),
            ...periodRateEvidence(valued),
            ev('Tillegg', withSource(formatPercent(supplementPercent), supplement)),
            ev('Sats overtiden skal ha', formatKr(requiredOvertimeRate)),
            ev('Sats på lønnsslippen', formatKr(line.rateOre)),
            ev('Timer på linja', formatHours(line.hours)),
          ],
          calculation: {
            expression: `${formatHours(line.hours)} × (${formatKr(requiredOvertimeRate)} − ${formatKr(line.rateOre)}) = ${formatKr(amountOre)}`,
            resultOre: amountOre,
          },
          amountOre,
          documentRefs: [...refsFromSummary(summary), ...contractRef(context)],
        }),
      );
    }
  }

  /* ------------- 1c. avspasering kan ikke erstatte selve overtidstillegget */
  for (const summary of context.summaries) {
    const timeOff = summary.payslip.lines.filter((line) => line.category === 'avspasering');
    if (timeOff.length === 0) continue;
    const paidSupplement = summary.byCategory.get('overtid_40')?.amountOre ?? 0;
    const paidSupplement100 = summary.byCategory.get('overtid_100')?.amountOre ?? 0;
    if (paidSupplement + paidSupplement100 > 0) continue;

    const hours = roundHours(timeOff.reduce((sum, line) => sum + (line.hours ?? 0), 0));
    if (hours <= tolerance) continue;

    const calculation = hoursTimesRateCalculation(hours, rateForPeriod(context, summary).rateOre, {
      factor: supplementPercent / 100,
      factorLabel: formatPercent(supplementPercent),
    });

    flags.push(
      buildFlag(context, {
        key: `avspasering:${summary.payslip.id}`,
        title: 'Overtiden er tatt ut som fri, men tillegget mangler',
        periodLabel: summary.label,
        periodStart: summary.payslip.periodStart,
        periodEnd: summary.payslip.periodEnd,
        message:
          `Lønnsslippen viser ${formatHours(hours)} avspasering. Du og arbeidsgiver kan avtale at selve ` +
          `overtidstimene tas ut som fri, men overtidstillegget skal likevel betales i penger — det kan ` +
          `ikke avspaseres bort. Vi finner ingen overtidslinje med tillegg på denne slippen.`,
        evidence: [
          ...timeOff.map((line) => ev(line.label, formatHours(line.hours ?? 0))),
          ev('Avspasert til sammen', formatHours(hours)),
          ev('Tillegg', withSource(formatPercent(supplementPercent), supplement)),
          ev('Overtidstillegg betalt', formatKr(paidSupplement + paidSupplement100)),
        ],
        calculation,
        amountOre: calculation.resultOre,
        documentRefs: [...refsFromSummary(summary), ...contractRef(context)],
      }),
    );
  }

  /* ------------------------------------------------- 2. merarbeid, forklart én gang */
  if (merarbeidByWeek.size > 0 && context.contractedWeeklyHours < weeklyLimit) {
    const total = roundHours([...merarbeidByWeek.values()].reduce((a, b) => a + b, 0));
    const weeks = context.weeks.filter((week) => merarbeidByWeek.has(week.key));
    const first = weeks[0]!;
    const last = weeks[weeks.length - 1]!;

    flags.push(
      buildFlag(context, {
        key: 'merarbeid',
        severity: 'til_info',
        title: `${formatHours(total)} merarbeid — ikke det samme som overtid`,
        periodLabel: `${first.label} – ${last.label}`,
        periodStart: first.start,
        periodEnd: last.end,
        message:
          `Du har jobbet ${formatHours(total)} mer enn kontrakten din på ` +
          `${formatHours(context.contractedWeeklyHours)} i uka, men fortsatt innenfor lovens grenser ` +
          `(${formatHours(dailyLimit)} per døgn og ${formatHours(weeklyLimit)} per uke). ` +
          `Det kalles merarbeid. Merarbeid skal betales som vanlige timer, men gir ikke krav på ` +
          `overtidstillegg etter loven. Har du jobbet jevnlig merarbeid i tolv måneder, kan du ha rett ` +
          `til en større stilling — se den egne flagget om det.`,
        evidence: [
          ev('Avtalt arbeidstid', formatHours(context.contractedWeeklyHours)),
          ev('Grense per døgn', withSource(formatHours(dailyLimit), daily)),
          ev('Grense per uke', withSource(formatHours(weeklyLimit), weekly)),
          ev('Merarbeid til sammen', formatHours(total)),
          ev('Uker med merarbeid', String(merarbeidByWeek.size)),
          ...weeks.slice(0, 8).map((week) =>
            ev(week.label, `${formatHours(week.workedHours)} jobbet, ${formatHours(merarbeidByWeek.get(week.key)!)} over avtalt`),
          ),
        ],
        amountOre: null,
        documentRefs: contractRef(context),
      }),
    );
  }

  /* --------------------------------------------- 3. grensene for hvor mye overtid */
  const per7Days = maxOvertimePer7Days(context.contract, context.rule);
  const per4Weeks = maxOvertimePer4Weeks(context.contract, context.rule);
  const per52Weeks = maxOvertimePer52Weeks(context.contract, context.rule);
  const maxPerWeek = per7Days.value;
  const maxPer4Weeks = per4Weeks.value;
  const maxPer52Weeks = per52Weeks.value;

  for (const week of context.weeks) {
    const hours = overtimeByWeek.get(week.key) ?? 0;
    if (hours <= maxPerWeek) continue;
    flags.push(
      buildFlag(context, {
        key: `grense-uke:${week.key}`,
        severity: 'bor_sjekkes',
        title: 'Mer overtid enn loven tillater i løpet av sju dager',
        periodLabel: week.label,
        periodStart: week.start,
        periodEnd: week.end,
        message:
          `Overtid skal som hovedregel ikke overstige ${formatHours(maxPerWeek)} i løpet av sju dager. ` +
          `I ${week.label.toLowerCase()} regner vi ${formatHours(hours)} overtid. Høyere grenser kan følge av ` +
          `avtale med tillitsvalgte eller tillatelse fra Arbeidstilsynet.`,
        evidence: [
          ev('Overtid denne uka', formatHours(hours)),
          ev('Grensen vi måler mot', withSource(formatHours(maxPerWeek), per7Days)),
        ],
        amountOre: null,
        documentRefs: refsFromSegments(context.effective.filter((s) => isWithin(s.date, week.start, week.end))),
      }),
    );
  }

  const completeWeeks = context.weeks.filter((week) => isComplete(week, range));
  for (let i = 0; i + 3 < completeWeeks.length; i += 1) {
    const window = completeWeeks.slice(i, i + 4);
    const first = window[0]!;
    const last = window[3]!;
    // Only a genuinely consecutive four-week window counts.
    if (toEpochDay(last.start) - toEpochDay(first.start) !== 21) continue;
    const hours = roundHours(window.reduce((sum, week) => sum + (overtimeByWeek.get(week.key) ?? 0), 0));
    if (hours <= maxPer4Weeks) continue;
    flags.push(
      buildFlag(context, {
        key: `grense-4uker:${first.key}`,
        severity: 'bor_sjekkes',
        title: `Mer enn ${formatHours(maxPer4Weeks)} overtid på fire uker`,
        periodLabel: `${first.label} – ${last.label}`,
        periodStart: first.start,
        periodEnd: last.end,
        message:
          `Overtid skal som hovedregel ikke overstige ${formatHours(maxPer4Weeks)} i fire sammenhengende uker. ` +
          `Fra ${first.label.toLowerCase()} til ${last.label.toLowerCase()} regner vi ${formatHours(hours)}.`,
        evidence: [
          ev('Overtid i perioden', formatHours(hours)),
          ev('Grensen vi måler mot', withSource(formatHours(maxPer4Weeks), per4Weeks)),
        ],
        amountOre: null,
      }),
    );
    break; // one flag is enough to make the point
  }

  const totalOvertime = roundHours(completeWeeks.reduce((sum, week) => sum + (overtimeByWeek.get(week.key) ?? 0), 0));
  if (totalOvertime > maxPer52Weeks) {
    const first = completeWeeks[0]!;
    const last = completeWeeks[completeWeeks.length - 1]!;
    flags.push(
      buildFlag(context, {
        key: 'grense-52uker',
        severity: 'bor_sjekkes',
        title: `Mer enn ${formatHours(maxPer52Weeks)} overtid i perioden`,
        periodLabel: `${first.label} – ${last.label}`,
        periodStart: first.start,
        periodEnd: last.end,
        message:
          `Overtid skal som hovedregel ikke overstige ${formatHours(maxPer52Weeks)} i løpet av 52 uker. ` +
          `I dataene dine regner vi ${formatHours(totalOvertime)}.`,
        evidence: [
          ev('Overtid til sammen', formatHours(totalOvertime)),
          ev('Grensen vi måler mot', withSource(formatHours(maxPer52Weeks), per52Weeks)),
        ],
        amountOre: null,
      }),
    );
  }

  return flags;
};

export { dailyExcesses };
