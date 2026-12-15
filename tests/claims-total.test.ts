import { describe, expect, it } from 'vitest';
import { demoWorkspace } from '../src/demo/workspace';
import { MONEY_OWED_RULES, runCheck, type CheckResult } from '../src/domain/engine';
import { formatKr } from '../src/domain/money';
import { draftMessage } from '../src/report/draftMessage';
import { check, contract, line, ordinaryLine, payslip, shift } from './fixtures';

const NOW = '2026-09-21T12:00:00.000Z';

function weekdays(year: number, month: number, count: number): string[] {
  const out: string[] = [];
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  for (let day = 1; day <= last && out.length < count; day += 1) {
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    if (weekday >= 1 && weekday <= 5) out.push(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  }
  return out;
}
const monthEnd = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);

/** The headline is a claim: only `sannsynlig_feil` money flags, and every one of them. */
function expectHeadlineIsClaims(result: CheckResult): void {
  const money = result.flags.filter((flag) => MONEY_OWED_RULES.includes(flag.ruleId));
  const sum = (severity: string) =>
    money.filter((flag) => flag.severity === severity).reduce((total, flag) => total + (flag.amountOre ?? 0), 0);
  expect(result.totals.estimatedOwedOre).toBe(sum('sannsynlig_feil'));
  expect(result.totals.toCheckOre).toBe(sum('bor_sjekkes'));
}

/** The letter's «til sammen» is the sum of exactly the points it lists. */
function letterTotal(letter: string): string | null {
  return /utgjør punktene over (.+?) til sammen/.exec(letter)?.[1] ?? null;
}

describe('summen er kravene, ikke spørsmålene (K2-7, B2-3)', () => {
  it('en feriepengeslipp over et halvår blåser ikke opp summen eller brevet', () => {
    const shifts: ReturnType<typeof shift>[] = [];
    const slips: ReturnType<typeof payslip>[] = [];
    for (let month = 1; month <= 6; month += 1) {
      weekdays(2026, month, 10).forEach((date, index) =>
        shifts.push(shift(date, '08:00', month === 3 && index === 0 ? '19:00' : '16:00', { kind: 'jobbet' })),
      );
      slips.push(payslip(`2026-${String(month).padStart(2, '0')}-01`, monthEnd(2026, month), [ordinaryLine(month === 3 ? 83 : 80)]));
    }
    const holidayPay = payslip('2026-01-01', '2026-06-30', [line('feriepenger', null, null, 1200000, 'Feriepenger')], {
      id: 'feriepenger',
    });
    const terms = contract({ stillingsprosent: 100 });
    const result = check({ contract: terms, shifts, payslips: [...slips, holidayPay] });

    expectHeadlineIsClaims(result);
    const claims = result.flags.filter((flag) => flag.severity === 'sannsynlig_feil');
    const listed = claims.reduce((total, flag) => total + (flag.amountOre ?? 0), 0);
    // Whatever the merged period asks about is a question, not part of what the letter claims.
    expect(result.totals.estimatedOwedOre).toBeLessThan(100000);
    const letter = draftMessage(result, terms);
    expect(listed).toBeGreaterThan(0);
    expect(letterTotal(letter)).toBe(formatKr(listed));
  });

  it('gjelder demoen og en mappe der alt bare bør sjekkes', () => {
    expectHeadlineIsClaims(runCheck(demoWorkspace(NOW), { now: NOW }));

    // A line with an amount but no hours: a question with a value, never a claim.
    const shifts = weekdays(2026, 5, 10).map((date) => shift(date, '08:00', '16:00', { kind: 'jobbet' }));
    const result = check({
      contract: contract({ stillingsprosent: 100 }),
      shifts,
      payslips: [payslip('2026-05-01', '2026-05-31', [line('ordinaer', null, null, 700000, 'Lønn')])],
    });
    expectHeadlineIsClaims(result);
    expect(result.totals.estimatedOwedOre).toBe(0);
    expect(letterTotal(draftMessage(result, contract({ stillingsprosent: 100 })))).toBeNull();
  });
});
