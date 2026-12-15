/**
 * Rule: kvelds-, natt-, helge- og helligdagstillegg.
 *
 * Supplements do not follow from arbeidsmiljøloven. They follow from the contract or the
 * tariff agreement, so this rule uses only the windows and rates the user has entered from
 * their own papers. With nothing entered, it says so instead of guessing a rate.
 */
import {
  categoryAmountOre,
  explainedByPreviousPeriod,
  followsDirectly,
  lineHours,
  payslipBaseRateOre,
  supplementHours,
  surplusForNext,
  type PayslipSummary,
} from '../aggregate';
import { formatHours, formatKr, formatPercent, hoursTimesRate, mulOre, roundHours } from '../money';
import {
  CATEGORY_LABELS,
  SUPPLEMENT_CATEGORY_BY_KIND,
  type DateStr,
  type Flag,
  type PayslipCategory,
  type Supplement,
} from '../schemas';
import {
  buildFlag,
  contractRef,
  ev,
  numberParam,
  overlapCaveat,
  periodRateEvidence,
  rateForPeriod,
  refsFromSummary,
} from './helpers';
import { addDays, isWithin } from '../time';
import type { RuleContext, RuleFn } from './types';

/**
 * The holiday supplement paid inside a holiday line's rate. Payroll often pays holiday hours on
 * one line, «Helligdag 100 %, 8 t × 397,00», with the supplement in the rate instead of on a line
 * of its own. Read as hours only, that claimed the whole supplement again. What the line pays
 * above the payslip's ordinary rate is the supplement.
 */
function embeddedHolidaySupplementOre(summary: PayslipSummary, contractRateOre: number): number {
  const base = payslipBaseRateOre(summary.payslip, contractRateOre);
  return summary.payslip.lines
    .filter((line) => line.category === 'helligdag_arbeid')
    .reduce((sum, line) => {
      const hours = lineHours(line);
      const rate = line.rateOre ?? (hours !== null && hours > 0 ? Math.round(line.amountOre / hours) : null);
      if (hours === null || rate === null) return sum;
      return sum + Math.max(0, hoursTimesRate(hours, rate - base));
    }, 0);
}

function expectedOre(supplement: Supplement, hours: number, hourlyRateOre: number): number {
  return supplement.rate.kind === 'per_hour_ore'
    ? hoursTimesRate(hours, supplement.rate.value)
    : mulOre(hoursTimesRate(hours, hourlyRateOre), supplement.rate.value / 100);
}

function rateText(supplement: Supplement): string {
  return supplement.rate.kind === 'per_hour_ore'
    ? `${formatKr(supplement.rate.value)} per time`
    : `${formatPercent(supplement.rate.value)} av timelønn`;
}

function windowText(supplement: Supplement): string {
  const time =
    supplement.fromTime !== null && supplement.toTime !== null
      ? `${supplement.fromTime}–${supplement.toTime}`
      : 'hele dagen';
  if (supplement.weekdays !== null) return `${time}, ukedag ${supplement.weekdays.join(', ')}`;
  if (supplement.kind === 'helg') return `${time}, lørdag og søndag`;
  if (supplement.kind === 'helligdag') return `${time}, helligdager`;
  return time;
}

export const supplements: RuleFn = (context: RuleContext): Flag[] => {
  const flags: Flag[] = [];
  const tolerance = numberParam(context.rule, 'tolerance_ore', 500);
  const configured = context.contract.supplements;
  const range = context.dataRange;

  /* ------------------------------------------------- ingen tillegg registrert */
  if (configured.length === 0) {
    if (!range) return flags;
    return [
      buildFlag(context, {
        key: 'ingen-tillegg',
        severity: 'til_info',
        title: 'Vi har ingen avtalte tillegg å sjekke mot',
        periodLabel: 'Hele perioden',
        periodStart: range.start,
        periodEnd: range.end,
        message:
          `Kvelds-, natt-, helge- og helligdagstillegg følger av kontrakten eller tariffavtalen din, ikke av ` +
          `arbeidsmiljøloven. Vi har ikke fått lagt inn noen slike tillegg, så de er ikke sjekket. ` +
          `Står det tillegg i kontrakten eller tariffavtalen din, legg dem inn under Innstillinger — da regner ` +
          `vi ut hva du skulle hatt.`,
        evidence: [
          ev('Tillegg lagt inn', '0'),
          ev('Tariffavtale i kontrakten', context.contract.tariffavtale ?? 'Ingen oppgitt'),
        ],
        amountOre: null,
        documentRefs: contractRef(context),
      }),
    ];
  }

  /* ------------------------- per lønnsperiode, gruppert per lønnsslippkategori */
  const byCategory = new Map<PayslipCategory, Supplement[]>();
  for (const supplement of configured) {
    const category = SUPPLEMENT_CATEGORY_BY_KIND[supplement.kind];
    byCategory.set(category, [...(byCategory.get(category) ?? []), supplement]);
  }

  /**
   * Per category: what the previous payslip paid in tillegg beyond what its own hours call
   * for. A night shift crossing the period boundary is usually paid in full on that payslip,
   * so the hours after midnight must not be claimed again here — the same reasoning as for
   * the hours themselves, see `carryInHours`. `context.summaries` is sorted by period start.
   */
  let previous: { end: DateStr; surplus: Map<PayslipCategory, number> } | null = null;

  for (const summary of context.summaries) {
    const { periodStart, periodEnd } = summary.payslip;
    const valued = rateForPeriod(context, summary);
    const unexplainedPaidAfter = new Map<PayslipCategory, number>();
    const surplusBefore =
      previous !== null && followsDirectly(previous.end, periodStart) ? previous.surplus : new Map<PayslipCategory, number>();

    for (const [category, group] of byCategory) {
      let expected = 0;
      /** Of `expected`, the part belonging to a shift that started before this period. */
      let expectedCrossing = 0;
      /** Tillegg after the period's end, on shifts that started inside it. */
      let expectedCrossingOut = 0;
      const rows = [];
      /** How the expected amount was arrived at, kept for the calculation line. */
      const workings: string[] = [];

      for (const supplement of group) {
        const hours = roundHours(supplementHours(context.effective, supplement, periodStart, periodEnd));
        if (hours <= 0) continue;
        const ore = expectedOre(supplement, hours, valued.rateOre);
        expected += ore;
        const crossingHours = roundHours(
          supplementHours(
            context.effective,
            supplement,
            periodStart,
            periodEnd,
            (segment) => segment.shift.date < periodStart,
          ),
        );
        if (crossingHours > 0) {
          expectedCrossing += expectedOre(supplement, crossingHours, valued.rateOre);
        }
        rows.push(
          ev(
            supplement.label,
            `${formatHours(hours)} × ${rateText(supplement)} = ${formatKr(ore)} (${windowText(supplement)})`,
          ),
        );
        workings.push(
          supplement.rate.kind === 'per_hour_ore'
            ? `${formatHours(hours)} × ${formatKr(supplement.rate.value)}`
            : `${formatHours(hours)} × ${formatKr(valued.rateOre)} × ${formatPercent(supplement.rate.value)}`,
        );
      }

      for (const supplement of group) {
        const outHours = roundHours(
          supplementHours(
            context.effective,
            supplement,
            addDays(periodEnd, 1),
            addDays(periodEnd, 2),
            (segment) => isWithin(segment.shift.date, periodStart, periodEnd),
          ),
        );
        if (outHours > 0) expectedCrossingOut += expectedOre(supplement, outHours, valued.rateOre);
      }

      const embedded = category === 'helligdagstillegg' ? embeddedHolidaySupplementOre(summary, context.hourlyRateOre) : 0;
      const paid = categoryAmountOre(summary, category) + embedded;
      const prepaid = Math.min(expectedCrossing, surplusBefore.get(category) ?? 0);
      // The same ledger as for the hours (see `surplusForNext`): what this period paid beyond
      // its own share, capped at what its shifts carried over the end.
      unexplainedPaidAfter.set(category, Math.round(surplusForNext(paid, expected, prepaid, expectedCrossingOut)));
      if (expected <= 0) continue;

      const carriedIn = Math.round(explainedByPreviousPeriod(expected - paid, expectedCrossing, prepaid));
      const missing = expected - paid - carriedIn;
      if (missing <= tolerance) continue;
      const overlap = overlapCaveat(summary, [category]);

      flags.push(
        buildFlag(context, {
          key: `${summary.payslip.id}:${category}`,
          ...(overlap.uncertain ? { severity: 'bor_sjekkes' as const } : {}),
          title: `${CATEGORY_LABELS[category]} mangler`,
          periodLabel: summary.label,
          periodStart,
          periodEnd,
          message:
            `Ut fra tidsrommene i kontrakten din skulle du hatt ${formatKr(expected)} i ` +
            `${CATEGORY_LABELS[category].toLowerCase()} for denne perioden. Lønnsslippen viser ` +
            `${formatKr(paid)}. Differansen er ${formatKr(missing)}. ` +
            `Satsene her er hentet fra det du har lagt inn fra kontrakten eller tariffavtalen — ` +
            `stemmer de ikke, rett dem opp, så blir regnestykket riktig.`,
          evidence: [
            ...rows,
            ev('Skulle hatt', formatKr(expected)),
            ev('På lønnsslippen', formatKr(paid)),
            ...(embedded > 0
              ? [ev('Herav i satsen på helligdagslinja', `${formatKr(embedded)} over vanlig timelønn`)]
              : []),
            ...(carriedIn > 0
              ? [ev('Betalt på forrige lønnsslipp', `${formatKr(carriedIn)} for vakt som startet før perioden`)]
              : []),
            ev('Differanse', formatKr(missing)),
            ...overlap.evidence,
            ...(group.some((s) => s.rate.kind === 'percent') ? periodRateEvidence(valued) : []),
            ev('Kilde til satsen', group.map((s) => s.source).join('; ')),
            ev('Hvor satsen kommer fra', 'Kontrakten eller tariffavtalen din — ikke arbeidsmiljøloven'),
          ],
          calculation: {
            // Show the working when there is one supplement of this kind; with several,
            // the per-supplement lines are in the evidence just above.
            expression:
              (workings.length === 1 ? `${workings[0]} = ${formatKr(expected)}` : formatKr(expected)) +
              ` − ${formatKr(paid)} betalt` +
              (carriedIn > 0 ? ` − ${formatKr(carriedIn)} betalt forrige periode` : '') +
              ` = ${formatKr(missing)}`,
            resultOre: missing,
          },
          amountOre: missing,
          documentRefs: [...refsFromSummary(summary), ...contractRef(context)],
        }),
      );
    }

    previous = { end: periodEnd, surplus: unexplainedPaidAfter };
  }

  return flags;
};
