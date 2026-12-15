import { describe, expect, it } from 'vitest';
import ruleSet from '../rules/no_default.json';
import { checkCitations, checkThresholds, numbersIn, parseReference, resolve } from '../scripts/henvisninger.mjs';

describe('lovhenvisningene er bundet til leddet', () => {
  it('hver lovkilde i regelsettet har et sitat som står i leddet den viser til', () => {
    const bad = checkCitations(ruleSet.rules).filter((result) => !result.ok);
    expect(bad.map((result) => `${result.where}: ${result.why}`)).toEqual([]);
  });

  it('hver yttergrense i thresholds.ts står i leddet den oppgir', () => {
    const results = checkThresholds();
    expect(results.length).toBeGreaterThanOrEqual(5);
    expect(results.filter((result) => !result.ok).map((result) => result.where)).toEqual([]);
  });

  it('feil ledd i samme paragraf blir fanget (L4, L9)', () => {
    // 25 timer på sju dager står i sjette ledd, 300 timer i femte — ikke omvendt.
    expect(numbersIn(resolve({ law: 'Arbeidsmiljøloven', paragraph: '§ 10-6 femte ledd' }).text ?? '').has(25)).toBe(
      false,
    );
    expect(numbersIn(resolve({ law: 'Arbeidsmiljøloven', paragraph: '§ 10-6 sjette ledd' }).text ?? '').has(300)).toBe(
      false,
    );
    const [moved] = checkCitations([
      {
        id: 'x',
        sources: [
          { law: 'Arbeidsmiljøloven', paragraph: '§ 10-6 tiende ledd', sitat: 'Tillegget skal være minst 40 prosent' },
        ],
      },
    ]);
    expect(moved?.ok).toBe(false);
  });

  it('et ledd som ikke finnes, og et sitat som mangler, gir avvik', () => {
    const results = checkCitations([
      {
        id: 'x',
        sources: [
          { law: 'Arbeidsmiljøloven', paragraph: '§ 10-6 femtende ledd', sitat: 'Tillegget skal være minst 40 prosent' },
          { law: 'Arbeidsmiljøloven', paragraph: '§ 10-6 ellevte ledd' },
          { law: 'Arbeidsavtalen', paragraph: 'Avtalt timelønn' },
        ],
      },
    ]);
    expect(results.map((result) => result.ok)).toEqual([false, false]);
  });

  it('et tall i noten som ikke står i leddet, gir avvik', () => {
    const [result] = checkCitations([
      {
        id: 'x',
        sources: [
          {
            law: 'Arbeidsmiljøloven',
            paragraph: '§ 10-6 ellevte ledd',
            sitat: 'Tillegget skal være minst 40 prosent',
            note: 'Tillegget er minst 50 %.',
          },
        ],
      },
    ]);
    expect(result?.ok).toBe(false);
  });

  it('leser ferielovens nummer og arbeidsmiljølovens ledd', () => {
    expect(parseReference('§ 10 nr. 2')).toEqual({ paragraph: '10', numbers: [2] });
    expect(parseReference('§ 10-8 første og andre ledd')).toEqual({ paragraph: '10-8', numbers: [1, 2] });
    expect(parseReference('§ 14-4 a')).toEqual({ paragraph: '14-4 a', numbers: [] });
    expect(numbersIn('ni timer i løpet av 24 timer, kl. 21.00, 10,2 %, § 5 nr. 2, 1. juli 2024')).toEqual(
      new Set([9, 24, 2100, 10.2]),
    );
  });
});
