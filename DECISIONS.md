# DECISIONS — Lønnssjekk

Choices made without asking, so the build could keep moving. Each entry: what was unclear,
what was chosen, and why.

Format: `YYYY-MM-DD — topic — decision (why)`

## Stack and tooling

- **2026-09-21 — Frontend framework: Next.js instead of Vite+React.** The spec suggested
  "TypeScript + React (Vite) + a Node or Python backend", but the requester explicitly chose
  *TypeScript + Next.js* when asked. Next.js App Router gives the UI and the local backend
  (route handlers for extraction, PDF and storage) in one process and one `npm run dev`,
  which suits a local-first app with no separate server to start.

## Data model and arithmetic

- **2026-09-21 — Money as integer øre.** All amounts are stored and computed as integer
  øre (`amountOre`), formatted only at the edges. `oreFromKr` additionally normalises
  through `toPrecision(12)` before rounding, because `1.005 * 100` is `100.49999999999999`
  in binary floating point and would otherwise lose an øre. User input is parsed by
  `parseKrInput` as a string ("198,50"), never via `parseFloat`.
- **2026-09-21 — Norwegian formatting written by hand, not via `Intl`.** A number must
  render identically in the browser, in a unit test and in the PDF report; `Intl` output
  varies with the ICU data present. Thousands are separated by a plain space (U+0020) so
  the same string survives into the PDF's WinAnsi encoding.
- **2026-09-21 — Shifts are split into per-calendar-day segments before anything is
  summed.** A shift that crosses midnight or a pay-period boundary must contribute to the
  right day, week and payslip period. The registered break is split proportionally to
  segment length, with leftover whole minutes given to the longest segment, so allocated
  break minutes always sum exactly to the registered break.
- **2026-09-21 — "9 timer per 24 timer" is measured per *arbeidsdøgn*, not per calendar
  day.** AML § 10-4 speaks of a 24-hour period. `doegnGroups` starts a window at the first
  shift's start and closes it 24 hours later, which is the only reading that treats a
  22:00–06:00 night shift as one working day rather than two part-days.
- **2026-09-21 — Sundays are not treated as "helligdag".** Lov om helligdager counts
  Sundays, but for pay purposes Sunday work is compensated as weekend work. Sundays
  therefore produce a `helg` supplement check, not a `helligdag` one, and `holidays.ts`
  lists only the 12 named public holidays.
- **2026-09-21 — Monthly salary converted with 52 weeks.** `timelønn = månedslønn × 12 /
  (avtalt uketimer × 52)`, i.e. ~1950 hours a year at 37,5 t/uke. Other divisors exist
  (1950 fixed, or per-month working days); this one follows the contract's own hours, so a
  part-timer's rate stays consistent with their stillingsprosent.
- **2026-09-21 — Payslip categories split into work-hours vs supplements.** Only
  `ordinaer`, `merarbeid`, `overtid_40`, `overtid_100` and `helligdag_arbeid` count as
  "hours paid". Kveld/natt/helg/helligdag lines are extra money on hours already counted,
  so counting their hours too would double count.

## Legal verification

- **2026-09-21 — lovdata.no is unreachable from this environment, so rules are marked
  `sekundaerkilde`, not `lovdata`.** The network egress proxy blocks lovdata.no
  (`EGRESS_BLOCKED`). Every rule still cites its canonical lovdata paragraph and URL, but
  the wording was verified against secondary sources (LO, Arbeidstilsynet, Virke,
  Juristforbundet, law-firm summaries) rather than the statute text itself. The schema
  therefore has a third value, `sekundaerkilde`, so the report can say honestly how a rule
  was checked. **Anything shown to a user should be re-verified against lovdata before this
  tool is used for real.** What was confirmed this way:
  - AML § 10-4(1): alminnelig arbeidstid 9 t/24 t and 40 t/7 dager.
  - AML § 10-6(11): overtidstillegg **minst 40 %**; § 10-6(4): overtime should not exceed
    10 t/7 dager, 25 t/4 uker, 200 t/52 uker.
  - AML § 10-8(1)(2): 11 t daily rest, 35 t weekly rest, weekly rest to include Sunday as
    far as possible; § 10-8(3): by agreement not below 8 t / 28 t.
  - AML § 10-9(1): a break is required when the day exceeds 5,5 t; breaks total at least
    30 min when the day is at least 8 t; a break counts as working time if the worker
    cannot leave the workplace.
  - AML § 14-4 a: a part-timer who has regularly worked beyond agreed hours over the last
    12 months may claim a position matching actual hours; the 12 months run from when the
    claim is made; holiday and sick leave are excluded.
  - Ferieloven § 10: 10,2 % of feriepengegrunnlaget, 12 % with an agreed fifth week,
    12,5 % for workers over 60.
- **2026-09-21 — Overtime *volume* limits added to the `overtime` rule.** § 10-6(4) sets
  maximum overtime (10 t/7 dager, 25 t/4 uker, 200 t/52 uker). The spec did not ask for it,
  but it falls inside "overtid (AML § 10-6)" and is cheap to check, so the rule also flags
  too *much* overtime (as information, with no kroner amount). Measured in ISO-week buckets
  rather than truly rolling 7-day windows, which is simpler and matches how a worker reads
  their own week.
- **2026-09-21 — Rest-period severity is graded, not fixed.** Less than the 8 t that even
  an agreement cannot go below is reported as `Sannsynlig feil`; between 8 t and 11 t is
  `Bør sjekkes`, since a tariff-based agreement may legitimately allow it.
- **2026-12-15 — Citations are checked against the ledd, not the paragraph, and that check is
  what the score counts.** Every statute source in `rules/no_default.json` now carries a
  `sitat`: words copied verbatim from the ledd (or ferieloven's «nr.») it cites.
  `scripts/henvisninger.mjs` finds that ledd in `docs/lovtekst/`, and requires the quote to be
  in it and every number in the source's note to be stated there («ni» and «9» count as the
  same). The outer limits in `thresholds.ts` are checked the same way. It found what the
  paragraph-level check could not: 25 h/7 days was cited to § 10-6 femte ledd (it is in sjette)
  and 300 h/52 weeks to sjette (it is in femte); the night-work average was cited to § 10-11
  fjerde ledd (it is in sjette); ferieloven was cited by «ledd», which it does not have. A ledd
  word the script does not know is an error, not «the whole paragraph». The `verified` field
  stays as the rule's own claim, but no longer earns points (M3, M4).
- **2026-12-15 — Scoring: closure is an entry, «sannsynlig» deducts one step lower, and one
  root cause deducts once.** `npm run score` stops if an open finding from the last round is
  missing from the new findings file, refuses a round with uncommitted changes in `scripts/`,
  `src/` or `rules/`, won't overwrite a round without `--overskriv`, and records a hash of the
  scripts that measured. The probe shuffles payslips and shifts 20 times with a fixed seed;
  that found the timeline listing payslips in upload order, now fixed by sorting them by date.
  Lines within a payslip are not shuffled — their order is the document's (M1, M2, M5–M7).


## Aggregation

- **2026-09-21 — Registered hours beat the plan for the same day.** If any shift on a date
  is marked `jobbet`, the `planlagt` shifts for that date are ignored in the check: you
  were there, so that is the truth. The plan is still kept and still shown in the timeline,
  so "planlagt vs jobbet vs betalt" remains visible.
- **2026-09-21 — Paid hours are never attributed to individual weeks.** A monthly payslip
  states hours per category for the whole month, so splitting them across weeks would be
  invented data. Consequences: `scheduled_vs_paid` compares at the *payslip period* level
  ("Lønn for august 2026: jobbet 78,0 t, betalt 74,0 t …"), while genuinely weekly checks
  (`hours_vs_stillingsprosent`) compare contracted against scheduled/worked hours, both of
  which are known exactly per week. The timeline shows paid hours on a week row only when a
  payslip covers exactly that week (a weekly payslip); otherwise the week row points to the
  payslip period it belongs to. This keeps every number on screen traceable to a document.
- **2026-09-21 — Supplement hours are scaled by the worked share of the shift.** The
  overlap between a shift and a supplement window is measured on the clock span, then
  multiplied by `workedMinutes / grossMinutes`, i.e. the break is assumed spread evenly
  across the shift. Without this a 30-minute unpaid break inside an evening window would
  earn an evening supplement. If a contract says exactly when the break falls, that is more
  precise than this app can currently model.
- **2026-12-15 — Paid against worked is one ledger, the same whatever order payslips come in.**
  Scoring round 1 found three ways the period-by-period comparison claimed money that had been
  paid, all from reading one payslip at a time. (1) Overlapping payslips: a separate holiday-pay
  payslip for June made June look unpaid (23 820 kr), a correction payslip paying three overtime
  hours became a 17 071 kr claim, and which payslip "won" depended on the order they were
  entered in. Payslips whose dates overlap are now one period (`reconcilePayslips`), with their
  lines added together. Addition does not depend on order, and it is the reading under which the
  most has been paid, so a shortfall found that way is one under any reading. Where two payslips
  pay in the same category, the other reading (one replaces the other) can hide a shortfall:
  then the flag is at most «bør sjekkes», names both payslips, and states both amounts. A tie
  broken on id would only have moved the problem. (2) A line with an amount but no hours counted
  as zero hours: a month paid in full on a line called «Lønn» was claimed back whole. Hours are
  now taken from the line's **own** rate when it has one, never from the contract's rate,
  because that would turn a rate shortfall into "fewer hours" and lose the rate claim. Without
  a rate the hours are unknown, and the comparison is done in kroner as «bør sjekkes», asking for
  the hours. Both payslip forms now let the user type them in and warn when they are missing.
  (3) Hours paid in advance across a period boundary: a night worker with a shift over every
  month-end was cleared for February but claimed for March, because February's surplus was
  measured without the hours January had already paid. Each period now passes on what it paid
  beyond its own share, capped at what its shifts carried over its end (`surplusForNext`). The
  same ledger is used for night and evening supplements. A surplus that sits on a line labelled
  as back pay («etterbetaling», «korrigering», «for januar») no longer silently explains the next
  period: that gives «bør sjekkes» and says a surplus was used. Weekly overtime in a week that
  runs across two pay periods is placed on the last days of the week, where those hours were
  worked; before, it fell outside both payslips and was never claimed. Holiday-pay figures and
  wage deductions are still read per payslip, because they belong to one document and adding
  two year-to-date figures would invent a number.
- **2026-12-15 — A contract's rate has a date, and so does the contract.** One rate with no
  date was applied to every payslip ever entered. After a raise to 210 kr, each earlier payslip
  paid correctly at 198,50 kr became a «sannsynlig feil». A new contract from July made May and
  June «errors» too, and weeks before the start date counted as hours short of the stillings-
  prosent. The contract now has `wageFrom`. A rate known to apply (`contractRateStatus` =
  `gjelder`) gives a probable error as before. A period before the contract or before the
  rate's date gives «bør sjekkes» and no amount, asking which rate applied then. Other amounts
  for such a period (overtime, percentage supplements, unpaid hours) use the lower of the
  contract's rate and the rate the payslip paid, so they are a minimum. An undated rate stays
  «sannsynlig feil» unless a later payslip pays the contract rate *and* no earlier one did, because
  a raise only goes one way. The demo was the test of that line: its planted May error (185 kr
  between months at 198,50 kr) looks exactly like a raise to undated data. A contract read from
  a document, or entered for the first time, gets its start date as the rate's date. A wage
  changed later without a date is left undated. Workspaces saved before this keep `wageFrom:
  null`, so the new rate is never applied backwards by a migration. Weeks and months outside
  the contract's start and end dates are not measured against the stillingsprosent.
- **2026-12-15 — The minimum wage is measured against what was paid.** It compared the
  contract's rate with the minimum and multiplied by every hour worked: an employer paying
  220 kr on a 198,50 kr contract met a 215 kr minimum and was still claimed 1 320 kr. Now each
  payslip's base-rate lines are measured at the rate they paid. Where the contract's rate
  applies and is above the paid rate, the rate flag already claims up to it, so this rule
  claims only what is left below the minimum: contract 220, paid 210, minimum 215 gives 800 kr
  in all, not 1 200. A contract rate below the minimum is still said, as «bør sjekkes» without
  an amount, since the term is invalid whatever the payslips show. The minimum the user enters
  still has no date of its own; it is taken to apply to every payslip entered.
- **2026-12-15 — Each pay line is read once, for what it pays.** Three line types were read
  as something else. (1) «Overtidstillegg 40 %, 3 t × 79,40 kr» pays only the supplement, with
  the hour on the ordinary line; measured as a full overtime rate, it was «underpaid» by
  198,50 kr an hour. (2) «Avspasering» with an amount is time off taken and paid, not overtime
  banked, but was claimed the 40 % supplement. (3) «Helligdag 100 %, 8 t × 397,00 kr» carries
  the holiday supplement in its rate, and the supplement was claimed again. Lines are now
  classified once, in the summary every rule reads (`classifyOvertimeLine`), against the
  payslip's own ordinary rate. Up to base × pct (plus 5 % of base) is supplement only. At or
  above the base rate is the whole hour, since a supplement under 100 % cannot reach the base
  rate alone; with a 100 % supplement only a rate near base × 2 is. Anything between is
  «bør sjekkes» with no amount, because a real underpaid hour must not vanish by being read as
  a supplement. Supplement-only hours are not paid hours. Avspasering with hours and no amount
  is banked: its hours count as paid (settled in time off), the supplement is still owed, and
  that is now one flag, not three. Holiday lines count what they pay above the ordinary rate
  as holiday supplement. Extraction can now return «avspasering» and «trekk», and is told to
  leave missing hours and rates empty rather than work them out.

## Rules engine

- **2026-09-21 — Each money claim is made by exactly one rule.** Overlapping claims were
  the main double-counting risk, so the split is fixed: `scheduled_vs_paid` claims the
  missing **base** pay for unpaid hours, `overtime` claims **only the 40 % supplement**,
  `supplements` claims only the tillegg. A worker who worked 10 unpaid hours of which 1 was
  overtime is owed 10 × rate + 1 × rate × 40 %, and that is what the app reports.
- **2026-09-21 — Two separate headline figures, not one.** `estimatedOwedOre` covers work
  done but not paid (`scheduled_vs_paid`, `overtime`, `supplements`). Hours the worker never
  got, although their stillingsprosent entitled them, are a contract claim that depends on
  circumstances (declined shifts, holiday, illness), so they are reported separately as
  `underScheduledOre` plus `hoursShortVsContract`. Feriepenger amounts are kept out of both
  and reported as something to check.
- **2026-09-21 — Weekly flags carry money; monthly and whole-period flags are roll-ups
  with `amountOre: null`.** A week is the finest granularity where both sides are known
  exactly. The roll-ups still show the kroner figure in their evidence, so the user sees the
  month total without it being added to any sum twice.
- **2026-09-21 — Partial weeks and months at the edges of the data are never flagged.** If
  a week sticks out past the range we have data for, the missing hours are missing data, not
  missing pay. Weeks *inside* the range with no shifts at all are bucketed and flagged,
  because a week where you were given no hours is exactly what a part-timer needs to see.
- **2026-09-21 — Weekly overtime beyond the daily excess is attributed only to pay periods
  that fully contain the week.** Daily overtime is attributable to a date, but "over 40 h in
  a week" is not, so for a week straddling two payslips only its daily excess is compared.
  Documented rather than silently approximated.
- **2026-09-21 — `actual_hours_vs_contract` never asserts the § 14-4 a condition is met.**
  It states how many whole weeks were actually examined, says the right depends on twelve
  months of regular merarbeid counted from when the claim is made, and points to
  Tvisteløsningsnemnda. With fewer than 52 weeks of data it says so explicitly.
- **2026-09-21 — Missing payslips are only reported for complete months.** For the month in
  progress the payslip may simply not have been issued yet, and a false "missing payslip"
  would undermine trust in every other flag.

## Demo — hand calculations

Recalculated by hand, and asserted in `tests/demo.test.ts`. Contract: 60 % of 37,5 t =
**22,5 t/uke**, hourly rate **198,50 kr**.

1. **Kveldstillegg juni 2026 — 1 825,00 kr.** Evening hours after 18:00 in June:
   week 23 (1.–7.) 4 × 4 t = 16 t; week 24 (8.–14.) 16 t; week 25 (15.–21.) 3 × 4 t plus
   Friday 19th 18:00–23:00 = 5 t → 17 t; week 26 (22.–28.) 16 t; Monday 29th and Tuesday 30th
   4 t + 4 t = 8 t. Sum **73,0 t**. The June payslip has no kveldstillegg line at all, so the
   whole contractual rate is missing: 73,0 t × 25,00 kr = **1 825,00 kr**. ✔ matches the app.
2. **Overtidstillegg juli 2026 — 198,50 kr.** Wednesday 15 July 08:00–19:00 with no break is
   11,0 t inside one arbeidsdøgn. The limit is 9 t (from the law — the contract sets no other),
   so 2,0 t is overtime. The demo contract's tariff gives **50 %**, not the statutory 40 %, and
   the rule must use the contract's figure: 2,0 t × 198,50 kr × 50 % = 2,0 × 99,25 kr =
   **198,50 kr**. ✔ matches the app.
   (Only the supplement is claimed here: the hours themselves were paid as ordinary hours.)
3. **Ubetalte timer juli 2026 — 496,25 kr.** Hours worked in July: 17,5 t (2.–4. July, the
   part of week 27 that falls in July) + 15,0 t (week 28) + 33,5 t (week 29) + 28,5 t (week 30)
   = **94,5 t**. The payslip pays 92,0 t. Difference 2,5 t × 198,50 kr = **496,25 kr**.
   ✔ matches the app.
4. **Helligdagstillegg mai 2026 — 1 985,00 kr.** Shifts falling on a public holiday:
   Thursday 14 May (Kristi himmelfartsdag) 17:00–22:00 = 5,0 t and Monday 25 May (2. pinsedag)
   17:00–22:00 = 5,0 t → 10,0 t. Contract rate 100 % of hourly:
   10,0 t × 198,50 kr × 100 % = **1 985,00 kr**. ✔ matches the app.
5. **Feil timesats mai 2026 — 1 485,00 kr.** 110,0 t paid at 185,00 kr instead of 198,50 kr:
   110,0 × (198,50 − 185,00) = 110,0 × 13,50 kr = **1 485,00 kr**. ✔ matches the app.
6. **Uke 28 under stillingsprosenten — 1 488,75 kr.** 22,5 t avtalt − 15,0 t satt opp = 7,5 t;
   7,5 t × 198,50 kr = **1 488,75 kr**. Kept out of the "owed" total (see above). ✔
7. **Feriepenger juli 2026 — 630,00 kr.** 65 000,00 kr × 10,2 % = 6 630,00 kr, but 6 000,00 kr
   is set aside: difference **630,00 kr**, reported as "bør sjekkes". ✔ matches the app.
8. **Overtid juni 2026 — 446,63 kr** (not planted directly, a consequence of error 4).
   Friday 19 June 15:00–23:00 (8,0 t) and Saturday 20 June 07:00–13:00 minus a 30-minute break
   (5,5 t) are only 8 hours apart, so they are one arbeidsdøgn of 13,5 t: 4,5 t over the 9 t
   limit. 4,5 t × 198,50 kr = 893,25 kr, × 50 % = 446,625 kr, which rounds to **446,63 kr**.
   ✔ matches the app.

**Total owed** = 1 985,00 + 1 825,00 + 1 485,00 + 496,25 + 446,63 + 198,50 = **6 436,38 kr**,
plus 1 488,75 kr in hours never given and 630,00 kr of feriepenger to check. ✔

## Storage and demo

- **2026-09-21 — A single JSON file, not SQLite.** `better-sqlite3` is a native module that
  has to be rebuilt per platform, which is a poor fit for an app people are meant to run
  locally with one `npm install`. One `.data/workspace.json`, written atomically (temp file +
  rename), covers the whole data model, is trivially inspectable by the user, and makes
  "Slett alt" a single directory removal.
- **2026-09-21 — Demo payslips are written as literals, not derived from the shifts.** If the
  payslips were computed by the same aggregation code the rules use, a counting bug would
  appear on both sides and cancel out. The literals mean a change in how hours are counted
  breaks `tests/demo.test.ts` instead of passing silently.
- **2026-09-21 — Overlapping supplements are both claimed.** If a contract has both a weekend
  and a public-holiday supplement and a shift falls on a public holiday that is also a Sunday,
  the app claims both. Many agreements pay only the higher one. Not modelled; the demo avoids
  the ambiguity by putting the holiday shifts on weekdays, and the flag always shows which
  contract term it came from so the user can correct it.

## Extraction and privacy

- **2027-01-02 — Masking: fold first, then read the number as a cluster (B2-4).** Round 2 found
  fødselsnummer reaching Claude in forms no pattern expected. The fix is three general rules, not
  a pattern per form. (1) Fold everything a reader would not see as different: soft hyphens
  removed, middots and bullets read as dots, HTML space entities as spaces, and every Unicode
  decimal digit (Arabic-Indic, Devanagari…) as a plain digit. (2) After a label, or in a table
  column whose header is a label, ten digits count as well as eleven: a spreadsheet drops the
  leading zero of everyone born on the 1st–9th. (3) Without a label, a *cluster* — digits on one
  line joined by short gaps of anything that is not a letter — is masked when it holds exactly
  eleven digits and passes the fødselsnummer check (both digits, and a possible date) or is
  grouped 4+2+5 with a valid account check digit; twenty digits or more in a row are masked
  outright. Because the cluster must be the whole run, a schedule row of dates and times is one
  long cluster and is never cut into windows that might pass a check by chance. Measured on
  300 000 generated payslip and schedule lines: 0 masked by mistake. The same run found 238 lines
  the old card-number rule had been eating («2024 0615 2024», a year, a time, a year); grouped
  card numbers now need their Luhn digit, which every real card has.
  The wording now says what is true: the rest of the text — name, employer, pay, shifts — is sent;
  an image is sent as it is and needs a yes for each image; what the provider does with the text
  is not something this app controls.

- **2026-09-21 — Masking happens inside the extraction function, not at the call site.**
  `extractStructured` masks the text itself before building the prompt, so there is no path
  to the API that skips it. A test asserts that a fødselsnummer and an account number in the
  source text are absent from what the transport receives, and that the employer, rates and
  amounts survive.
- **2026-12-14 — Masking matches what a person reads as a number, not one way of writing it.**
  Scoring round 1 found numbers that reached the prompt: a text file saved as UTF-16 (Excel's
  «Unicode-tekst»), decoded as UTF-8 with a NUL after every digit; an account number written
  with hyphens or as 4 + 7 digits; groups separated by a no-break or thin space; a number tight
  against a letter. Three changes, each enough for some of those cases on its own:
  `decodeTextBytes` reads the byte order mark (and UTF-16 without one); `maskPersonalData`
  first removes control characters and maps every kind of space and dash to the plain one; and
  the patterns are bounded by «not a digit» instead of a word boundary. Two less common shapes
  (a fødselsnummer as `01.01.90 12345`, an account number as 4 + 4 + 3) are taken only when
  their control digits are right. A net for *any* eleven digits in *any* grouping was tried and
  rejected: «1.1.2026-15.1.2026» passes the account-number check, and so would three columns of
  amounts. Finally, `extractStructured` refuses to send at all if anything identifiable is still
  in the masked text.
  The evaluator then found thirteen more ways through (tabs, double spaces, slashes, commas,
  a line break between the groups, full-width digits). Rather than chase separators, two more
  layers: after a label that says what the number is («Fnr», «Fødselsnummer», «Kontonr.»,
  «Utbetales til konto») any eleven digits are taken whatever stands between them, since the
  label is the evidence; and without a label the usual shapes accept looser separators only
  when the control digits are right. Text is NFKC-normalised first.
  `npm run score` now measures this by running eleven hostile inputs through the real decoding
  and masking, and six ordinary payslip lines that must come out unchanged. A leak there is a
  hard failure. Before, the score only checked that masking came before the prompt in the code.
- **2026-09-21 — Images cannot be masked, so they need explicit consent.** A photo or
  screenshot may show a fødselsnummer, and nothing in this app can remove it from an image.
  The route refuses image input until the user ticks a box that says so in plain Norwegian,
  and the confirmation screen repeats that the document was sent unmasked. PDF text
  extraction is always tried first, precisely because that path *can* be masked.
- **2026-09-21 — A scanned PDF is rejected rather than silently re-read as an image.** The
  pages of a scanned PDF would have to be rasterised to be sent as images, which is more
  machinery than it is worth; the user is asked for a screenshot or manual entry instead.
- **2026-09-21 — Model output is validated, re-asked once, then failed loudly.** The model
  gets one more attempt with the validation error, and after that extraction fails with a
  message that points to manual entry. Nothing is coerced or defaulted on the model's behalf:
  a supplement read without a rate is dropped rather than stored as 0 kr, and a field the
  model leaves null keeps whatever the user already had.
- **2026-09-21 — `temperature: 0` for extraction.** Reading the same document twice should
  give the same fields.
- **2026-09-21 — The transport is injected.** `extractStructured` takes a `send` function, so
  retries, JSON recovery, masking and the domain mapping are all unit tested without a key or
  a network. Only `src/extraction/claude.ts` touches the SDK.

## Running and verifying

- **2026-09-21 — `npm run build && npm start` is the documented way to run the app.** It is
  what was actually verified here: every page was loaded in a real browser against
  `next start`, the API routes were exercised, the PDF was generated and its text read back to
  confirm that æøå and § survive pdfkit's WinAnsi encoding. `npm run dev` is documented for
  development.
- **2026-09-21 — Under `next dev` in this container, pages stay on "Laster …".** The client
  never hydrates, so `useEffect` never runs and no data is fetched. Diagnosed rather than
  guessed at: all 18 script tags load with no failed requests and no page errors, a manual
  `fetch('/api/check')` from the page context returns 200 with 16 flags, and the same pages
  hydrate correctly under `next start` in the same browser. The one anomaly is that Chromium
  cannot complete the dev server's HMR WebSocket upgrade (`ERR_INVALID_HTTP_RESPONSE`), while
  `curl` performing the same upgrade against the same server gets `101 Switching Protocols`.
  So the dev server is healthy and this is specific to the browser in this sandbox; the README
  says what to do if it happens.
- **2026-09-21 — Next's generated `AGENTS.md`/`CLAUDE.md` are turned off** (`agentRules: false`).
  The dev server writes them on startup; this project keeps its documentation in README.md,
  PLAN.md, DECISIONS.md and PROGRESS.md, and unrequested files should not appear in the repo.

## Privacy audit of the repository

- **2026-09-21 — No real personal data is committed, and the placeholders were checked, not
  assumed.** A repo-wide search for eleven-digit runs and formatted account numbers hits only
  the masking tests, which need such strings as *input*. Each one was verified against the
  mod-11 control digits of a Norwegian fødselsnummer: `01019012345`, `02029012345` and
  `41019012345` are all invalid as fødselsnummer, so they cannot belong to a real person. The
  card number in the tests is the standard Visa test number. `.env` and `.data/` are
  gitignored, and the demo worker is entirely invented (Kari Nordmann, Kafé Nordlys AS).

## Contract first, for every rule

- **2027-01-02 — A term without a date is the term now, and the form never invents one (K2-1,
  B2-2, B2-8, B2-10).** The allmenngjort minimum now has its own «gjelder fra»
  (`allmenngjortMinimumFrom`), shown in the form as soon as a minimum is typed. Only a payslip
  whose whole period lies after that date can give a `sannsynlig_feil` with an amount. Before the
  date, across it, or with no date at all, the flag is `bor_sjekkes` without an amount, and the
  message says why and what to fill in. The rates are regulated every year, so the rate someone
  looks up today says nothing about last year's payslips. Workspaces saved before the field
  existed read as undated, so nothing starts applying backwards. An undated minimum never makes
  a claim. This is stricter than the undated contract rate, which still claims when no later
  payslip pays it. The difference is deliberate: the form tells people to look the minimum up
  today, while the contract rate comes from their own contract. The contract form used to save a
  blank «Lønna gjelder fra» on a first contract as the start date, so someone who had had a raise
  got every earlier payslip measured against the new rate. A blank date is now saved as no date.
  The help text says what the field does and what to write if the wage never changed. A failed
  save names the field in the form's own words. The «rest is in the rate point» sentence in the
  minimum flag now appears only when some line really was paid below the contract rate.

- **2026-09-21 — The contract is the primary source for every threshold, and the law is the
  fallback.** `src/domain/thresholds.ts` resolves each threshold from the contract, dropping to
  the statutory value in `rules/no_default.json` only when the contract is silent. Every
  resolved threshold carries its provenance, and each flag now shows it — "9,0 t
  (arbeidsmiljøloven § 10-4)" versus "50 % (fra kontrakten din)" — so a worker can see whether
  they are being measured against their own agreement or against the law. Applied to all eight
  rules, not only the ones where it was easy.
- **2026-09-21 — A contract term weaker than the law is raised to the law and reported.** Three
  directions are modelled: `atLeast` (the law is a floor: overtime supplement, rest hours,
  minimum break), `atMost` (the law is a ceiling: how long you may work before a break is due)
  and `free` (working-time limits, which § 10-5 lets an averaging agreement raise). A contract
  promising 25 % overtime, 6 hours of daily rest or 8 % feriepenger is not honoured; the
  statutory value is used and a separate finding says the term is not valid. This seemed more
  useful than silently ignoring the contract or silently obeying it.
- **2026-09-21 — Working-time limits above the statutory ones are flagged when no averaging
  agreement is recorded.** § 10-5 requires a written agreement for that, so a contract with a
  10-hour day and no such agreement gets a "bør sjekkes" telling the worker what to look for.
- **2026-09-21 — A paid break counts as working time.** The contract's `paidBreak` makes the
  engine compute hours from the full shift (`applyPaidBreak`), which is also what § 10-9 says
  when the worker cannot leave the workplace. The original records keep the registered break,
  and the breaks rule reads it from there — so "the break is paid" never hides "no break was
  taken". Tested both ways.
- **2026-09-21 — Overtime is checked by rate as well as by hours.** If overtime hours were paid
  but at a rate below the contract's own supplement, the difference is claimed. It cannot
  double count with the missing-hours claim, because the two cover different hours.
- **2026-09-21 — Extraction reads the agreed terms, and may not invent them.** The contract
  extraction schema now covers the overtime supplement, working-time limits, rest hours, break
  rules, paid break and feriepenger rate. Each defaults to null so a document that says nothing
  about overtime does not waste a retry, and the prompt says explicitly not to fill in the
  statutory value — that distinction (contract vs law) is the app's to make.
- **2026-09-21 — The demo contract states a tariff-agreed 50 % overtime supplement.** The point
  of the demo is to show real behaviour, and a Norwegian tariff commonly gives more than the
  statutory 40 %. The hand calculations above were redone for it: the two overtime findings are
  now 198,50 kr and 446,63 kr, and the total owed is 6 436,38 kr.

## Uploading the work schedule

- **2026-09-21 — Schedule upload is parsed locally, with no API key.** `POST
  /api/import-schedule` decodes a CSV or text file, or extracts a PDF's text on this machine,
  and runs it through the same parser as the paste box. The AI route stays for images and
  awkward layouts. Uploading the most common case — an export from the shift system — therefore
  works for someone who never sets up a key, and nothing leaves the machine.
- **2026-09-21 — An uploaded schedule is previewed before it is saved.** The shifts, their
  hours and any unreadable rows are shown, individual rows can be dropped, and nothing is
  written to the workspace until the user confirms — the same rule the AI path follows.
- **2026-09-21 — Images are refused by the upload route rather than half-handled.** It answers
  with a pointer to "Les dokument", which is the path that can actually read an image.
- **2026-09-21 — Two bugs found by running it rather than by reading it.** The form-state key
  for the feriepenger rate (`feriepenger`) differs from the contract field
  (`feriepengerRatePercent`), and the first version of the save validation compared the two,
  so every blank agreed-term field was reported as "not a number". The logic moved into
  `src/domain/agreedTerms.ts` and is unit tested. Separately, `npm run build` type-checks the
  tests too, and a `Uint8Array` in a new test was not assignable to `BlobPart`; vitest alone
  had not caught it.

## Covering the rest of the law

Asked not to skip any laws, the check now covers every provision that a contract, a schedule
and payslips can actually support. Eight rules were added (16 in total) and two existing rules
extended.

- **2026-09-21 — Which provisions were added, and why each is checkable.**
  - **AML § 10-10 and § 10-8(4) — Sunday and holiday work.** Shifts show the pattern, and the
    right to time off every other Sunday is a pattern question. Working *whether* Sunday work was
    "necessary" is a judgement about the business, so the flag is about frequency and says what
    the law requires. A written agreement (26-week averaging) downgrades it to information.
  - **AML § 10-11 — night work.** Night is 21:00–06:00, so shift times give it exactly. Someone
    with more than three hours at night on three or more shifts is treated as a
    *nattarbeidstaker*, whose hours must average at most 8 per 24 hours over four weeks.
  - **AML § 14-15(2) — deductions from pay.** A `trekk` line, or any negative amount, is flagged
    with the closed list of lawful deductions and the Supreme Court's holding
    (HR-2021-2532-A) that the agreement must name the actual deduction. No money is claimed:
    lawfulness depends on an agreement the app cannot see.
  - **AML § 14-9 — temporary employment.** The contract says whether it is temporary and on what
    basis; a missing basis and the three-year rule are both checkable. The four-year rule is gone.
  - **AML § 14-6, § 14-5 — what the contract must contain.** Thirteen required items, checked
    against what the user has entered, reported as what to go and ask for. It judges no terms.
  - **AML § 10-7, § 10-3 — the hours record and the two-week work plan.** Rights worth knowing,
    surfaced when the data shows they are relevant (no shifts entered; planned shifts entered).
  - **Ferieloven § 5, § 7 — the holiday itself.** A gap in the shift data long enough to be the
    three-week main holiday. Always "til info", with the message saying plainly that a gap is not
    proof of holiday and no gap is not proof of none.
  - **Allmenngjøringsloven — minimum wage.** Nine industries have a statutory minimum. The rates
    change with age, trade certificate and experience, so **the app ships none**: the user enters
    the rate from arbeidstilsynet.no and then it is compared. With an allmenngjort industry named
    and no rate entered, the rule only says where to find it.
  - **AML § 10-12 — exemption for a leading or particularly independent position.** This one
    *removes* findings, so it is never inferred from a document: the user answers it. When set,
    the engine does not run overtime, rest, breaks, Sunday or night work at all, and the flag says
    which checks were switched off and how narrow the exemption really is.
  - **AML § 10-6 (avspasering).** Time off may replace the overtime hours, but the supplement must
    be paid in money — so a payslip with avspasering and no overtime supplement is a claim.
- **2026-09-21 — What is deliberately not checked is now written down in the README**, with a
  reason per item: dismissal, sick pay, leave, pension, tax, HMS, discrimination, hired-out
  workers' equal treatment, preferential rights, and age limits. None of it is derivable from a
  contract, a schedule and payslips, and pretending otherwise would be worse than silence.
- **2026-09-21 — Night work on an evening shift is information, not an alarm.** A café closing at
  22:00 does an hour of night work by the letter of § 10-11 every single shift. Flagging that as
  "bør sjekkes" would bury the findings that matter, so only a *nattarbeidstaker* under the
  statute gets more than a note. The demo shows this: 48 hours of night work, reported as til_info.
- **2026-09-21 — § 10-12 is marked `ikke_verifisert`.** It was the one provision the searches did
  not confirm, so the ruleset says so rather than implying the same level of checking as the rest.

## Audit of what actually works

Asked to confirm the functions function and to find what was missing, every flow was driven
against a running app rather than trusted from the unit tests. 34 interactive checks; four real
gaps came out of it.

- **2026-09-24 — `workspace.documents` was written only by the demo.** Uploads set a
  `documentRef` on the contract, payslip or shifts, so a flag could say "Hentet fra: Lønnsslipp
  juli 2026.pdf" while the app's own document list stayed empty and "Slett alt" had no documents
  to delete. Both upload paths now return a `StoredDocument` that the confirm step records, and
  the settings page lists them with the masked text that was read — which also closes the
  privacy loop, since the user can now see exactly what left the machine.
- **2026-09-24 — `Field` rendered a `<label>` with no `htmlFor`.** Every form control in the app
  was unlabelled as far as a screen reader is concerned, and clicking a label focused nothing.
  `Field` now generates an id, ties the label to a single control with `htmlFor`, and wires the
  help text through `aria-describedby`. A field holding a *group* of controls (radio buttons,
  checkboxes) keeps its own per-control labels and gets a plain heading, because a label
  pointing at one of several controls would be worse than none. Found while writing audit
  selectors: `getByLabel` could not find anything.
- **2026-09-24 — `hourlyRateExplanation` existed but was never shown.** For a monthly salary the
  hourly rate used in every money estimate is *derived*, and a derived number should not appear
  without its derivation. The evidence row now reads `246,15 kr (månedslønn × 12 / (37,5 t/uke ×
  52 uker))`.
- **2026-09-24 — Dead code removed.** `krFromOre`, `minutesToHours`, `compareDates`,
  `categoryHours` and `draftMessageFooterNote` were exported and never used; the scanned-PDF
  branch in the extract route pushed a warning and then returned an error regardless. Two unused
  locals in tests were cleaned up too, and `tsc --noUnusedLocals` is now clean.
- **2026-09-24 — Added `npm run smoke`.** The repo had unit tests and my own browser session, but
  nothing a contributor could run to check the whole chain. `scripts/smoke.mjs` drives every API
  route against a running app with no dependencies and no browser: empty state, saving a
  contract, uploading a schedule, the check (including that every money finding's calculation
  produces its own amount and every finding cites a source), the PDF, a rule override, the demo's
  expected 22 findings and 6 436,38 kr, and deleting everything.

- **2026-09-24 — One function writes out a rule's source, for all three surfaces.** Running the
  app surfaced "Arbeidsavtalen eller tariffavtalen Avtalte tillegg" on screen: a contract point
  run together with its law as if it were a paragraph. The draft message had been fixed for this
  earlier, but the screen, the PDF and the settings list each had their own copy of the same
  concatenation. `src/domain/sources.ts` now owns it — a comma when the reference is not a §, a
  space when it is — and a test walks every source in the ruleset to check the output reads
  properly. Three copies of a formatting rule is three chances to drift.

## The run skill

- **2026-09-24 — `.claude/skills/run-app/SKILL.md` records how to launch and drive this app.**
  Three things here are not guessable and had cost time twice: `npm start` rather than
  `npm run dev` (in a container the dev server's HMR WebSocket cannot complete its upgrade in
  the browser, so React never hydrates and every page sits on «Laster …», while `curl`
  performing the same upgrade gets `101`); `pkill -f 'next-serve[r]'` with the brackets,
  because `pkill -f next-server` matches the shell running it and kills the tool call itself;
  and Playwright imported from `/opt/node22/lib/node_modules/playwright` rather than as a
  project dependency, with its browsers already downloaded.
- **2026-09-24 — The skill was executed, not just written.** Its driver block is extracted from
  the markdown and run. That immediately caught a defect: the driver clicked
  «Vis meg et eksempel først», which only exists on an empty workspace, so following the skill
  top to bottom — where step 4 loads the demo by `curl` — hung for 30 seconds on the second
  run. The driver now reaches a known state either way, and was verified from both an empty and
  a loaded workspace. A recipe nobody has run is a guess.

## A launchable program: the offline single-file edition

The app needed Node and a terminal, which ruled out the person most likely to need it — someone
checking their own payslips on a phone. Asked for "a launchable program", and told the target
was a phone with no Node, the answer is one self-contained HTML file: `dist/Lonnssjekk.html`,
built by `npm run build:offline`.

**It is the same code, not a second implementation.** This was the central decision. A parallel
browser version would drift, and the part that must never drift is the sixteen rules — a rule
that disagrees with itself between two builds is worse than no rule. So the pages, the shell,
the API route handlers, the rules, the engine, the report, the schedule parser and the masking
are the project's own files, bundled as they are. Exactly four edges are swapped, by aliases in
`scripts/build-offline.mjs`:

| Edge | Node build | One file |
| --- | --- | --- |
| `@/storage/workspaceStore` | `.data/workspace.json` | `src/offline/browserStore.ts` → `localStorage` |
| `@/extraction/claude` | the Anthropic SDK | `src/offline/shims/claude.ts` → reading switched off |
| `next/server` | Next's `NextResponse` | a four-line `Response` wrapper |
| `next/link`, `next/navigation` | Next's router | `src/offline/navigation.ts` → hash routing |

Two tests in `tests/offline.test.ts` assert that each swapped module still exports everything
the real one does, so adding a storage function on one side and forgetting the other fails in
CI rather than only in the built file.

**`window.fetch` is patched rather than the pages rewritten.** Every page talks to the server
through `fetch('/api/…')`, and the route handlers are plain `Request → Response` functions. So
`src/offline/api.ts` patches `fetch` and dispatches to those same handlers. Not one page and not
one line of `_lib/client.ts` needed changing — the alternative was editing eight pages to call
different helpers, which is eight more places to drift.

**Hash routing, not paths.** The file is opened from disk, so `history.pushState` to `/sjekk` is
refused on a `file://` origin. `#/sjekk` is the one part of the URL a page can own anywhere;
back, forward and reload all keep working.

**Reading documents with the AI is left out, deliberately.** It would mean an API key inside a
file sitting in a phone's Downloads folder — readable by anyone with the phone — and sending the
document off the device, which is the opposite of what this edition is for. `hasApiKey()` is
false, and the «Les dokument» page already handles that state. Schedule upload (CSV, text, PDF)
is fully present, because that parser never needed a key.

That page used to say "copy `.env.example` to `.env` and restart the app", which is nonsense
advice when you are holding a lone HTML file. The reason now comes from the module that is
actually missing — `unavailableReason()` in the Claude client, overridden in the shim — through
the extract route to the page. The build that switched reading off is the one that can explain
why.

**pdfjs runs on the main thread, via the hook pdfjs provides for it.** It normally fetches its
worker from a URL and a single file has none. Setting `GlobalWorkerOptions.workerSrc` to a blob
does work — but only because pdfjs falls back to importing that URL as a module after the worker
fails to load on a null origin, which is a silent dependency on a failure path in the feature a
phone user is most likely to need. Instead `globalThis.pdfjsWorker` is set from a statically
imported worker module, which is what pdfjs documents. It costs ~1.2 MiB of the file and parsing
blocks the page for about 250 ms on a one-page schedule, measured. Leaving `workerSrc` unset is
not an option: pdfjs throws `No "GlobalWorkerOptions.workerSrc" specified.` before it will
consider any fallback.

**`buildReportPdf` returns `Uint8Array` instead of `Buffer`.** pdfkit's browser build emits
plain byte arrays and there is no `Buffer` in a page. A Node `Buffer` *is* a `Uint8Array`, so
the server path is unchanged; one test that leant on `Buffer.toString('latin1')` now decodes
explicitly.

**The built file is committed.** A build artifact in git is normally wrong, but the whole point
is that someone without Node can download it — and the only way to get a file onto a phone from
here is GitHub's "Download raw file". README says it is checked in on purpose.

### The bug this found

Feeding it a real PDF — the first time anything in this project had — showed that
`extractPdfText` joined every text fragment on a page with a space. A schedule with one shift
per row arrived at the parser as a single line and was rejected whole: *"Forstod ikke datoen
«Vaktplan august 2026 - Eksempel AS 2026-08-17»"*. **The Node build had exactly the same bug**;
it had simply never been tried, which the PR body had flagged as the largest untested surface.

A PDF stores no lines, only positioned fragments, so `linesFromItems` now rebuilds rows from the
items' baselines: fragments within 3pt of each other are one line, ordered by x, and lines run
down the page by descending y. The tolerance is there because a superscript or rounding moves a
baseline a point or two, while a new row moves it a line height. `tests/pdfText.test.ts` builds
real PDFs with pdfkit and reads them back, including one asserting the shift parser finds all
four rows — a fixture written by hand would only have agreed with whatever the code did.

### What is still weaker here than in the Node build

- **Browser storage can be wiped.** Clearing site data or using private browsing loses
  everything, with no file on disk as a backup. The README says so and suggests keeping a PDF.
- **`localStorage` on a `file://` page is not guaranteed.** It works in Chromium, which
  `npm run smoke:offline` proves on every run, and it is what Android Chrome uses — but a
  browser that refuses gets a plain-Norwegian explanation rather than a blank page. It has not
  been tested on a real phone from here; nothing in this container can.
- **3.2 MiB to download.** pdfkit (1.4 MiB) to write the report and pdfjs plus its worker
  (2.3 MiB (unminified) ) to read PDFs are most of it. Dropping PDF reading would save ~1.2 MiB
  and lose the format a shift plan most often comes in; keeping it is the better trade for the
  person this is for.

### Hosting it as a link

Asked for a link as well as a file, the single-file build is published as a private claude.ai
artifact. Same bytes, served from a URL instead of downloaded.

Two things had to change, both because the artifact viewer's frame is stricter than a `file://`
page, and both written so the one file still works either way:

- **A hosted page cannot start a download.** `<a download>` and script-driven saves are inert
  there, which would have left the PDF report button doing nothing at all — the quiet kind of
  broken. The viewer offers `claude.use('downloads')` instead, which asks before saving. So
  `handOver()` tries the capability first and falls back to the blob link, and says so plainly
  if neither is available rather than appearing to work. `npm run smoke:offline` still passes
  on the file, which proves the fallback; the capability path is wired to the documented
  contract and could not be driven from here, since this container cannot sign in to claude.ai.
- **`alert()` is never shown to a hosted viewer.** A failed report said nothing. Messages now
  go on the page, in a `role="status"` line next to the button.

The `<title>` became just `Lønnssjekk`, dropping the tagline. It is what a phone shows in its
tab strip and what the hosted copy is listed under, and a name reads better there than a
sentence; the tagline is still the page's description.

**The link and the file keep separate data.** Different origins, so neither can see the other's
`localStorage`. Worth saying out loud to anyone who tries both.

### Reading a contract in the hosted copy, without a key anywhere

A comment on the artifact asked for contract upload where "Ai can analyze and user can confirm".
That flow already existed — `/les` reads a document, shows every field it found, and saves
nothing until the user confirms — but the single-file edition had it switched off, because a key
inside a file in someone's Downloads folder is a key in plain sight.

The artifact runtime answers this properly: the `sample` capability lets the page ask Claude on
the **viewer's own account**. No key is shipped, the viewer is asked before the first call and
pays for it themselves. So `src/offline/shims/claude.ts` now implements the same injected
`Send` the Anthropic client does, backed by `claude.use('sample')`. Everything around the
transport is untouched — the prompt, the schema, the single re-ask on invalid JSON, the mapping
into øre, and the masking, which happens inside `extractStructured` before any transport sees
the text. Driving the built file with a stood-in viewer confirms the fødselsnummer and
kontonummer never reach the call while the employer and the rate do, and that 198,50 kr arrives
in the workspace as `amountOre: 19850`, converted by code.

Two details worth recording:

- **`hasApiKey()` is synchronous; `claude.use()` is not** (and takes up to ten seconds to say
  "never" when no viewer answers). Rather than make the shared signature async and touch the
  real client and two routes, `src/offline/api.ts` awaits a memoized `ensureReady()` before
  dispatching, so availability is settled before any handler runs and costs nothing after the
  first request.
- **`cache: false` on every call.** Answers are replayed for five minutes by default, which
  would make the re-ask after a failed validation return the same invalid JSON.

Opened as a downloaded file there is no viewer, `use()` is absent, reading stays off, and the
page says which of the two it is. Images go through only where `sample.limits()` reports them,
and the existing consent gate for unmaskable images is unchanged.

### The atomic write was not atomic against itself

Chasing a unit test that had failed once and would not reproduce, the suite was run with
`--sequence.shuffle --sequence.concurrent`. That did not reproduce it either, but it did surface
a real bug in `writeWorkspace`:

```
ENOENT: no such file or directory,
rename '/tmp/…/workspace.json.tmp-2812' -> '/tmp/…/workspace.json'
```

The temp file was named `workspace.json.tmp-${process.pid}`. The pid makes it unique between
processes but not *within* one, so two writes that overlap pick the same path: the first renames
it, the second's rename finds nothing, and it throws. The write is atomic against a crash, which
is what it was written for, but not against another write.

That is not only a test artifact. Two saves overlap in the app whenever a page stores a document
and the record built from it, when a second tab is open, or when two requests simply arrive
together — and the symptom is the worst kind: a save that reports failure, or silently does not
happen, after the user pressed confirm. The temp name now carries a per-process counter and a
random suffix as well as the pid.

`tests/storage.test.ts` gained two tests for it: two concurrent writes must both resolve and
leave a whole, readable file, and twelve at once must leave nothing behind but `workspace.json`.
Both fail on the old name and pass on the new one — checked by reverting the fix, since a test
that passes either way proves nothing.

The original flake is still unexplained. It has not reappeared in roughly thirty full runs,
including six with shuffled order. The concurrency run also fails about nineteen tests that
stub globals or share a temp directory, which is a property of those tests rather than of the
code; `tests/offline.test.ts` now says in its header that it must run sequentially, so nobody
turns concurrency on and reads the result as a regression.

## Verifying the rules against the statute itself

The standing caveat on this project was that the sixteen rules had been checked against
summaries — LO, Arbeidstilsynet, law firms — rather than the statute, because lovdata.no was
unreachable from here. That is now closed, and closing it found four things wrong.

### Getting at the text

lovdata.no answers `405 Request stopped by Varnish IPS` to requests from this container. The
CONNECT tunnel succeeds and TLS completes, so it is not the egress proxy: it is Lovdata's own
intrusion prevention refusing a datacenter IP, which is their anti-scraping defence and is
theirs to make. It was not worked around — no IP rotation, no proxy hopping.

Two routes served instead, and Norwegian statute text carries no copyright
(åndsverkloven § 14), so it can be kept in the repo:

- **Arbeidstilsynet publishes the whole of arbeidsmiljøloven**, verbatim, all twenty chapters —
  the agency that enforces the act, reachable from here, 216 000 characters. That is the source
  for every AML provision, and for allmenngjøringsloven.
- **`WebFetch` reaches lovdata.no**, because it fetches Claude-side rather than from this
  container's IP. Ferieloven §§ 5, 6, 7 and 10 came from there, word for word.
- **domstol.no** for HR-2021-2532-A.

All of it is in `docs/lovtekst/`, with a manifest naming the source and the date, so a
paragraph reference in a finding can be traced to the words it rests on. `npm run
hent-lovtekst` re-fetches what can be fetched and checks 23 operative formulations — every
number and threshold the rules depend on — reporting any that have disappeared. It reports the
ferieloven part as needing a human, rather than pretending it can fetch it.

### What the check found

**Three paragraph references were off by one**, all in § 14-15, because that section has gained
a paragraph about payment via bank since the summaries were written:

| Cited | Correct | Subject |
| --- | --- | --- |
| § 14-15 andre ledd | § 14-15 **tredje** ledd | The ban on deductions from pay |
| § 14-15 tredje ledd | § 14-15 **fjerde** ledd | The limit on a deduction's size |
| § 14-15 femte ledd | § 14-15 **sjette** ledd | The right to a written pay statement |

A note on that fourth-paragraph source also said "bokstav c til f" where the statute says
"bokstav c, e og f" — it does not include d. And HR-2021-2532-A cites "§ 14-15 andre ledd",
which was right in 2021; the source note now says so, or the judgment and the current text
read as a contradiction. These matter because the citations are shown to someone who may take
them to an employer or a union.

**Søndagsarbeid was reading the calendar, not the law.** § 10-10 første ledd does not say "work
on a Sunday". It says there shall be no work *from 18:00 the day before a Sunday or holiday
until 22:00 the day before the next virkedag*, from 15:00 before julaften, påskeaften and
pinseaften, and that work inside those periods is søn- og helgedagsarbeid. The rule matched on
the date being a Sunday or a holiday, so it missed every Saturday evening from 18:00 — in a
café or a shop, most of them.

`sundayWorkWindows` now builds the statutory windows and the rule asks how much of each shift
falls inside one. Two consequences fall straight out of the wording, and both are now pinned by
tests:

- A run of Sunday plus holidays is **one** window, to 22:00 on its last day. Christmas 2026 is
  Friday the 25th through Sunday the 27th: one window from 15:00 on julaften.
- Easter is **two** windows, not one, because påskeaften is a Saturday and not a statutory
  holiday — so it is a virkedag, and the first window has to close at 22:00 on langfredag. My
  own first expectation here was legally wrong and the implementation was right.

On the demo this changed one figure: Saturday 23 May 2026 is pinseaften (Easter 2026 is 5 April,
so Pentecost is 24 May), and a 10:00–18:00 shift that day holds three hours of helgedagsarbeid
which previously counted as none. Worked søn- og helgedager went from 2 to 3. No money total
moved, because this rule carries no amount.

**The § 10-12 exemption was half-applied.** It disapplies the whole of chapter 10 for a ledende
or særlig uavhengig stilling, bar § 10-2 første, andre og fjerde ledd. The engine skipped the
five working-time rules, but `contract_contents` also checks the work plan (§ 10-3) and the
record of hours (§ 10-7) — both in chapter 10 — and kept flagging them. It no longer does,
while the § 14-6 requirements it also checks stand regardless, since those are not in chapter 10.

§ 10-12 was the one rule marked `ikke_verifisert`; it is now verified and the behaviour is
tested.

### What is verified, and what that is worth

Every rule now reads `verified: 'lovtekst'`, a new value meaning the wording and the numbers
were compared against the statute's own words in `docs/lovtekst/`. Spot-checked and confirmed
unchanged: 9 h/40 h (§ 10-4 første ledd), the 40 % overtime supplement (§ 10-6 ellevte ledd),
10/25/200 hours of overtime (§ 10-6 fjerde ledd), 11 h and 35 h rest with the 8 h and 28 h
floors by agreement (§ 10-8), breaks at 5½ and 8 hours (§ 10-9), night from 21:00 to 06:00 and
the three-hour test with an eight-hour average over four weeks (§ 10-11), "mer enn tre år"
(§ 14-9 sjuende ledd), 25 and 18 virkedager (ferieloven §§ 5 and 7), and 10,2 % plus 2,3
percentage points (ferieloven § 10).

This raises the floor; it does not make the tool legal advice. A correct citation is not the
same as a correct application to someone's case, and the disclaimer stays exactly where it was.
