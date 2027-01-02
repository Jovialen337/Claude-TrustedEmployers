/**
 * Målingene som trenger den virkelige koden lastet: determinisme, ytelse og hva demoen faktisk
 * produserer. `scripts/score.mjs` kjører denne gjennom tsx og leser JSON-en på stdout.
 *
 * Den er en sonde, ikke en test: den påstår ingenting og dømmer ingenting. Den teller.
 */
import { createHash } from 'node:crypto';
import { demoWorkspace } from '../src/demo/workspace';
import { MONEY_OWED_RULES, runCheck } from '../src/domain/engine';
import type { Payslip, Shift, Workspace } from '../src/domain/schemas';
import { decodeTextBytes } from '../src/privacy/decode';
import { maskPersonalData } from '../src/privacy/mask';

const FIXED_NOW = '2026-09-21T12:00:00.000Z';

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** En arbeidstaker i fast turnus i `weeks` uker: fem vakter i uka, én lønnsslipp i måneden. */
function syntheticWorkspace(weeks: number): Workspace {
  const base = demoWorkspace(FIXED_NOW);
  const start = '2024-01-01';
  const shifts: Shift[] = [];
  for (let week = 0; week < weeks; week += 1) {
    for (const day of [0, 1, 2, 3, 4]) {
      const date = addDays(start, week * 7 + day);
      shifts.push({
        id: `vakt-${week}-${day}`,
        date,
        // Hver tredje vakt er en nattevakt, så nattreglene og døgnlogikken får arbeid å gjøre.
        start: day % 3 === 0 ? '22:00' : '08:00',
        end: day % 3 === 0 ? '06:00' : '16:00',
        breakMinutes: 30,
        kind: 'jobbet',
        source: 'manuell',
        note: null,
        documentRef: null,
      });
    }
  }
  const payslips: Payslip[] = [];
  for (let month = 0; month < Math.ceil((weeks * 7) / 30); month += 1) {
    const first = addDays(start, month * 30);
    payslips.push({
      id: `slipp-${month}`,
      periodStart: first,
      periodEnd: addDays(first, 29),
      lines: [
        {
          id: `l-${month}`,
          category: 'ordinaer',
          label: 'Timelønn',
          hours: 150,
          rateOre: 19850,
          amountOre: 2977500,
        },
      ],
      grossOre: 2977500,
      feriepengerBasisOre: null,
      feriepengerAccruedOre: null,
      documentRef: null,
    });
  }
  return { ...base, shifts, payslips, documents: [] };
}

const demo = runCheck(demoWorkspace(FIXED_NOW), { now: FIXED_NOW });
const again = runCheck(demoWorkspace(FIXED_NOW), { now: FIXED_NOW });

/*
 * Rekkefølgen brukeren la inn slipper og vakter i, er ikke opplysninger om lønna. To kjøringer
 * i samme rekkefølge viser bare at koden ikke trekker tilfeldige tall; omstokkingen viser at
 * svaret ikke avhenger av hva som ble lagt inn først. Fast frø, så et avvik kan gjenskapes.
 */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy;
}
const PERMUTATIONS = 20;
/*
 * Linjene på en slipp stokkes for seg (K2-8): rekkefølgen på papiret kan bestemme hvilken
 * rekkefølge bevisene vises i, men aldri et beløp eller et alvor. Derfor sammenlignes bare
 * (regel, id, alvor, beløp) og totalene her, ikke hele resultatet.
 */
const essence = (result: ReturnType<typeof runCheck>) =>
  hash({
    flags: result.flags.map((flag) => [flag.ruleId, flag.id, flag.severity, flag.amountOre]).sort(),
    totals: result.totals,
  });
const linjeOmstokket: number[] = [];
{
  const random = seeded(20261229);
  const base = demoWorkspace(FIXED_NOW);
  for (let round = 1; round <= PERMUTATIONS; round += 1) {
    const workspace: Workspace = {
      ...base,
      payslips: base.payslips.map((payslip) => ({ ...payslip, lines: shuffled(payslip.lines, random) })),
    };
    if (essence(runCheck(workspace, { now: FIXED_NOW })) !== essence(demo)) linjeOmstokket.push(round);
  }
}
const permutert: number[] = [];
{
  const random = seeded(20260921);
  const base = demoWorkspace(FIXED_NOW);
  for (let round = 1; round <= PERMUTATIONS; round += 1) {
    const workspace: Workspace = {
      ...base,
      shifts: shuffled(base.shifts, random),
      payslips: shuffled(base.payslips, random),
    };
    if (hash(runCheck(workspace, { now: FIXED_NOW })) !== hash(demo)) permutert.push(round);
  }
}

const demoFlags = demo.flags.map((flag) => ({
  ruleId: flag.ruleId,
  id: flag.id,
  severity: flag.severity,
  amountOre: flag.amountOre,
  hasEvidence: flag.evidence.length > 0,
  hasSource: flag.sources.length > 0,
  messageLength: flag.message.length,
}));

const performance: { weeks: number; shifts: number; ms: number }[] = [];
for (const weeks of [52, 104, 156, 260]) {
  const workspace = syntheticWorkspace(weeks);
  const started = Date.now();
  runCheck(workspace, { now: FIXED_NOW });
  performance.push({ weeks, shifts: workspace.shifts.length, ms: Date.now() - started });
}

/*
 * Maskeringen målt på det den gjør, ikke på hvor den står i koden. Hvert fiendtlig tilfelle er
 * en fil slik den kommer inn (bytes), gjennom den samme dekodingen og maskeringen som ruten
 * bruker. Det oppdiktede nummeret skal ikke finnes i sifrene som blir igjen. De godartede
 * tilfellene er det sjekken trenger, og skal komme ut uendret.
 */
function utf16le(text: string): Uint8Array {
  const bytes = [0xff, 0xfe];
  for (const char of text) bytes.push(char.charCodeAt(0) & 0xff, char.charCodeAt(0) >> 8);
  return new Uint8Array(bytes);
}
const utf8 = (text: string) => new TextEncoder().encode(text);
const FNR = '01019012345';
const KONTO = '12345678901';
const hostile: { navn: string; bytes: Uint8Array; hemmelig: string }[] = [
  { navn: 'fnr rett fram', bytes: utf8(`Fnr ${FNR}`), hemmelig: FNR },
  { navn: 'fnr 6+5', bytes: utf8('Fnr 010190 12345'), hemmelig: FNR },
  { navn: 'fnr tett inntil bokstav', bytes: utf8(`Fnr${FNR}Timelønn`), hemmelig: FNR },
  { navn: 'fnr med hardt mellomrom', bytes: utf8('Fnr 010190\u00A012345'), hemmelig: FNR },
  { navn: 'fnr i UTF-16', bytes: utf16le(`Navn\t${FNR}\t`), hemmelig: FNR },
  { navn: 'konto med punktum', bytes: utf8('Konto 1234.56.78901'), hemmelig: KONTO },
  { navn: 'konto med bindestrek', bytes: utf8('Konto 1234-56-78901'), hemmelig: KONTO },
  { navn: 'konto 4+7', bytes: utf8('Konto 1234 5678901'), hemmelig: KONTO },
  { navn: 'konto med smalt mellomrom', bytes: utf8('Konto 1234\u202F56\u202F78901'), hemmelig: KONTO },
  { navn: 'konto med tankestrek', bytes: utf8('Konto 1234\u201356\u201378901'), hemmelig: KONTO },
  { navn: 'konto i UTF-16', bytes: utf16le('Konto 1234.56.78901'), hemmelig: KONTO },
  { navn: 'konto med tabulator etter merkelapp', bytes: utf8('Konto\t1234\t56\t78901'), hemmelig: KONTO },
  { navn: 'fnr over linjeskift etter merkelapp', bytes: utf8('Fnr 010190\r\n12345'), hemmelig: FNR },
  // Runde 2 (B2-4): formene som slapp gjennom. Ti siffer er et fødselsnummer der Excel har
  // fjernet den ledende nullen; de er bare et nummer etter en etikett eller i en slik kolonne.
  { navn: 'fnr uten ledende null etter etikett', bytes: utf8(`Fødselsnummer: ${FNR.slice(1)}`), hemmelig: FNR.slice(1) },
  { navn: 'fnr uten ledende null i CSV-kolonne', bytes: utf8(`Navn;Fødselsnummer;Timer\nKari;${FNR.slice(1)};7,5`), hemmelig: FNR.slice(1) },
  // Uten etikett kreves kontrollsifrene, og dem har hvert ekte fødselsnummer. Nummeret er det
  // syntetiske fra tests/mask.test.ts: riktige kontrollsifre, men måned 81, så det er ingens.
  { navn: 'fnr 3-3-5 uten etikett', bytes: utf8('Ansatt 018 190 10001'), hemmelig: ['018', '190', '10001'].join('') },
  { navn: 'fnr med myk bindestrek', bytes: utf8('Fnr 010190\u00AD12345'), hemmelig: FNR },
  { navn: 'fnr med midtpunkt', bytes: utf8('Fnr 010190\u00B712345'), hemmelig: FNR },
  { navn: 'fnr over linjeskift med innrykk', bytes: utf8('Fnr 010190\n      12345'), hemmelig: FNR },
  { navn: 'fnr i fullbreddesifre', bytes: utf8('Fnr \uFF10\uFF11\uFF10\uFF11\uFF19\uFF10\uFF11\uFF12\uFF13\uFF14\uFF15'), hemmelig: FNR },
];
const benign = [
  'Periode 01.05.2026 - 31.05.2026',
  'Periode 1.1.2026-15.1.2026',
  'Timelønn 92,00 t x 198,50 = 18 262,00',
  '18 262 1 250 20 524',
  'Vakt 17.07.2026 17:00-22:00 pause 30 min',
  'Org.nr. 123 456 789',
];
const maskering = {
  fiendtlige: hostile.length,
  lekket: hostile
    .filter((entry) => maskPersonalData(decodeTextBytes(entry.bytes)).text.replace(/\D/g, '').includes(entry.hemmelig))
    .map((entry) => entry.navn),
  godartede: benign.length,
  endret: benign.filter((text) => maskPersonalData(text).text !== text),
};

process.stdout.write(
  `${JSON.stringify(
    {
      determinisme: {
        likeKjoringer: hash(demo) === hash(again),
        hash: hash(demo),
        permutasjoner: PERMUTATIONS,
        /** Omstokkingene (1-basert, frø 20260921) som ga et annet svar enn demoen. */
        ulikeVedOmstokking: permutert,
        /** Omstokkinger av linjene i hver slipp (frø 20261229) som ga et annet beløp eller alvor. */
        ulikeVedLinjeomstokking: linjeOmstokket,
      },
      demo: {
        flaggTotalt: demo.flags.length,
        blockers: demo.blockers,
        owedOre: demo.totals.estimatedOwedOre,
        bySeverity: demo.totals.bySeverity,
        utenBevis: demoFlags.filter((flag) => !flag.hasEvidence).map((flag) => flag.id),
        utenKilde: demoFlags.filter((flag) => !flag.hasSource).map((flag) => flag.id),
        /** Et falskt krav her er det ene verktøyet aldri skal produsere. */
        sannsynligFeil: demoFlags.filter((flag) => flag.severity === 'sannsynlig_feil'),
        korteMeldinger: demoFlags.filter((flag) => flag.messageLength < 80).map((flag) => flag.id),
        /**
         * Kravsummen er summen av kravene (K2-7): bare sannsynlig_feil-beløp i pengereglene.
         * Avviker den, står det et beløp i overskriften og brevet som ingen flagg bærer.
         */
        kravsumStemmer:
          demo.totals.estimatedOwedOre ===
          demo.flags
            .filter((flag) => MONEY_OWED_RULES.includes(flag.ruleId) && flag.severity === 'sannsynlig_feil')
            .reduce((sum, flag) => sum + (flag.amountOre ?? 0), 0),
      },
      ytelse: performance,
      maskering,
    },
    null,
    2,
  )}\n`,
);
