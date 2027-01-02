/**
 * The provisions added in the second round: Sunday and holiday work (§ 10-10), night work
 * (§ 10-11), deductions from pay (§ 14-15), temporary employment (§ 14-9), the contract's
 * required contents (§ 14-6, § 10-7, § 10-3), holiday itself (ferieloven § 5, § 7), minimum
 * wage in a generally applied industry, the § 10-12 exemption, and time off in lieu of
 * overtime (§ 10-6).
 */
import { describe, expect, it } from 'vitest';
import { check, contract, flagsFor, line, ordinaryLine, payslip, shift, supplement } from './fixtures';

const AUGUST = { start: '2026-08-01', end: '2026-08-31' };

/** A run of weeks of Sunday shifts, to exercise the every-other-Sunday rule. */
function sundays(dates: readonly string[]) {
  return dates.map((date) => shift(date, '10:00', '18:00', { breakMinutes: 30 }));
}

describe('søndagsarbeid (§ 10-10)', () => {
  it('flagger to søndager på rad når det ikke finnes en skriftlig avtale', () => {
    const result = check({
      contract: contract({ contractedHoursPerWeek: 8 }),
      shifts: sundays(['2026-08-09', '2026-08-16', '2026-08-23']),
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(22.5)])],
    });
    const flag = flagsFor(result, 'sunday_work').find((f) => f.id.includes('annenhver-sondag'))!;
    expect(flag).toBeDefined();
    expect(flag.severity).toBe('bor_sjekkes');
    expect(flag.title).toContain('flere søndager på rad');
    expect(flag.evidence.find((e) => e.label === 'Søndager på rad')!.value).toBe('2');
    expect(flag.amountOre).toBeNull();
  });

  it('nedgraderer til info når kontrakten har en skriftlig søndagsavtale', () => {
    const result = check({
      contract: contract({ contractedHoursPerWeek: 8, sundayWorkAgreement: true }),
      shifts: sundays(['2026-08-09', '2026-08-16', '2026-08-23']),
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(22.5)])],
    });
    const flag = flagsFor(result, 'sunday_work').find((f) => f.id.includes('annenhver-sondag'))!;
    expect(flag.severity).toBe('til_info');
    expect(flag.evidence.find((e) => e.label === 'Skriftlig avtale oppgitt')!.value).toBe('Ja');
  });

  it('godtar annenhver søndag', () => {
    const result = check({
      contract: contract({ contractedHoursPerWeek: 8 }),
      shifts: sundays(['2026-08-09', '2026-08-23']),
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(15)])],
    });
    const flags = flagsFor(result, 'sunday_work');
    expect(flags).toHaveLength(1);
    expect(flags[0]!.severity).toBe('til_info');
    expect(flags[0]!.title).toContain('2 søn- eller helgedager');
  });
});

describe('nattarbeid (§ 10-11)', () => {
  it('regner timene mellom 21 og 06 som nattarbeid', () => {
    const result = check({
      contract: contract({ contractedHoursPerWeek: 8 }),
      shifts: [shift('2026-08-20', '22:00', '06:00')],
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(8)])],
    });
    const flag = flagsFor(result, 'night_work').find((f) => f.id.includes('nattarbeid'))!;
    expect(flag.title).toBe('8,0 t nattarbeid i perioden');
  });

  it('kaller deg nattarbeidstaker først når nattvaktene er jevnlige', () => {
    const one = check({
      contract: contract({ contractedHoursPerWeek: 8 }),
      shifts: [shift('2026-08-20', '22:00', '06:00')],
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(8)])],
    });
    expect(
      flagsFor(one, 'night_work')[0]!.evidence.find((e) => e.label === 'Regnes som nattarbeidstaker')!.value,
    ).toBe('Nei');

    const many = check({
      contract: contract({ contractedHoursPerWeek: 32 }),
      shifts: [
        shift('2026-08-17', '22:00', '06:00'),
        shift('2026-08-19', '22:00', '06:00'),
        shift('2026-08-21', '22:00', '06:00'),
        shift('2026-08-24', '22:00', '06:00'),
      ],
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(32)])],
    });
    const flag = flagsFor(many, 'night_work').find((f) => f.id.includes('nattarbeid'))!;
    expect(flag.evidence.find((e) => e.label === 'Regnes som nattarbeidstaker')!.value).toBe('Ja');
    expect(flag.severity).toBe('bor_sjekkes');
  });

  it('sier ingenting når ingen jobber om natten', () => {
    const result = check({
      shifts: [shift('2026-08-20', '10:00', '18:00', { breakMinutes: 30 })],
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(7.5)])],
    });
    expect(flagsFor(result, 'night_work')).toHaveLength(0);
  });
});

describe('trekk i lønn (§ 14-15)', () => {
  it('flagger et trekk og forklarer hva som er lovlig', () => {
    const result = check({
      shifts: [shift('2026-08-17', '10:00', '16:00')],
      payslips: [
        payslip(AUGUST.start, AUGUST.end, [
          ordinaryLine(6),
          line('trekk', null, null, 50000, 'Trekk for uniform'),
        ]),
      ],
    });
    const flag = flagsFor(result, 'wage_deductions')[0]!;
    expect(flag.title).toBe('500,00 kr er trukket fra lønna');
    expect(flag.message).toContain('Høyesterett');
    expect(flag.message).toContain('nok igjen å leve av');
    // Vi krever ikke pengene tilbake automatisk: lovligheten avhenger av avtalen.
    expect(flag.amountOre).toBeNull();
  });

  it('fanger også et negativt beløp som ikke er merket som trekk', () => {
    const result = check({
      shifts: [shift('2026-08-17', '10:00', '16:00')],
      payslips: [
        payslip(AUGUST.start, AUGUST.end, [ordinaryLine(6), line('annet', null, null, -25000, 'Kassedifferanse')]),
      ],
    });
    expect(flagsFor(result, 'wage_deductions')).toHaveLength(1);
  });

  it('flagger ikke en vanlig lønnsslipp uten trekk', () => {
    const result = check({
      shifts: [shift('2026-08-17', '10:00', '16:00')],
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(6)])],
    });
    expect(flagsFor(result, 'wage_deductions')).toHaveLength(0);
  });
});

describe('midlertidig ansettelse (§ 14-9)', () => {
  it('sier fra når grunnlaget for midlertidigheten mangler', () => {
    const result = check({
      contract: contract({ employmentType: 'midlertidig', temporaryBasis: null, startDate: '2026-01-01' }),
      shifts: [shift('2026-08-17', '10:00', '16:00')],
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(6)])],
    });
    const flag = flagsFor(result, 'temporary_employment').find((f) => f.id.includes('mangler-grunnlag'))!;
    expect(flag).toBeDefined();
    expect(flag.message).toContain('regnes som fast');
  });

  it('peker på treårsregelen', () => {
    const result = check({
      contract: contract({ employmentType: 'midlertidig', temporaryBasis: 'Vikar for fast ansatt', startDate: '2022-01-01' }),
      shifts: [shift('2026-08-17', '10:00', '16:00')],
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(6)])],
    });
    const flag = flagsFor(result, 'temporary_employment').find((f) => f.id.includes('treaarsregelen'))!;
    expect(flag).toBeDefined();
    expect(flag.title).toContain('over 3 år');
    // Grunnlaget står i kontrakten, så det andre funnet skal ikke komme.
    expect(flagsFor(result, 'temporary_employment')).toHaveLength(1);
  });

  it('sier ingenting til en fast ansatt', () => {
    const result = check({
      shifts: [shift('2026-08-17', '10:00', '16:00')],
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(6)])],
    });
    expect(flagsFor(result, 'temporary_employment')).toHaveLength(0);
  });

  const threeYearFlag = (temporaryBasis: string | null, startDate: string) =>
    flagsFor(
      check({
        contract: contract({ employmentType: 'midlertidig', temporaryBasis, startDate }),
        shifts: [shift('2026-08-17', '10:00', '16:00')],
        payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(6)])],
      }),
      'temporary_employment',
    ).find((f) => f.id.includes('treaarsregelen'));

  it('sier ikke at praksisarbeid, arbeidsmarkedstiltak eller idrett blir fast etter tre år', () => {
    // § 14-9 sjuende ledd gjelder bare «etter andre ledd bokstav a, b, tidligere f».
    expect(threeYearFlag('Praksisarbeid (§ 14-9 andre ledd bokstav c)', '2022-06-01')).toBeUndefined();
    expect(threeYearFlag('Arbeidsmarkedstiltak i regi av NAV', '2022-06-01')).toBeUndefined();
    expect(threeYearFlag('Idrettstrener', '2022-06-01')).toBeUndefined();
  });

  it('bruker fortsatt fire år for midlertidig karakter fra før 2024', () => {
    // Ansatt 1. januar 2023, data til 31. august 2026: 3 år og 8 måneder, under fire.
    expect(threeYearFlag('Sesongarbeid, arbeid av midlertidig karakter', '2023-01-01')).toBeUndefined();
    const flag = threeYearFlag('Sesongarbeid, arbeid av midlertidig karakter', '2022-06-01')!;
    expect(flag.title).toContain('over 4 år');
    expect(flag.message).toContain('gamle grensen på 4 år');
    // En vikar fra samme tid har treårsgrensen.
    expect(threeYearFlag('Vikar for fast ansatt', '2023-01-01')!.title).toContain('over 3 år');
  });

  it('gir treårsflagget til en vikar, uansett hvem vikaren erstatter', () => {
    for (const basis of ['Vikar for trener', 'Vikar for NAV-ansatt', 'Vikariat, avtalt etter tariffavtale']) {
      expect(threeYearFlag(basis, '2022-06-01')?.title, basis).toContain('over 3 år');
    }
  });

  it('sier hva regelen krever når grunnlaget ikke kan leses, og påstår aldri «uansett grunnlag»', () => {
    const flag = threeYearFlag('Økt behov', '2023-01-01')!;
    expect(flag.title).toContain('over 3 år');
    expect(flag.message).toContain('midlertidig karakter eller vikariat');
    expect(flag.message).toContain('ikke praksisarbeid');
    expect(flag.message).toContain('gamle grensen på 4 år');
    expect(flag.message).not.toContain('uansett');
    expect(flag.evidence.map((e) => e.value)).toContain('Økt behov');
  });
});

describe('minstelønn (allmenngjøringsloven)', () => {
  it('krever differansen når timelønna er under satsen brukeren har lagt inn', () => {
    // 6 t jobbet, kontrakt 198,50 kr, minstelønn 220,00 kr -> 6 × 21,50 = 129,00 kr.
    const result = check({
      contract: contract({ allmenngjortMinimumHourlyOre: 22000, allmenngjortMinimumFrom: '2026-01-01', industry: 'Servering' }),
      shifts: [shift('2026-08-17', '10:00', '16:00')],
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(6)])],
    });
    const flag = flagsFor(result, 'minimum_wage')[0]!;
    expect(flag.severity).toBe('sannsynlig_feil');
    expect(flag.amountOre).toBe(12900);
    expect(flag.calculation!.expression).toBe('6,0 t × (220,00 kr − 198,50 kr) = 129,00 kr');
  });

  it('måler mot satsen som faktisk ble betalt, ikke mot kontrakten', () => {
    // Kontrakt 198,50 kr, minstelønn 215,00 kr, 80 t betalt med 220,00 kr: ingenting mangler.
    const shifts = ['02', '03', '04', '05', '06', '09', '10', '11', '12', '13'].map((d) =>
      shift(`2026-03-${d}`, '08:00', '16:00', { kind: 'jobbet' }),
    );
    const run = (contractRate: number, paidRate: number) =>
      check({
        contract: contract({
          stillingsprosent: 100,
          industry: 'Renhold',
          allmenngjortMinimumHourlyOre: 21500,
          allmenngjortMinimumFrom: '2026-01-01',
          wage: { kind: 'hourly', amountOre: contractRate },
        }),
        shifts,
        payslips: [payslip('2026-03-01', '2026-03-31', [ordinaryLine(80, paidRate)])],
      });
    const paidAbove = run(19850, 22000);
    expect(flagsFor(paidAbove, 'minimum_wage').filter((f) => f.amountOre !== null)).toHaveLength(0);
    expect(paidAbove.totals.estimatedOwedOre).toBe(0);

    // Betalt 210,00 kr: 80 × 5,00 = 400,00 kr.
    const paidBelow = run(19850, 21000);
    const below = flagsFor(paidBelow, 'minimum_wage').find((f) => f.amountOre !== null)!;
    expect(below.severity).toBe('sannsynlig_feil');
    expect(below.amountOre).toBe(40000);

    // Kontrakt 220,00, betalt 210,00, minstelønn 215,00: satsflagget krever 800,00 kr, og
    // minstelønnsflagget krever ikke de samme kronene en gang til.
    const both = run(22000, 21000);
    expect(both.totals.estimatedOwedOre).toBe(80000);
    expect(flagsFor(both, 'minimum_wage').filter((f) => f.amountOre !== null)).toHaveLength(0);
  });

  it('krever ikke årets minstelønn for fjorårets lønnsslipper (K2-1)', () => {
    // Renhold: minstelønna var 226,00 i 2025 og 233,00 fra 1.1.2026. Arbeidsgiver betalte
    // akkurat minstelønna hvert år. Brukeren legger inn dagens sats, slik skjemaet ber om.
    const months = [
      ['2025-11-01', '2025-11-30', 22600],
      ['2025-12-01', '2025-12-31', 22600],
      ['2026-01-01', '2026-01-31', 23300],
    ] as const;
    const shifts = months.flatMap(([start]) =>
      ['03', '04', '05', '06', '07', '10', '11', '12'].map((d) => shift(`${start.slice(0, 8)}${d}`, '09:00', '16:30', { kind: 'jobbet' })),
    );
    const run = (from: string | null, janPaid = 23300, contractRate = 23300) =>
      check({
        contract: contract({
          startDate: '2024-08-01',
          stillingsprosent: 40,
          industry: 'renhold',
          allmenngjortMinimumHourlyOre: 23300,
          allmenngjortMinimumFrom: from,
          wage: { kind: 'hourly', amountOre: contractRate },
          wageFrom: null,
        }),
        shifts,
        payslips: months.map(([start, end, rate]) =>
          payslip(start, end, [ordinaryLine(60, start.startsWith('2026') ? janPaid : rate)]),
        ),
      });
    const claims = (result: ReturnType<typeof run>) =>
      flagsFor(result, 'minimum_wage').filter((f) => f.severity === 'sannsynlig_feil');

    // Med dato: 2025-slippene er fra før satsen, og blir spørsmål uten beløp.
    const dated = run('2026-01-01');
    expect(claims(dated)).toHaveLength(0);
    const before = flagsFor(dated, 'minimum_wage').filter((f) => f.periodStart < '2026-01-01');
    expect(before.map((f) => [f.severity, f.amountOre])).toEqual([
      ['bor_sjekkes', null],
      ['bor_sjekkes', null],
    ]);
    expect(before[0]!.message).toContain('gjelder fra 2026-01-01, etter denne perioden');
    expect(dated.totals.estimatedOwedOre).toBe(0);
    expect(dated.totals.toCheckOre).toBe(0);

    // Uten dato: aldri et krav, og brukeren får vite hvorfor.
    const undated = run(null);
    expect(claims(undated)).toHaveLength(0);
    expect(flagsFor(undated, 'minimum_wage').every((f) => f.amountOre === null)).toBe(true);
    expect(flagsFor(undated, 'minimum_wage')[0]!.message).toContain('har ingen dato');

    // Kontroll: januar 2026 betalt 226,00 med minstelønn 233,00 fra 1.1.2026 er et krav:
    // 60 × 7,00 = 420,00 kr, krevd én gang. Kontrakten gir 226,00, så det er minstelønna som
    // krever det.
    const lowContract = run('2026-01-01', 22600, 22600);
    expect(claims(lowContract).map((f) => [f.periodStart, f.amountOre])).toEqual([['2026-01-01', 42000]]);
    expect(lowContract.totals.estimatedOwedOre).toBe(42000);
  });

  it('sier ikke at satspunktet har resten, når slippen betaler kontraktens sats (B2-8)', () => {
    const result = check({
      contract: contract({ allmenngjortMinimumHourlyOre: 22000, allmenngjortMinimumFrom: '2026-01-01', industry: 'Servering' }),
      shifts: [shift('2026-08-17', '10:00', '16:00')],
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(6)])],
    });
    const flag = flagsFor(result, 'minimum_wage').find((f) => f.amountOre !== null)!;
    expect(flag.message).not.toContain('står i punktet om timesats');
  });

  it('gjetter ingen sats, men sier hvor den finnes', () => {
    const result = check({
      contract: contract({ industry: 'Renhold' }),
      shifts: [shift('2026-08-17', '10:00', '16:00')],
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(6)])],
    });
    const flag = flagsFor(result, 'minimum_wage')[0]!;
    expect(flag.severity).toBe('til_info');
    expect(flag.amountOre).toBeNull();
  });

  it('sier ingenting for en bransje uten allmenngjort tariff', () => {
    const result = check({
      contract: contract({ industry: 'Kontor og administrasjon' }),
      shifts: [shift('2026-08-17', '10:00', '16:00')],
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(6)])],
    });
    expect(flagsFor(result, 'minimum_wage')).toHaveLength(0);
  });

  it('flagger ikke når lønna er over satsen', () => {
    const result = check({
      contract: contract({ allmenngjortMinimumHourlyOre: 18000, industry: 'Servering' }),
      shifts: [shift('2026-08-17', '10:00', '16:00')],
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(6)])],
    });
    expect(flagsFor(result, 'minimum_wage')).toHaveLength(0);
  });
});

describe('unntak fra arbeidstidsreglene (§ 10-12)', () => {
  const busyWeek = {
    shifts: [
      shift('2026-08-17', '08:00', '20:00'),
      shift('2026-08-18', '08:00', '20:00'),
      shift('2026-08-19', '08:00', '20:00'),
      shift('2026-08-20', '08:00', '20:00'),
    ],
    payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(48)])],
  };

  it('slår av arbeidstidsreglene for en særlig uavhengig stilling, og sier hvilke', () => {
    const exempt = check({
      contract: contract({ workingTimeExemption: 'saerlig_uavhengig', contractedHoursPerWeek: 48 }),
      ...busyWeek,
    });
    for (const ruleId of ['overtime', 'rest_periods', 'breaks', 'sunday_work', 'night_work'] as const) {
      expect(flagsFor(exempt, ruleId), ruleId).toHaveLength(0);
    }
    const flag = flagsFor(exempt, 'working_time_exemption')[0]!;
    expect(flag.severity).toBe('bor_sjekkes');
    expect(flag.message).toContain('smalere enn mange tror');
    expect(flag.evidence.find((e) => e.label === 'Sjekker som er slått av')!.value).toContain('Overtid');
  });

  it('beholder alle arbeidstidsreglene for en vanlig stilling', () => {
    const ordinary = check({ contract: contract({ contractedHoursPerWeek: 48 }), ...busyWeek });
    expect(flagsFor(ordinary, 'overtime').length).toBeGreaterThan(0);
    expect(flagsFor(ordinary, 'breaks').length).toBeGreaterThan(0);
    expect(flagsFor(ordinary, 'working_time_exemption')).toHaveLength(0);
  });

  it('slår også av arbeidsplan og timeoversikt, som står i samme kapittel', () => {
    // § 10-12 første og andre ledd: "Bestemmelsene i dette kapittel kommer ikke til anvendelse
    // for arbeidstaker i ledende stilling" (og i særlig uavhengig stilling), med unntak av
    // § 10-2 første, andre og fjerde ledd. Arbeidsplanen (§ 10-3) og oversikten over
    // arbeidstiden (§ 10-7) står i kapittel 10, så de faller bort med resten.
    // Begge har en lønnsslipp, så perioden finnes, og ingen vakter — da er det bare unntaket
    // som skiller dem.
    const utenVakter = { shifts: [], payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(40)])] };

    const exempt = check({ contract: contract({ workingTimeExemption: 'ledende' }), ...utenVakter });
    const ids = flagsFor(exempt, 'contract_contents').map((f) => f.id);
    expect(ids).not.toContain('contract_contents:oversikt-over-arbeidstiden');
    expect(ids).not.toContain('contract_contents:arbeidsplan');

    // Men kravene til hva avtalen skal inneholde står i § 14-6 og gjelder fortsatt.
    const ordinary = check({ contract: contract({}), ...utenVakter });
    expect(flagsFor(ordinary, 'contract_contents').map((f) => f.id)).toContain(
      'contract_contents:oversikt-over-arbeidstiden',
    );
  });

  it('sjekker fortsatt lønn og tillegg for en unntatt stilling', () => {
    const exempt = check({
      contract: contract({ workingTimeExemption: 'ledende', contractedHoursPerWeek: 48 }),
      shifts: busyWeek.shifts,
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(40)])],
    });
    // 8 t jobbet uten betaling skal fortsatt kreves.
    expect(flagsFor(exempt, 'scheduled_vs_paid').filter((f) => f.id.includes('timer'))).toHaveLength(1);
  });
});

describe('avspasering av overtid (§ 10-6)', () => {
  it('krever tillegget i penger selv om timene er tatt ut som fri', () => {
    // 2 t avspasert overtid, 40 % av 198,50 kr -> 158,80 kr.
    const result = check({
      shifts: [shift('2026-08-20', '08:00', '19:00')],
      payslips: [
        payslip(AUGUST.start, AUGUST.end, [
          ordinaryLine(9),
          line('avspasering', 2, null, 0, 'Avspasert overtid'),
        ]),
      ],
    });
    // Ett flagg for tillegget, og grunnlønna for de to timene er gjort opp i fri.
    const money = result.flags.filter((f) => f.amountOre !== null && f.severity === 'sannsynlig_feil');
    expect(money).toHaveLength(1);
    expect(money[0]!.ruleId).toBe('overtime');
    expect(money[0]!.amountOre).toBe(15880);
    expect(money[0]!.message).toContain('kan ikke avspaseres bort');
    expect(result.totals.estimatedOwedOre).toBe(15880);
  });

  it('krever ingenting når tillegget alt er betalt', () => {
    const result = check({
      shifts: [shift('2026-08-20', '08:00', '19:00')],
      payslips: [
        payslip(AUGUST.start, AUGUST.end, [
          ordinaryLine(9),
          line('avspasering', 2, null, 0, 'Avspasert overtid'),
          line('overtid_40', 2, 7940, 15880, 'Overtidstillegg 40 %'),
        ]),
      ],
    });
    // Alt er betalt: ingen regel skal finne noe å kreve.
    expect(result.flags.filter((f) => f.severity === 'sannsynlig_feil')).toHaveLength(0);
    expect(result.totals.estimatedOwedOre).toBe(0);
  });

  it('avspasering som tas ut og betales, er ikke opptjent overtid', () => {
    const shifts = ['02', '03', '04', '05', '06', '09', '10', '11', '12', '13'].map((d) =>
      shift(`2026-03-${d}`, '08:00', '15:30', { kind: 'jobbet' }),
    );
    const result = check({
      shifts,
      payslips: [
        payslip('2026-03-01', '2026-03-31', [ordinaryLine(75), line('avspasering', 7.5, 19850, 148875, 'Avspasering')]),
      ],
    });
    expect(result.totals.estimatedOwedOre).toBe(0);
  });
});

describe('hva en overtidslinje betaler for', () => {
  const longDay = [shift('2026-03-04', '08:00', '20:00', { kind: 'jobbet' })];
  const run = (lines: ReturnType<typeof line>[]) =>
    check({ shifts: longDay, payslips: [payslip('2026-03-01', '2026-03-31', lines)] });

  it('en linje med bare tillegget er ikke en underbetalt overtidstime', () => {
    const supplementOnly = line('overtid_40', 3, 7940, 23820, 'Overtidstillegg 40 %');
    expect(run([ordinaryLine(12), supplementOnly]).totals.estimatedOwedOre).toBe(0);
    expect(run([ordinaryLine(9), line('avspasering', 3, null, 0, 'Avspasering'), supplementOnly]).totals.estimatedOwedOre).toBe(0);
    expect(run([ordinaryLine(9), line('overtid_40', 3, 27790, 83370, 'Overtid 40 %')]).totals.estimatedOwedOre).toBe(0);
  });

  it('en overtidstime betalt med vanlig sats mangler tillegget', () => {
    const result = run([ordinaryLine(9), line('overtid_40', 3, 19850, 59550, 'Overtid')]);
    const flag = result.flags.find((f) => f.id.includes(':sats:'))!;
    expect(flag.severity).toBe('sannsynlig_feil');
    expect(flag.amountOre).toBe(23820);
  });

  it('en sats mellom tillegget og grunnlønna gir et spørsmål, ikke et krav', () => {
    const result = run([ordinaryLine(9), line('overtid_40', 3, 15000, 45000, 'Overtid')]);
    const flag = result.flags.find((f) => f.id.includes(':sats:'))!;
    expect(flag.severity).toBe('bor_sjekkes');
    expect(flag.amountOre).toBeNull();
  });

  it('helligdagssats med tillegget i satsen krever ikke tillegget en gang til', () => {
    const result = check({
      contract: contract({
        supplements: [
          supplement({ id: 'hd', kind: 'helligdag', label: 'Helligdagstillegg 100 %', fromTime: null, toTime: null, rate: { kind: 'percent', value: 100 } }),
        ],
      }),
      shifts: [shift('2026-05-12', '08:00', '16:00', { kind: 'jobbet' }), shift('2026-05-14', '08:00', '16:00', { kind: 'jobbet' })],
      payslips: [payslip('2026-05-01', '2026-05-31', [ordinaryLine(8), line('helligdag_arbeid', 8, 39700, 317600, 'Helligdag 100 %')])],
    });
    expect(result.totals.estimatedOwedOre).toBe(0);
    // Timene på helligdagslinja er betalte timer.
    expect(flagsFor(result, 'scheduled_vs_paid').filter((f) => f.amountOre !== null)).toHaveLength(0);
  });
});

describe('ferie (ferieloven § 5 og § 7)', () => {
  it('sier fra når vi ikke finner hovedferie i sommerperioden', () => {
    const shifts = [];
    for (let week = 0; week < 12; week += 1) {
      const day = 1 + week * 7;
      const date = new Date(Date.UTC(2026, 5, day)).toISOString().slice(0, 10);
      shifts.push(shift(date, '10:00', '18:00', { breakMinutes: 30 }));
      shifts.push(shift(new Date(Date.UTC(2026, 5, day + 2)).toISOString().slice(0, 10), '10:00', '18:00', { breakMinutes: 30 }));
    }
    const result = check({
      contract: contract({ contractedHoursPerWeek: 15 }),
      shifts,
      payslips: [
        payslip('2026-06-01', '2026-06-30', [ordinaryLine(60)]),
        payslip('2026-07-01', '2026-07-31', [ordinaryLine(60)]),
        payslip('2026-08-01', '2026-08-31', [ordinaryLine(45)]),
      ],
    });
    const flag = flagsFor(result, 'holiday')[0]!;
    expect(flag).toBeDefined();
    expect(flag.severity).toBe('til_info');
    expect(flag.evidence.find((e) => e.label === 'Ferie i året til sammen')!.value).toBe('25 virkedager');
  });

  it('sier ingenting når det finnes en luke lang nok til å være ferie', () => {
    const shifts = [
      shift('2026-06-01', '10:00', '18:00', { breakMinutes: 30 }),
      shift('2026-06-08', '10:00', '18:00', { breakMinutes: 30 }),
      // Fire uker uten vakter midt i hovedferieperioden.
      shift('2026-07-20', '10:00', '18:00', { breakMinutes: 30 }),
      shift('2026-07-27', '10:00', '18:00', { breakMinutes: 30 }),
      shift('2026-08-03', '10:00', '18:00', { breakMinutes: 30 }),
      shift('2026-08-10', '10:00', '18:00', { breakMinutes: 30 }),
      shift('2026-08-17', '10:00', '18:00', { breakMinutes: 30 }),
      shift('2026-08-24', '10:00', '18:00', { breakMinutes: 30 }),
    ];
    const result = check({
      contract: contract({ contractedHoursPerWeek: 7.5 }),
      shifts,
      payslips: [
        payslip('2026-06-01', '2026-06-30', [ordinaryLine(15)]),
        payslip('2026-07-01', '2026-07-31', [ordinaryLine(15)]),
        payslip('2026-08-01', '2026-08-31', [ordinaryLine(30)]),
      ],
    });
    expect(flagsFor(result, 'holiday')).toHaveLength(0);
  });
});

describe('arbeidsavtalens innhold (§ 14-6, § 10-7, § 10-3)', () => {
  it('lister det som mangler, uten å påstå at avtalen er ugyldig', () => {
    const result = check({
      contract: contract({ jobTitle: null, workplace: null, payDayOfMonth: null }),
      shifts: [shift('2026-08-17', '10:00', '16:00')],
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(6)])],
    });
    const flag = flagsFor(result, 'contract_contents').find((f) => f.id.includes('mangler-opplysninger'))!;
    expect(flag.severity).toBe('til_info');
    expect(flag.message).toContain('senest sju dager');
    expect(flag.evidence.map((e) => e.label)).toContain('Arbeidsplass');
    expect(flag.evidence.map((e) => e.label)).toContain('Utbetalingsmåte og -tidspunkt');
  });

  it('minner om retten til en oversikt over arbeidstiden når vi ikke har vakter', () => {
    const result = check({
      shifts: [],
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(6)])],
    });
    const flag = flagsFor(result, 'contract_contents').find((f) => f.id.includes('oversikt'))!;
    expect(flag).toBeDefined();
    expect(flag.message).toContain('Arbeidstilsynet');
  });

  it('minner om arbeidsplan to uker i forveien når det finnes planlagte vakter', () => {
    const result = check({
      shifts: [shift('2026-08-17', '10:00', '16:00', { kind: 'planlagt' })],
      payslips: [payslip(AUGUST.start, AUGUST.end, [ordinaryLine(6)])],
    });
    const flag = flagsFor(result, 'contract_contents').find((f) => f.id.includes('arbeidsplan'))!;
    expect(flag).toBeDefined();
    expect(flag.message).toContain('to uker');
  });
});
