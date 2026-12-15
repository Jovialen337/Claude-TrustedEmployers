/**
 * Rule: is every hour you worked actually paid — in the right category, at the right rate?
 *
 * Compared per payslip period, because a monthly payslip states hours for the whole month
 * and splitting them across weeks would be invented data. The weeks inside the period are
 * still listed as evidence, since the scheduled side *is* known per week.
 *
 * A shift that crosses a period boundary keeps its hours on their own calendar days, but a
 * shortfall can be explained by hours the payslip before it paid for without being able to
 * account for them itself — see `carryInHours`. Without that, a night worker was told six
 * hours were unpaid every single month, when the earlier payslip had paid the whole shift.
 *
 * Money: this rule claims the missing **base** pay. The 40 % overtime supplement is claimed
 * by the overtime rule, and tillegg by the supplements rule, so nothing double counts.
 */
import {
  carryInHours,
  carryOutHours,
  explainedByPreviousPeriod,
  followsDirectly,
  hoursInRange,
  isBackPayLine,
  lineHours,
  paidWorkHoursIfReplaced,
  surplusForNext,
} from '../aggregate';
import { hourlyRateExplanation } from '../derive';
import { formatHours, formatKr, hoursTimesRate, roundHours } from '../money';
import { CATEGORY_LABELS, WORK_HOUR_CATEGORIES, type Flag, type PayslipCategory, type PayslipLine } from '../schemas';
import { isWithin } from '../time';
import {
  buildFlag,
  contractRef,
  ev,
  hoursTimesRateCalculation,
  isComplete,
  numberParam,
  overlapCaveat,
  refsFromSegments,
  refsFromSummary,
} from './helpers';
import type { RuleContext, RuleFn } from './types';

const RATE_CHECKED_CATEGORIES: PayslipCategory[] = ['ordinaer', 'merarbeid'];

export const scheduledVsPaid: RuleFn = (context: RuleContext): Flag[] => {
  const flags: Flag[] = [];
  const tolerance = numberParam(context.rule, 'tolerance_hours', 0.25);
  const minAmountOre = numberParam(context.rule, 'min_amount_ore', 2000);
  const rateTolerance = numberParam(context.rule, 'rate_tolerance_ore', 50);
  const rate = context.hourlyRateOre;

  /* ------------------------------------------- timer jobbet vs timer betalt */
  /**
   * The previous period, for hours paid there in advance: a night shift over the period's
   * end that the employer paid in full on the payslip for the period it started in.
   * `context.summaries` holds non-overlapping periods in date order, so "previous" is
   * defined by the dates alone and never by the order payslips were entered in.
   */
  let previous: { end: string; surplus: number; backPay: PayslipLine[] } | null = null;

  for (const summary of context.summaries) {
    const { periodStart, periodEnd } = summary.payslip;
    const worked = roundHours(hoursInRange(context.effective, periodStart, periodEnd));
    const paid = roundHours(summary.paidWorkHours);
    const crossing = roundHours(carryInHours(context.effective, periodStart, periodEnd));
    const before = previous !== null && followsDirectly(previous.end, periodStart) ? previous : null;
    /** Hours of this period the previous payslip had already paid. */
    const prepaid = roundHours(Math.min(crossing, before?.surplus ?? 0));
    const carriedIn = roundHours(explainedByPreviousPeriod(worked - paid, crossing, before?.surplus ?? 0));
    // Set for the next period before anything below can skip the rest of this iteration.
    previous = {
      end: periodEnd,
      surplus: roundHours(
        surplusForNext(paid, worked, prepaid, roundHours(carryOutHours(context.effective, periodStart, periodEnd))),
      ),
      backPay: summary.payslip.lines.filter(
        (line) => isBackPayLine(line) && (WORK_HOUR_CATEGORIES as readonly string[]).includes(line.category),
      ),
    };
    const missing = roundHours(worked - paid - carriedIn);
    /** The other reading of two payslips for the same dates: the later replaces the earlier. */
    const overlap = overlapCaveat(summary, WORK_HOUR_CATEGORIES);
    const missingIfReplaced = overlap.uncertain
      ? roundHours(worked - roundHours(paidWorkHoursIfReplaced(summary)) - prepaid)
      : missing;

    /*
     * A fixed monthly salary pays for the month, not for a count of hours, so there are no
     * paid hours on the payslip to compare against. Reading that as "nothing was paid"
     * claimed the worker's entire month back: 30 000 kr paid in full produced a 22 153,80 kr
     * claim marked "sannsynlig feil". For a fastlønn period the hours comparison is simply
     * not available, and saying so is the honest answer.
     */
    const fixedSalary = summary.byCategory.get('fastlonn');
    if (fixedSalary !== undefined && fixedSalary.amountOre > 0) {
      if (worked > tolerance) {
        flags.push(
          buildFlag(context, {
            key: `fastlonn:${summary.payslip.id}`,
            severity: 'til_info',
            title: 'Timene kan ikke sjekkes mot en fast månedslønn',
            periodLabel: summary.label,
            periodStart,
            periodEnd,
            message:
              `Lønnsslippen betaler en fast månedslønn på ${formatKr(fixedSalary.amountOre)}, ikke ` +
              `et antall timer, så vi kan ikke sammenligne time for time. Vaktene dine viser ` +
              `${formatHours(worked)} i perioden. Regnet mot timelønna vi har utledet ` +
              `(${formatKr(rate)}) svarer det til ` +
              `${formatKr(hoursTimesRateCalculation(worked, rate).resultOre)}. Ligger månedslønna ` +
              `under det, er det verdt å se nærmere på — men en fast lønn kan dekke flere eller ` +
              `færre timer fra måned til måned, så dette er ikke et krav.`,
            evidence: [
              ev('Fast månedslønn', formatKr(fixedSalary.amountOre)),
              ev('Jobbet i perioden', formatHours(worked)),
              ev('Timelønn lagt til grunn', `${formatKr(rate)} (${hourlyRateExplanation(context.contract)})`),
              ev('Timene regnet om', formatKr(hoursTimesRateCalculation(worked, rate).resultOre)),
            ],
            amountOre: null,
            documentRefs: refsFromSummary(summary),
          }),
        );
      }
      continue;
    }

    const unknownOre = summary.hoursUnknown.reduce((sum, line) => sum + line.amountOre, 0);
    const weekRows = () =>
      context.weeks
        .filter((week) => week.start >= periodStart && week.end <= periodEnd)
        .map((week) => ev(week.label, `${formatHours(week.workedHours)} jobbet`));
    const paidRows = () =>
      [...summary.byCategory.entries()]
        .filter(([, total]) => total.hours > 0)
        .map(([category, total]) => ev(CATEGORY_LABELS[category], formatHours(total.hours)));
    const periodRefs = () => [
      ...refsFromSummary(summary),
      ...refsFromSegments(context.effective.filter((s) => isWithin(s.date, periodStart, periodEnd))),
    ];

    if (unknownOre > 0 && missing > tolerance) {
      /*
       * Some of the pay is on a line with an amount but no hours, and no rate of its own to
       * work them out from. Those hours are unknown — not zero — so the comparison is done in
       * kroner instead, and what is left is something to check, not a probable error.
       */
      const expectedOre = hoursTimesRate(missing, rate);
      const uncoveredOre = expectedOre - unknownOre;
      const lineNames = summary.hoursUnknown.map((line) => `«${line.label}»`).join(', ');
      const covered = uncoveredOre < minAmountOre;
      flags.push(
        buildFlag(context, {
          key: `timer:${summary.payslip.id}`,
          severity: covered ? 'til_info' : 'bor_sjekkes',
          title: covered
            ? 'Lønnsslippen viser ikke timene på alle linjene'
            : `${formatKr(uncoveredOre)} kan mangle — timene står ikke på lønnsslippen`,
          periodLabel: summary.label,
          periodStart,
          periodEnd,
          message:
            `Vaktene dine viser ${formatHours(worked)} i perioden ${periodStart} – ${periodEnd}. ` +
            `Lønnsslippen har ${lineNames} med beløp, men uten timer og uten timesats, så vi vet ikke ` +
            `hvor mange timer ${summary.hoursUnknown.length === 1 ? 'den' : 'de'} betaler for. ` +
            (covered
              ? `Beløpet dekker det timene dine er verdt med ${formatKr(rate)} i timen, så vi finner ` +
                `ingen mangel. Skriv inn timene på linja for en sikker sjekk.`
              : `Regnet i kroner mangler ${formatKr(uncoveredOre)}: ${formatHours(missing)} × ` +
                `${formatKr(rate)} er ${formatKr(expectedOre)}, og linjene uten timer utgjør ` +
                `${formatKr(unknownOre)}. Skriv inn timene som står på linja, så kan vi sjekke ` +
                `time for time.`),
          evidence: [
            ev('Jobbet i perioden', formatHours(worked)),
            ev('Betalt i timer', formatHours(paid)),
            ...summary.hoursUnknown.map((line) => ev(`${line.label} (uten timer)`, formatKr(line.amountOre))),
            ev('Timelønn', `${formatKr(rate)} (${hourlyRateExplanation(context.contract)})`),
            ...overlap.evidence,
            ...weekRows(),
          ],
          ...(covered
            ? {}
            : {
                calculation: {
                  expression:
                    `${formatHours(missing)} × ${formatKr(rate)} = ${formatKr(expectedOre)} − ` +
                    `${formatKr(unknownOre)} uten timer = ${formatKr(uncoveredOre)}`,
                  resultOre: uncoveredOre,
                },
              }),
          amountOre: covered ? null : uncoveredOre,
          documentRefs: periodRefs(),
        }),
      );
    } else if (missing > tolerance || missingIfReplaced > tolerance) {
      const claimed = missing > tolerance ? missing : missingIfReplaced;
      const calculation = hoursTimesRateCalculation(claimed, rate);
      if (calculation.resultOre >= minAmountOre) {
        flags.push(
          buildFlag(context, {
            key: `timer:${summary.payslip.id}`,
            ...(overlap.uncertain ? { severity: 'bor_sjekkes' as const } : {}),
            title: `${formatHours(claimed)} jobbet, men ikke betalt`,
            periodLabel: summary.label,
            periodStart,
            periodEnd,
            message:
              `I perioden ${periodStart} – ${periodEnd} viser vaktene dine ${formatHours(worked)}, mens ` +
              `lønnsslippen betaler for ${formatHours(paid)}. Det er ${formatHours(claimed)} som ikke ser ut ` +
              `til å være betalt. Her er bare vanlig timelønn regnet med — eventuelt overtidstillegg eller ` +
              `kvelds-/helgetillegg kommer i tillegg og står som egne punkter.` +
              (overlap.uncertain
                ? missing > tolerance
                  ? ` Vi har lagt sammen ${summary.sources.length} lønnsslipper for de samme datoene. ` +
                    `Erstatter den ene den andre, mangler ${formatHours(missingIfReplaced)}.`
                  : ` Vi har ${summary.sources.length} lønnsslipper for de samme datoene. Lagt sammen ` +
                    `dekker de timene, men erstatter den ene den andre, mangler ${formatHours(claimed)}. ` +
                    `Sjekk hvilken som gjelder.`
                : ''),
            evidence: [
              ev('Jobbet i perioden', formatHours(worked)),
              ev('Betalt i perioden', formatHours(paid)),
              ...(carriedIn > 0
                ? [
                    ev(
                      'Betalt på forrige lønnsslipp',
                      `${formatHours(carriedIn)} fra vakt som startet før perioden`,
                    ),
                  ]
                : []),
              ev('Differanse', formatHours(claimed)),
              ev('Timelønn', `${formatKr(rate)} (${hourlyRateExplanation(context.contract)})`),
              ...(context.contract.paidBreak
                ? [ev('Pauser', 'Kontrakten sier at pausene er betalt, så de er regnet som arbeidstid.')]
                : []),
              ...overlap.evidence,
              ...weekRows(),
              ...paidRows(),
            ],
            calculation,
            amountOre: calculation.resultOre,
            documentRefs: periodRefs(),
          }),
        );
      }
    } else if (carriedIn > tolerance && before !== null && before.backPay.length > 0) {
      /*
       * The shortfall here is explained only by a surplus on the payslip before — and that
       * surplus sits on a line saying it pays for something earlier. Then it is not a night
       * shift paid in advance, and taking it as one would hide a real shortfall without a word.
       */
      const calculation = hoursTimesRateCalculation(carriedIn, rate);
      if (calculation.resultOre >= minAmountOre) {
        flags.push(
          buildFlag(context, {
            key: `timer-forklart-av-forrige:${summary.payslip.id}`,
            severity: 'bor_sjekkes',
            title: `${formatHours(carriedIn)} kan mangle — forklart bare av et overskudd på forrige lønnsslipp`,
            periodLabel: summary.label,
            periodStart,
            periodEnd,
            message:
              `Vaktene dine viser ${formatHours(worked)} i perioden, mens lønnsslippen betaler for ` +
              `${formatHours(paid)}. Forskjellen på ${formatHours(carriedIn)} er timer fra en vakt som ` +
              `startet i forrige periode, og forrige lønnsslipp betalte mer enn vaktene der viser. Det ` +
              `kan bety at hele vakta ble betalt der. Men overskuddet står på ` +
              `${before.backPay.map((line) => `«${line.label}»`).join(', ')}, som ser ut til å gjelde noe ` +
              `tidligere. Da er timene her kanskje ikke betalt. Sjekk med arbeidsgiver.`,
            evidence: [
              ev('Jobbet i perioden', formatHours(worked)),
              ev('Betalt i perioden', formatHours(paid)),
              ev('Overskudd på forrige lønnsslipp brukt', formatHours(carriedIn)),
              ...before.backPay.map((line) => ev('Linje på forrige lønnsslipp', line.label)),
              ev('Timelønn', `${formatKr(rate)} (${hourlyRateExplanation(context.contract)})`),
            ],
            calculation,
            amountOre: calculation.resultOre,
            documentRefs: periodRefs(),
          }),
        );
      }
    }

    /* ---------------------------------------------------------- feil timesats */
    for (const line of summary.payslip.lines) {
      if (!RATE_CHECKED_CATEGORIES.includes(line.category)) continue;
      const lineHoursPaid = lineHours(line);
      if (line.rateOre === null || lineHoursPaid === null || lineHoursPaid <= 0) continue;
      const shortfallPerHour = rate - line.rateOre;
      if (shortfallPerHour <= rateTolerance) continue;

      const amountOre = hoursTimesRate(lineHoursPaid, shortfallPerHour);
      if (amountOre < minAmountOre) continue;

      flags.push(
        buildFlag(context, {
          key: `sats:${summary.payslip.id}:${line.id}`,
          title: 'Lavere timesats enn kontrakten',
          periodLabel: summary.label,
          periodStart,
          periodEnd,
          message:
            `Kontrakten din sier ${formatKr(rate)} i timen, men linja «${line.label}» på lønnsslippen er ` +
            `betalt med ${formatKr(line.rateOre)}. For ${formatHours(lineHoursPaid)} blir differansen ` +
            `${formatKr(amountOre)}. Har du fått lønnsøkning eller endret sats, kan kontraktsatsen i appen ` +
            `være utdatert — sjekk hva som er riktig.`,
          evidence: [
            ev('Sats i kontrakten', formatKr(rate)),
            ev('Sats på lønnsslippen', formatKr(line.rateOre)),
            ev('Differanse per time', formatKr(shortfallPerHour)),
            ev('Timer på linja', formatHours(lineHoursPaid)),
            ev('Linje på lønnsslippen', line.label),
          ],
          calculation: {
            expression: `${formatHours(lineHoursPaid)} × (${formatKr(rate)} − ${formatKr(line.rateOre)}) = ${formatKr(amountOre)}`,
            resultOre: amountOre,
          },
          amountOre,
          documentRefs: [...refsFromSummary(summary), ...contractRef(context)],
        }),
      );
    }
  }

  /* ------------------------------------------------ måneder uten lønnsslipp */
  for (const month of context.months) {
    if (!isComplete(month, context.dataRange)) continue;
    if (month.workedHours <= 0) continue;
    const overlapping = context.summaries.filter(
      (summary) => summary.payslip.periodStart <= month.end && summary.payslip.periodEnd >= month.start,
    );
    if (overlapping.length > 0) continue;

    flags.push(
      buildFlag(context, {
        key: `mangler-lonnsslipp:${month.key}`,
        severity: 'til_info',
        title: 'Vi mangler lønnsslipp for denne måneden',
        periodLabel: month.label,
        periodStart: month.start,
        periodEnd: month.end,
        message:
          `Du har ${formatHours(month.workedHours)} registrert i ${month.label}, men vi har ingen lønnsslipp ` +
          `for perioden. Legg den inn for å få sjekket om timene er betalt. Anslag hvis alt skulle vært betalt ` +
          `som vanlige timer: ${formatKr(hoursTimesRate(month.workedHours, rate))}.`,
        evidence: [
          ev('Timer registrert', formatHours(month.workedHours)),
          ev('Lønnsslipper for perioden', '0'),
        ],
        amountOre: null,
      }),
    );
  }

  return flags;
};
