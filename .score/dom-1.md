# Dom — runde 1

Lønnssjekk, gren `claude/nifty-fermi-jtnw1p`. Målingen i `.score/runde-1.json` er tatt på
efe125f, med `scripts/score.mjs` slik den ble sjekket inn i ab075d6. Jeg har kontrollert dommen
på HEAD ab075d6: 321 tester grønne, typecheck rent, og alle åtte gjenstående veto-reproduksjoner
gir fortsatt samme beløp.

```
DOM           IKKE GODKJENT
Sum           36,6 / 100, laveste dimensjon 0 (D1 og D3)
```

## Hvorfor

Det som avgjør, er veto. Runden satte veto på ti funn, og åtte av dem står fortsatt åpne på HEAD:
K1, K2, K3, K5, K7, K8, K17 og B13. Alle er vetotype 1, altså et pengekrav merket
`sannsynlig_feil` som ikke finnes, og hvert av dem kommer fra data som er riktige og vanlige: en egen
feriepengeslipp (23 820,00 kr), en linje uten timer (hele måneden), en lønnsøkning
(460,00 kr for hver tidligere måned), avspasering, en linje som bare inneholder tillegget,
nattevakter ved månedsskiftet og en minstesats. Summen er også under 75 av egen kraft. D1 og D3
står på 0 etter fradrag (185 og 221), og det ville de gjort selv uten veto. Det som veide tyngst,
er K1 og K3. De gir de største falske kravene, og de utløses av inndata nesten alle brukere har.

## Framgang

Dette er første runde, så det finnes ingen sammenlignbar sum. Grunnlinjen fra 35b2bba sto på
100/100 «GODKJENT» med null funn. Den ble overskrevet av denne kjøringen (`--runde 1`) og står
bare i git-historikken. Fra 100 til 36,6 er ikke kode som har blitt dårligere. Det er hva en full
mekanisk sum var verdt.

Seks funn ble lukket mellom funnene og scoringen. Jeg har kontrollert hvert av dem: lest diffen,
kjørt de nye testene og kjørt portvaktens egen reproduksjon på nytt.

| Funn | Commit | Status | Grunnlag |
| --- | --- | --- | --- |
| B1 (kritisk, veto 2) | ab78905 | **Lukket** | `portvakt/b1-extract.ts`: alle 20 tilfeller maskert, også forhåndsvisningen. `b1-pdf.ts`: alle maskert. `tests/mask.test.ts` dekker UTF-16 LE/BE med og uten BOM, bindestrek, 4+7, NBSP/NNBSP, tankestrek, bokstav inntil og 2026-perioder som skal stå. Gjelder bare formene B1 beskrev. Se N1 for nye former som lekker. |
| B1-M (moderat) | ab78905 | **Lukket** | Sonden kjører 11 fiendtlige og 6 godartede inndata gjennom `decodeTextBytes` og `maskPersonalData`. `lekket > 0` er hard feil (`score.mjs` hardFail). runde-1: lekket [], endret []. |
| P0 (liten) | ab78905, efe125f | **Lukket** | `utenforListen` [] i runde-1. Lista nevner seg selv, sonden og funnfilene. |
| L2 (alvorlig, veto 3) | 332926a | **Lukket** | `portvakt-lov/l2-l3-temp.ts`: bokstav c, d og e gir ikke lenger treårsflagg, og vikar gir treårsflagg uten «uansett». Kildenoten har med «etter andre ledd bokstav a, b, tidligere f». Korpuskontrollen krever nå de begrensende ordene. Det er tre nye tester. Retten skaper en ny feil: se N2. |
| L3 (moderat, sannsynlig) | 332926a | **Lukket mot reproduksjonen** | Sesongarbeid fra 2022-06-01 med data til aug. 2025 gir ikke lenger flagg. Overgangsregelen hviler fortsatt bare på Arbeidstilsynets nettside, og kilden sier det rett ut. Overgangsbestemmelsen bør inn i `docs/lovtekst/` (A11). |
| B6 (kritisk) | 229e055 | **Lukket** | `portvakt/b6b.ts`: ingen sannsynlig_feil. `portvakt-lov/l1-rest.ts`: den lovlige delte vakten gir ikke flagg, og 07–12 + 16–23 gir ett bor_sjekkes på 8 t per døgn. Det er tre nye tester. Restrisiko er N3. |

Etter regelen i SCORING.md er dette framgang, fordi tre åpne `kritisk`/`alvorlig`-funn ble lukket
(B1, L2, B6).

## Arbeidsliste til runde 2

Veto står først, og innenfor veto er rekkefølgen falske kroner × hvor vanlig inndataene er. Funn
med samme rotårsak er samlet i én oppgave. Kodeoppgavene står i rekkefølge (A1–A20). Rettingen av
målingen (M1–M7) er egen og ikke rangert mot dem, men den må gjøres før runde 2 scores, ellers kan
ikke dommen i runde 2 stoles på (se «Målingen»).

### Veto (åpne)

**A1 — Overlappende lønnsslipper. Lukker K1 og K14.**
- Filer: `src/domain/engine.ts:158-185` (sjekk for umulige data) og `:220-222` (sortering),
  `src/domain/rules/scheduledVsPaid.ts:50-60`, `src/domain/rules/overtime.ts:200-213`,
  `src/domain/rules/supplements.ts:91-132`.
- Ferdig når:
  - `pk_k1_feriepenger.ts` (juni: 120 t jobbet og betalt, pluss egen feriepengeslipp 01.06–30.06)
    gir 0 sannsynlig_feil og estimatedOwed 0,00. I dag gir den 23 820,00.
  - `k_two_payslips.ts` (hovedslipp + korreksjon, alt betalt) gir sannsynlig_feil på til sammen
    79,40. I dag gir den 17 071,00.
  - Hver permutasjon av slippene i `k_order.ts`, `k_order2.ts` og demoen gir identiske flagg
    (id, alvor, beløp) og totaler. I dag gir `k_order2` 794,00 mot 1 191,00.
  - To slipper for samme periode der begge har timelinjer, og det ikke kan avgjøres om den ene
    erstatter eller legger til, gir bor_sjekkes eller en blokker som nevner begge, aldri
    sannsynlig_feil.
- Risiko: Leses en korreksjonsslipp som et tillegg når den egentlig erstatter originalen, blir
  betalte timer dobbelt så mange, og et ekte underskudd forsvinner. Tvetydig overlapp skal derfor
  gi bor_sjekkes, ikke stillhet. En sortering som bare bryter likhet på id flytter feilen, men
  fjerner den ikke. Resultatet må være uavhengig av rekkefølgen fordi det er laget slik, for
  eksempel fordi summer ikke avhenger av rekkefølgen.

**A2 — Linjer med beløp men uten timer. Lukker K3.**
- Filer: `src/domain/aggregate.ts:293, :308`, `scheduledVsPaid.ts:50-60`,
  `src/app/lonnsslipper/page.tsx:20, :168`, `src/app/les/page.tsx:416`,
  `src/extraction/schemas.ts:80`.
- Ferdig når:
  - `k_no_hours.ts` A og B (40 t jobbet, «Lønn» 7 940,00 kr uten timer, med og uten sats på
    linja) gir 0 sannsynlig_feil. I dag gir den 7 940,00.
  - En linje på 7 000,00 kr uten timer, mot 40 t × 198,50, gir høyst bor_sjekkes med differansen
    940,00 og en beskjed om å fylle inn timene.
  - Timene kan rettes på les-siden, og skjemaet sier fra når en timelinje mangler timer.
- Risiko: Regnes timene ut som beløp / kontraktssats, kommer sirkelslutning. En for lav sats
  blir da «færre timer», og et ekte satskrav blir borte. Timer skal bare regnes ut fra linjas egen
  sats, ellers skal appen spørre.

**A3 — Kontraktsvilkår uten tid: sats med virkningsdato, og kontrakten gjelder fra–til. Lukker
B13 og K17, og K10 (alvorlig, ikke veto) med samme hjelper.**
- Filer: `src/domain/rules/scheduledVsPaid.ts:153-190`, `src/domain/schemas.ts` (Contract),
  `src/app/kontrakt/page.tsx`, `src/domain/rules/hoursVsStillingsprosent.ts:41-42, :118`.
- Ferdig når:
  - B13 (`portvakt/b13c.ts`: kontrakt fra 2026-07-01 på 210,00, mai og juni betalt 198,50) gir 0
    sannsynlig_feil for mai og juni. I dag gir den 2 656,50. Juli står fortsatt med 1 058,00.
  - K17 (`kode/k_rate_change.ts`: startdato 2025-06-01, økning til 210,00 fra 2026-07-01) gir 0
    for januar–juni. I dag gir den 2 760,00.
  - Kontroll: juli betalt 198,50 når 210,00 gjelder, gir sannsynlig_feil 40 × 11,50 = 460,00.
  - K10 (`kode/k_before_start.ts`, startdato 2026-03-16) gir ingen flagg og ikke noe beløp for
    uke 10–11. I dag gir den 7 443,76.
  - Meldingens forbehold gjelder begge retninger.
- Risiko: Eksisterende `workspace.json` har én sats uten dato. Migreringen må ikke gjøre den
  gjeldende bakover. Perioder uten kjent sats skal gi bor_sjekkes («hvilken sats gjaldt da?»),
  ikke stillhet, ellers blir et falskt krav byttet mot et tapt et.

**A4 — Hva en lønnslinje betaler for: avspasering, linjer med bare tillegg, og
helligdagssats som inkluderer tillegget. Lukker K2 og K7, og K20 sin N06.**
- Filer: `src/domain/rules/overtime.ts:200-213, :265-300, :304-345`,
  `scheduledVsPaid.ts:50-60`, `src/domain/schemas.ts:235-241` (WORK_HOUR_CATEGORIES),
  `supplements.ts:132`, `src/extraction/prompts.ts:56-66`.
- Ferdig når:
  - Scenarioet i `tests/more-laws.test.ts:283` (11 t; 9 t ordinær + 2 t avspasert til 0 kr) gir
    sannsynlig_feil på til sammen 158,80, i ett flagg. I dag gir det 714,60.
  - «Alt betalt»-scenarioet i `more-laws.test.ts:299-312` gir 0 sannsynlig_feil fra **alle**
    regler, og testen må sjekke alle. I dag gir det 397,00.
  - `k_avspasering_uttak.ts` gir 0. I dag gir den 595,50.
  - `k_overtime_variants.ts` V2/V3 («Overtidstillegg 40 %» til 79,40/t) gir 0. I dag gir de
    595,50.
  - `k_helligdag.ts` (8 t × 397,00 som helligdag_arbeid) gir 0. I dag gir den 1 588,00.
  - Mutant N06 overlever ikke.
- Risiko: En ekte underbetalt overtidslinje (full sats, men for lav) kan bli lest som en linje
  med bare tillegget og forsvinne. Skillet må gå på satsen: rundt grunnlønn × pst. betyr bare
  tillegg, rundt grunnlønn × (1 + pst.) betyr full sats, og alt imellom gir bor_sjekkes.
  «Avspasering» kan bety både opptjent og uttatt tid. Er det uklart, skal appen spørre.

**A5 — Betalt tid som flyttes over periodeskiftet. Lukker K5, K13 og K20 sin M03, og K12 (alvorlig)
som har samme årsak.**
- Filer: `src/domain/aggregate.ts:84-120`, `scheduledVsPaid.ts:50-60`,
  `supplements.ts:91-146`, `overtime.ts:200-210`.
- Ferdig når:
  - `k_carryin_chain.ts` gir mars 0. I dag gir den 1 191,00.
  - `k_carryin_chain_supp.ts` gir 0. I dag gir den 1 491,00.
  - `k_carryin_hide.ts` viser 6 t / 1 191,00 som minst bor_sjekkes og sier at et overskudd ble
    brukt. I dag er resultatet stille 0.
  - `k_week_straddle.ts` gir 952,80. I dag gir den 555,80.
  - M03 overlever ikke. Testene fra c790c55 (nattevakt over periodeskiftet blir ikke krevd)
    er fortsatt grønne.
- Risiko: At de falske kravene c790c55 rettet, kommer tilbake, eller at ukeovertid telles i to
  slipper. Se «Tenk om» 1. Dette bør gjøres sammen med A1 og A2, ikke som en lapp til.

**A6 — Minstelønn mot faktisk utbetalt sats. Lukker K8.**
- Filer: `src/domain/rules/minimumWage.ts:48-52`. Satsen bør ha virkningsdato og gjenbruke
  hjelperen fra A3.
- Ferdig når:
  - `k_minwage.ts` (kontrakt 198,50, minstesats 215,00, betalt 80 × 220,00) gir 0. I dag gir den
    1 320,00.
  - Kontroll: betalt 80 × 210,00 gir sannsynlig_feil 400,00.
  - Kontrakt 220,00, betalt 210,00 og minstesats 215,00 gir estimatedOwed 800,00, ikke 1 200,00.
    Satsflagget og minstelønnsflagget krever ikke de samme kronene to ganger.
- Risiko: Når to regler krever samme krone, blir totalsummen falsk selv om hvert flagg er riktig.

### Uten veto, etter beløp og hvor vanlig det er

**A7 — Utkastet til arbeidsgiver. Lukker B8.**
- Filer: `src/report/draftMessage.ts:11-17, :47-62`.
- Ferdig når: demoens utkast sier «Grunnlag: Arbeidsmiljøloven § 10-6 ellevte ledd» om
  overtidstillegget. Brevet bruker ikke titler skrevet i andre person, og det ber ikke om flere
  vakter samtidig som det sier at hun jobber over stillingsprosenten.
- Risiko: Liten. Kilden for kravet skal velges uttrykkelig per regel i `rules/no_default.json`,
  ikke ved å ta `sources[0]`.

**A8 — Dobbelt registrerte og overlappende vakter. Lukker K4, og gjør M16 til levende kode.**
- Filer: `engine.ts:165-170`, `src/domain/time.ts:206-216`, `src/app/vakter/page.tsx:87, :136`.
- Ferdig når:
  - `k_overlap.ts` (samme uke limt inn to ganger) gir en blokker og 0 pengeflagg. I dag gir den
    10 222,75.
  - To vakter 04–20 samme dato gir blokker. I dag gir de 5 002,20.
  - Vakter som starter idet den forrige slutter, og en nattevakt fulgt av en morgenvakt samme
    dato, gir **ikke** blokker.
- Risiko: Falsk blokker på lovlig turnus.

**A9 — Ett døgn i hele appen. Lukker K6, L14 og K20 sin M10.**
- Filer: `src/domain/time.ts:300-325` (doegnGroups), `overtime.ts:45-56`,
  `src/domain/rules/rest.ts` (eget døgn fra 229e055).
- Ferdig når:
  - `k_doegn.ts` gir 9 t × 79,40 = 714,60. I dag gir den 1 191,00.
  - `k_doegn10.ts` gir 476,40 og ikke noe § 10-6 (4)-flagg.
  - M10 overlever ikke.
  - `portvakt-lov/l14-total.ts` (07–22) gir et flagg for samlet arbeidstid over 13 t
    (§ 10-6 åttende ledd).
  - Hviletestene fra 229e055 er grønne med samme døgndefinisjon.
- Risiko: Hvor døgnet begynner, er en juridisk lesning, og lovforskeren må godkjenne den. Alle
  overtidsbeløp i demoen kan flytte seg. Se «Tenk om» 3.

**A10 — Gjennomsnittsberegning. Lukker L13 og L5.**
- Filer: `overtime.ts:183-197, :343-364`, `src/domain/thresholds.ts:93-112`.
- Ferdig når:
  - `portvakt-lov/l13-avg.ts` (52 uker à 47,5 t) gir et flagg mot et snitt på 40 t, minst
    bor_sjekkes, der de 390 t / 30 966,00 kr er nevnt. I dag kalles det merarbeid.
  - `l5-outer.ts` (4 × 11 t med individuell gjennomsnittsavtale) gir 4 t over 10 t, og nevner
    begge ytre grenser fordi det er ukjent om det finnes tariffavtale.
- Risiko: Sannsynlig_feil før hele gjennomsnittsperioden ligger i dataene. Det skal være
  bor_sjekkes til den gjør det.

**A11 — Henvisninger bundet til leddet. Lukker L4, L9, L16 og L17, og forankrer L3. Hører sammen med
M3.**
- Filer: `thresholds.ts:132, :152`, `overtime.ts:102-104, :128-132`,
  `rules/no_default.json:95-97, :203-207, :480, :486`, `contractContents.ts:133-144`,
  `scripts/hent-lovtekst.mjs`, `docs/lovtekst/` (overgangsbestemmelsen fra 2024).
- Ferdig når:
  - `l4-outer.ts` viser «25,0 t (§ 10-6 sjette ledd)» og «300,0 t (§ 10-6 femte ledd)».
  - `l9-l16-l17-sources.ts` viser § 10-11 sjette ledd.
  - Notene for § 10-7 og § 10-3 sier det leddene sier, og tofukersregelen er kreditert
    Arbeidstilsynet.
  - Søndagssetningen er flyttet til kilden for fjerde ledd.
  - Kontrollen fra M3 blir rød hvis én av dem settes tilbake.
- Risiko: Liten. Tofukersveiledningen må ikke forsvinne stille.

**A12 — Søndagsregelen. Lukker B5, L7 og L6.**
- Filer: `src/domain/rules/sundayWork.ts:87-151`.
- Ferdig når:
  - `portvakt/b5.ts` (bare lørdager 16–23) gir tittel og datoer som stemmer med bevisene, ingen
    «søndag» som ikke ble jobbet, og demoens «Jobbet: 2» forklart.
  - `l6-l8-sun.ts`: 10.5, 14.5 (Kristi himmelfart) og 17.5 regnes som på rad, og det samme gjør
    1.5 og 3.5.
  - Med søndagsavtale og fem søndager uten fri søn- eller helgedag på fire uker blir det
    bor_sjekkes, ikke til_info.
- Risiko: Flere flagg på helligdager midt i uka. Det må stemme med `holidays.ts` (K19).

**A13 — Ingen stille standardverdier i inndata. Lukker K9, B4, K11 og K16.**
- Filer: `src/domain/money.ts:23-32`, `kontrakt/page.tsx:205-212, :268-271, :311-316, :343,
  :703-706`, `les/page.tsx:297, :361-375`, `lonnsslipper/page.tsx:192`,
  `src/extraction/toDomain.ts:64, :125-126`, `src/domain/importShifts.ts:60-93`.
- Ferdig når:
  - parseKrInput gir «32.000» = 3 200 000 øre, «198,50 kr» = 19 850 og «32 000,-» = 3 200 000.
  - null blir aldri 0 og blir aldri stående som den gamle verdien.
  - En manglende periode i uttrekket gir en blokker, ikke 2020-01-01. `k_default_period.ts` gir
    ikke 410 flagg.
  - «Pause (timer)» = 1 blir 60 min, og «24:00» godtas som slutt.
  - Startdato kan stå tom, slik innledningen lover, eller innledningen sier noe annet. Feilen får
    fokus og role=alert.
- Risiko: «12.345» er tvetydig. Regelen må være eksplisitt (tre siffer etter ett punktum betyr
  tusenskille), og forhåndsvisningen må vise tallet.

**A14 — Personvernteksten. Lukker B2 og B3.**
- Filer: `les/page.tsx:152-155, :188-210`, `innstillinger/page.tsx:176-178`,
  `src/privacy/mask.ts:81`, `src/domain/schemas.ts:26-34`.
- Ferdig når: etter et bilde står det ikke «ingenting å fjerne». Samtykket nullstilles etter
  bekreftelse. StoredDocument sier om teksten ble sendt, og om den var maskert eller et bilde.
  Teksten sier at navn, arbeidsgiver og lønn sendes.
- Risiko: Ingen for krav.

**A15 — Feriepenger og meldinger om faktisk arbeidstid. Lukker B7, B18 og B19.**
- Filer: `feriepenger.ts:55-78, :133-166`, `actualHours.ts:31-35, :60`.
- Ferdig når: `b7.ts` sier at et oppgitt grunnlag lavere enn summen er et signal, ikke «helt
  normalt». `b18.ts` gir bare blokkeren. Teksten om ferie og sykefravær er borte, eller fravær
  trekkes faktisk fra.

**A16 — Rettigheter som mangler. Lukker L12 og L15.**
- Filer: `actualHours.ts:20`, `temporaryEmployment.ts`, `rules/no_default.json`.
- Ferdig når: `l12-zero.ts` gir et flagg om faktisk arbeidstid også ved 0 %. § 14-9 (5) (varsel en
  måned før fratreden) flagges når startdato og sluttdato viser mer enn ett år.

**A17 — Språk og tilgjengelighet. Lukker B9, B10, B11, B12, B14, B15, B16, B17, B20, L10, L11 og
K19.**
- Ferdig når hvert funns reproduksjon gir riktig tekst. Én test per melding som endres, og
  `grep aria-live|role="alert"` gir treff i `bits.tsx`.

**A18 — Sommertid og ytelse. Lukker K15 og K18.**
- Ferdig når: `k_dst.ts` gir høyst bor_sjekkes med en forklaring om sommertid. `k_perf.ts` med
  416 ukeslipper går under 400 ms.

## Målingen (rettes før runde 2 scores)

**M1 — «Lukket» betyr i dag «mangler i den nye funnfila».** `score.mjs` (`closed`) regner et
funn som lukket når id-en ikke finnes i neste funnfil. `npm run score -- --rask` uten `--funn`
melder i dag at tjue funn er lukket («B1, B5, B6, B8, B13, L2, L4, … K17»). Bare tre av dem (B1, B6, L2) er det; sytten er åpne. Glemmer
portvakten å melde et åpent funn igjen i runde 2, teller det som lukket og som framgang. Lukking
må stå som en egen post i funnfila (`status: "lukket"`, commit, test, portvaktens reproduksjon),
og et funn som mangler, må stoppe kjøringen.

**M2 — Konflikt mellom SCORING.md og portvakt.md.** SCORING.md sier at fradrag gis «bare på funn
som er reprodusert». Portvakten trekker for `sannsynlig` med halvt alvor (L3 trekker 5 i D1). Én
av dem må endres. Dommen nå følger summen slik den står.

**M3 — Henvisninger kontrolleres ikke mot leddet (spørsmål 6).** Se svaret nedenfor.

**M4 — «Regler kontrollert mot lovteksten» (40 av D1s 100 poeng) teller feltet `verified:
"lovtekst"`, som regelfila setter på seg selv.** Det bør erstattes av resultatet fra M3.

**M5 — Determinisme med omstokket rekkefølge.** «Samme data gir samme svar» kjører demoen to ganger
i samme rekkefølge. Sonden bør stokke om slipper og vakter (fast frø, minst 20 permutasjoner) og
kreve identisk utdata. Når A1 er ferdig, skal ethvert avvik være hard feil (veto 4).

**M6 — Rundefila oppgir feil commit.** runde-1.json sier efe125f, men skriptet som regnet den ut,
ble endret i ab075d6, fire sekunder senere. Rundefila bør skrive en hash av `scripts/score.mjs`,
eller nekte å kjøre med ulagrede endringer i `scripts/`. Grunnlinjen fra 35b2bba (100/100) ble
overskrevet av `--runde 1`. Neste runde bør ikke overskrive.

**M7 — To funn med samme rotårsak trekker to ganger.** B13 og K17 trekker 25 hver. I runde 1
endrer det ikke summen (D3 står på 0 uansett). Fra runde 2 bør portvakten føre dem som ett funn
med to reproduksjoner.

## Tenk om

1. **Betalt mot jobbet tid.** Hver regel sammenligner én slipp med segmentene innenfor
   [periodStart, periodEnd], og har fått lapper: `carryInHours`, et unntak for fastlønn og
   `extraWeekly` som bare tar hele uker. K1, K3, K5, K12, K13, K14 og K18 er symptomer på denne
   mekanismen, i de samme fire filene. K5 er en regresjon i en tidligere lapp (c790c55). Én lapp
   til for hvert funn vil gi neste runde nye kanttilfeller. Lag heller én reskontro: tidslinje
   over jobbede timer, en liste over betalte timer per slipp (hva de betaler for, og når), og
   avstemming over hele perioden der underskuddet først blir et krav når den samlede saldoen
   holder seg negativ. Summer avhenger ikke av rekkefølgen, så K14 forsvinner av seg selv, og
   tiden blir O(n).
2. **Hva en lønnslinje er, leses tre steder.** `WORK_HOUR_CATEGORIES` i scheduledVsPaid,
   overtidskategoriene i regel 1, 1b og 1c i overtime.ts, og supplements som bare leser
   `helligdagstillegg`. Det gir tre litt ulike svar (K2, K7, N06), og regel 1 og 1c krever det
   samme tillegget to ganger. Hver linje bør klassifiseres én gang (grunntimer, tilleggstimer per
   type, uttak av fri), og `estimatedOwedOre` bør aldri summere samme krone fra to regler (K2,
   A6).
3. **Døgnet er definert to ganger.** `doegnGroups` (time.ts) og den nye regelen i rest.ts gir
   ulike døgn, og K6 viser at den ene teller timer utenfor sine egne 24. Det bør være én
   definisjon, godkjent av lovforskeren, som overtid, hvile og § 10-6 (8) bruker.
4. **Vilkår uten tid.** Kontraktssats, minstesats og kontraktens gyldighet (B13, K17, K8, K10)
   bør bli verdier med virkningsdato, ikke lapper i hver regel.

## Ikke dekket

- **Ferieloven.** Feriepenger på 10,2 %, 12 % og tillegget for 60+, hva som inngår i
  feriepengegrunnlaget, opptjeningsår mot utbetalingsår, og reglene for feriedager. Lovforskeren
  hentet ingen kilder om ferieloven, og B7 og B18 handler bare om tekst.
- **§ 14-15 lønnstrekk og HR-2021-2532-A** (`wage_deductions`): ingen sonde og ingen funn.
- **§ 10-12 unntak** (`working_time_exemption`): ingen sonde.
- **Allmenngjøring i sak.** Hva minstesatsen omfatter, og om tillegg teller med. K8 kom fra
  kodesiden.
- **Uttrekket mot ekte dokumenter.** Alle pengekrav avhenger av at Claude setter riktig kategori
  på hver linje (`prompts.ts`). Hver kjøring i runden brukte en falsk API-nøkkel og en
  fangstserver. Ingen ekte lønnsslipper (Visma, Tripletex, Huldt & Lillevik) eller vaktplaner
  (MinGat, Quinyx, Planday) ble prøvd.
- **Nettverksflaten.** `npm start` er `next start` uten `-H`, som etter det jeg vet lytter på alle
  grensesnitt. `GET`, `PUT` og `DELETE /api/workspace` har ingen tilgangskontroll, og
  `POST /api/demo` og `/api/extract` kan nås med en enkel forespørsel fra en annen side. Ingen har
  sjekket om arbeidsområdet (navn, arbeidsgiver, lønn) kan leses eller overskrives fra lokalnettet
  eller fra en nettside. D4 måler bare det som går til Claude.
- **Avviste forslag.** Jeg har ikke sett portvaktenes lister over avviste forslag. L1 er slått
  sammen med B6. L8 mangler i fila, og ingen av filene jeg fikk sier hvorfor.

### Til neste runde (meldt av meg, ikke funn, ikke trukket)

- **N1 — Maskering:** oppdiktede numre slipper gjennom med dobbelt mellomrom («010190  12345»,
  «1234  56  78901»), tabulator, linjeskift mellom 6 og 5 siffer, skråstrek, komma, 3-3-5 og
  2-2-2-5. Reproduksjon: `npx tsx /tmp/claude-0/s/029719069173/scratchpad/eval/mask-variants.ts`.
  Kontrollen `containsPersonalData` i `extractStructured` bruker de samme mønstrene som
  maskeringen, så den kan ikke fange noe maskeringen går glipp av. Commit-meldingen lover mer enn
  den gjør. Portvakten må vurdere hvilke former som forekommer (dobbelt mellomrom fra pdfjs er
  mest sannsynlig).
- **N2 — Treårsregelen tier for vikarer:** `temporaryBasisKind` sjekker «utenfor» før «vikar».
  «Vikar for NAV-ansatt», «Vikar for trener», «Vikar for dommer», «Vikariat …, avtalt etter
  tariffavtale», «Engasjement i forskningsprosjekt» og «Prosjektstilling, forskning» gir alle
  ikke flagg, enda § 14-9 (7) gjelder dem. Reproduksjon:
  `npx tsx --tsconfig tsconfig.json /tmp/claude-0/s/029719069173/scratchpad/eval/basis.ts`.
- **N3 — Hvileregelen ved likhet:** 07–11, 17–19 og 21–01, så fri til 20:00 neste dag (19 t), gir
  sannsynlig_feil «Bare 6,0 t». Hvilen som kuttes ved døgnets slutt er like lang som et tidligere
  mellomrom, og likheten avgjøres mot den kuttede. Etter rettingens eget prinsipp skulle det vært
  bor_sjekkes. Reproduksjon:
  `npx tsx --tsconfig tsconfig.json /tmp/claude-0/s/029719069173/scratchpad/kode/eval_n3.ts`.

## Konvergens

**Framgang.** Tre åpne `kritisk`/`alvorlig`-funn er lukket og kontrollert. Runden er ikke
konvergert: åtte veto står åpne, og fire mekanismer bør gjøres om.

## Svar på evalueringsspørsmålene

1. **B6 mot L1:** `kritisk`, uten veto, ett funn (B6). L1 skal ikke føres i tillegg. På
   portvaktens skala betyr kritisk «brukeren får et krav som ikke finnes». Der står det ikke at
   kravet må gjelde penger. Det gjør bare veto 1 («altså et krav på penger»). `draftMessage.ts`
   setter hvert sannsynlig_feil under «Dette mener jeg ikke er riktig:» i brevet til
   arbeidsgiveren, så et brudd som ikke finnes, når fram som et krav. Det er ikke veto 3: meldingen
   gjenga § 10-8 riktig, og feilen lå i hvordan det ble målt. Funnet er lukket i 229e055.
2. **K17 mot B13:** Én rotårsak og én oppgave (A3), men to funn i runde 1. Begge står i fila,
   begge er reprodusert, og den andre trekker ikke noe ekstra i praksis (D3 er 0 med og uten den).
   Fra runde 2 bør de være ett funn med to reproduksjoner (M7). Rettingen må gi satsen en
   virkningsdato og sammenligne hver linje med satsen som gjaldt i linjas periode. Slipper før
   kontraktens startdato eller før første kjente sats skal ikke gi sannsynlig_feil, men
   bor_sjekkes. Begge scenarioene, kontrollen for juli og migreringen må være testet. En retting
   som bare ser på startDate, lukker B13, men ikke K17.
3. **K9 mot B4:** `moderat` gjelder. De står i hver sin dimensjon (D3 for at tallet leses riktig,
   D6 for at skjemaet varsler), så at «32.000» trekker 5 to ganger, er riktig og ikke
   dobbelttelling på full vekt. Delene av K9 som gjør null om til 0 eller den gamle verdien
   (tilleggssats, beløp på slippen, lønn på les-siden), er ikke vurdert hver for seg. Viser
   portvakten at én av dem er usynlig og fører til et tapt krav, er det et nytt funn i runde 2.
4. **K14:** Ikke veto 4 i runde 1. To kjøringer på de samme bytene gir samme svar, og avviket
   krever overlappende slipper. De gir allerede veto under K1, og samme inndataklasse skal ikke
   gi veto to ganger. Rekkefølgen brukeren la inn slippene i, er likevel ikke opplysninger om
   lønna hennes. Etter A1 skal enhver avhengighet av rekkefølgen være hard feil, og M5 skal måle
   det.
5. **L4 og L9 mot L2:** Grensa holder. Veto 3 gjelder når innholdet som når brukeren ikke står i
   lovteksten eller strider mot den. L2 lovet fast ansettelse «uansett grunnlag», og leddet utelukker
   det med egne ord. L4 og L9 gir riktig tall og riktig regel med feil ledd i samme paragraf, så den
   som følger henvisningen, finner riktig tekst ett ledd unna. Det er `alvorlig` (gal
   lovhenvisning i et funn brukeren ser), ikke veto. Grensa bør skrives inn i SCORING.md, ellers
   blir den satt på nytt hver runde.
6. **Målingen:** Ja, den bør måles. I dag sjekker «Lovtekstkorpuset stemmer med reglene» bare at
   en liste fraser finnes **et sted** i korpusfila, og «Regler kontrollert» teller et felt regelen
   setter selv. Forslag (M3):
   (a) `score.mjs` deler `docs/lovtekst/*.txt` opp i paragraf, ledd og punktum etter «§ x-y.» og
   «(n)».
   (b) Hver kilde i `rules/no_default.json` og hver `law`-streng i `thresholds.ts` og meldinger som
   nevner et ledd, må gjelde et ledd som finnes.
   (c) Hver lovkilde får et felt `sitat` med ordrett utdrag, som må finnes **i det leddet kilden
   viser til**, ikke bare i fila.
   (d) Hvert tall i noten (timer, prosent, år) må stå i det leddet.
   Kilder som ikke er lov (Arbeidstilsynet, avtale), merkes og telles for seg. Poeng er andelen
   kilder som består. Det ville fanget L2 (det avkortede sitatet finnes ikke ordrett), L4 (25 står
   ikke i femte ledd), L9 (sitatet står i sjette ledd), L16 og L17. Det bør erstatte de 40 poengene
   for `verified` (M4).
