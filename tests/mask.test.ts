import { describe, expect, it } from 'vitest';
import { decodeTextBytes } from '@/privacy/decode';
import { extractStructured } from '@/extraction/extract';
import { ExtractedSchedule } from '@/extraction/schemas';
import {
  containsPersonalData,
  describeRedactions,
  isValidFodselsnummer,
  isValidKontonummer,
  maskPersonalData,
} from '@/privacy/mask';

/*
 * Tallene her er oppdiktet. 01019012345 og 1234.56.78901 har feil kontrollsiffer. To trenger
 * riktige kontrollsiffer for å prøve det siste nettet, og er valgt så de ikke kan tilhøre noen:
 * 01819010001 har måned 81 (Skatteetatens form for syntetiske testnummer, måned + 80), og
 * 0000.12.00003 har bankregister 0000, som ikke finnes.
 */
const SYNTETISK_FNR = '01819010001';
const KONTO_UTEN_BANK = '00001200003';

function utf16(text: string, order: 'le' | 'be', bom: boolean): Uint8Array {
  const bytes: number[] = bom ? (order === 'le' ? [0xff, 0xfe] : [0xfe, 0xff]) : [];
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (order === 'le') bytes.push(code & 0xff, code >> 8);
    else bytes.push(code >> 8, code & 0xff);
  }
  return new Uint8Array(bytes);
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}


describe('maskering av personopplysninger', () => {
  it('fjerner fødselsnummer, med og uten mellomrom', () => {
    expect(maskPersonalData('Fødselsnummer: 01019012345').text).toBe('Fødselsnummer: [fjernet fødselsnummer]');
    expect(maskPersonalData('Fnr 010190 12345 står her').text).toBe('Fnr [fjernet fødselsnummer] står her');
    expect(maskPersonalData('D-nummer 41019012345').text).toContain('[fjernet fødselsnummer]');
  });

  it('fjerner kontonummer', () => {
    expect(maskPersonalData('Konto: 1234.56.78901').text).toBe('Konto: [fjernet kontonummer]');
    expect(maskPersonalData('Konto 1234 56 78901').text).toBe('Konto [fjernet kontonummer]');
    expect(maskPersonalData('IBAN NO93 8601 1117 947').text).toBe('IBAN [fjernet kontonummer]');
  });

  it('fjerner kortnummer', () => {
    expect(maskPersonalData('Kort 4111 1111 1111 1111').text).toBe('Kort [fjernet kortnummer]');
  });

  it('lar alt vi trenger for sjekken stå igjen', () => {
    const payslip = [
      'Lønnsslipp juli 2026',
      'Periode 2026-07-01 - 2026-07-31',
      'Timelønn 92,00 t x 198,50 = 18 262,00',
      'Kveldstillegg 50,00 t x 25,00 = 1 250,00',
      'Vakt 17.07.2026 17:00-22:00 pause 30 min',
      'Feriepengegrunnlag 65 000,00',
      'Brutto 20 524,50',
      'Stillingsprosent 60 %',
    ].join('\n');
    const { text, redactions } = maskPersonalData(payslip);
    expect(text).toBe(payslip);
    expect(redactions).toEqual([]);
  });

  it('teller det som ble fjernet, og kan forklare det på norsk', () => {
    const { redactions } = maskPersonalData('01019012345 og 02029012345 og konto 1234.56.78901');
    const fnr = redactions.find((entry) => entry.kind === 'fodselsnummer')!;
    expect(fnr.count).toBe(2);
    expect(describeRedactions(redactions)).toContain('2 fødselsnummer');
    expect(describeRedactions(redactions)).toContain('kontonummer');
    expect(describeRedactions([])).toContain('ingen');
  });

  it('kjenner igjen at teksten fortsatt inneholder noe personlig', () => {
    expect(containsPersonalData('Fnr 01019012345')).toBe(true);
    expect(containsPersonalData(maskPersonalData('Fnr 01019012345').text)).toBe(false);
    expect(containsPersonalData('Timelønn 198,50 kr')).toBe(false);
  });

  it('etterlater ingenting når dokumentet er fullt av numre', () => {
    const messy = 'Kari Nordmann, 01019012345, konto 1234.56.78901, kort 4111111111111111';
    const { text } = maskPersonalData(messy);
    expect(text).toBe(
      'Kari Nordmann, [fjernet fødselsnummer], konto [fjernet kontonummer], kort [fjernet kortnummer]',
    );
    expect(containsPersonalData(text)).toBe(false);
  });

  it('fjerner kontonummer med bindestrek og i gruppene 4 + 7', () => {
    expect(maskPersonalData('Konto 1234-56-78901').text).toBe('Konto [fjernet kontonummer]');
    expect(maskPersonalData('Konto 1234 5678901').text).toBe('Konto [fjernet kontonummer]');
    expect(maskPersonalData('Konto 1234.5678901').text).toBe('Konto [fjernet kontonummer]');
  });

  it('fjerner numre med hardt mellomrom, smalt mellomrom eller tankestrek mellom gruppene', () => {
    expect(maskPersonalData('Fnr 010190 12345').text).toBe('Fnr [fjernet fødselsnummer]');
    expect(maskPersonalData('Konto 1234 56 78901').text).toBe('Konto [fjernet kontonummer]');
    expect(maskPersonalData('Konto 1234–56–78901').text).toBe('Konto [fjernet kontonummer]');
  });

  it('fjerner et nummer som står tett inntil bokstaver', () => {
    expect(maskPersonalData('Fnr01019012345').text).toBe('Fnr[fjernet fødselsnummer]');
    expect(maskPersonalData('01019012345Timelønn').text).toBe('[fjernet fødselsnummer]Timelønn');
    expect(maskPersonalData('Kontonr1234.56.78901').text).toBe('Kontonr[fjernet kontonummer]');
  });

  it('fjerner numre i en tekstfil lagret som UTF-16 (Excels «Unicode-tekst»)', () => {
    const line = 'Navn\t01019012345\t1234.56.78901\tTimelønn 198,50';
    for (const order of ['le', 'be'] as const) {
      for (const bom of [true, false]) {
        const text = decodeTextBytes(utf16(line, order, bom));
        expect(text).toBe(line);
        expect(maskPersonalData(text).text).toBe(
          'Navn\t[fjernet fødselsnummer]\t[fjernet kontonummer]\tTimelønn 198,50',
        );
      }
    }
    // Leses fila likevel som UTF-8, står det en NUL etter hvert siffer. Det skal ikke hjelpe.
    const misread = new TextDecoder('utf-8').decode(utf16(line, 'le', true));
    expect(misread).toContain('\u0000');
    const masked = maskPersonalData(misread);
    expect(masked.text).not.toMatch(/\d(?:\D?\d){10}/);
    expect(describeRedactions(masked.redactions)).toContain('fødselsnummer');
  });

  it('leser vanlig UTF-8, med og uten BOM, uendret', () => {
    const text = 'Vakt 17.07.2026 17:00–22:00, pause 30 min, Ærlig og Østlig';
    const bytes = new TextEncoder().encode(text);
    expect(decodeTextBytes(bytes)).toBe(text);
    expect(decodeTextBytes(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes]))).toBe(text);
  });

  it('kjenner igjen kontrollsifrene i fødselsnummer og kontonummer', () => {
    expect(isValidFodselsnummer(SYNTETISK_FNR)).toBe(true);
    expect(isValidFodselsnummer('01019012345')).toBe(false);
    expect(isValidKontonummer(KONTO_UTEN_BANK)).toBe(true);
    expect(isValidKontonummer('12345678901')).toBe(false);
  });

  it('fanger et ekte nummer i uvanlige grupper, fordi kontrollsifrene stemmer', () => {
    const fnr = SYNTETISK_FNR;
    const konto = KONTO_UTEN_BANK;
    const oddFnr = `${fnr.slice(0, 2)}.${fnr.slice(2, 4)}.${fnr.slice(4, 6)} ${fnr.slice(6)}`;
    const oddKonto = `${konto.slice(0, 4)}.${konto.slice(4, 8)}.${konto.slice(8)}`;
    expect(maskPersonalData(`Fnr ${oddFnr}`).text).toBe('Fnr [fjernet fødselsnummer]');
    expect(maskPersonalData(`Konto ${oddKonto}`).text).toBe('Konto [fjernet kontonummer]');
    expect(containsPersonalData(`Fnr ${oddFnr}`)).toBe(true);
    // Samme former uten riktige kontrollsiffer er en dato og et beløp, eller tre kolonner.
    expect(maskPersonalData('17.07.26 18262').text).toBe('17.07.26 18262');
    expect(maskPersonalData('1234 5678 901').text).toBe('1234 5678 901');
    // Og en tabellrad med beløp skrevet med mellomrom som tusenskille får stå.
    expect(maskPersonalData('18 262 1 250 20 524').text).toBe('18 262 1 250 20 524');
  });

  it('lar alle lønnsperioder i 2026 stå, uansett hvordan datoene er skrevet', () => {
    const lastDay = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const periods: string[] = [];
    for (let month = 1; month <= 12; month += 1) {
      const last = lastDay[month - 1]!;
      for (const [from, to] of [[1, last], [1, 15], [16, last]] as const) {
        periods.push(
          `${pad(from)}.${pad(month)}.2026 - ${pad(to)}.${pad(month)}.2026`,
          `${pad(from)}.${pad(month)}.2026-${pad(to)}.${pad(month)}.2026`,
          `${from}.${month}.2026-${to}.${month}.2026`,
          `${from}.${month}.26-${to}.${month}.26`,
          `${pad(from)}.${pad(month)}.26 ${pad(to)}.${pad(month)}.26`,
          `2026-${pad(month)}-${pad(from)} - 2026-${pad(month)}-${pad(to)}`,
          `2026-${pad(month)}-${pad(from)}-2026-${pad(month)}-${pad(to)}`,
        );
      }
    }
    for (let day = 0; day < 365; day += 7) {
      const start = new Date(Date.UTC(2026, 0, 5 + day));
      const end = new Date(Date.UTC(2026, 0, 11 + day));
      const f = (d: Date) => `${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear()}`;
      periods.push(`${f(start)}-${f(end)}`, `${f(start)} ${f(end)}`);
    }
    for (const period of periods) {
      const line = `Periode: ${period}`;
      expect(maskPersonalData(line).text, line).toBe(line);
    }
  });

  it('sender aldri et nummer til Claude, uansett hvordan fila var lagret', async () => {
    const line = 'Kari\t01019012345\tkonto 1234-56-78901\tlørdag 17:00-22:00';
    const sent: string[] = [];
    await extractStructured({
      kind: 'vaktplan',
      text: decodeTextBytes(utf16(line, 'le', true)),
      schema: ExtractedSchedule,
      send: async ({ prompt }) => {
        sent.push(prompt);
        return JSON.stringify({ shifts: [], notes: [] });
      },
    }).catch(() => undefined);
    expect(sent.length).toBeGreaterThan(0);
    for (const prompt of sent) {
      expect(prompt.replace(/\D/g, '')).not.toContain('01019012345');
      expect(prompt.replace(/\D/g, '')).not.toContain('12345678901');
    }
  });

  it('fjerner et nummer etter en merkelapp, uansett hva som står mellom sifrene', () => {
    const variants: [string, string][] = [
      ['Konto\t1234\t56\t78901', 'Konto\t[fjernet kontonummer]'],
      ['Konto 1234  56  78901', 'Konto [fjernet kontonummer]'],
      ['Fnr 010190  12345', 'Fnr [fjernet fødselsnummer]'],
      ['Fnr 010190 - 12345', 'Fnr [fjernet fødselsnummer]'],
      ['Konto 1234/56/78901', 'Konto [fjernet kontonummer]'],
      ['Fnr 010 190 12345', 'Fnr [fjernet fødselsnummer]'],
      ['Fnr 010190,12345', 'Fnr [fjernet fødselsnummer]'],
      ['Konto 12 34 56 78901', 'Konto [fjernet kontonummer]'],
      ['Fnr 010190\n12345', 'Fnr [fjernet fødselsnummer]'],
      ['Fnr 010190\r\n12345', 'Fnr [fjernet fødselsnummer]'],
      ["Fnr 010190'12345", 'Fnr [fjernet fødselsnummer]'],
      ['Fnr 0 1 0 1 9 0 1 2 3 4 5', 'Fnr [fjernet fødselsnummer]'],
      ['Fødselsnummer: 010190 12345', 'Fødselsnummer: [fjernet fødselsnummer]'],
      ['Utbetales til konto 1234 56 78901', 'Utbetales til konto [fjernet kontonummer]'],
    ];
    for (const [input, expected] of variants) {
      expect(maskPersonalData(input).text, JSON.stringify(input)).toBe(expected);
      expect(containsPersonalData(input), JSON.stringify(input)).toBe(true);
    }
  });

  it('gjør sifre i full bredde om til vanlige før maskeringen', () => {
    expect(maskPersonalData('Fnr ０１０１９０１２３４５').text).toBe('Fnr [fjernet fødselsnummer]');
  });

  it('lar en merkelapp uten elleve sifre etter seg stå', () => {
    for (const line of [
      'Konto 5000 Lønn 18 262,00',
      'Fnr: 010190',
      'Kontonr. ikke oppgitt',
      'Utbetalt til konto 15.07.2026',
      'Konto 1234 5678 Lønn',
    ]) {
      expect(maskPersonalData(line).text, line).toBe(line);
    }
  });
});
