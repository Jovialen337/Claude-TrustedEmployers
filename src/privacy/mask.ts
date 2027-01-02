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
 *   A soft hyphen (U+00AD) is invisible in most viewers and goes the same way.
 * - No-break and thin spaces (U+00A0, U+202F and the rest): common thousands and group separators.
 * - Hyphens and dashes of every kind: a kontonummer is often written 1234-56-78901.
 * - Middle dots and bullets (·, •, ‧, ・): a dot a word processor chose for you.
 */
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u00AD\uFEFF\u200B-\u200D\u2060]/g;
const SPACES = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;
const DASHES = /[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g;
const DOTS = /[\u00B7\u2022\u2027\u2219\u22C5\u30FB\uFF65]/g;

/** HTML that survived as text: «0000&nbsp;12&nbsp;00003». Only the spaces matter here. */
const SPACE_ENTITIES = /&(?:nbsp|ensp|emsp|thinsp|#160|#x0*a0|#8239|#x202f);/gi;

/**
 * Digits of any script as plain ones. NFKC handles full-width digits, but not Arabic-Indic
 * («٠١٨…») or Devanagari («०१८…»), which are digits to a reader and to Claude alike. Every
 * Unicode decimal digit block is ten code points in order, so a digit's value is its distance
 * from the first one.
 */
const NATIVE_DIGIT = /[^\d\P{Nd}]/gu;
function plainDigit(digit: string): string {
  const code = digit.codePointAt(0)!;
  let zero = code;
  while (code - zero < 9 && /\p{Nd}/u.test(String.fromCodePoint(zero - 1))) zero -= 1;
  return String(code - zero);
}

export function normalizeForMasking(input: string): string {
  // NFKC turns full-width and other compatibility digits («０１０１…») into plain ones.
  return input
    .replace(SPACE_ENTITIES, ' ')
    .normalize('NFKC')
    .replace(NATIVE_DIGIT, plainDigit)
    .replace(CONTROL, '')
    .replace(SPACES, ' ')
    .replace(DASHES, '-')
    .replace(DOTS, '.');
}

/**
 * Order matters: the most specific shapes are removed first, so a formatted account number
 * is recognised as such before the plain eleven-digit rule sees it.
 *
 * The edges are «not a digit» rather than a word boundary, so a number written tight against a
 * letter («Fnr01019012345», «01019012345Timelønn») is found too.
 */
const PATTERNS: Pattern[] = [
  // Twenty digits or more in a row is no amount, date or time: a fødselsnummer and an account
  // number run together, or a card number with its check digits. Nothing the rules need.
  { kind: 'kontonummer', regex: /(?<!\d)\d{20,}(?!\d)/g, placeholder: PLACEHOLDERS.kontonummer },
  // IBAN, e.g. NO93 8601 1117 947
  { kind: 'iban', regex: /(?<![A-Z\d])[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{3,4}){2,7}(?![A-Z\d])/g, placeholder: PLACEHOLDERS.iban },
  // Kontonummer written 1234.56.78901, 1234 56 78901 or 1234-56-78901
  { kind: 'kontonummer', regex: /(?<!\d)\d{4}[ .-]\d{2}[ .-]\d{5}(?!\d)/g, placeholder: PLACEHOLDERS.kontonummer },
  // Kontonummer written 1234 5678901 or 1234.5678901
  { kind: 'kontonummer', regex: /(?<!\d)\d{4}[ .-]\d{7}(?!\d)/g, placeholder: PLACEHOLDERS.kontonummer },
  // Card-like runs of 12–19 unbroken digits. Grouped in fours, a card needs its Luhn digit: see
  // CHECKED, since «2024 0615 2024» — a year, a time and a year — is the same shape.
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

/** The Luhn check digit every payment card carries. */
export function isValidLuhn(text: string): boolean {
  const digits = digitsOf(text);
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let digit = digits[digits.length - 1 - i]!;
    if (i % 2 === 1) digit = digit * 2 > 9 ? digit * 2 - 9 : digit * 2;
    sum += digit;
  }
  return digits.length >= 12 && sum % 10 === 0;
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
/** A gap between groups: up to three separators, or a line break with any indent around it. */
const LOOSE = String.raw`(?:[ \t.\-/,']{1,3}|[ \t]*\r?\n[ \t]*)`;
const CHECKED: { kind: RedactionKind; regex: RegExp; valid: (text: string) => boolean }[] = [
  // A card number grouped in fours: 1234 5678 9012 3456.
  { kind: 'kortnummer', regex: /(?<!\d)\d{4}(?:[ -]?\d{4}){2,4}(?!\d)/g, valid: (t) => isValidLuhn(t) },
  { kind: 'fodselsnummer', regex: /(?<!\d)\d{2}[ .-]\d{2}[ .-]\d{2}[ .-]?\d{5}(?!\d)/g, valid: (t) => isValidFodselsnummer(t) },
  { kind: 'kontonummer', regex: /(?<!\d)\d{4}[ .-]\d{4}[ .-]\d{3}(?!\d)/g, valid: (t) => isValidKontonummer(t) },
  // A fødselsnummer read out in threes: 010 190 12345.
  { kind: 'fodselsnummer', regex: /(?<!\d)\d{3}[ .-]\d{3}[ .-]?\d{5}(?!\d)/g, valid: (t) => isValidFodselsnummer(t) },
  // The usual shapes with looser separators: two spaces, a tab, a slash, a comma, a line break.
  { kind: 'fodselsnummer', regex: new RegExp(String.raw`(?<!\d)\d{6}${LOOSE}\d{5}(?!\d)`, 'g'), valid: (t) => isValidFodselsnummer(t) },
  {
    kind: 'kontonummer',
    regex: new RegExp(String.raw`(?<!\d)\d{4}${LOOSE}\d{2}${LOOSE}\d{5}(?!\d)`, 'g'),
    valid: (t) => isValidKontonummer(t),
  },
];

/**
 * After a label that says what the number is — «Fødselsnummer:», «Fnr», «Kontonr.», «Utbetales
 * til konto» — eleven digits are taken whatever stands between them (up to three spaces, tabs,
 * dots, dashes, slashes, commas or a line break per gap), and without asking for control digits.
 * The label is the evidence; nobody writes a date or an amount right after «Fnr».
 *
 * Ten digits are taken too. A spreadsheet stores a fødselsnummer as a number and drops the
 * leading zero of everyone born on the 1st to the 9th of a month, so «Fødselsnummer: 1019012345»
 * is the same person's number with one digit lost — and ten digits are still enough to find
 * them. A label followed by anything shorter (an accounting account «Konto 5000», a birth date
 * «Fnr: 010190») is left alone.
 */
const LABEL =
  /(?:f(?:ø|o)dsels?(?:nummer|nr)|\bf\.?\s?nr\.?|\bfnr|person(?:nummer|nr)|pers\.?\s?nr|\bd-?nummer|\bh-?nummer|konto(?:nummer|nr)?|bankkonto|utbetal\w*\s+til)/giu;
const LABEL_LEAD = /^[\s:.#=\-–]*/;
const LABEL_GAP = /^(?:[ \t.\-/,']{1,3}|[ \t]*\r?\n[ \t]*)/;

function maskAfterLabels(text: string, count: (kind: RedactionKind) => void): string {
  let output = '';
  let cursor = 0;
  for (const match of text.matchAll(LABEL)) {
    const labelEnd = (match.index ?? 0) + match[0].length;
    if (labelEnd < cursor) continue;
    const lead = LABEL_LEAD.exec(text.slice(labelEnd))![0].length;
    const start = labelEnd + lead;
    let position = start;
    let digits = 0;
    while (position < text.length && digits < 11) {
      const char = text[position]!;
      if (char >= '0' && char <= '9') {
        digits += 1;
        position += 1;
        continue;
      }
      if (digits === 0) break;
      const gap = LABEL_GAP.exec(text.slice(position));
      const after = gap ? text[position + gap[0].length] : undefined;
      if (!gap || after === undefined || after < '0' || after > '9') break;
      position += gap[0].length;
    }
    const followedByDigit = /\d/.test(text[position] ?? '');
    if ((digits !== 11 && digits !== 10) || followedByDigit) continue;
    // Ten digits is a number with its zero lost, not a date that happens to follow «konto»:
    // «Utbetales til konto 15.07.2026 10» is left for the patterns.
    if (digits === 10 && /\d{1,2}[./]\d{1,2}[./]\d{2,4}/.test(text.slice(start, position))) continue;
    const kind: RedactionKind = /konto|utbetal/i.test(match[0]) ? 'kontonummer' : 'fodselsnummer';
    count(kind);
    output += text.slice(cursor, start) + PLACEHOLDERS[kind];
    cursor = position;
  }
  return output + text.slice(cursor);
}

/**
 * The last net, for an unlabelled number written in a way no pattern above expects:
 * «018190    10001», «0 1 8 1 9 0 1 0 0 0 1», «018190_10001», «018190 (10001)», «"018190"\t"10001"».
 *
 * A cluster is a run of digits on one line joined by short gaps of anything that is not a letter
 * or a digit. It is taken when it holds exactly eleven digits, and
 * - as a fødselsnummer when both control digits are right and the first six are a possible date
 *   (D-, H- and synthetic numbers add 40 or 80 to the day or month), or
 * - as a kontonummer when it is grouped 4 + 2 + 5 and its control digit is right.
 * The cluster has to be the whole run: a schedule row «17.07.2026;17:00;22:00» is one cluster of
 * sixteen digits, and is never cut into windows that might pass a check by chance.
 */
const CLUSTER = /\d(?:[^\p{L}\p{N}\r\n]{0,6}\d)*/gu;

function possibleBirthDate(digits: string): boolean {
  const day = Number(digits.slice(0, 2));
  const month = Number(digits.slice(2, 4));
  const d = day > 40 ? day - 40 : day;
  const m = month > 80 ? month - 80 : month > 40 ? month - 40 : month;
  return d >= 1 && d <= 31 && m >= 1 && m <= 12;
}

function clusterKind(cluster: string): RedactionKind | null {
  const digits = cluster.replace(/\D/g, '');
  if (digits.length !== 11) return null;
  if (possibleBirthDate(digits) && isValidFodselsnummer(digits)) return 'fodselsnummer';
  const groups = cluster.match(/\d+/g)?.map((group) => group.length).join('+');
  if (groups === '4+2+5' && isValidKontonummer(digits)) return 'kontonummer';
  return null;
}

function maskClusters(text: string, count: (kind: RedactionKind) => void): string {
  return text.replace(CLUSTER, (cluster) => {
    const kind = clusterKind(cluster);
    if (kind === null) return cluster;
    count(kind);
    return PLACEHOLDERS[kind];
  });
}

/**
 * A table — a CSV export, a pasted spreadsheet — puts the label once, in the header, and the
 * numbers in the column under it, where no label stands in front of them. Every cell in a column
 * whose header names a fødselsnummer or an account number is masked if it holds nine to eleven
 * digits (a spreadsheet can drop one or two leading zeros), whatever separates them.
 *
 * The delimiter is whichever of ; , tab | splits the header into most cells. A row that does not
 * split into as many cells as the header is not part of the table and is left to the patterns.
 */
const COLUMN_HEADER = new RegExp(`^\\s*"?\\s*(?:${LABEL.source})`, 'iu');
const DELIMITERS = [';', '\t', ',', '|'] as const;

function maskColumns(text: string, count: (kind: RedactionKind) => void): string {
  const lines = text.split('\n');
  let columns: { delimiter: string; width: number; cells: Map<number, RedactionKind> } | null = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const header = DELIMITERS.map((delimiter) => ({ delimiter, cells: line.split(delimiter) }))
      .filter((candidate) => candidate.cells.length > 1)
      .sort((a, b) => b.cells.length - a.cells.length)
      .map(({ delimiter, cells }) => {
        const marked = new Map<number, RedactionKind>();
        cells.forEach((cell, at) => {
          const label = COLUMN_HEADER.exec(cell);
          if (label) marked.set(at, /konto|utbetal/i.test(label[0]) ? 'kontonummer' : 'fodselsnummer');
        });
        return { delimiter, width: cells.length, cells: marked };
      })
      .find((candidate) => candidate.cells.size > 0);
    if (header) {
      columns = header;
      continue;
    }
    if (!columns) continue;
    const cells = line.split(columns.delimiter);
    if (cells.length !== columns.width) continue;
    let changed = false;
    for (const [at, kind] of columns.cells) {
      const cell = cells[at] ?? '';
      const digits = cell.replace(/\D/g, '').length;
      if (digits < 9 || digits > 11 || /[^\d\s.\-/"']/.test(cell.replace(/\r$/, ''))) continue;
      count(kind);
      cells[at] = PLACEHOLDERS[kind];
      changed = true;
    }
    if (changed) lines[index] = cells.join(columns.delimiter);
  }
  return lines.join('\n');
}

/** Remove personal identifiers from text. Dates, times, hours and amounts are left alone. */
export function maskPersonalData(input: string): MaskResult {
  let text = normalizeForMasking(input);
  const counts = new Map<RedactionKind, number>();
  const count = (kind: RedactionKind) => counts.set(kind, (counts.get(kind) ?? 0) + 1);

  text = maskColumns(text, count);

  for (const pattern of PATTERNS) {
    text = text.replace(pattern.regex, () => {
      count(pattern.kind);
      return pattern.placeholder;
    });
  }

  text = maskAfterLabels(text, count);

  for (const checked of CHECKED) {
    text = text.replace(checked.regex, (match) => {
      if (!checked.valid(match)) return match;
      count(checked.kind);
      return PLACEHOLDERS[checked.kind];
    });
  }

  text = maskClusters(text, count);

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
  let labelled = false;
  const found = () => {
    labelled = true;
  };
  maskColumns(normalized, found);
  maskAfterLabels(normalized, found);
  if (labelled) return true;
  if (PATTERNS.some((pattern) => new RegExp(pattern.regex.source).test(normalized))) return true;
  maskClusters(normalized, found);
  if (labelled) return true;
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
