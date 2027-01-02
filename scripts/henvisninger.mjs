/**
 * Kontrollerer at hver lovhenvisning peker på et ledd som finnes, og at leddet sier det regelen
 * bygger på.
 *
 *   node scripts/henvisninger.mjs          # sjekk alle, skriv avvik
 *   node scripts/henvisninger.mjs --vis    # skriv også teksten i hvert ledd det vises til
 *
 * Hver kilde i `rules/no_default.json` som er en lov, skal ha et `sitat`: en formulering som
 * står ordrett i leddet kilden viser til — «§ 10-6 ellevte ledd», ikke bare § 10-6. Skriptet
 * finner paragrafen i `docs/lovtekst/`, plukker ut leddene henvisningen nevner, og ser etter
 * sitatet der. Feltet `verified` i regelfila er regelens egen påstand; dette er kontrollen av
 * den, og det er dette poengsummen teller.
 *
 * Ferieloven er delt i nummer, ikke ledd («§ 7 nr. 3»), og henvises til slik. En henvisning til
 * «§ 10 andre ledd» i ferieloven peker derfor ingen steder.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const corpus = path.join(root, 'docs', 'lovtekst');

/** Kilder som ikke er lovtekst: din egen avtale og veiledning. De har ikke ledd å binde til. */
const NOT_STATUTE = /^(arbeidsavtalen|tariffavtale|arbeidstilsynet)/i;

const FILES = {
  arbeidsmiljøloven: 'arbeidsmiljoloven.txt',
  ferieloven: 'ferieloven.txt',
  allmenngjøringsloven: 'allmenngjoringsloven.txt',
  høyesterett: 'hr-2021-2532-a.txt',
};

const ORDINALS = {
  første: 1,
  andre: 2,
  tredje: 3,
  fjerde: 4,
  femte: 5,
  sjette: 6,
  sjuende: 7,
  syvende: 7,
  åttende: 8,
  niende: 9,
  tiende: 10,
  ellevte: 11,
  tolvte: 12,
  trettende: 13,
  fjortende: 14,
};

const HEADING = /^§\s*\d+(?:-\d+)?(?:\s?[a-z])?\.\s+\S/;

/** Mellomrom og linjeskift teller ikke: lovteksten er brutt rundt hver kryssreferanse. */
function normalize(text) {
  return text
    .replace(/&oslash;/g, 'ø')
    .replace(/&aring;/g, 'å')
    .replace(/&aelig;/g, 'æ')
    .replace(/&sect;/g, '§')
    .replace(/\s+/g, ' ')
    .trim();
}

const texts = new Map();
function lawText(file) {
  if (!texts.has(file)) texts.set(file, readFileSync(path.join(corpus, file), 'utf8').split('\n'));
  return texts.get(file);
}

/** The body of a paragraph: its heading, then everything up to the next heading. */
function section(lines, paragraph) {
  const escaped = paragraph.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s/g, '\\s?');
  const heading = new RegExp(`^§\\s*${escaped}\\.\\s+\\S`);
  for (let i = 0; i < lines.length; i += 1) {
    if (!heading.test(lines[i])) continue;
    const next = lines.slice(i + 1).find((line) => line.trim() !== '' && !/^=+$/.test(line.trim()));
    // A table of contents lists headings one after another; the body follows with text.
    if (next === undefined || HEADING.test(next)) continue;
    let end = i + 1;
    while (end < lines.length && !HEADING.test(lines[end]) && !/^Kapittel \d/.test(lines[end])) end += 1;
    return lines.slice(i + 1, end);
  }
  return null;
}

/** Numbered parts «(1) …», «(2) …». A paragraph without them is one part. */
function parts(body) {
  const found = new Map();
  let current = null;
  for (const line of body) {
    const match = /^\((\d+)\)/.exec(line);
    if (match) {
      current = Number(match[1]);
      found.set(current, []);
    }
    if (current !== null) found.get(current).push(line);
  }
  return found;
}

/**
 * «§ 10-6 ellevte ledd», «§ 10-8 første og andre ledd», «§ 14-6 første ledd bokstav j»,
 * «§ 10 nr. 2», «§ 14-4 a». Returns the paragraph and which numbered parts it names.
 */
export function parseReference(reference) {
  const match = /^§\s*(\d+(?:-\d+)?(?:\s[a-z](?![a-zæøå]))?)\s*(.*)$/i.exec(reference.trim());
  if (!match) return null;
  const paragraph = match[1];
  const rest = match[2] ?? '';
  const numbers = [];
  const nr = /nr\.\s*(\d+)/.exec(rest);
  if (nr) numbers.push(Number(nr[1]));
  const leddMatch = /^((?:[a-zæøå]+(?:\s+og\s+|,\s*)?)+)\s+ledd/.exec(rest);
  if (!nr && leddMatch) {
    for (const word of leddMatch[1].split(/\s+og\s+|,\s*|\s+/).filter((w) => w !== '' && w !== 'og')) {
      // An ordinal this list does not know is not «the whole paragraph»: it is a reference
      // that cannot be checked, and says so.
      if (ORDINALS[word] === undefined) return null;
      numbers.push(ORDINALS[word]);
    }
  } else if (!nr && /\bledd\b/.test(rest)) {
    return null;
  }
  return { paragraph, numbers };
}

/** The text a source points at, or why it points nowhere. */
export function resolve(source) {
  const law = (source.law ?? '').toLowerCase();
  const file = Object.entries(FILES).find(([name]) => law.startsWith(name))?.[1];
  if (!file) return { error: `ingen lovtekst for «${source.law}» i docs/lovtekst/` };
  const lines = lawText(file);
  if (law.startsWith('høyesterett')) return { text: normalize(lines.join('\n')) };

  const reference = parseReference(source.paragraph ?? '');
  if (!reference) return { error: `forstår ikke henvisningen «${source.paragraph}»` };
  const body = section(lines, reference.paragraph);
  if (!body) return { error: `fant ikke § ${reference.paragraph} i ${file}` };
  if (reference.numbers.length === 0) return { text: normalize(body.join('\n')) };

  const numbered = parts(body);
  const chosen = [];
  for (const number of reference.numbers) {
    if (numbered.size === 0 && number === 1) {
      chosen.push(body.join('\n'));
      continue;
    }
    const part = numbered.get(number);
    if (!part) return { error: `§ ${reference.paragraph} har ikke ledd/nr. ${number}` };
    chosen.push(part.join('\n'));
  }
  return { text: normalize(chosen.join('\n')) };
}

const NUMBER_WORDS = {
  én: 1, en: 1, ett: 1, to: 2, tre: 3, fire: 4, fem: 5, seks: 6, sju: 7, syv: 7, åtte: 8, ni: 9,
  ti: 10, elleve: 11, tolv: 12, femten: 15, tjue: 20, førti: 40, femti: 50,
};
const MONTHS = 'januar|februar|mars|april|mai|juni|juli|august|september|oktober|november|desember';

/**
 * The numbers a text states, as numbers. «ni timer» and «9 timer» are the same claim, and so are
 * «kl. 21.00» and «kl. 2100». Left out: paragraph and part numbers (§ 5 nr. 2, bokstav a),
 * dates and years — a note may say when a rule changed without the ledd saying it.
 */
export function numbersIn(text) {
  const cleaned = text
    .replace(/§+\s*\d+(?:-\d+)?(?:\s?[a-z](?![a-zæøå]))?/gi, ' ')
    .replace(/nr\.\s*\d+/gi, ' ')
    .replace(/kapit(?:tel|let)\s*\d+/gi, ' ')
    .replace(new RegExp(`\\b\\d{1,2}\\.\\s*(?:${MONTHS})(?:\\s+\\d{4})?`, 'gi'), ' ')
    .replace(/\b(?:19|20)\d{2}(?:\/(?:19|20)?\d{2})?\b/g, ' ')
    .replace(/\b(\d{2})\.(\d{2})\b/g, '$1$2');
  const found = new Set();
  for (const match of cleaned.matchAll(/\d+(?:,\d+)?/g)) found.add(Number(match[0].replace(',', '.')));
  for (const word of cleaned.toLowerCase().split(/[^a-zæøå]+/)) {
    if (NUMBER_WORDS[word] !== undefined) found.add(NUMBER_WORDS[word]);
  }
  return found;
}

/** Numbers a note states that its ledd does not. «en» and «ett» are too often an article. */
function strayNumbers(note, ledd) {
  const stated = numbersIn(ledd);
  return [...numbersIn(note)].filter((number) => !stated.has(number) && number !== 1);
}

/** Every statute source of every rule, checked. */
export function checkCitations(rules) {
  const results = [];
  for (const rule of rules) {
    for (const source of rule.sources ?? []) {
      if (NOT_STATUTE.test(source.law ?? '')) continue;
      const where = `${rule.id}: ${source.law} ${source.paragraph}`;
      const resolved = resolve(source);
      if (resolved.error) {
        results.push({ rule: rule.id, where, ok: false, why: resolved.error });
        continue;
      }
      const quote = normalize(source.sitat ?? '');
      if (quote.length < 15) {
        results.push({ rule: rule.id, where, ok: false, why: 'mangler sitat fra leddet', text: resolved.text });
        continue;
      }
      if (!resolved.text.includes(quote)) {
        results.push({ rule: rule.id, where, ok: false, why: `sitatet står ikke i leddet: «${quote}»`, text: resolved.text });
        continue;
      }
      const stray = strayNumbers(source.note ?? '', resolved.text);
      results.push({
        rule: rule.id,
        where,
        ok: stray.length === 0,
        why: stray.length === 0 ? null : `noten nevner ${stray.join(', ')}, som ikke står i leddet`,
        text: resolved.text,
      });
    }
  }
  return results;
}

/**
 * The outer limits in `src/domain/thresholds.ts` carry their own citation —
 * `{ value: 300, law: 'arbeidsmiljøloven § 10-6 femte ledd' }` — and reach the user in a
 * finding. The ledd must exist, and must state the number.
 */
export function checkThresholds() {
  const source = readFileSync(path.join(root, 'src', 'domain', 'thresholds.ts'), 'utf8');
  const results = [];
  for (const match of source.matchAll(/\{\s*value:\s*([\d.]+),\s*law:\s*'([^']+)'\s*\}/g)) {
    const value = Number(match[1]);
    const law = match[2];
    const at = /^(\S+)\s+(§.*)$/.exec(law);
    const where = `thresholds.ts: ${value} — ${law}`;
    const resolved = at ? resolve({ law: at[1], paragraph: at[2] }) : { error: `forstår ikke «${law}»` };
    if (resolved.error) {
      results.push({ rule: 'thresholds', where, ok: false, why: resolved.error });
      continue;
    }
    const ok = numbersIn(resolved.text).has(value);
    results.push({
      rule: 'thresholds',
      where,
      ok,
      why: ok ? null : `${String(value).replace('.', ',')} står ikke i leddet`,
      text: resolved.text,
    });
  }
  return results;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const rules = JSON.parse(readFileSync(path.join(root, 'rules', 'no_default.json'), 'utf8')).rules;
  const results = [...checkCitations(rules), ...checkThresholds()];
  const show = process.argv.includes('--vis');
  for (const result of results) {
    if (result.ok && !show) continue;
    console.log(`${result.ok ? 'ok    ' : 'AVVIK '} ${result.where}${result.why ? ` — ${result.why}` : ''}`);
    if (show && result.text) console.log(`       ${result.text.slice(0, 600)}\n`);
  }
  const bad = results.filter((result) => !result.ok);
  console.log(`\n${results.length - bad.length} av ${results.length} henvisninger er bundet til leddet.`);
  process.exitCode = bad.length > 0 ? 1 : 0;
}
