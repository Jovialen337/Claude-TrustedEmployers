/**
 * Rule: minimum wage in an industry with a generally applied tariff agreement
 * (allmenngjøringsloven).
 *
 * Norway has no general statutory minimum wage, but in nine industries — among them
 * construction, cleaning, and accommodation, catering and serving — a nationwide agreement is
 * "allmenngjort" and its rates apply to everyone in that industry. The rates change, and this
 * app ships none: the user enters the rate that applies to them, and until then the rule only
 * says where to find it.
 */
import { lineHours } from '../aggregate';
import { formatHours, formatKr, hoursTimesRate } from '../money';
import type { DateStr, Evidence, Flag } from '../schemas';
import {
  BASE_RATE_CATEGORIES,
  buildFlag,
  contractRateApplies,
  contractRef,
  ev,
  numberParam,
  paidRateOre,
  refsFromSummary,
} from './helpers';
import type { RuleContext, RuleFn } from './types';

/** The industries where a generally applied agreement sets a minimum wage. */
export const ALLMENNGJORTE_INDUSTRIES = [
  'bygg',
  'renhold',
  'overnatting',
  'servering',
  'catering',
  'jordbruk',
  'gartneri',
  'fiskeindustri',
  'elektro',
  'godstransport',
  'persontransport',
  'turbil',
  'skipsverft',
] as const;

function industryLooksAllmenngjort(industry: string | null): boolean {
  if (industry === null) return false;
  const text = industry.toLowerCase();
  return ALLMENNGJORTE_INDUSTRIES.some((word) => text.includes(word));
}

/**
 * Whether the minimum the user entered applied to a period, by the date it applies from.
 * The same four answers as the contract rate (see contractRateStatus), for the same reason:
 * the 2026 minimum measured against a 2025 payslip that paid the 2025 minimum is a claim for
 * money nobody owes.
 */
type MinimumStatus = 'gjelder' | 'delvis' | 'for_satsen' | 'udatert';

function minimumStatus(from: DateStr | null, start: DateStr, end: DateStr): MinimumStatus {
  if (from === null) return 'udatert';
  if (end < from) return 'for_satsen';
  if (start < from) return 'delvis';
  return 'gjelder';
}

export const minimumWage: RuleFn = (context: RuleContext): Flag[] => {
  const range = context.dataRange;
  if (!range) return [];

  const contract = context.contract;
  const minimum = contract.allmenngjortMinimumHourlyOre;
  const tolerance = numberParam(context.rule, 'tolerance_ore', 50);

  /* -------------------------- brukeren har lagt inn en minstelønnssats */
  /*
   * Measured against what each payslip actually paid, not against the contract. An employer
   * who pays 220 kr on a 198,50 kr contract meets a 215 kr minimum; comparing the contract
   * claimed 1 320 kr that was never owed. And where the contract's own rate is above the paid
   * rate, the rate flag already claims up to the contract's rate — this rule claims only what
   * is left below the minimum after that, so no krone is claimed twice.
   */
  if (minimum !== null && minimum > 0) {
    const flags: Flag[] = [];

    if (minimum - context.hourlyRateOre > tolerance) {
      flags.push(
        buildFlag(context, {
          key: 'kontrakt-under-minstelonn',
          severity: 'bor_sjekkes',
          title: 'Kontrakten gir lavere timelønn enn minstelønna i bransjen',
          periodLabel: 'Hele perioden',
          periodStart: range.start,
          periodEnd: range.end,
          message:
            `Kontrakten din gir ${formatKr(context.hourlyRateOre)} i timen, og du har lagt inn ` +
            `${formatKr(minimum)} som minstelønn. En avtale om lavere lønn enn den allmenngjorte ` +
            `minstelønna gjelder ikke. Om du faktisk har fått for lite, ser vi på lønnsslippene — se ` +
            `egne punkter for hver periode.`,
          evidence: [
            ev('Minstelønn du har lagt inn', formatKr(minimum)),
            ev('Timelønn i kontrakten', formatKr(context.hourlyRateOre)),
            ev('Bransje', contract.industry ?? 'Ikke oppgitt'),
          ],
          amountOre: null,
          documentRefs: contractRef(context),
        }),
      );
    }

    const from = contract.allmenngjortMinimumFrom;
    for (const summary of context.summaries) {
      const status = minimumStatus(from, summary.payslip.periodStart, summary.payslip.periodEnd);
      // Up to which rate the rate flag already claims for this period.
      const claimedUpTo = contractRateApplies(context, summary) ? context.hourlyRateOre : 0;
      const rows: Evidence[] = [];
      const workings: string[] = [];
      let amountOre = 0;
      let hours = 0;
      // Whether some line was paid below the contract rate, so that a rate flag exists for it.
      let belowContract = false;
      for (const line of summary.payslip.lines) {
        if (!BASE_RATE_CATEGORIES.includes(line.category)) continue;
        const paid = paidRateOre(line);
        const lineHoursPaid = lineHours(line);
        if (paid === null || lineHoursPaid === null || lineHoursPaid <= 0) continue;
        const floor = Math.max(paid, claimedUpTo);
        const perHour = minimum - floor;
        if (perHour <= tolerance) continue;
        if (paid < claimedUpTo) belowContract = true;
        const lineAmount = hoursTimesRate(lineHoursPaid, perHour);
        amountOre += lineAmount;
        hours += lineHoursPaid;
        rows.push(ev(line.label, `${formatHours(lineHoursPaid)} betalt med ${formatKr(paid)}`));
        workings.push(`${formatHours(lineHoursPaid)} × (${formatKr(minimum)} − ${formatKr(floor)})`);
      }
      if (amountOre <= 0) continue;

      const sure = status === 'gjelder';
      const why: Record<Exclude<MinimumStatus, 'gjelder'>, string> = {
        udatert:
          `Minstelønna du har lagt inn, har ingen dato. Satsene reguleres hvert år, så den som gjelder ` +
          `i dag, gjaldt kanskje ikke da. Skriv inn datoen satsen gjelder fra under Kontrakt, så ` +
          `sjekker vi mot riktig sats. Til da regner vi ikke dette med i noe krav.`,
        delvis:
          `Minstelønna du har lagt inn, gjelder fra ${from}, midt i perioden. Hva minstelønna var før ` +
          `den datoen, vet vi ikke, så vi regner ikke ut noe krav. Sjekk hvilken sats som gjaldt.`,
        for_satsen:
          `Minstelønna du har lagt inn, gjelder fra ${from}, etter denne perioden. Hvilken minstelønn ` +
          `gjaldt da? Vi krever ingenting her før vi vet det.`,
      };

      flags.push(
        buildFlag(context, {
          key: `under-minstelonn:${summary.payslip.id}`,
          severity: sure ? 'sannsynlig_feil' : 'bor_sjekkes',
          title: sure
            ? 'Betalt under minstelønna i bransjen'
            : 'Betalt under minstelønna du har lagt inn — gjaldt en annen minstelønn da?',
          periodLabel: summary.label,
          periodStart: summary.payslip.periodStart,
          periodEnd: summary.payslip.periodEnd,
          message:
            `I bransjer med allmenngjort tariffavtale gjelder en lovbestemt minstelønn for alle, uansett om ` +
            `arbeidsgiver er bundet av tariffavtalen. Du har lagt inn ${formatKr(minimum)} som minstelønn, ` +
            `og lønnsslippen betaler ${formatHours(hours)} under den. ` +
            (belowContract && claimedUpTo < minimum
              ? `Differansen opp til kontraktens ${formatKr(claimedUpTo)} står i punktet om timesats; her er ` +
                `bare resten opp til minstelønna regnet med. `
              : '') +
            (sure
              ? `Minstelønna du har lagt inn, gjelder fra ${from}, før denne perioden. `
              : `For disse timene blir forskjellen ${formatKr(amountOre)}. ${why[status as Exclude<MinimumStatus, 'gjelder'>]} `) +
            `Sjekk satsen på arbeidstilsynet.no. Det finnes egne satser for alder, fagbrev og erfaring.`,
          evidence: [
            ev('Minstelønn du har lagt inn', formatKr(minimum)),
            ev('Minstelønna gjelder fra', from ?? 'Ingen dato oppgitt'),
            ev('Timelønn i kontrakten', formatKr(context.hourlyRateOre)),
            ...rows,
            ev('Bransje', contract.industry ?? 'Ikke oppgitt'),
          ],
          calculation: {
            expression: `${workings.join(' + ')} = ${formatKr(amountOre)}`,
            resultOre: sure ? amountOre : null,
          },
          amountOre: sure ? amountOre : null,
          documentRefs: [...refsFromSummary(summary), ...contractRef(context)],
        }),
      );
    }
    return flags;
  }

  /* ------------- ingen sats lagt inn: si hvor den finnes, ikke gjett den */
  if (!industryLooksAllmenngjort(contract.industry)) return [];

  return [
    buildFlag(context, {
      key: 'minstelonn-ikke-lagt-inn',
      severity: 'til_info',
      title: 'Bransjen din kan ha lovbestemt minstelønn',
      periodLabel: 'Hele perioden',
      periodStart: range.start,
      periodEnd: range.end,
      message:
        `Du har oppgitt bransjen «${contract.industry}». I ni bransjer — blant annet bygg, renhold, ` +
        `overnatting, servering og catering, jordbruk og gartneri, fiskeindustri, elektro og transport — ` +
        `er tariffavtalen allmenngjort, og da gjelder en lovbestemt minstelønn for alle som jobber der. ` +
        `Vi har ikke lagt inn noen satser, fordi de endres jevnlig og avhenger av alder, fagbrev og ` +
        `erfaring. Finn satsen som gjelder deg på arbeidstilsynet.no, legg den inn under Kontrakt, og så ` +
        `sammenligner vi.`,
      evidence: [
        ev('Bransje', contract.industry ?? 'Ikke oppgitt'),
        ev('Timelønn i kontrakten', formatKr(context.hourlyRateOre)),
        ev('Minstelønn lagt inn', 'Nei'),
      ],
      amountOre: null,
      documentRefs: contractRef(context),
    }),
  ];
};
