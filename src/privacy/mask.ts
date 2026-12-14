/**
 * Masking of personal identifiers, applied at the single point where text can leave the
 * machine (the Claude API call in src/extraction).
 *
 * The bias is deliberately towards over-masking: a fødselsnummer or an account number is
 * never needed to read a contract or a payslip, so removing a number that merely looks like
 * one costs nothing. What must survive is everything the rules need — dates, clock times,
 * hours and amounts — so the patterns are written not to touch those.
 */

export type RedactionKind = 'fodselsnummer' | 'kontonummer' | 'iban' | 'kortnummer';

export interface Redaction {
  kind: RedactionKind;
  /** What replaced it, so the user can see what happened. */
  placeholder: string;
  count: number;
}

export interface MaskResult {
  text: string;
  redactions: Redaction[];
}

interface Pattern {
  kind: RedactionKind;
  regex: RegExp;
  placeholder: string;
}

const PLACEHOLDERS: Record<RedactionKind, string> = {
  fodselsnummer: '[fjernet fødselsnummer]',
  kontonummer: '[fjernet kontonummer]',
  iban: '[fjernet kontonummer]',
  kortnummer: '[fjernet kortnummer]',
};

/**
 * What a document can put between or around the digits that a person would still read as one
 * number. Every pattern below is written against text where these have already been replaced.
 *
 * - NUL and other control characters: a UTF-16 file read as UTF-8 puts a NUL after every digit.
 * - No-break and thin spaces (U+00A0, U+202F and the rest): common thousands and group separators.
 * - Hyphens and dashes of every kind: a kontonummer is often written 1234-56-78901.
 */
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFEFF\u200B-\u200D\u2060]/g;
const SPACES = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;
const DASHES = /[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g;

export function normalizeForMasking(input: string): string {
  return input.replace(CONTROL, '').replace(SPACES, ' ').replace(DASHES, '-');
}

/**
 * Order matters: the most specific shapes are removed first, so a formatted account number
 * is recognised as such before the plain eleven-digit rule sees it.
 *
 * The edges are «not a digit» rather than a word boundary, so a number written tight against a
 * letter («Fnr01019012345», «01019012345Timelønn») is found too.
 */
const PATTERNS: Pattern[] = [
  // IBAN, e.g. NO93 8601 1117 947
  { kind: 'iban', regex: /(?<![A-Z\d])[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{3,4}){2,7}(?![A-Z\d])/g, placeholder: PLACEHOLDERS.iban },
  // Kontonummer written 1234.56.78901, 1234 56 78901 or 1234-56-78901
  { kind: 'kontonummer', regex: /(?<!\d)\d{4}[ .-]\d{2}[ .-]\d{5}(?!\d)/g, placeholder: PLACEHOLDERS.kontonummer },
  // Kontonummer written 1234 5678901 or 1234.5678901
  { kind: 'kontonummer', regex: /(?<!\d)\d{4}[ .-]\d{7}(?!\d)/g, placeholder: PLACEHOLDERS.kontonummer },
  // Card-like runs of 12–19 digits, optionally grouped in fours.
  { kind: 'kortnummer', regex: /(?<!\d)\d{4}(?:[ -]?\d{4}){2,4}(?!\d)/g, placeholder: PLACEHOLDERS.kortnummer },
  { kind: 'kortnummer', regex: /(?<!\d)\d{12,19}(?!\d)/g, placeholder: PLACEHOLDERS.kortnummer },
  // Fødselsnummer / D-nummer: 11 digits, often as 010190 12345.
  { kind: 'fodselsnummer', regex: /(?<!\d)\d{6}[ .-]?\d{5}(?!\d)/g, placeholder: PLACEHOLDERS.fodselsnummer },
];

function digitsOf(text: string): number[] {
  return [...text.replace(/\D/g, '')].map(Number);
}

function mod11Check(digits: readonly number[], weights: readonly number[]): number | null {
  const sum = weights.reduce((total, weight, index) => total + weight * (digits[index] ?? 0), 0);
  const check = 11 - (sum % 11);
  if (check === 11) return 0;
  return check === 10 ? null : check;
}

/** Both control digits of a fødselsnummer or D-nummer are right. The date itself is not checked. */
export function isValidFodselsnummer(text: string): boolean {
  const digits = digitsOf(text);
  if (digits.length !== 11) return false;
  const k1 = mod11Check(digits, [3, 7, 6, 1, 8, 9, 4, 5, 2]);
  if (k1 === null || k1 !== digits[9]) return false;
  const k2 = mod11Check(digits, [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]);
  return k2 !== null && k2 === digits[10];
}

/** The control digit of a Norwegian account number is right. */
export function isValidKontonummer(text: string): boolean {
  const digits = digitsOf(text);
  if (digits.length !== 11) return false;
  const check = mod11Check(digits, [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]);
  return check !== null && check === digits[10];
}

/**
 * Two more ways people write these numbers, taken only when the control digits are right:
 * a fødselsnummer as a date and a number (01 01 90 12345, 01.01.90 12345) and an account number
 * in groups of 4 + 4 + 3. Both shapes are close to things that are not personal — a date
 * followed by an amount, three columns of a table — and every real fødselsnummer and
 * kontonummer has the right control digits, so that is the test. A wider net (any eleven digits
 * in any grouping) was tried and rejected: «1.1.2026-15.1.2026» passes the kontonummer check.
 */
const CHECKED: { kind: RedactionKind; regex: RegExp; valid: (text: string) => boolean }[] = [
  { kind: 'fodselsnummer', regex: /(?<!\d)\d{2}[ .-]\d{2}[ .-]\d{2}[ .-]?\d{5}(?!\d)/g, valid: (t) => isValidFodselsnummer(t) },
  { kind: 'kontonummer', regex: /(?<!\d)\d{4}[ .-]\d{4}[ .-]\d{3}(?!\d)/g, valid: (t) => isValidKontonummer(t) },
];

/** Remove personal identifiers from text. Dates, times, hours and amounts are left alone. */
export function maskPersonalData(input: string): MaskResult {
  let text = normalizeForMasking(input);
  const counts = new Map<RedactionKind, number>();
  const count = (kind: RedactionKind) => counts.set(kind, (counts.get(kind) ?? 0) + 1);

  for (const pattern of PATTERNS) {
    text = text.replace(pattern.regex, () => {
      count(pattern.kind);
      return pattern.placeholder;
    });
  }

  for (const checked of CHECKED) {
    text = text.replace(checked.regex, (match) => {
      if (!checked.valid(match)) return match;
      count(checked.kind);
      return PLACEHOLDERS[checked.kind];
    });
  }

  const redactions: Redaction[] = [...counts.entries()].map(([kind, count]) => ({
    kind,
    placeholder: PLACEHOLDERS[kind],
    count,
  }));

  return { text, redactions };
}

/** True if the text still contains something that looks like a personal identifier. */
export function containsPersonalData(text: string): boolean {
  const normalized = normalizeForMasking(text);
  if (PATTERNS.some((pattern) => new RegExp(pattern.regex.source).test(normalized))) return true;
  return CHECKED.some((checked) =>
    [...normalized.matchAll(new RegExp(checked.regex.source, 'g'))].some(([match]) => checked.valid(match)),
  );
}

export function describeRedactions(redactions: readonly Redaction[]): string {
  if (redactions.length === 0) return 'Vi fant ingen fødselsnummer eller kontonummer å fjerne.';
  const labels: Record<RedactionKind, string> = {
    fodselsnummer: 'fødselsnummer',
    kontonummer: 'kontonummer',
    iban: 'kontonummer (IBAN)',
    kortnummer: 'kort- eller kontonummer',
  };
  const parts = redactions.map((entry) => `${entry.count} ${labels[entry.kind]}`);
  return `Fjernet før sending: ${parts.join(', ')}.`;
}
