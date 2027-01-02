/**
 * A contract's terms have dates: the rate applies from a day, and the contract itself starts on
 * one. Periods outside them are not measured as if they were inside (round 1: B13, K17, K10).
 * Fake data only.
 */
import { describe, expect, it } from 'vitest';
import { contractRateStatus } from '@/domain/derive';
import { check, contract, ordinaryLine, payslip, shift } from './fixtures';

function monthsOfWork(months: number[], rateFor: (month: number) => number) {
  const shifts = [];
  const payslips = [];
  for (const m of months) {
    const mm = String(m).padStart(2, '0');
    for (const d of ['06', '07', '08', '09', '10']) shifts.push(shift(`2026-${mm}-${d}`, '08:00', '16:00', { kind: 'jobbet' }));
    const end = new Date(Date.UTC(2026, m, 0)).toISOString().slice(0, 10);
    payslips.push(payslip(`2026-${mm}-01`, end, [ordinaryLine(40, rateFor(m))]));
  }
  return { shifts, payslips };
}

const rateFlags = (result: ReturnType<typeof check>) => result.flags.filter((f) => f.id.includes(':sats:'));

describe('satsen har en dato', () => {
  it('en lønnsøkning uten dato gjør ikke tidligere lønnsslipper til feil', () => {
    const { shifts, payslips } = monthsOfWork([1, 2, 3, 4, 5, 6, 7], (m) => (m < 7 ? 19850 : 21000));
    const result = check({ contract: contract({ wage: { kind: 'hourly', amountOre: 21000 } }), shifts, payslips });
    expect(rateFlags(result).filter((f) => f.severity === 'sannsynlig_feil')).toHaveLength(0);
    expect(rateFlags(result).every((f) => f.amountOre === null && f.severity === 'bor_sjekkes')).toBe(true);
    expect(rateFlags(result)[0]!.message).toContain('lønnsøkning');
    expect(result.totals.estimatedOwedOre).toBe(0);
  });

  it('når satsen gjelder fra en dato, er for lav sats etter den en sannsynlig feil', () => {
    const { shifts, payslips } = monthsOfWork([6, 7], () => 19850);
    const result = check({
      contract: contract({ wage: { kind: 'hourly', amountOre: 21000 }, wageFrom: '2026-07-01' }),
      shifts,
      payslips,
    });
    const sure = rateFlags(result).filter((f) => f.severity === 'sannsynlig_feil');
    expect(sure).toHaveLength(1);
    expect(sure[0]!.periodStart).toBe('2026-07-01');
    expect(sure[0]!.amountOre).toBe(46000);
    expect(rateFlags(result).find((f) => f.periodStart === '2026-06-01')?.severity).toBe('bor_sjekkes');
  });

  it('en sats som faller etter at kontraktens sats er betalt, er ikke en gammel sats', () => {
    const { shifts, payslips } = monthsOfWork([4, 5, 6], (m) => (m === 5 ? 18500 : 19850));
    const result = check({ shifts, payslips });
    const may = rateFlags(result).find((f) => f.periodStart === '2026-05-01');
    expect(may?.severity).toBe('sannsynlig_feil');
    expect(may?.amountOre).toBe(54000);
  });

  it('lønnsslipper fra før kontrakten startet, måles ikke mot den', () => {
    const { shifts, payslips } = monthsOfWork([5, 6, 7], () => 19850);
    const result = check({
      contract: contract({ startDate: '2026-07-01', wage: { kind: 'hourly', amountOre: 21000 } }),
      shifts,
      payslips,
    });
    const before = rateFlags(result).filter((f) => f.periodEnd < '2026-07-01');
    expect(before.every((f) => f.severity === 'bor_sjekkes' && f.amountOre === null)).toBe(true);
    expect(before[0]!.message).toContain('før kontrakten din startet');
    expect(rateFlags(result).find((f) => f.periodStart === '2026-07-01')?.amountOre).toBe(46000);
  });

  it('vet hvilken status en periode har', () => {
    const c = contract({ startDate: '2026-01-01', wageFrom: '2026-07-01' });
    expect(contractRateStatus(c, '2025-12-01', '2025-12-31')).toBe('for_kontrakten');
    expect(contractRateStatus(c, '2026-06-01', '2026-06-30')).toBe('for_satsen');
    expect(contractRateStatus(c, '2026-06-15', '2026-07-14')).toBe('delvis');
    expect(contractRateStatus(c, '2026-07-01', '2026-07-31')).toBe('gjelder');
    expect(contractRateStatus(contract({ wageFrom: null }), '2026-07-01', '2026-07-31')).toBe('udatert');
  });
});

describe('kontrakten gjelder fra en dato', () => {
  it('uker før startdatoen gir ikke færre timer enn stillingsprosenten', () => {
    const days = ['16', '17', '18', '19', '20', '23', '24', '25', '26', '27', '30', '31'];
    const result = check({
      contract: contract({ startDate: '2026-03-16' }),
      shifts: days.map((d) => shift(`2026-03-${d}`, '10:00', '14:00', { kind: 'jobbet' })),
      payslips: [payslip('2026-03-01', '2026-03-31', [ordinaryLine(48)])],
    });
    const early = result.flags.filter((f) => f.ruleId === 'hours_vs_stillingsprosent' && f.periodEnd < '2026-03-16');
    expect(early).toHaveLength(0);
    expect(result.totals.underScheduledOre).toBe(0);
    expect(result.totals.hoursShortVsContract).toBe(0);
  });
});
