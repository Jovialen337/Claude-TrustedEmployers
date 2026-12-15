/**
 * Roll-ups the rules are built on: hours per day, per ISO week, per month and per payslip
 * period, plus what a payslip actually paid.
 *
 * Nothing here decides whether something is wrong. It only counts, and it counts from
 * per-calendar-day shift segments so that a shift crossing midnight or a pay-period
 * boundary lands in the right bucket.
 */
import { isHoliday } from './holidays';
import type { DateStr, Payslip, PayslipCategory, PayslipLine, Shift, Supplement } from './schemas';
import { OVERTIME_CATEGORIES, WORK_HOUR_CATEGORIES } from './schemas';
import {
  addDays,
  daysBetween,
  isoWeek,
  isoWeekEnd,
  isoWeekKey,
  isoWeekLabel,
  isoWeekStart,
  isWeekend,
  isWithin,
  monthEnd,
  monthKey,
  monthLabel,
  monthStart,
  parseIsoWeekKey,
  parseTime,
  shiftSegments,
  weekdayIso,
  windowOverlapMinutes,
  type ShiftSegment,
} from './time';

export interface SegmentWithShift extends ShiftSegment {
  shift: Shift;
}

/**
 * The shifts a check should be based on.
 *
 * If any hours are registered as actually worked (`jobbet`) on a date, those replace the
 * planned shifts for that date — you were there, so that is the truth. Dates with only
 * planned shifts keep the plan.
 */
export function effectiveShifts(shifts: readonly Shift[]): Shift[] {
  const datesWithWorked = new Set(shifts.filter((s) => s.kind === 'jobbet').map((s) => s.date));
  return shifts.filter((shift) => shift.kind === 'jobbet' || !datesWithWorked.has(shift.date));
}

export function plannedShifts(shifts: readonly Shift[]): Shift[] {
  return shifts.filter((shift) => shift.kind === 'planlagt');
}

export function segmentsOf(shifts: readonly Shift[]): SegmentWithShift[] {
  return shifts
    .flatMap((shift) => shiftSegments(shift).map((segment) => ({ ...segment, shift })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin);
}

export function minutesInRange(
  segments: readonly SegmentWithShift[],
  start: DateStr,
  end: DateStr,
): number {
  return segments
    .filter((segment) => isWithin(segment.date, start, end))
    .reduce((sum, segment) => sum + segment.workedMinutes, 0);
}

export function hoursInRange(
  segments: readonly SegmentWithShift[],
  start: DateStr,
  end: DateStr,
): number {
  return minutesInRange(segments, start, end) / 60;
}

/**
 * Of the hours inside a period, the ones belonging to a shift that *started* before it.
 *
 * A night shift from 30 September 22:00 to 1 October 06:00 falls on two calendar days, and
 * every working-time rule needs it that way: § 10-8's rest periods and § 10-6's ceilings are
 * about the døgn and the week the hours actually lay in. Payroll does not have to follow the
 * calendar. Many employers pay such a shift in full on the payslip for the period it began
 * in — one shift, one rate, one period — and comparing period by period then reported the
 * 6 hours after midnight as unpaid in October: a false "sannsynlig feil" every month for
 * everyone working nights, at the highest severity the tool has.
 *
 * Both conventions are in use, and a payslip does not say which one it follows, so the rules
 * do not pick one. The hours stay on their own calendar days, and a shortfall in one period
 * may be explained by hours the period before it paid for but cannot account for itself —
 * capped at what actually crossed the boundary. An employer who really does split the shift
 * across two payslips has no such surplus, so a genuine shortfall is still claimed in full.
 */
export function carryInHours(
  segments: readonly SegmentWithShift[],
  start: DateStr,
  end: DateStr,
): number {
  return (
    segments
      .filter((segment) => isWithin(segment.date, start, end) && segment.shift.date < start)
      .reduce((sum, segment) => sum + segment.workedMinutes, 0) / 60
  );
}

/**
 * How much of a period's shortfall the period before it already paid for.
 *
 * `surplusBefore` is what the earlier payslip paid beyond its own hours, `crossing` what the
 * boundary-crossing shift contributed to this period. Nothing beyond the smaller of the two
 * can be explained that way — and nothing beyond the shortfall itself is of any use.
 */
export function explainedByPreviousPeriod(
  shortfall: number,
  crossing: number,
  surplusBefore: number,
): number {
  return Math.max(0, Math.min(shortfall, crossing, surplusBefore));
}

/**
 * Of the hours after a period's end, the ones belonging to a shift that started inside it —
 * the hours an employer who pays by shift start has already paid on this payslip.
 */
export function carryOutHours(
  segments: readonly SegmentWithShift[],
  start: DateStr,
  end: DateStr,
): number {
  return (
    segments
      .filter((segment) => segment.date > end && isWithin(segment.shift.date, start, end))
      .reduce((sum, segment) => sum + segment.workedMinutes, 0) / 60
  );
}

/**
 * What a period passes on to the next one: what it paid beyond its own share, but never more
 * than its shifts carried across its end.
 *
 * Its own share is what it worked minus what the period before had already paid for. Leaving
 * that out made a chain break: a night worker with a shift over every month-end had January's
 * surplus explain February, but February — paid exactly for its own shifts — then showed no
 * surplus of its own, and March was claimed for hours February had paid.
 */
export function surplusForNext(paid: number, worked: number, prepaid: number, crossingOut: number): number {
  return Math.max(0, Math.min(crossingOut, paid - (worked - prepaid)));
}

/** Two periods are consecutive when the second starts the day after the first ends. */
export function followsDirectly(previousEnd: DateStr, start: DateStr): boolean {
  return addDays(previousEnd, 1) === start;
}

/**
 * A payslip line that says it pays for an earlier period. A surplus made of such a line is
 * not a night shift paid in advance, so it must not quietly explain the next period away.
 */
export function isBackPayLine(line: PayslipLine): boolean {
  return /etterbetal|korrig|tilbakebetal|tidligere\s+(periode|måned)|forrige\s+(periode|måned)|for\s+(januar|februar|mars|april|mai|juni|juli|august|september|oktober|november|desember)/i.test(
    line.label,
  );
}

/* ------------------------------------------------------------------ buckets */

export interface Bucket {
  key: string;
  label: string;
  start: DateStr;
  end: DateStr;
  plannedHours: number;
  workedHours: number;
  dates: DateStr[];
}

/**
 * Hvor mange uker eller måneder én sjekk kan dekke. Elleve år er langt mer enn noen trenger å
 * sammenligne mot lønnsslipper, og et spenn lengre enn det betyr at en dato er feil — ikke at
 * noen har et tiår med vakter. `spanTooLong` gjør det til noe brukeren kan rette.
 */
export const MAX_BUCKETS = 600;

/** Sant når dataområdet er så langt at en dato må være feiltastet. */
export function spanTooLong(span: { start: DateStr; end: DateStr }): boolean {
  return daysBetween(span.start, span.end) > 366 * 11;
}

function bucketize(
  shifts: readonly Shift[],
  keyOf: (date: DateStr) => string,
  rangeOf: (key: string) => { start: DateStr; end: DateStr; label: string },
  next: (key: string) => string,
  span: { start: DateStr; end: DateStr } | null,
): Bucket[] {
  const planned = segmentsOf(plannedShifts(shifts));
  const effective = segmentsOf(effectiveShifts(shifts));

  /*
   * `keyOf` for en uke koster rundt 1,5 µs — den lager tre Date-objekter og padder tekst — og
   * den ble kalt én gang per (bøtte, segment). Tre år er ~190 000 kall, og runCheck brukte
   * 90 % av tiden her; fem år tok over ett sekund, som på en telefon er en frossen side, for
   * sjekken kjører på hovedtråden. Å regne ut nøkkelen én gang per dato og gruppere på den
   * gir de samme bøttene på lineær tid.
   */
  const keyCache = new Map<DateStr, string>();
  const keyFor = (date: DateStr): string => {
    let key = keyCache.get(date);
    if (key === undefined) {
      key = keyOf(date);
      keyCache.set(date, key);
    }
    return key;
  };

  const plannedByKey = new Map<string, SegmentWithShift[]>();
  const effectiveByKey = new Map<string, SegmentWithShift[]>();
  const push = (into: Map<string, SegmentWithShift[]>, key: string, segment: SegmentWithShift) => {
    const list = into.get(key);
    if (list === undefined) into.set(key, [segment]);
    else list.push(segment);
  };

  const keys = new Set<string>();
  for (const segment of planned) {
    const key = keyFor(segment.date);
    keys.add(key);
    push(plannedByKey, key, segment);
  }
  for (const segment of effective) {
    const key = keyFor(segment.date);
    keys.add(key);
    push(effectiveByKey, key, segment);
  }

  // Weeks and months with no shifts at all still get a bucket, as long as they lie inside
  // the span we have data for. A week where you were given no hours is exactly the kind of
  // week a worker needs to see.
  if (span) {
    let key = keyFor(span.start);
    const lastKey = keyFor(span.end);
    // Vakta er et sikkerhetsnett mot en `next` som aldri når `lastKey`. Den stoppet stille på
    // 600, og gjorde et feiltastet årstall om til 600 oppdiktede tomme uker og et sekssifret
    // «timer du aldri fikk»-tall; `spanTooLong` gjør det til en blokker i stedet.
    for (let guard = 0; guard < MAX_BUCKETS; guard += 1) {
      keys.add(key);
      if (key === lastKey) break;
      key = next(key);
    }
  }

  return [...keys]
    .sort()
    .map((key) => {
      const range = rangeOf(key);
      const inPlanned = plannedByKey.get(key) ?? [];
      const inEffective = effectiveByKey.get(key) ?? [];
      return {
        key,
        label: range.label,
        start: range.start,
        end: range.end,
        plannedHours: inPlanned.reduce((sum, s) => sum + s.workedMinutes, 0) / 60,
        workedHours: inEffective.reduce((sum, s) => sum + s.workedMinutes, 0) / 60,
        dates: [...new Set(inEffective.map((s) => s.date))].sort(),
      };
    });
}

export function weekBuckets(
  shifts: readonly Shift[],
  span: { start: DateStr; end: DateStr } | null = null,
): Bucket[] {
  return bucketize(
    shifts,
    (date) => isoWeekKey(isoWeek(date)),
    (key) => {
      const week = parseIsoWeekKey(key);
      return { start: isoWeekStart(week), end: isoWeekEnd(week), label: isoWeekLabel(week) };
    },
    (key) => isoWeekKey(isoWeek(addDays(isoWeekStart(parseIsoWeekKey(key)), 7))),
    span,
  );
}

export function monthBuckets(
  shifts: readonly Shift[],
  span: { start: DateStr; end: DateStr } | null = null,
): Bucket[] {
  return bucketize(
    shifts,
    (date) => monthKey(date),
    (key) => ({ start: monthStart(key), end: monthEnd(key), label: monthLabel(key) }),
    (key) => monthKey(addDays(monthEnd(key), 1)),
    span,
  );
}

/* ----------------------------------------------------------------- payslips */

export interface CategoryTotal {
  hours: number;
  amountOre: number;
  rateOre: number | null;
  labels: string[];
}

export interface PayslipSummary {
  /**
   * The payslip this period is read from. When several payslips cover overlapping dates —
   * a main payslip and a correction, a separate holiday-pay run — they are one pay period
   * here, and this is a payslip spanning all of them with every line from each.
   */
  payslip: Payslip;
  /** The payslips behind `payslip`, sorted by id. One, unless several overlap. */
  sources: Payslip[];
  label: string;
  /** Hours paid in work-hour categories only (supplement lines are money on the same hours). */
  paidWorkHours: number;
  paidOvertimeHours: number;
  byCategory: Map<PayslipCategory, CategoryTotal>;
  grossOre: number;
  /** Sum of all line amounts, which may differ from a stated gross. */
  linesTotalOre: number;
  /**
   * Work-hour lines with an amount but no hours, and no rate of their own to work the hours
   * out from. Their hours are unknown, not zero: counting them as zero claimed back a whole
   * month that was paid in full on a line that simply did not print the hours.
   */
  hoursUnknown: PayslipLine[];
  /**
   * Categories that more than one of `sources` pays in. Whether the later payslip adds to the
   * earlier one or replaces it cannot be read off the payslips, so a rule that compares
   * amounts in these categories cannot be sure.
   */
  overlapCategories: PayslipCategory[];
  /** How each overtime line was read, by line id. See `classifyOvertimeLine`. */
  overtimeLines: Map<string, OvertimeLineKind>;
  /**
   * Overtime hours turned into time off and not paid in money now: avspasering lines with
   * hours and no amount. Their base pay is settled in time, so they count as paid hours; the
   * 40 % supplement is not, and is still owed in money (AML § 10-6 tolvte ledd).
   */
  bankedHours: number;
}

/**
 * What an overtime line pays for, read off its rate against the base rate on the same payslip.
 *
 * - `full`: the hour, with or without enough supplement: at least the base rate.
 * - `tillegg`: only the supplement, around base × pct or less; the hour is on another line.
 * - `uklar`: between the two, where neither reading fits; the rules ask instead of choosing.
 * - `ukjent`: no rate can be read.
 *
 * Reading a supplement-only line «Overtidstillegg 40 %, 3 t × 79,40» as full overtime pay made
 * every such payslip «underpaid» by 198,50 kr an hour.
 */
export type OvertimeLineKind = 'full' | 'tillegg' | 'uklar' | 'ukjent';

/** How far, as a share of the base rate, a rate may sit from the expected one and still match. */
const RATE_MATCH_SHARE = 0.05;

export function classifyOvertimeLine(
  line: PayslipLine,
  baseRateOre: number,
  supplementPercent: number,
): OvertimeLineKind {
  const rate =
    line.rateOre !== null && line.rateOre > 0
      ? line.rateOre
      : line.hours !== null && line.hours > 0 && line.amountOre > 0
        ? line.amountOre / line.hours
        : null;
  if (rate === null || baseRateOre <= 0) return 'ukjent';
  const share = rate / baseRateOre;
  const pct = (line.category === 'overtid_100' ? 100 : supplementPercent) / 100;
  if (share <= pct + RATE_MATCH_SHARE) return 'tillegg';
  // At or above the base rate, a line pays the hour itself: a supplement below 100 % can never
  // reach the base rate on its own. It may still pay too little supplement — the rate check
  // measures that. With a 100 % supplement the two readings meet at the base rate, so there
  // only a rate near base × 2 is read as the whole hour.
  const fullFrom = pct + RATE_MATCH_SHARE < 1 ? 1 : 1 + pct - RATE_MATCH_SHARE;
  if (share >= fullFrom) return 'full';
  return 'uklar';
}

/** What a summary needs to know to read a payslip's lines. */
export interface LineReading {
  /** The contract's hourly rate, used when the payslip itself shows no ordinary rate. */
  contractRateOre: number;
  /** The overtime supplement in force, in percent. */
  overtimeSupplementPercent: number;
}

const DEFAULT_READING: LineReading = { contractRateOre: 0, overtimeSupplementPercent: 40 };

/** The base rate to read a payslip's other lines against: its own ordinary rate, if it has one. */
export function payslipBaseRateOre(payslip: Payslip, fallbackOre: number): number {
  const ordinary = payslip.lines.find((line) => line.category === 'ordinaer' && line.rateOre !== null && line.rateOre > 0);
  return ordinary?.rateOre ?? fallbackOre;
}

/**
 * The hours a line pays for: as printed, or else worked out from the line's **own** rate.
 *
 * Never from the contract's rate. A line paid at too low a rate would then come out as
 * "fewer hours", and a real rate claim would disappear into an hours difference.
 */
export function lineHours(line: PayslipLine): number | null {
  if (line.hours !== null) return line.hours;
  if (line.rateOre !== null && line.rateOre > 0 && line.amountOre > 0) {
    return Math.round((line.amountOre / line.rateOre) * 100) / 100;
  }
  return null;
}

/** Lines whose hours the checks cannot know — for forms to ask about before saving. */
export function linesMissingHours(lines: readonly PayslipLine[]): PayslipLine[] {
  return lines.filter(
    (line) =>
      line.amountOre > 0 &&
      lineHours(line) === null &&
      (WORK_HOUR_CATEGORIES as readonly PayslipCategory[]).includes(line.category),
  );
}

export function payslipLabel(payslip: Payslip): string {
  if (payslip.periodStart.slice(0, 7) === payslip.periodEnd.slice(0, 7)) {
    const sameMonth = monthLabel(monthKey(payslip.periodStart));
    if (payslip.periodStart === monthStart(monthKey(payslip.periodStart)) &&
        payslip.periodEnd === monthEnd(monthKey(payslip.periodEnd))) {
      return `Lønn for ${sameMonth}`;
    }
  }
  return `Lønn for ${payslip.periodStart} – ${payslip.periodEnd}`;
}

function summarize(
  payslip: Payslip,
  sources: Payslip[],
  label: string,
  reading: LineReading = DEFAULT_READING,
): PayslipSummary {
  const byCategory = new Map<PayslipCategory, CategoryTotal>();
  const hoursUnknown: PayslipLine[] = [];
  const overtimeLines = new Map<string, OvertimeLineKind>();
  const baseRate = payslipBaseRateOre(payslip, reading.contractRateOre);
  /** Hours on supplement-only overtime lines: the hour itself is paid on another line. */
  let supplementOnlyHours = 0;
  let bankedHours = 0;

  for (const line of payslip.lines) {
    const current = byCategory.get(line.category) ?? { hours: 0, amountOre: 0, rateOre: null, labels: [] };
    const hours = lineHours(line);
    current.hours += hours ?? 0;
    current.amountOre += line.amountOre;
    if (current.rateOre === null && line.rateOre !== null) current.rateOre = line.rateOre;
    current.labels.push(line.label);
    byCategory.set(line.category, current);
    if (
      hours === null &&
      line.amountOre > 0 &&
      (WORK_HOUR_CATEGORIES as readonly PayslipCategory[]).includes(line.category)
    ) {
      hoursUnknown.push(line);
    }
    if ((OVERTIME_CATEGORIES as readonly PayslipCategory[]).includes(line.category)) {
      const kind = classifyOvertimeLine(line, baseRate, reading.overtimeSupplementPercent);
      overtimeLines.set(line.id, kind);
      if (kind === 'tillegg') supplementOnlyHours += hours ?? 0;
    }
    // Avspasering with no money is overtime put in the time bank now. With money, it is time
    // off taken from the bank and paid — a day not worked, which pays for no hours worked.
    if (line.category === 'avspasering' && line.amountOre === 0 && (line.hours ?? 0) > 0) {
      bankedHours += line.hours ?? 0;
    }
  }

  const sumHours = (categories: readonly PayslipCategory[]) =>
    categories.reduce((sum, category) => sum + (byCategory.get(category)?.hours ?? 0), 0);

  const linesTotalOre = payslip.lines.reduce((sum, line) => sum + line.amountOre, 0);

  const paidIn = new Map<PayslipCategory, number>();
  for (const source of sources) {
    for (const category of new Set(source.lines.filter((l) => l.amountOre !== 0).map((l) => l.category))) {
      paidIn.set(category, (paidIn.get(category) ?? 0) + 1);
    }
  }
  const overlapCategories = [...paidIn.entries()]
    .filter(([, count]) => count > 1)
    .map(([category]) => category)
    .sort();

  return {
    payslip,
    sources,
    label,
    paidWorkHours: sumHours(WORK_HOUR_CATEGORIES) - supplementOnlyHours + bankedHours,
    paidOvertimeHours: sumHours(OVERTIME_CATEGORIES),
    byCategory,
    grossOre: payslip.grossOre ?? linesTotalOre,
    linesTotalOre,
    hoursUnknown,
    overlapCategories,
    overtimeLines,
    bankedHours,
  };
}

export function payslipSummary(payslip: Payslip, reading: LineReading = DEFAULT_READING): PayslipSummary {
  return summarize(payslip, [payslip], payslipLabel(payslip), reading);
}

/** Total order on payslips that uses only what they contain, never the order they came in. */
export function comparePayslips(a: Payslip, b: Payslip): number {
  return (
    a.periodStart.localeCompare(b.periodStart) ||
    a.periodEnd.localeCompare(b.periodEnd) ||
    a.id.localeCompare(b.id)
  );
}

/**
 * The pay periods the rules compare against: one per payslip, except that payslips whose
 * dates overlap are read together as one period.
 *
 * Compared one at a time, a separate holiday-pay payslip for June made June look unpaid —
 * 23 820 kr claimed for a month paid in full — and a correction payslip paying three
 * overtime hours turned into a 17 071 kr claim. Worse, which of two such payslips "won"
 * depended on the order they were entered in. Summing them is the same whatever the order,
 * and it is the reading under which the most has been paid, so a shortfall found that way
 * is a shortfall under any reading. Where both payslips pay in the same category, the other
 * reading — the later one replaces the earlier — may hide a shortfall; `overlapCategories`
 * says where, and the rules say so instead of being sure.
 */
export function reconcilePayslips(
  payslips: readonly Payslip[],
  reading: LineReading = DEFAULT_READING,
): PayslipSummary[] {
  const sorted = [...payslips].sort(comparePayslips);
  const clusters: Payslip[][] = [];
  let clusterEnd = '';
  for (const payslip of sorted) {
    const current = clusters[clusters.length - 1];
    if (current && payslip.periodStart <= clusterEnd) {
      current.push(payslip);
      if (payslip.periodEnd > clusterEnd) clusterEnd = payslip.periodEnd;
    } else {
      clusters.push([payslip]);
      clusterEnd = payslip.periodEnd;
    }
  }

  return clusters.map((cluster) => {
    if (cluster.length === 1) return payslipSummary(cluster[0]!, reading);
    const sources = [...cluster].sort((a, b) => a.id.localeCompare(b.id));
    const periodStart = sources.reduce((min, p) => (p.periodStart < min ? p.periodStart : min), sources[0]!.periodStart);
    const periodEnd = sources.reduce((max, p) => (p.periodEnd > max ? p.periodEnd : max), sources[0]!.periodEnd);
    const grosses = sources.map((p) => p.grossOre);
    const merged: Payslip = {
      id: sources.map((p) => p.id).join('+'),
      periodStart,
      periodEnd,
      lines: sources.flatMap((p) => p.lines.map((line) => ({ ...line, id: `${p.id}:${line.id}` }))),
      grossOre: grosses.every((g) => g !== null) ? grosses.reduce<number>((sum, g) => sum + (g ?? 0), 0) : null,
      // Holiday-pay figures are per payslip and often year-to-date; adding two together
      // would invent a number. The feriepenger rule reads them off each payslip instead.
      feriepengerBasisOre: null,
      feriepengerAccruedOre: null,
      documentRef: sources.find((p) => p.documentRef !== null)?.documentRef ?? null,
    };
    return summarize(merged, sources, `${payslipLabel(merged)} (${sources.length} lønnsslipper lest sammen)`, reading);
  });
}

/**
 * Paid hours in work categories if, wherever two payslips pay in the same category, only the
 * larger of them counts — the reading where one payslip replaces the other.
 */
export function paidWorkHoursIfReplaced(summary: PayslipSummary): number {
  const merged = summary.sources.length > 1;
  const work = (WORK_HOUR_CATEGORIES as readonly PayslipCategory[]).reduce((sum, category) => {
    const perSource = summary.sources.map((source) =>
      source.lines
        .filter((line) => line.category === category)
        .reduce((hours, line) => {
          const id = merged ? `${source.id}:${line.id}` : line.id;
          return summary.overtimeLines.get(id) === 'tillegg' ? hours : hours + (lineHours(line) ?? 0);
        }, 0),
    );
    if (!summary.overlapCategories.includes(category)) return sum + perSource.reduce((a, b) => a + b, 0);
    return sum + Math.max(0, ...perSource);
  }, 0);
  return work + summary.bankedHours;
}

export function categoryAmountOre(summary: PayslipSummary, category: PayslipCategory): number {
  return summary.byCategory.get(category)?.amountOre ?? 0;
}

/* -------------------------------------------------------------- supplements */

/**
 * Hours worked inside a supplement's time window.
 *
 * The window overlap is measured on the segment's clock span, then scaled by the segment's
 * worked share so a registered break does not get paid a supplement. The break is assumed
 * spread evenly across the shift — see DECISIONS.md.
 */
export function supplementHours(
  segments: readonly SegmentWithShift[],
  supplement: Supplement,
  start: DateStr,
  end: DateStr,
  /**
   * An extra condition on the segments to count — e.g. only the ones carried in from a shift
   * that started before `start`, see `carryInHours`. Whether the supplement applies at all is
   * still read off the segment's own calendar day below: 00:00–06:00 on 1 October is
   * night-time on 1 October whatever payslip pays for it.
   */
  restrict: (segment: SegmentWithShift) => boolean = () => true,
): number {
  let minutes = 0;

  for (const segment of segments) {
    if (!isWithin(segment.date, start, end)) continue;
    if (!restrict(segment)) continue;
    if (supplement.kind === 'helligdag' && !isHoliday(segment.date)) continue;
    if (supplement.weekdays !== null) {
      if (!supplement.weekdays.includes(weekdayIso(segment.date))) continue;
    } else if (supplement.kind === 'helg' && !isWeekend(segment.date)) {
      continue;
    }

    const overlap =
      supplement.fromTime !== null && supplement.toTime !== null
        ? windowOverlapMinutes(segment, parseTime(supplement.fromTime), parseTime(supplement.toTime))
        : segment.grossMinutes;

    if (overlap <= 0) continue;
    const workedShare = segment.grossMinutes > 0 ? segment.workedMinutes / segment.grossMinutes : 0;
    minutes += overlap * workedShare;
  }

  return minutes / 60;
}

/** Hours worked on a public holiday within a range. */
export function holidayHours(
  segments: readonly SegmentWithShift[],
  start: DateStr,
  end: DateStr,
): number {
  return (
    segments
      .filter((segment) => isWithin(segment.date, start, end) && isHoliday(segment.date))
      .reduce((sum, segment) => sum + segment.workedMinutes, 0) / 60
  );
}

/** The payslips whose period overlaps a date range. */
export function payslipsOverlapping(
  payslips: readonly Payslip[],
  start: DateStr,
  end: DateStr,
): Payslip[] {
  return payslips.filter((payslip) => payslip.periodStart <= end && payslip.periodEnd >= start);
}

/** A payslip covering exactly this range, if one exists (e.g. a weekly payslip for a week). */
export function payslipCovering(
  payslips: readonly Payslip[],
  start: DateStr,
  end: DateStr,
): Payslip | null {
  return payslips.find((p) => p.periodStart === start && p.periodEnd === end) ?? null;
}
