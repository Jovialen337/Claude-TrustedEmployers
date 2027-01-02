/**
 * Paid against worked, read as one ledger: payslips that overlap are one period, a line
 * without hours is unknown rather than zero, and hours paid in advance carry across a
 * period's end. Each case is one of the evaluator's round-1 reproductions (A1, A2, A5).
 * Fake data only.
 */
import { describe, expect, it } from 'vitest';
import { explainedByPreviousPeriod } from '@/domain/aggregate';
import { runCheck } from '@/domain/engine';
import { demoWorkspace } from '@/demo/workspace';
import type { Payslip, Workspace } from '@/domain/schemas';
import { check, contract, line, ordinaryLine, payslip, shift, supplement } from './fixtures';

const NOW = '2026-09-21T12:00:00.000Z';

function sure(result: ReturnType<typeof check>) {
  return result.flags.filter((flag) => flag.severity === 'sannsynlig_feil');
}

function fingerprint(result: ReturnType<typeof check>) {
  return JSON.stringify({
    flags: result.flags.map((f) => [f.id, f.severity, f.amountOre]),
    totals: result.totals,
  });
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
  );
}

const MARCH_WEEKDAYS = ['02', '03', '04', '05', '06'].map((d) => shift(`2026-03-${d}`, '08:00', '16:00', { kind: 'jobbet' }));

describe('lønnsslipper som overlapper (A1)', () => {
  it('en egen feriepengeslipp for samme måned gjør ikke måneden ubetalt', () => {
    const days = ['01', '02', '03', '04', '05', '08', '09', '10', '11', '12', '15', '16', '17', '18', '19', '22', '23', '24', '25', '26'];
    const shifts = days.map((d) => shift(`2026-06-${d}`, '09:00', '15:00', { kind: 'jobbet' }));
    const result = check({
      shifts,
      payslips: [
        payslip('2026-06-01', '2026-06-30', [ordinaryLine(120)], { id: 'juni' }),
        payslip('2026-06-01', '2026-06-30', [line('feriepenger', null, null, 2500000, 'Feriepenger')], { id: 'juni-feriepenger' }),
      ],
    });
    expect(sure(result)).toHaveLength(0);
    expect(result.totals.estimatedOwedOre).toBe(0);
  });

  it('en korreksjonsslipp med overtid leses sammen med hovedslippen', () => {
    const shifts = ['02', '03', '04', '05', '06', '09', '10', '11', '12'].map((d) =>
      shift(`2026-03-${d}`, '08:00', '16:00', { kind: 'jobbet' }),
    );
    shifts.push(shift('2026-03-13', '08:00', '20:00', { kind: 'jobbet' }));
    const result = check({
      shifts,
      payslips: [
        payslip('2026-03-01', '2026-03-31', [ordinaryLine(81)], { id: 'hoved' }),
        payslip('2026-03-01', '2026-03-31', [line('overtid_40', 3, 27790, 83370, 'Overtid 40 % (korrigering)')], { id: 'korrigering' }),
      ],
    });
    // Uke 11 har 44 t: 4 t overtid, 3 t betalt -> 1 t × 79,40 kr.
    expect(sure(result).reduce((sum, f) => sum + (f.amountOre ?? 0), 0)).toBe(7940);
    expect(result.totals.estimatedOwedOre).toBe(7940);
  });

  it('to slipper som begge betaler vanlige timer gir aldri «sannsynlig feil»', () => {
    const a = payslip('2026-03-01', '2026-03-31', [ordinaryLine(30)], { id: 'a' });
    const b = payslip('2026-03-01', '2026-03-31', [ordinaryLine(10)], { id: 'b' });
    const covered = check({ shifts: MARCH_WEEKDAYS, payslips: [a, b] });
    const flag = covered.flags.find((f) => f.ruleId === 'scheduled_vs_paid' && f.id.includes('timer'));
    // Lagt sammen er alt betalt; erstatter den ene den andre, mangler 10 t.
    expect(flag?.severity).toBe('bor_sjekkes');
    expect(flag?.amountOre).toBe(198500);
    expect(flag?.evidence.some((e) => e.label === 'Lønnsslipper lest sammen')).toBe(true);
    expect(sure(covered)).toHaveLength(0);

    const short = check({ shifts: MARCH_WEEKDAYS, payslips: [{ ...a, lines: [ordinaryLine(20)] }, b] });
    expect(sure(short)).toHaveLength(0);
    expect(short.flags.find((f) => f.id.includes('timer'))?.amountOre).toBe(198500);
  });

  it('gir samme resultat uansett rekkefølge på lønnsslippene', () => {
    const shifts = [
      shift('2026-02-28', '22:00', '06:00', { kind: 'jobbet' }),
      shift('2026-03-10', '08:00', '16:00', { kind: 'jobbet' }),
    ];
    const slips: Payslip[] = [
      payslip('2026-02-01', '2026-02-28', [ordinaryLine(8)], { id: 'feb' }),
      payslip('2026-03-01', '2026-03-31', [ordinaryLine(8)], { id: 'mar-maaned' }),
      payslip('2026-03-01', '2026-03-15', [ordinaryLine(10)], { id: 'mar-halv' }),
      payslip('2026-03-01', '2026-03-15', [ordinaryLine(0.5)], { id: 'mar-korr' }),
    ];
    const results = new Set(permutations(slips).map((order) => fingerprint(check({ shifts, payslips: order }))));
    expect(results.size).toBe(1);
  });

  it('gir samme resultat for demoen uansett rekkefølge på vakter og lønnsslipper', () => {
    const demo = demoWorkspace(NOW);
    const variants: Workspace[] = [
      demo,
      { ...demo, payslips: [...demo.payslips].reverse(), shifts: [...demo.shifts].reverse() },
      { ...demo, payslips: [...demo.payslips.slice(1), ...demo.payslips.slice(0, 1)] },
    ];
    const results = new Set(variants.map((ws) => fingerprint(runCheck(ws, { now: NOW }))));
    expect(results.size).toBe(1);
  });
});

describe('linjer med beløp men uten timer (A2)', () => {
  const noHours = (amountOre: number, rateOre: number | null) => ({
    ...line('ordinaer', null, rateOre, amountOre, 'Lønn'),
  });

  it('en lønnslinje uten timer er ikke null timer', () => {
    for (const rateOre of [null, 19850]) {
      const result = check({
        shifts: MARCH_WEEKDAYS,
        payslips: [payslip('2026-03-01', '2026-03-31', [noHours(794000, rateOre)])],
      });
      expect(sure(result)).toHaveLength(0);
      expect(result.totals.estimatedOwedOre).toBe(0);
    }
  });

  it('regner i kroner når timene mangler, og ber om timene', () => {
    const result = check({
      shifts: MARCH_WEEKDAYS,
      payslips: [payslip('2026-03-01', '2026-03-31', [noHours(700000, null)])],
    });
    const flag = result.flags.find((f) => f.ruleId === 'scheduled_vs_paid' && f.id.includes('timer'));
    expect(flag?.severity).toBe('bor_sjekkes');
    expect(flag?.amountOre).toBe(94000);
    expect(flag?.message).toContain('Skriv inn timene');
    expect(sure(result)).toHaveLength(0);
  });

  it('regner aldri timene ut fra kontraktens sats, så et satskrav blir stående', () => {
    // 40 t betalt til 185,00 kr på en linje uten timer, men med egen sats: 40 t × 13,50 kr.
    const result = check({
      shifts: MARCH_WEEKDAYS,
      payslips: [payslip('2026-03-01', '2026-03-31', [noHours(740000, 18500)])],
    });
    const rate = result.flags.find((f) => f.id.includes(':sats:'));
    expect(rate?.amountOre).toBe(54000);
    expect(result.flags.find((f) => f.id.includes(':timer:'))).toBeUndefined();
  });
});

describe('betalt tid over periodeskiftet (A5)', () => {
  const nightChain = [
    shift('2026-01-10', '08:00', '16:00', { kind: 'jobbet' }),
    shift('2026-01-31', '22:00', '06:00', { kind: 'jobbet' }),
    shift('2026-02-10', '08:00', '16:00', { kind: 'jobbet' }),
    shift('2026-02-28', '22:00', '06:00', { kind: 'jobbet' }),
    shift('2026-03-10', '08:00', '16:00', { kind: 'jobbet' }),
    shift('2026-03-20', '08:00', '16:00', { kind: 'jobbet' }),
  ];

  it('to nattevakter over hvert sitt månedsskifte, betalt der de startet, gir ikke krav', () => {
    const result = check({
      shifts: nightChain,
      payslips: [
        payslip('2026-01-01', '2026-01-31', [ordinaryLine(16)]),
        payslip('2026-02-01', '2026-02-28', [ordinaryLine(16)]),
        payslip('2026-03-01', '2026-03-31', [ordinaryLine(16)]),
      ],
    });
    expect(result.flags.filter((f) => f.ruleId === 'scheduled_vs_paid' && f.amountOre !== null)).toHaveLength(0);
  });

  it('det samme gjelder nattillegget', () => {
    const natt = supplement({
      id: 'natt',
      label: 'Nattillegg 22-06',
      kind: 'natt',
      fromTime: '22:00',
      toTime: '06:00',
      rate: { kind: 'per_hour_ore', value: 5000 },
    });
    const result = check({
      contract: contract({ supplements: [natt] }),
      shifts: [
        shift('2026-01-31', '22:00', '06:00', { kind: 'jobbet' }),
        shift('2026-02-28', '22:00', '06:00', { kind: 'jobbet' }),
        shift('2026-03-10', '08:00', '16:00', { kind: 'jobbet' }),
      ],
      payslips: [
        payslip('2026-01-01', '2026-01-31', [ordinaryLine(8), line('nattillegg', 8, 5000, 40000, 'Nattillegg')]),
        payslip('2026-02-01', '2026-02-28', [ordinaryLine(8), line('nattillegg', 8, 5000, 40000, 'Nattillegg')]),
        payslip('2026-03-01', '2026-03-31', [ordinaryLine(8)]),
      ],
    });
    expect(result.totals.estimatedOwedOre).toBe(0);
  });

  it('et overskudd som er en etterbetaling, skjuler ikke en mangel stille', () => {
    const result = check({
      shifts: [
        shift('2026-02-10', '08:00', '16:00', { kind: 'jobbet' }),
        shift('2026-02-28', '22:00', '06:00', { kind: 'jobbet' }),
        shift('2026-03-10', '08:00', '16:00', { kind: 'jobbet' }),
      ],
      payslips: [
        payslip('2026-02-01', '2026-02-28', [
          ordinaryLine(10),
          line('ordinaer', 6, 19850, 119100, 'Etterbetaling timer januar'),
        ]),
        payslip('2026-03-01', '2026-03-31', [ordinaryLine(8)]),
      ],
    });
    const flag = result.flags.find((f) => f.id.includes('timer-forklart-av-forrige'));
    expect(flag?.severity).toBe('bor_sjekkes');
    expect(flag?.amountOre).toBe(119100);
    expect(flag?.message).toContain('overskudd');
  });

  it('ukeovertid i en uke som går over månedsskiftet blir ikke borte', () => {
    const days = ['2026-03-30', '2026-03-31', '2026-04-01', '2026-04-02', '2026-04-03', '2026-03-16', '2026-04-20'];
    const result = check({
      contract: contract({ stillingsprosent: 100 }),
      shifts: days.map((d) => shift(d, '08:00', '18:00', { kind: 'jobbet' })),
      payslips: [
        payslip('2026-03-01', '2026-03-31', [ordinaryLine(30)]),
        payslip('2026-04-01', '2026-04-30', [ordinaryLine(40)]),
      ],
    });
    // 5 t over 9 t per døgn + 5 t mer over 40 t i uke 14 + 2 enkeltdager = 12 t × 79,40 kr.
    const overtime = result.flags.filter((f) => f.ruleId === 'overtime' && f.amountOre !== null);
    expect(overtime.reduce((sum, f) => sum + (f.amountOre ?? 0), 0)).toBe(95280);
  });

  it('et overskudd forklarer aldri mer enn det som krysset periodeskiftet', () => {
    expect(explainedByPreviousPeriod(10, 2, 8)).toBe(2);
    expect(explainedByPreviousPeriod(10, 6, 3)).toBe(3);
    expect(explainedByPreviousPeriod(1, 6, 6)).toBe(1);
    expect(explainedByPreviousPeriod(-1, 6, 6)).toBe(0);
  });
});
