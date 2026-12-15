# Dom — runde 2

Lønnssjekk, gren `claude/nifty-fermi-jtnw1p`. Målingen i `.score/runde-2.json` er tatt på b6bbe43
med skriptene slik de står etter 089d274 (hasher i `maling`). Fra b6bbe43 til HEAD (aa1815a) er
bare `.score/` endret. Jeg har kontrollert dommen på HEAD: 357 tester er grønne, typecheck er rent,
og `portvakt/veto.ts` gir fortsatt de samme beløpene for K2-1, K2-2, K2-3, K2-4 og K2-6/K2-7.
L2-2, L2-7, B2-2 og B2-4 har jeg ikke kjørt på nytt. Der bygger jeg på portvaktens utdata.

```
DOM           IKKE GODKJENT
Sum           29,3 / 100, laveste dimensjon 0 (D1 og D3)
```

## Hvorfor

Veto avgjør. Ni bekreftede funn har veto, og alle står åpne. Seks er vetotype 1 (K2-1, K2-2, K2-3,
K2-4, K2-7, B2-2): et pengekrav som ikke finnes. To er vetotype 3 (L2-2, L2-7): det som når
brukeren, står ikke i leddet det vises til. Ett er vetotype 2 (B2-4): et fødselsnummer går
umaskert til Claude. Summen er dessuten under 75 av egen kraft. D1 og D3 står på 0 etter fradrag
(143 og 247).

Det som veier tyngst, er K2-7. Totalsummen og brevet til arbeidsgiveren tar med beløp som appen
selv har merket «bør sjekkes». Med en feriepengeslipp står det i brevet «utgjør punktene over
79 638,20 kr til sammen» rett under ett punkt på 238,20 kr. Det treffer alle som har ett eneste
usikkert flagg med beløp. Det nest tyngste er at fire av de ni vetoene (K2-1, K2-2, L2-2 og B2-2)
kommer fra commitene som rettet runde 1.

## Framgang

**Sum:** 36,6 → 29,3 (−7,3). **Etter regelen i SCORING.md er dette likevel framgang:** tolv åpne
`kritisk`/`alvorlig`-funn er ført som `lukket`. Begge deler er sanne, og de må leses sammen.

**Lukket.** `lukketSidenForrige` har 21 id-er. Seks av dem (P0, B1, B1-M, B6, L2, L3) ble lukket
alt i runde 1 og står nå som egne `lukket`-poster, slik M1 krevde. **Femten er lukket av arbeidet
i denne runden.** Jeg har lest portvaktens utdata i `portvakt/out/` for hver av dem:

| Funn | Commit | Grunnlag |
| --- | --- | --- |
| K1 (kritisk, veto) | 92c742a | `pk_k1_feriepenger`: 0,00 (var 23 820,00) |
| K3 (kritisk, veto) | 92c742a | `k_no_hours` A og B: 0,00 (var 7 940,00) |
| K5 (kritisk, veto) | 92c742a | `k_carryin_chain`: 0,00 (var 1 191,00) |
| K12 (alvorlig) | 92c742a | `k_week_straddle`: 952,80 (var 555,80) |
| K13 (moderat) | 92c742a | `k_carryin_hide`: bor_sjekkes 6 t / 1 191,00. Beløpet havner i totalsummen, se K2-7. |
| K14 (moderat) | 92c742a, 089d274 | `k_order2`: alle permutasjoner 0,00. Sonden: 20 omstokkinger, ingen avvik. |
| K20 (moderat) | 92c742a, 0bf4de8 | M03, M10 og N06 blir drept. M16 overlever fortsatt (K4). |
| K2 (kritisk, veto) | 0bf4de8 | Avspasering 158,80 i ett flagg. «Alt betalt» gir 0,00. |
| K7 (kritisk, veto) | 0bf4de8 | `k_helligdag` og `k_overtime_variants` V2/V3: 0,00 |
| B13 (kritisk, veto) | 715e294 | `b13c`: 0 før startdatoen, juli 1 058,00 |
| K17 (kritisk, veto) | 715e294 | `k_rate_change`: 0,00 (var 2 760,00) |
| K10 (alvorlig) | 715e294 | `k_before_start`: 0 t, 0,00 kr |
| K8 (kritisk, veto) | 77e9057 | `k_minwage`: 0,00 (var 1 320,00) |
| L4 (alvorlig) | 089d274 | `l4-outer`: 25,0 t (§ 10-6 sjette ledd), 50 og 300 t (femte ledd) |
| L9 (alvorlig) | 089d274 | Gjennomsnittet for nattarbeid viser til § 10-11 sjette ledd |

Alle åtte veto som sto åpne etter runde 1, er lukket: K1, K2, K3, K5, K7, K8, K17 og B13. Målingen M1–M7 er gjort i 089d274. Rundefila har hash av skriptene, lukket er en egen
post, `sannsynlig` trekkes ett trinn ned, rotårsak trekker én gang, D1s 40 poeng kommer fra
`henvisninger.mjs`, og sonden stokker om 20 ganger.

**Hva rettingene selv brakte inn.** Ved å følge mekanismene bak de nye funnene med `git log -S` og
`git blame`, finner jeg dette:

| Commit (oppgave i dom-1) | Ny mekanisme | Nye funn den gir |
| --- | --- | --- |
| 77e9057 (A6, minstelønn mot betalt sats) | Måler betalt sats mot en minstesats uten dato. `claimedUpTo` antar at satsflagget krever resten. | **K2-1 (veto).** Den gamle regelen sammenlignet kontraktssatsen og ga ikke flagg i dette tilfellet. Også K2-9 (delvis) og B2-8. |
| 0bf4de8 (A4, hva en linje betaler for) | `classifyOvertimeLine` per linje, uten å se linjene ved siden av. `pct = 100` for overtid_100, kreditert § 10-6. | **K2-2 (veto)**, **L2-2 (veto)**, K2-8 |
| 715e294 (A3, sats med dato) | Skjemaet fyller `wageFrom` med startdatoen når feltet står tomt. | **B2-2 (veto)**, B2-10 |
| 92c742a (A1/A5, ett regnskap) | `reconcilePayslips` (maks over overlappende kilder), `followsDirectly`, `isBackPayLine` (regex på månedsnavn) | K2-6, K2-5, K2-10, B2-7 |
| A1–A6 til sammen | Nye bor_sjekkes-flagg med beløp | Gjør K2-7 skarp (koden for summen er fra 03179058) |

Det er ikke en regresjon, men et uferdig ferdig-når-krav, at **K2-3** (samme slipp to ganger
dobler satskravet) og **K2-4** (etterbetaling på en senere slipp) er hull i A1 og A3. A1 hadde et
fjerde ferdig-når-krav, «tvetydig overlapp gir aldri sannsynlig_feil». Det ble ikke prøvd mot
satssjekken, og K1 ble lukket på sin egen reproduksjon. **Dette må jeg ta på meg:** A2 og A5 i
dom-1 krevde bor_sjekkes «med differansen» og «6 t / 1 191,00», men sa ikke at beløpet skulle
holdes utenfor totalsummen. Ferdig-når-kravene nedenfor sier derfor hva totalen skal være.

Funn i gammel kode som ble funnet nå: L2-7 (§ 14-15, under «Ikke dekket» i runde 1), B2-4 (nye
former, ikke de B1 beskrev), B2-1 (skjemaet fra cfafe5f), B2-5 (nettverksflaten, under «Ikke
dekket» i runde 1), L2-1, L2-3, L2-8 og L2-9.

**Bestanden:** Etter runde 1 sto 17 `kritisk`/`alvorlig` åpne. Tolv er lukket, fem står igjen (B5,
B8, L13, K4, K6) og 18 er nye. I dag står **23** åpne. Av dem har 9 veto (runde 1: 8 etter
lukkingene).

## Arbeidsliste til runde 3

Veto står først. Innenfor veto er rekkefølgen falske kroner × hvor vanlig inndataene er. Funn med
samme rotårsak er samlet i én oppgave, og hver oppgave er én retting, ikke én lapp per funn. Alle
reproduksjonsstier er relative til `/tmp/claude-0/s/029719069173/scratchpad/runde2/`, og
runde 1s er relative til `.../scratchpad/`. **Før noe av dette rettes, skal M3 (nullkorpuset) være
på plass,** slik at testene fanger regresjoner, og ikke neste rundes forskere.

### Veto (åpne)

**A1 — Kravsummen er summen av kravene. Lukker K2-7 og B2-3 (veto 1).**
- Filer: `src/domain/engine.ts:276-282`, `src/report/draftMessage.ts:39-43`,
  `src/app/sjekk/page.tsx:53-58`, `src/app/rapport/page.tsx:56`, `src/report/pdf.ts:112`.
- Ferdig når:
  - `portvakt/veto.ts` «K2-6/K2-7 med feriepengeslipp» gir estimatedOwed 238,20 (i dag
    79 638,20), og brevets «utgjør punktene over» er 238,20.
  - `bruker/owed-total.ts` gir estimatedOwedOre 19850 (i dag 143625).
  - `kode/n_ledger_edges.ts` (3) gir et brev som sier 158,80 (i dag 754,30).
  - En test over hver fixture i suiten og i nullkorpuset (M3) viser at `totals.estimatedOwedOre`
    er lik summen av beløpene på sannsynlig_feil-flagg, og at summen i brevet er lik summen av
    punktene i brevet.
  - Beløp på bor_sjekkes vises, om de vises, under en egen overskrift som sier «kan være», og
    aldri under «Anslag: ikke betalt for arbeid».
  - Helst slik at typen gjør det umulig (se «Tenk om» 2).
- Risiko: Hun mister oversikten over mulige beløp. De skal fortsatt synes, bare ikke som krav.

**A2 — Betalt mot skyldig i kroner per periode, over alle linjer. Lukker K2-2, K2-3 og K2-4
(veto 1), og K2-9, K2-8, K2-10 og B2-8, som har samme årsak.**
- Filer: `src/domain/rules/scheduledVsPaid.ts:298-372`, `src/domain/rules/overtime.ts:318-390`,
  `src/domain/rules/minimumWage.ts:95-131`, `src/domain/aggregate.ts` (`classifyOvertimeLine`,
  `payslipBaseRateOre`, `isBackPayLine`).
- Ferdig når:
  - `portvakt/veto.ts` «K2-2» gir 0 sannsynlig_feil (i dag 158,80), og `kode/n_ot_split.ts` gir 0
    (i dag 238,20).
    - Kontroll: «Overtid» 2 t × 198,50 uten tilleggslinje gir sannsynlig_feil 158,80.
    - Kontroll: én linje 3 t × 277,90 gir 0.
  - «K2-3 samme slipp to ganger» gir høyst 460,00 i krav (i dag 920,00) og en blokker eller et
    bor_sjekkes som nevner begge dokumentene.
  - «K2-4b» gir 0 (i dag 460,00). `kode/n_backpay_rate.ts` (a) gir ikke satskrav på
    etterbetalingslinja.
    - Kontroll: en etterbetaling som er mindre enn differansen, gir sannsynlig_feil på resten.
  - `portvakt/k29.ts` gir sannsynlig_feil 800,00 når satsen ikke er trykket (i dag 0). Beviset
    sier at satsen er regnet ut av beløp og timer.
  - `kode/n_line_order.ts` gir likt resultat i begge rekkefølger (i dag 7 940,00 mot 8 570,00).
  - `kode/n_ledger_edges.ts` (1) med «Timelønn for januar/februar/mars» gir 0 (i dag 1 191,00).
  - `bruker/new-messages.ts` «kontrakt under minstelønn» nevner ikke «punktet om timesats» når det
    ikke finnes noe slikt punkt.
  - Mutantene R05, R06, R07, S07, S09, H03, W02 og W03 blir drept.
- Risiko:
  - En sats regnet ut av beløp og timer på en blandet linje gir falske satskrav. Bruk den bare
    når linja har én kategori og timer, ellers bor_sjekkes.
  - Etterbetaling skal kobles i kroner (beløpet dekker underskuddet eller ikke), ikke med regex
    på månedsnavn.
  - Dette er «Tenk om» 1, og skal ikke gjøres som fire lapper.

**A3 — Vilkår med dato, og skjemaet dikter ikke opp datoer. Lukker K2-1 og B2-2 (veto 1), og
B2-10.**
- Filer: `src/domain/schemas.ts:107, :138`, `src/domain/rules/minimumWage.ts`,
  `src/app/kontrakt/page.tsx:246-255, :388-393, :483-487`.
- Ferdig når:
  - `portvakt/veto.ts` «K2-1» gir 0 sannsynlig_feil for november og desember 2025 (i dag
    2 × 420,00), og `kode/n_minwage_year.ts` gir 0 (i dag 2 400,00).
    - Kontroll: januar 2026 betalt 226,00 med minstesats 233,00 fra 2026-01-01 gir
      sannsynlig_feil 420,00.
  - Minstesatsen lagres med «gjelder fra». Slipper før den datoen gir bor_sjekkes («hvilken
    minstesats gjaldt da?») uten beløp.
  - `portvakt/b22-ui.mjs`: første kontrakt med «Lønna gjelder fra» tom lagrer `wageFrom: null`.
    `gen-b22.ts` gir 0 sannsynlig_feil for januar–juni (i dag 6 × 368,00), og juli gir 0.
  - Hjelpeteksten sier det skjemaet gjør, og datofeilen sier hvilket felt som er galt (B2-10).
- Risiko: Eksisterende arbeidsområder har minstesats uten dato. Ved migreringen må den ikke bli
  gjeldende bakover. Se «Tenk om» 3: de andre vilkårene har heller ingen dato.

**A4 — Det som forlater maskinen. Lukker B2-4 (veto 2), og B2-11, B2 og B3.**
- Filer: `src/privacy/mask.ts` (`maskAfterLabels`, `CHECKED`, `CONTROL`),
  `src/app/api/extract/route.ts:68-76`, `src/app/les/page.tsx:152-155, :188-210`,
  `src/app/innstillinger/page.tsx:176-178`.
- Ferdig når:
  - `portvakt/b24.mjs` gir «nummeret i forespørselen: NEI» og maskert forhåndsvisning for alle
    tre formene (etikett + 10 siffer, CSV-kolonne «Fødselsnummer» med 10 siffer, 3-3-5 uten
    etikett), og kvitteringen teller nummeret.
  - Myk bindestrek (U+00AD), midtpunkt og linjeskift med innrykk er med i `tests/mask.test.ts` og i
    sondens fiendtlige inndata (M5).
  - Etter et bilde står det ikke «ingenting å fjerne» (B2). Personvernteksten sier at bilder
    sendes umaskert, og at navn, arbeidsgiver og lønn sendes (B3).
  - Feilmeldingen for en skannet PDF sier at et bilde ikke kan maskeres, og nevner manuell
    innlegging først (B2-11).
- Risiko: Ti siffer uten etikett er ikke alltid et fødselsnummer. Godta ti siffer bare etter en
  etikett eller i en kolonne med fødselsnummer.

**A5 — Det appen sier om loven, står i leddet den viser til. Lukker L2-2 og L2-7 (veto 3), og
L2-8, L2-10, L2-12, L16 og L17.**
- Filer: `src/domain/rules/overtime.ts:324, :366-380`, `src/domain/rules/wageDeductions.ts:33-40`,
  `rules/no_default.json:81, :215, :260, :330` (og notene for § 10-3, § 10-7 og § 10-8),
  `src/domain/rules/temporaryEmployment.ts:62-64`.
- Ferdig når:
  - `portvakt/l22.ts`: ingen melding eller bevis krediterer 100 % til § 10-6. Lovens krav måles mot
    40 % eller kontraktens tall. Kravet over det viser til det det bygger på (kontrakt, tariff eller
    linjas egen betegnelse). Bygger det bare på betegnelsen, avgjør lovforskeren om det kan være
    sannsynlig_feil.
  - `portvakt/l27.ts`: meldingen gjengir § 14-15 tredje ledd a–e med vilkårene. I e står
    «skriftlig erkjenner … eller fastslått ved dom». d er begrenset til fagforeningskontingent,
    forsikring og fond, og b til tjenestepensjon. En test sjekker vilkårene i e.
  - Noten for tolvte ledd sier ikke «betales i penger». Den setningen står i kilden for ellevte
    ledd (L2-8).
  - Setningene fra L2-10, L16 og L17 står i kilden for det leddet de kommer fra.
  - § 14-9 første ledd er kilde for presumsjonen, med sitatet «Arbeidstaker skal ansettes fast»
    (L2-12).
  - M1 blir rød hvis én av dem settes tilbake.
- Risiko: Liten. Retten skal ikke fjerne et ekte tariffkrav på 100 %. Den skal bare gi det riktig
  hjemmel.

### Uten veto, rangert

**A6 — Tall og datoer leses slik hun skrev dem. Lukker B2-1 (kritisk), og K9, B4, K11 og K16.**
- Filer: `src/app/lonnsslipper/page.tsx:162-193`, tallfeltene i `src/app/les/page.tsx`,
  `src/domain/money.ts:23-32`, `kontrakt/page.tsx`, `src/extraction/toDomain.ts`,
  `src/domain/importShifts.ts`.
- Ferdig når:
  - `portvakt/b21-typing.mjs` gir «37,5», «198,50» og «7443,75». `b21-e2e.mjs` lagrer
    `["Timelønn","ordinaer",37.5,19850,744375]`.
  - En e2e-test i suiten skriver med `keyboard.type`, ikke `fill`.
  - Resten er som A13 i dom-1: «32.000» = 3 200 000 øre, manglende periode gir blokker (K11),
    «Pause (timer)» = 1 gir 60 min, «24:00» godtas, og feilen er role=alert.
- Risiko: Feltet må holde teksten hun skriver, og bare formatere ved blur.

**A7 — Brevets grunnlag. Lukker B8 (alvorlig, åpen i to runder).** Som A7 i dom-1. Kilden velges per
regel, ikke `sources[0]`. Gjøres gjerne i samme endring som A1, men lukkes for seg.

**A8 — Slipper som spenner over flere perioder, og hull i kjeden. Lukker K2-6 og K2-5 (alvorlig).**
- Filer: `src/domain/aggregate.ts` (`reconcilePayslips`, `overlapCategories`,
  `paidWorkHoursIfReplaced`), `scheduledVsPaid.ts:70-84, :202-209`.
- Ferdig når:
  - «K2-6/K2-7 med feriepengeslipp» og `kode/n_year_slip.ts` (A) gir ikke «400,0 t jobbet, men
    ikke betalt», og marsflagget står som «Lønn for mars 2026», ikke «7 lønnsslipper lest
    sammen».
  - `kode/n_ledger_edges.ts` (2) gir bor_sjekkes, ikke sannsynlig_feil, når februarslippen mangler
    (i dag sannsynlig_feil 1 191,00). Med februar gir den 0.
  - Mutantene R01, R10, R13, O01, O02, O04, P04 og P05 blir drept.
- Risiko: Et ekte underskudd skjules under en lang slipp. En lang slipp uten timelinjer er et
  tillegg. Har den timelinjer, skal det bli bor_sjekkes.

**A9 — Vaktgrunnlaget: hull og dobbeltføring. Lukker B2-6 og K4 (alvorlig).**
- Filer: `src/domain/engine.ts` (`dataRange`, `completeWeeks`, :165-170),
  `rules/hoursVsStillingsprosent.ts`, `src/domain/time.ts:206-216`.
- Ferdig når:
  - `portvakt/b26.ts` (demo + septemberslipp uten vakter) sier at vaktene mangler for de ukene, og
    «Timer du ikke fikk» står fortsatt på 7,5 t / 1 488,75 (i dag 210 t / 41 685,00).
  - `kode/k_overlap.ts` gir en blokker og 0 pengeflagg. To vakter 04–20 samme dato gir blokker,
    men vakter som starter der den forrige slutter, gir det ikke.
  - M16 overlever ikke.

**A10 — Søndagsregelen. Lukker B5 (alvorlig, åpen i to runder), L6 og L7.** Som A12 i dom-1.

**A11 — Grensene i kapittel 10, og hvem som kan fravike dem. Lukker L2-1 og L13 (alvorlig), og
L2-3, L2-4, L2-5, L2-6 og L5.**
- Filer: `src/domain/thresholds.ts:93-200`, `overtime.ts:104-135, :183-197, :435-519`.
- Ferdig når:
  - `lov/l2-1-38t.ts` (søndag hver uke) sier ikke kategorisk «gir ikke krav … etter loven». Den
    nevner § 10-4 fjerde ledd og spør.
  - `lov/l2-2-52w.ts` gir ingen 200-timersflagg når intet 52-ukersvindu har over 200 t. Vinduet
    er glidende.
  - `lov/l2-3-ot-contract.ts` og `lov/l2-4-rest-contract.ts`: et kontraktstall over loven uten
    tariffavtale gir bor_sjekkes mot lovens grense og sier hva som skal til.
  - `portvakt-lov/l4-outer.ts` sier ikke «kan ikke avtales bort» uten forbehold. Kommentaren har
    riktige ledd.
  - `l13-avg.ts` og `l5-outer.ts` som i A10 i dom-1.
- Risiko: Flere flagg for tariffbundne som ikke har fylt inn tariffavtalen. De skal spørre, ikke
  kreve. Se «Tenk om» 4.

**A12 — Ett døgn i hele appen. Lukker K6 (alvorlig) og L14.** Som A9 i dom-1. Ikke påbegynt.

**A13 — Nettverksflaten. Lukker B2-5 (alvorlig).**
- Filer: `package.json` «start», `README.md:61`, `src/app/api/workspace/route.ts`,
  `src/app/api/demo/route.ts`.
- Ferdig når:
  - `npm start` lytter på 127.0.0.1, og `curl` mot nettverksadressen får ikke svar.
  - POST, PUT og DELETE med fremmed Origin gir 403.
  - GET avviser fremmed Host (DNS-rebinding).

**A14 — Feriepenger. Lukker B7, B18, B19 og L2-11.** Som A15 i dom-1, og i tillegg 6 G-grensen for
tillegget for 60+ i notene.

**A15 — Rettigheter som mangler. Lukker L12, L15 og L2-9.** Som A16 i dom-1.
`lov/l2-misc.ts` «Bilpleie og hjulskift» gir til_info fra 15.06.2026, og «ni bransjer» er
rettet. Kilden er forskriften eller Arbeidstilsynet, ikke en pressemelding alene.

**A16 — Språk og tilgjengelighet. Lukker B2-7, B2-9, B2-12, B9, B10, B11, B12, B14, B15, B16, B17,
B20, L10, L11 og K19.**
- Ferdig når:
  - Hvert funns reproduksjon gir riktig tekst, med én test per melding som endres.
  - Titler på bor_sjekkes påstår ikke mer enn meldingen (B2-7, B14).
  - «0,0 t overtid» står ikke når linja mangler timer.
  - Feil fra uttrekket står på norsk og uten feltnavn fra koden.
  - `grep aria-live|role="alert"` gir treff.

**A17 — Sommertid og ytelse. Lukker K15 og K18.** Som A18 i dom-1. Kodeforskeren melder at sjekken
er omtrent dobbelt så treg som i runde 1.

**A18 — Testene og verktøyet. Lukker K2-11 og B2-13.**
- Ferdig når:
  - `portvakt/mutate.sh portvakt/mutsel.txt` dreper alle 16. De 15 andre overlevende fra
    kodeforskerens 49 er vurdert.
  - `npm run demo` virker, eller er fjernet fra `package.json` og agentfila.
- Dette er ikke en egen jobb til slutt. Det er ferdig-når-kravet i A2 og A8.

## Målingen (rettes før runde 3 scores)

**M1 — `henvisninger.mjs` viser at sitatet står i leddet, ikke at det appen sier, gjør det.**
- I runde 2 består 43 av 43, og D1 får alle 40 poengene. Samtidig står L2-8, L2-10, L16 og L17
  åpne (setninger i noten som hører til et annet ledd), og L2-2 og L2-7 (lovutsagn i meldinger
  fra koden) har veto 3. Skriptet sjekker tall i noten og sitatet. Det sjekker ikke de andre
  setningene i noten, og ikke meldinger og bevis som regelkoden skriver. Det er samme mønster som
  grunnlinjens 100/100, bare i mindre skala.
- Forslag:
  - (a) Kjør reglene over demoen, nullkorpuset og fixturene. Hent ut hver «(… § x-y …)» i tittel,
    melding og bevis, og krev at paragrafen står blant flaggets kilder. Krev også at hvert tall i
    samme setning eller bevisverdi står i det leddet, eller at verdien er merket med en kilde som
    ikke er lov (kontrakt, tariff, lønnsslipp). Det ville fanget L2-2.
  - (b) Del noten opp i setninger. Hver setning må enten ha ordrett overlapp med leddet (for
    eksempel fem ord på rad), eller være merket som forklaring. Det er en grov stedfortreder, og
    den vil slippe noe gjennom.
  - (c) Gi delpoenget et ærlig navn i rundefila: «sitat og tall står i leddet», ikke «henvisninger
    bundet til leddet». Vekta skal ikke opp. Lovforskeren er fortsatt kontrollen av innholdet.

**M2 — Determinisme: stokk også linjene, og ikke bare demoen.** `score-probe.ts:92-113` stokker
slipper og vakter i demoen. K2-8 viser at rekkefølgen på linjene i én slipp gir et annet svar, og
demoen har ingen overlappende slipper, etterbetalinger eller delte overtidslinjer. Stokk linjene i
hver slipp, og kjør omstokkingen på hele nullkorpuset (M3), med flagg (id, alvor, beløp) og
totaler. Etter A2 skal ethvert avvik være hard feil, som K14 i runde 1 la opp til.

**M3 — Nullkorpuset: riktig betalte arbeidsområder gir ikke krav.**
- Fire av de ni vetoene kom på veier ingen test dekket. Hver «alt betalt»-reproduksjon fra runde 1
  og 2 skal bli en fixture i `tests/`, med en test som krever 0 sannsynlig_feil og et
  estimatedOwed lik det kjente, riktige kravet. Det gjelder:
  - `pk_k1_feriepenger`, kontrollene i `k_two_payslips`, `k_no_hours`, `k_order*`,
    `k_carryin_chain`, `k_avspasering_uttak`, `k_overtime_variants` V2/V3, `k_helligdag`,
    `k_minwage`, `k_rate_change` og `b13c` (mai–juni)
  - fra `veto.ts`: K2-1, K2-2, K2-3 (bare 460,00), K2-4b og K2-6
  - `gen-b22`, `n_backpay_rate`, `n_dup_payslip`, `n_ot_split`, `n_year_slip` og
    `n_line_order`
- Dette trenger ingen endring i rubrikken. Det går inn under «Alle tester grønne», og en rød test
  er allerede hard feil. `score.mjs` bør oppgi antallet fixturer i fakta.

**M4 — Kravsummen som invariant.** Sonden bør sjekke at estimatedOwedOre er lik summen av
sannsynlig_feil-beløpene, på demoen og på nullkorpuset. Skal avvik være hard feil, må det skrives
inn i SCORING.md før runde 3 scores, ikke brukes bakover.

**M5 — Maskeringssonden mangler formene i B2-4.** Legg syntetiske numre i sondens fiendtlige
inndata: etikett + 10 siffer, en CSV-kolonne med 10 siffer, 3-3-5, myk bindestrek, midtpunkt og
linjeskift med innrykk. Lekkasje er allerede hard feil, så dette utvider bare inndataene.

**M6 — «Smoke mot appen» ble ikke målt.** Runde 2 ble scoret uten at appen kjørte
(`fakta.smoke: {serverNede: true}`), og delen fikk 0 av 15 uten at det ble sagt. Det endrer ikke
summen (D3 er 0 uansett), men i en runde der D3 står over 0, ville det kostet 3 poeng uten grunn.
`score.mjs` bør bygge og starte appen selv, eller nekte å skrive en rundefil uten den, slik den
nekter ved ulagrede endringer.

**M7 — Mutanter som fakta.** `mutsel.txt` (de 16 portvakten kjørte, utvidet) bør kjøres av
`score.mjs` og stå i fakta. Om det skal gi poeng, er en beslutning for rubrikken før runde 3. Jeg
anbefaler å bare rapportere i runde 3.

**M8 — Regelen for framgang tellet denne runden som framgang.** Summen falt med 7,3, de åpne
`kritisk`/`alvorlig` gikk fra 17 til 23, og fire av ni veto kom fra de samme commitene som lukket.
Regelen («minst ett åpent alvorlig/kritisk lukket») ser bare én side. Forslag: framgang krever at
antallet åpne `kritisk`/`alvorlig` går ned, eller at summen stiger med minst 2,0. Jeg dømmer
etter regelen som gjelder.

**M9 — Ordlyden i veto 1.** Den sier «et falskt krav merket `sannsynlig_feil`». K2-7 er et falskt
beløp i totalsummen og i brevet, og det kommer fra bor_sjekkes-flagg. Portvaktens veto følger
hensikten, for et pengekrav som ikke finnes, når arbeidsgiveren. Jeg dømmer det som ligger på
bordet. Teksten bør likevel si «et beløp appen legger fram som krav — i et flagg, i totalsummen
eller i brevet», ellers settes grensa på nytt hver runde, slik veto 3 ble i runde 1.

**M10 — Lukking mot oppgaven, ikke bare mot funnet.** K1 ble lukket på sin egen reproduksjon, men
A1s fjerde ferdig-når-krav ble ikke prøvd, og K2-3 er resultatet. Lukker en commit en oppgave i
dommen, skal portvakten vise til hvert ferdig-når-krav, ikke bare funnets reproduksjon.

## Tenk om

Andre runde på rad finner falske krav i de samme fire filene: `scheduledVsPaid.ts`,
`overtime.ts`, `minimumWage.ts` og `aggregate.ts`. Rettingene etter runde 1 lukket det de skulle,
men la nye særtilfeller oppå en mekanisme som allerede hadde for mange. Derfor:

1. **Kroner, ikke satser per linje.** Runde 1s «Tenk om» 1 ga ett regnskap for **timer**. Satsen
   sjekkes fortsatt per linje, i tre regler som ikke ser hverandre: satssjekken i scheduledVsPaid,
   1b i overtime og minimumWage. Den siste antar til og med hva den første krever (`claimedUpTo`).
   Hvert nytt funn i klassen er en linje som leses alene: delt overtid (K2-2), en kopi (K2-3),
   etterbetaling på neste slipp (K2-4), sats som ikke er trykket (K2-9), rekkefølgen på linjene
   (K2-8), regex for etterbetaling (K2-10) og setningen om den andre regelen (B2-8).
   - Gjør det slik: for hver periode regnes det hun **skulle ha** i kroner, altså timer × satsen
     som gjaldt den dagen (det høyeste av kontrakt og minstesats), pluss tillegg per type. Det
     stilles mot det hun **fikk** i kroner, altså alle linjer på alle slipper som gjelder
     perioden, også etterbetaling som kom senere.
   - Det gir ett underskudd per periode. Forklaringen deler det opp i sats, timer og tillegg, men
     det er én regel. Alvoret følger av hvor sikre inndataene er.
   - Da forsvinner K2-2, K2-3, K2-4, K2-8 og K2-9 av seg selv, og «samme krone to ganger» (A6 i
     dom-1) kan ikke skje. En tredje runde med samme slags feil i samme filer skal ikke komme.
2. **Beløp og alvor i én type.** K2-7 skal ikke rettes med et filter i `engine.ts`. Bare
   sannsynlig_feil skal kunne bære et kravbeløp. bor_sjekkes bærer et mulig beløp i et annet
   felt. Da kan verken totalsummen, brevet eller PDF-en blande dem, heller ikke når neste regel
   legges til.
3. **Vilkår med dato, alle sammen.** Dette er resten av «Tenk om» 4 fra runde 1. Bare `wageFrom`
   har dato. Minstesatsen har det ikke (K2-1), og skjemaet dikter opp en dato når den mangler
   (B2-2). `stillingsprosent`, `overtimeSupplementPercent` og tilleggssatsene har heller ingen dato
   (`schemas.ts:99-118`, se N1). Én type for «vilkår som gjelder fra», brukt av alle vilkår, og
   ukjent dato gir bor_sjekkes.
4. **Lovens grense, den avtalte grensen og hvem som kan avtale den.** `thresholds.ts` bytter ut
   lovens tall med kontraktens for overtid og hvile uten å sjekke vilkåret om tariffavtale (L2-4,
   L2-5), mens arbeidstiden har «hoyere-grense-uten-avtale». Én funksjon for den grensen som
   faktisk gjelder: lovens tall, avtalt tall, og vilkåret for å fravike (hvem som avtalte, og om
   virksomheten er tariffbundet). Alle grensene bruker den, også 38 t (L2-1), gjennomsnittet
   (L5, L13) og 52-ukersvinduet (L2-3).
5. **Ett døgn.** «Tenk om» 3 fra runde 1 er ikke påbegynt. K6 og L14 står åpne.

## Ikke dekket

- **Fastlønn.** Alle pengeveto i runden gjelder timelønn. Ingen prøvde regnskapet med fast
  månedslønn, deltid på fastlønn eller endret stillingsprosent midt i en periode.
- **Andre vilkår uten dato.** Ingen prøvde om en endring i stillingsprosent, overtidsprosent eller
  tilleggssats gir et K17-lignende falskt krav (N1).
- **Ferieloven.** Satsene på 10,2 % og 12 %, hva som inngår i grunnlaget, og opptjeningsår mot
  utbetalingsår. L2-11 gjelder bare en note.
- **§ 10-12 unntak** (`working_time_exemption`): ingen sonde, for andre runde på rad.
- **Hva allmenngjøringen omfatter.** Om tillegg teller mot minstesatsen, og satser etter alder,
  fagbrev og erfaring. K2-1 og L2-9 gjelder bare dato og liste.
- **Uttrekket mot ekte dokumenter.** Alt er fortsatt kjørt mot en falsk nøkkel og en
  fangstserver. Om Claude setter «Overtid» og «Overtidstillegg 40 %» som overtid_40 eller
  ordinaer, avgjør K2-2 og K2-4a. Ingen har prøvd det på en ekte lønnsslipp fra Visma, Tripletex
  eller Huldt & Lillevik.
- **Data på disken.** Filrettigheter og kryptering for `workspace.json`, sikkerhetskopier og
  sletting. B2-5 dekker bare nettverket, og DNS-rebinding er ikke prøvd.
- **Tilgjengelighet i praksis.** Ingen skjermleser eller ekte telefon, bare grep og Playwright.
- **Portvaktens vurderinger.**
  - Ingen av de 91 forslagene ble avvist, så det finnes ingen avvisningsliste å ettergå.
  - Portvakten hevet alvoret på L2-7 (moderat → alvorlig og veto), K2-7 (alvorlig → kritisk og
    veto), K2-9 og L2-8 (moderat → alvorlig), og senket B2-9. Jeg dømmer slik det står.
  - Ingen andre enn jeg har lest begrunnelsene, og jeg har ikke reprodusert L2-7 selv.
  - K2-11: kodeforskeren melder 31 av 49 overlevende mutanter, portvakten kjørte 16. De andre er
    ikke vurdert.

### Til neste runde (meldt av meg, ikke funn, ikke trukket)

- **N1 — Vilkår uten dato:** `src/domain/schemas.ts:99-118`. Bare `wageFrom` har dato.
  `stillingsprosent`, `contractedHoursPerWeek` og `overtimeSupplementPercent` har det ikke.
  Forslag til sonde: overtidstillegget heves fra 40 % til 50 % midt i året. Blir tidligere slipper
  sannsynlig_feil? Ikke reprodusert av meg.
- **N2 — `k_carryin_hide`** (lukkingen av K13) gir estimatedOwed 1 191,00 fra et bor_sjekkes. Det
  er K2-7 sett fra en lukket reproduksjon, og forsvinner med A1. Det skal ikke regnes som et eget
  funn.

## Konvergens

**Framgang, etter regelen.** Tolv åpne `kritisk`/`alvorlig` er lukket og kontrollert mot
portvaktens utdata. Målt som netto er det ikke framgang. Summen falt med 7,3, bestanden av åpne
alvorlige funn steg fra 17 til 23, og fire veto kom fra rettingene selv (se M8). Runden er ikke
konvergert. Det som trengs nå, er ikke en ny runde med lapper i de samme fire filene, men dette, i
denne rekkefølgen:

1. M3 (nullkorpuset), så regresjoner blir røde tester.
2. A1, gjort som «Tenk om» 2.
3. A2, gjort som «Tenk om» 1.
4. A3 og A4.
5. A5.

Gir runde 3 nye pengeveto i `scheduledVsPaid.ts`, `overtime.ts`, `minimumWage.ts` eller
`aggregate.ts`, er det et tegn på at «Tenk om» 1 ikke ble gjort, og det skal stå øverst i neste
dom.
