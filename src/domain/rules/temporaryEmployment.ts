/**
 * Rule: temporary employment (AML § 14-9).
 *
 * A temporary contract must state the basis for being temporary; without one, the position is
 * to be regarded as permanent. And after more than three years of continuous temporary
 * employment on the bases in § 14-9 andre ledd bokstav a and b (work of a temporary nature,
 * vikariat) the worker counts as permanently employed. The three-year rule does not cover
 * praksisarbeid, arbeidsmarkedstiltak or idrett (bokstav c–e), nor a tariff agreement under
 * fjerde ledd. For work of a temporary nature begun before 1 January 2024, a transitional rule
 * keeps the old limit of four years.
 */
import type { Flag } from '../schemas';
import { daysBetween, formatDateLong } from '../time';
import { buildFlag, contractRef, ev, numberParam } from './helpers';
import type { RuleContext, RuleFn } from './types';

type Basis = 'midlertidig_karakter' | 'vikariat' | 'utenfor_treaarsregelen' | 'ukjent';

/**
 * What the contract's own words say the basis is. The field is free text, so this reads it
 * only where it is plain, and leaves everything else as «ukjent» — which keeps the flag, with
 * the condition spelled out, rather than guessing it away.
 */
export function temporaryBasisKind(text: string | null): Basis {
  if (text === null || text.trim() === '') return 'ukjent';
  const basis = text.toLowerCase();
  // Vikariat first: «Vikar for trener» or «Vikariat, avtalt etter tariffavtale» is still a vikariat,
  // and § 14-9 sjuende ledd covers it whatever the person being replaced does.
  if (/bokstav\s*b\b|vikar/.test(basis)) return 'vikariat';
  if (/bokstav\s*[cde]\b|praksis|arbeidsmarkedstiltak|\bnav\b|idrett|trener|dommer|kunstnerisk/.test(basis)) {
    return 'utenfor_treaarsregelen';
  }
  // A tariff agreement under fjerde ledd covers artistic, research or sports work; on its own,
  // «tariffavtale» or «forskning» says too little to drop the flag, so they stay unknown.
  if (/\bfjerde ledd\b/.test(basis)) return 'utenfor_treaarsregelen';
  if (/bokstav\s*a\b|midlertidig karakter|sesong|prosjekt|engasjement|toppbelastning/.test(basis)) {
    return 'midlertidig_karakter';
  }
  return 'ukjent';
}

export const temporaryEmployment: RuleFn = (context: RuleContext): Flag[] => {
  const contract = context.contract;
  if (contract.employmentType !== 'midlertidig') return [];
  const range = context.dataRange;
  if (!range) return [];

  const flags: Flag[] = [];
  const yearsToPermanent = numberParam(context.rule, 'years_to_permanent', 3);

  /* ------------------------------- grunnlaget for midlertidigheten */
  if (contract.temporaryBasis === null || contract.temporaryBasis.trim() === '') {
    flags.push(
      buildFlag(context, {
        key: 'mangler-grunnlag',
        severity: 'bor_sjekkes',
        title: 'Kontrakten sier ikke hvorfor stillingen er midlertidig',
        periodLabel: 'Hele perioden',
        periodStart: range.start,
        periodEnd: range.end,
        message:
          `En midlertidig ansettelse skal være skriftlig, og arbeidsavtalen skal oppgi grunnlaget for at ` +
          `den er midlertidig. Mangler grunnlaget, skal stillingen som hovedregel regnes som fast. ` +
          `Sjekk om det står noe om dette i avtalen din — og hvis ikke, ta det opp.`,
        evidence: [
          ev('Ansettelsesform', 'Midlertidig'),
          ev('Grunnlag oppgitt i kontrakten', 'Nei'),
        ],
        amountOre: null,
        documentRefs: contractRef(context),
      }),
    );
  }

  /* --------------------------------- treårsregelen (§ 14-9 sjuende ledd) */
  const basis = temporaryBasisKind(contract.temporaryBasis);
  // Praksisarbeid, arbeidsmarkedstiltak, idrett og tariffavtale etter fjerde ledd: sjuende ledd
  // gjelder ikke, så det er ingenting å telle opp mot.
  if (basis === 'utenfor_treaarsregelen') return flags;

  const transitionYear = numberParam(context.rule, 'transition_year', 2024);
  const yearsBeforeTransition = numberParam(context.rule, 'years_to_permanent_before_transition', 4);
  const startedBeforeTransition = contract.startDate < `${transitionYear}-01-01`;
  // Overgangsregelen gjelder arbeid av midlertidig karakter. Vet vi ikke grunnlaget, kan den gjelde.
  const transitionApplies = startedBeforeTransition && basis === 'midlertidig_karakter';
  const transitionMayApply = startedBeforeTransition && basis === 'ukjent';
  const limitYears = transitionApplies ? yearsBeforeTransition : yearsToPermanent;

  const servedDays = daysBetween(contract.startDate, range.end);
  const servedYears = servedDays / 365.25;

  /*
   * «Mer enn tre år» er tre kalenderår, ikke 1 095 dager. Regnet som dager gikk grensen i
   * gjennomsnittsår, og en ansettelse fra 1. mars 2023 ble regnet som over tre år allerede
   * 25. februar 2026 — noen dager for tidlig, i en melding som sier at du er fast ansatt.
   * Datoen skal være den samme dagen tre år etter.
   */
  const [startYear, startMonth, startDay] = contract.startDate.split('-');
  const anniversary = `${Number(startYear) + limitYears}-${startMonth}-${startDay}`;

  if (range.end > anniversary) {
    const condition =
      basis === 'ukjent'
        ? `Det gjelder når grunnlaget er arbeid av midlertidig karakter eller vikariat (eller begge), ` +
          `ikke praksisarbeid, arbeidsmarkedstiltak eller idrett. Vi kan ikke lese grunnlaget sikkert ` +
          `ut av kontrakten, så sjekk hva den sier. `
        : '';
    const transition = transitionApplies
      ? `Du ble ansatt før 1. januar ${transitionYear} for arbeid av midlertidig karakter, og da gjelder ` +
        `fortsatt den gamle grensen på ${yearsBeforeTransition} år. `
      : transitionMayApply
        ? `Begynte du før 1. januar ${transitionYear} på grunn av at arbeidet var av midlertidig karakter, ` +
          `gjelder fortsatt den gamle grensen på ${yearsBeforeTransition} år, og da er du ikke over den ennå ` +
          `hvis du har vært ansatt i under ${yearsBeforeTransition} år. `
        : '';
    flags.push(
      buildFlag(context, {
        key: 'treaarsregelen',
        severity: 'bor_sjekkes',
        title: `Du har vært midlertidig ansatt i over ${limitYears} år`,
        periodLabel: 'Hele perioden',
        periodStart: range.start,
        periodEnd: range.end,
        message:
          `Du har vært ansatt siden ${formatDateLong(contract.startDate)}, altså mer enn ` +
          `${limitYears} år. Har du vært sammenhengende midlertidig ansatt i mer enn ` +
          `${limitYears} år, regnes du som fast ansatt. ${condition}${transition}` +
          `Vi vet ikke om ansettelsen har vært sammenhengende, så sjekk det selv: fravær trekkes ikke ` +
          `fra, og korte avbrudd bryter normalt ikke sammenhengen. Ta det opp skriftlig, og kontakt ` +
          `fagforeningen din hvis du blir møtt med nei.`,
        evidence: [
          ev('Ansatt fra', formatDateLong(contract.startDate)),
          ev('Så langt vi ser', `${Math.floor(servedYears)} år og ${Math.round((servedYears % 1) * 12)} måneder`),
          ev('Grunnlag i kontrakten', contract.temporaryBasis?.trim() || 'Ikke oppgitt'),
          ev('Grensen i loven', `${limitYears} år`),
        ],
        amountOre: null,
        documentRefs: contractRef(context),
      }),
    );
  }

  return flags;
};
