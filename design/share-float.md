# Short interest as a percent of float: computing the float from SEC filings

Status: **design, for the owner's decision (section 9). No product code.**
Every figure below was read from EDGAR on **6 November 2026** from a cloud
container, with the User-Agent `sources/sec.ts` already sends
(`Meridian (https://meridianstock.app)`). The scripts that made the reads and
the reduction are in `design/share-float/`.

The same write-up as a page: https://claude.ai/artifact/RK2dNxtRqSR6H6zEVkHY49
(private until shared from its Share menu).

## In plain language

The owner is right that RIVN's short is about 17% of float. We can compute
that float ourselves from public filings, and on the seven names measured we
land within 0.3 points of finviz on six of them. For RIVN the SEC filings alone
give **17.03%**. Adding the operating companies in the 13F register that the
Ownership tab already reads gives **17.38%**, against Fintel's (Capital IQ's)
17.36% and finviz's 17.26%. Uber's 19.55M shares are the difference.

The Ownership tab's data alone is not enough: it gives RIVN 15.4% and TSLA
2.15% (section 1a). Each of its two reads covers part of what is needed, and
one of them supplies the piece the SEC reads cannot find.

A float is the shares outstanding minus the shares held by people who are not
going to trade them: officers, directors, founders, and strategic holders such
as Amazon and Volkswagen at Rivian. Every one of those holdings is filed with
the SEC, free and without a key. Insiders file Forms 3, 4 and 5. Holders of 5%
or more file Schedules 13D or 13G. The proxy statement lists both once a year.
Capital IQ reads the same filings, and Fintel says it takes its float from
Capital IQ. The difference is that Capital IQ has analysts deciding who counts
as strategic. We would follow written rules, and the label would say the float
is our own reduction.

It is not cheap to build. Reading a name from scratch takes 140 to 420 EDGAR
requests, so it cannot be done when a drawer opens. It has to be built like
the screener's columns: a background warmer, stored, and updated each day
from the few new filings.

## 1a. Why not the Ownership tab's data

The owner asked: "We literally have an Ownership subtab, can't you use that
info?" That was measured, not argued. The test used the tab's own two reads,
through `GET /api/ownership/{symbol}` on the dev server at one request every
three seconds:

- `nasdaq.insiderTrades`: the newest 50 Form 4 rows (`INSIDER_ROWS`), each
  with `heldAfter`. The latest row per insider is taken as that insider's
  holding.
- `nasdaq.institutionalHoldings`: the 13F register's top twelve holders.

The float here is outstanding (the cover) minus the latest `heldAfter` per
insider, minus the holders in that register that are operating companies.

| Name | Ownership tab only | Short % float | SEC reads (section 4) | finviz |
| --- | ---: | ---: | ---: | ---: |
| RIVN | 1,064.8M | 15.41% | 963.6M · 17.03% (hybrid 944.0M · **17.38%**) | 950.5M · 17.26% (Fintel 17.36%) |
| TSLA | 3,221.5M | 2.15% | 2,821.1M · 2.46% | 2.82B · 2.46% |
| CRCL | 234.7M | 11.81% | 195.5M · 14.18% | 193.4M · 14.34% |
| LOVE | 13.70M | 23.28% | 11.58M · 27.56% | 13.54M · 23.58% |

**What the tab's reads miss:**

- **Holders that file neither a Form 4 nor a 13F.** Global Oryx holds
  113,934,082 RIVN shares, 7.8% of Class A. It is under 10%, so it files no
  Form 4. It is not a US institutional manager, so it files no 13F. Only its
  13G and the proxy show it. Volkswagen appears in the tab only because it
  crossed 10% and files Forms 4. Its 13F register entry does not exist, since
  VW files none.
- **Every line after the first.** Nasdaq's row carries one `sharesHeld`
  figure: the line that traded. Musk's row says 727,704,534. His Form 4 lines
  are 710,172,677 direct plus 413,152,109 in his trust, and the trust line is
  missing from the row. Scaringe's row says 878,253 against 3,513,316 Class A
  across his lines. TSLA's float comes out 400M too high.
- **The 50-row window.** At CRCL it reaches back only to 2026-08-05, and none
  of the venture holders (IDG, Oak, Accel, General Catalyst) are in it. Their
  shares are known only from 13Gs under 13d-1(d). At LOVE the window reaches
  back to April 2025, so it picks up insiders who have left.
- **Telling strategic holders apart in the 13F register.** This cannot be
  done from the register alone. IDG's China funds (CRCL) and Senvest (LOVE)
  look like any other manager. The 13G's rule box is what classifies them, and
  that is an SEC read.

**What the register adds that the SEC reads cannot find.** It catches
operating companies holding under 5%. Uber Technologies holds 19,553,911 RIVN
shares as of 2026-06-30, confirmed in Uber's own 13F-HR (accession
`0001552781-26-000415`, `infotable.xml`). That is 1.3% of Class A, below the
5% at which a schedule is due, so no filing on Rivian's side shows it. EDGAR
has no per-issuer index of 13F holdings, so the register is the only keyless
place this fact appears. Subtracting it closes the RIVN gap: 963,552,063 −
19,553,911 = **943,998,152**, against Capital IQ's ~945M, so **17.38%**
against 17.36%.

**How an operating company is told apart.** A holder in the register is
strategic when:

- its name matches a company in `company_tickers.json` (already read daily by
  `sources/sec.ts`), and
- that company's `submissions` record carries a SIC code outside 6000–6799
  (finance, insurance, holding and investment offices).

Uber is 7389 and Amazon is a retailer, so both are strategic. Berkshire
Hathaway (AAPL, 227.9M) is an insurer, SIC 6331, so it stays in float, which
is where finviz and Yahoo keep it. Managers and sovereign funds (Vanguard,
Norges Bank) match no listed operating company and stay in float. On TSLA,
CRCL, LOVE, AAPL, GOOGL and META, the register's top twelve contain no
operating company. RIVN is the only name here this rule changes.

**Recommendation: the hybrid.** Use the SEC reads for insiders and schedules,
and the Ownership tab's register for operating-company holders under 5%. The
register is already read and cached for six hours for the tab, so the hybrid
adds at most one `submissions` read, cached for a month, per operating company
it finds. The tab's insider rows cannot replace the Form 4 reads: they miss
lines, they stop at 50 rows, and they carry no CIK to join on. The register
also cannot replace the 13G reads.

The register's cap of twelve holders is a limit. A corporate holder ranked
thirteenth is missed. Asking Nasdaq for more rows was not tested.

## 1. Why there is no float to read

No keyless source publishes a float as a share count:

- Nasdaq publishes FINRA's short-interest figure but no float. This was
  already established in `domain/shareCount.ts`.
- `dei:EntityPublicFloat` on the 10-K cover is a **dollar** value of
  non-affiliate holdings at the end of the second fiscal quarter, and it can be
  up to sixteen months old. RIVN's is $14.3B as of 2025-06-30, read from
  `companyfacts`. Since then Rivian has issued about 300M shares, Volkswagen's
  among them. Dividing that dollar value by a price gives a share count that
  nobody published, which is exactly what `shareCount.ts` was written to stop
  doing. **It is not used.** At most it could later serve as a sanity bound
  (section 8).
- Fintel, finviz and Yahoo publish floats but are not ours to republish, and
  Fintel answers an automated read with `403`.

So the float has to be computed from the filings it is made of.

## 2. The filings, and the fields

All of these are read from EDGAR, keyless, under the SEC gate that is already
shared in `sources/sec.ts`.

| What | Where | Field | Cadence |
| --- | --- | --- | --- |
| The listed class's outstanding count | newest 10-Q/10-K cover, inline XBRL | `dei:EntityCommonStockSharesOutstanding` on the listed class (already read, `shareCount.ts`) | quarterly |
| The list of filings on the issuer | `data.sec.gov/submissions/CIK##########.json` | `form`, `filingDate`, `accessionNumber`, `primaryDocument` | per pass |
| Section 16 insiders: officers, directors, ≥10% owners | Forms 3/4/5 XML, `…/{acc}/{doc}.xml` (the primary document with its `xslF345X0n/` prefix removed) | `reportingOwner` (`rptOwnerCik`, `isDirector`, `isOfficer`, `isTenPercentOwner`); each `nonDerivativeTransaction`/`nonDerivativeHolding`: `securityTitle`, `sharesOwnedFollowingTransaction`, `directOrIndirectOwnership`, `natureOfOwnership` | within 2 business days of a trade |
| 5%+ holders, Dec 2024 onward | `SCHEDULE 13D`/`13G` XML, `…/{acc}/primary_doc.xml` | `filerCredentials/cik`, `designateRulePursuantThisScheduleFiled`, and per reporting person `reportingPersonBeneficiallyOwnedAggregateNumberOfShares`, `classPercent`, `typeOfReportingPerson` | 13D: 2 business days; 13G: 45 days after a quarter with a material change |
| 5%+ holders, before Dec 2024 | `SC 13D`/`SC 13G` HTML or text, plus `{acc}-index.htm` for the filer's CIK and name ("(Filed by)") | cover-page rows 9/11 (13G) or 11/13 (13D): aggregate amount, percent of class, the rule box ticked, type of reporting person | as above, older rules |
| The annual cross-check | `DEF 14A` | the beneficial-ownership table: which 5% holders, officers and directors the company says exist, as of its record date | yearly |

What the brief got wrong, checked against the filings:

- **"13D filers are strategic, 13G filers are passive."** This does not hold.
  Volkswagen (RIVN, 15.9%) files a **13G** under Rule 13d-1(c), and so do
  Global Oryx (RIVN, 9.0% in the proxy). Amazon (RIVN, 12.9%) files a 13G
  under 13d-1(**d**), the rule for holders who owned the stock before the IPO.
  All three are the strategic holders the vendors exclude, and none of them
  filed a 13D. The rule that separates them is the **box ticked on the 13G**:
  - 13d-1(b) is for qualified institutions: advisers, banks, insurers, funds
    (types `IA`, `BK`, `IC`, `IV`, `EP`, `BD`).
  - 13d-1(c) and 13d-1(d) are for everyone else.

  Fintel's knowledge base agrees with this split: float excludes "shares owned
  by strategic partners (ie, corporations, not financial institutions)" and
  "shares held by insiders", and "shares reported in a … 13G filing are
  generally considered trading shares".
  ([Fintel KB](https://fintelio.atlassian.net/wiki/spaces/KB/pages/968851457/How+is+float+calculated),
  read 6 Nov 2026. S&P DJI's float methodology PDF answered `403`.)
- **"The Form 4 amount is the holding."** This is only true per line. A
  Form 4 reports the post-trade amount only for the lines that traded. An
  indirect line (a trust, an LLC) keeps its last stated figure from whichever
  filing touched it. The holding is the newest figure for each
  (owner, security, direct/indirect, nature) line, summed across lines.
- **Old 13Gs are not dead.** Amazon's only 13G on RIVN is from February 2022.
  Under the old rules a 13G filer amended only when something changed, and
  nothing did. The 2026 proxy still lists Amazon at 162,086,884 shares. A cutoff
  by age would drop Rivian's second-largest strategic holder. The **proxy** is
  what says a pre-proxy schedule is still current (rule 4 in section 3).

## 3. The rules

`float = outstanding (listed class, cover) − Σ excluded holdings`. Each rule
below exists because of a case that was measured:

1. **A holder is a group of CIKs, not a name.** CIKs are linked when they file
   one joint Form 4 or one group schedule (VW AG + VW US-Holding). They are also
   linked when two filer names share their first two significant words.
   General Catalyst files Forms 4 as "General Catalyst Group VI, L.P." and its
   2026 exit 13G/A as "General Catalyst Group Management Holdings". Without
   that link, CRCL's float was 20M short.
2. **The newest statement for a holder wins.** If a Form 4 is within 45 days
   of a schedule, the Form 4 wins. It is specific to the class, and it counts
   issued shares that a schedule may disclaim. TSLA shows why: Musk's 13G/A
   (2026-06-17) states 699,580,882 and disclaims the 423,743,904 restricted
   shares of the 2025 award, which are under a voting agreement. His Form 4
   from the day before states 710,172,677 direct and 413,152,109 by trust,
   1,123,324,786 in all. Those shares are issued, outstanding and his.
   finviz's and Yahoo's 2.82B float is exactly outstanding minus the Form 4
   figure. Within one schedule the group's figure is the **largest** that any
   reporting person states, never their sum, because every member reports the
   same shares.
3. **Who is excluded:**
   - every Section 16 insider (officer, director, ≥10% owner), counting
     non-derivative lines in the listed class only;
   - every 13D filer;
   - every 13G filer under 13d-1(c) or (d);
   - every operating company in Nasdaq's 13F register (section 1a): a listed
     company with a SIC code outside 6000–6799, at its 13F figure.

   **Kept in float:** 13G under 13d-1(b), the passive institutions.
   Vanguard, BlackRock and Fidelity hold index and active positions that trade.
   Options, RSUs and warrants are excluded, because they are not outstanding
   shares. (Amazon's 162,086,884 includes a 3,723,050-share warrant. A schedule
   cannot be split into shares and rights unless its footnote says so. That
   costs 0.06 points on RIVN, and is listed as a risk.)
4. **A schedule filed before the latest proxy counts only if the proxy names
   the holder.** Tesla's 2011 13Gs (Abu Dhabi, VantagePoint, the early Musk
   filings) are not holdings today. Amazon's 2022 13G is, because the 2026
   proxy says so.
5. **A strategic holder's exit amendment** (a figure under 5%) counts its
   stated remainder for twelve months, and nothing after that. The holder is no
   longer obliged to report, so the figure only ages.
6. **An insider with no filing since the proxy, whom the proxy does not name,
   has left** and is not counted. (RIVN: Rose Marcario. AAPL: Chris Kondo.)
7. **Multi-class filers: a schedule's figure is not trusted for the listed
   class.** Under Rule 13d-3, a Class A 13G counts Class B shares that convert
   at will. Larry Page's Class A 13G/A states 389,051,160, and its footnote
   says the figure "comprises 389,051,160 shares of Class B Common Stock". None
   of those are in GOOGL's Class A outstanding. On a filer with an unlisted
   convertible class, a holder is counted from its Form 4 lines in the listed
   class. Where it has none, the count comes from the proxy's listed-class
   column, never from the schedule. As first measured, without this rule, GOOGL
   was 5,494.0M and 1.43%, against finviz's 1.34%. With the rule it is
   5,883.0M, and Page's Class A position is the shares he holds in Class A.
8. **Absent means absent** (section 6). A missing or failed input is never
   replaced by the outstanding count.

## 4. Measured

Short shares are FINRA's settled 2026-10-15 figure, the same on finviz and
Yahoo. Outstanding is the listed class on the newest cover. "Ours" is the
float after the rules above. finviz and Yahoo were read on 6 Nov 2026. Fintel
refused (`403`), so its RIVN figure is the owner's.

| Name | Outstanding (cover) | Our float | Short % float, ours | finviz float · % | Yahoo float · % | % of outstanding (today's tile) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| RIVN (Class A) | 1,455.70M | 963.55M (hybrid 944.00M) | **17.03%** (hybrid **17.38%**) | 950.54M · 17.26% | 956.86M · 14.31%¹ | 11.27% |
| AAPL | 14,532.18M | 14,523.30M | **0.91%** | 14.58B · 0.90% | 14.51B · 0.91% | 0.91% |
| GOOGL (Class A) | 5,888M² | 5,883.0M³ | **1.33%** | 5.85B · 1.34% | 10.95B⁴ · 1.33% | 1.33% |
| TSLA | 3,952.76M | 2,821.10M | **2.46%** | 2.82B · 2.46% | 2.82B · 1.96%¹ | 1.75% |
| META (Class A) | 2,214.47M | 2,212.66M | **1.28%** | 2.21B · 1.29% | 2.21B · 1.28% | 1.28% |
| CRCL (Class A, IPO Jun 2025) | 237.49M | 195.49M | **14.18%** | 193.35M · 14.34% | 207.91M · 12.16% | 11.67% |
| LOVE (small cap, ~$300M) | 14.42M | 11.58M | **27.56%** | 13.54M · 23.58% | 10.46M · 23.22%¹ | 22.12% |

¹ Yahoo's short % does not equal its own short shares over its own float
(RIVN: 164.11 / 956.86 = 17.2%, not 14.31%), so its percentage and its float
come from different reads. ² The cover states GOOGL in millions. ³ With rule 7.
Measured without it: 5,494.0M · 1.43%. ⁴ Yahoo's GOOGL float looks like
Class A plus Class C.

**How close we land.** Against finviz, our float is within 1.4% on RIVN,
AAPL, GOOGL, TSLA, META and CRCL, and within 0.25 points on short % for all
six. From the SEC reads alone, RIVN comes out at 17.0% against the
17.26–17.36% traders see. The remaining ~19M gap is Uber's 19,553,911 shares.
They appear only in the 13F register (section 1a), and with them RIVN is
944.0M and 17.38%.

**Where we differ, and why:**

- **RIVN.** Excluded: Volkswagen 209,769,645 (Form 4 2026-04-30; 13G/A
  2026-05-04, 13d-1(c)), Amazon 162,086,884 (13G 2022-02-02, 13d-1(d), named in
  the 2026 proxy), Global Oryx 113,934,082 (13G 2021-11-24, 13d-1(c), named in
  the proxy), and insiders 6,353,464 (Scaringe 3,513,316 Class A, plus ten
  more). Scaringe's 3,912,500 Class B are not Class A and are not subtracted.
- **TSLA.** Matches finviz exactly because of rule 2. Valor Management's 2011
  13G (4.9M) survives because the proxy contains "VALOR". That is a
  name-matching false positive worth 0.004 points (risk 3).
- **CRCL.** Excluded: IDG's Chuang Xi 17.36M (13d-1(d), 2026-08-11), Oak
  11.88M, Accel's 9.21M exit remainder (2025-11-13, inside twelve months), and
  insiders. Yahoo excludes less. finviz is within 1.1%.
- **LOVE.** The vendors disagree with each other by 3.1M shares, about 25% of
  the float. Our rules exclude Anson Funds (13D/A, an activist, 1.05M) and
  Senvest (13G 13d-1(c), a hedge fund, 1.03M). Kept in float, as finviz
  appears to, they give 13.65M and 23.4%, which is finviz's figure. Whether a
  hedge fund filing (c) or an activist filing 13D is "strategic" is decision 2
  in section 9.
- **AAPL and META.** The float is about equal to outstanding: Apple has no
  strategic holder, and Zuckerberg's control is in Class B. A float only
  matters for closely held names, and on those it changes the reading by 3–6
  points.

**URLs read**, for each name: `https://www.sec.gov/files/company_tickers.json`;
`https://data.sec.gov/submissions/CIK{cik}.json`;
`https://data.sec.gov/api/xbrl/companyfacts/CIK{cik}.json`; every 13D/13G as
`https://www.sec.gov/Archives/edgar/data/{cik}/{acc}/primary_doc.xml` or its
primary HTML plus `{acc-dashed}-index.htm`; every Form 3/4/5 since 2025-05-01
as `https://www.sec.gov/Archives/edgar/data/{cik}/{acc}/{doc}.xml`; the newest
DEF 14A; the newest 10-Q/10-K cover. Specific ones cited above:

- RIVN Volkswagen 13G/A: `edgar/data/1874178/000110465926054713/primary_doc.xml`
- Amazon 13G: `edgar/data/1874178/000119312522025835/d281527dsc13g.htm`
- RIVN proxy: `edgar/data/1874178/000187417826000023/rivn-20260427.htm`
- RIVN 10-Q cover: `edgar/data/1874178/000187417826000066/rivn-20260930.htm` (1,455,696,138 Class A; 3,912,500 Class B)
- Musk 13G/A: accession `0001104659-26-075203`
- Page 13G/A: accession `0001652044-23-000027`
- finviz `quote.ashx?t={T}`, Yahoo `quote/{T}/key-statistics/`; Fintel `ss/us/RIVN` answered `403`.

CIKs: RIVN 1874178, AAPL 320193, GOOGL 1652044, TSLA 1318605, META 1326801,
CRCL 1876042, LOVE 1701758.

## 5. Cost, and where it runs

| Name | Forms 3/4/5 since 2025-05-01 | Schedules, all time | Reads, cold | New filings, last 90 days |
| --- | ---: | ---: | ---: | ---: |
| RIVN | 101 | 20 | 139 + proxy | 13 |
| AAPL | 73 | 91 | 256 + proxy | 27 |
| GOOGL | 279 | 72 | 420 + proxy | 38 |
| TSLA | 41 | 78 | 195 + proxy | 2 |
| META | 303 | 51 | 406 + proxy | 32 |
| CRCL | 243 | 13 | 259 + proxy | 33 |
| LOVE | 47 | 84 | 199 + proxy | 1 |

- **Not on drawer open.** At the gate's five a second, a cold name takes 30–85
  seconds, and a proxy is about 1 MB of HTML.
- **Warmed and stored, like the screener's columns.** The population is the
  same: listings over $2B (2,013 names), plus any name opened in a terminal,
  which is promoted the way `/api/bars` promotes a symbol into the price
  store's fast tier.
- **Cold backfill.** About 2,013 × ~250 ≈ 500k requests. At two a second (the
  warmer's share, leaving room for the Earnings and profile reads), that is
  about three days, once. Two cuts bring it to roughly a third:
  - read a pre-proxy schedule's document only when its filer, named in
    `-index.htm` at one small read, is named in the proxy;
  - narrow the Form 4 window to thirteen months, one Form 5 cycle.
- **Steady state.** One `submissions` read per name per day, which the profile
  and share-count reads already make and cache. Add the new filings: measured
  at 0.01–0.42 a day per name, so roughly 2,013 + ~500 reads a day, under
  fifteen minutes at two a second.
- **Cache lifetimes.**
  - A filed document never changes, so each document's reduction is held
    permanently: a holder line, or a schedule's group figure.
  - The float per name is recomputed when its filing list changes, and at
    least daily.
  - The edge holds `/api/company` as it does today. The float moves only when
    a filing lands, so the existing TTLs are already shorter than the figure's
    own pace.
- **Stored.**
  - Per filer, one `floatHolders/{cik}` document: the holder ledger, with each
    group's newest statement, its source accession, and the cursor
    (`filingDate` and accession of the newest filing read). About 1–3 KB.
  - One packed `floatLatest` document for serving:
    `ticker|float|asOf|excluded|holders` per row, about 50 bytes a row, about
    100 KB for 2,013 rows.
  - Same store, same driver choice and same memory-in-production rule as the
    screener's columns. Memory is the working copy, and the database is the
    backup.
- **The SEC gate.** No new host. `www.sec.gov` and `data.sec.gov` share
  `sources/sec.ts`'s gate at five a second, half the SEC's ten. The warmer takes
  at most two of those five, the way the column warmer takes a share of
  Nasdaq's.

## 6. On screen

**The Positioning tile** when a float is known (RIVN):

> **Short % of float** 17.4%
> 164.1M short · float 944.0M, from SEC filings and 13F reports as of Nov 6 · settled Oct 15
> 11.3% of shares outstanding

The float's own provenance line is required. It is our reduction, not a
published figure, so it says so and gives its date. The date is the newest
filing it read. Hovering or tapping lists the excluded holders (Volkswagen
209.8M, Amazon 162.1M, Global Oryx 113.9M, Uber 19.6M, insiders 6.4M), each with its form
and date. A reader can check those against Fintel, and that is the point of
showing them.

**When there is no float, the tile says so in words.** It never falls back
silently to another denominator. It keeps today's label, "Short % of shares
outstanding", which is a different, correctly labelled figure, and adds one
line explaining why:

- **Fund** (ETF, closed-end fund): no float, since nobody holds a fund
  strategically. The check is already absent for funds.
- **Foreign private issuer** (20-F/40-F filers, ADRs): they are exempt from
  Section 16, so there are no Forms 3/4/5 and no insider holdings. "No float:
  foreign filers report no insider holdings."
- **Not yet read**: a name outside the warmed set, opened for the first time.
  "Float being read from SEC filings" until its pass completes, then the
  figure.
- **A read failed** (the gate's 403, a timeout): `partial: ['float']`. It is
  never stored as "no float". The ledger keeps its last good state, and its
  date says how old that is.
- **Before the first proxy** (a recent IPO): the float is computed from Forms
  3 and schedules. Rules 4 and 6 need a proxy, so they are skipped, and the
  line says "no proxy yet".

**The Signal Read check** (`domain/checks.ts` `shortInterestCheck`) reads
`percentOfFloat` when present, and otherwise `percentOfShares`, with the
detail saying which. The detail already names its denominator ("…% of
shares short"), so it becomes "17.0% of float short · …" or "11.3% of shares
out short · …".

- **Recommendation: the thresholds stay as they are, 10%, or 5% with growth of
  20% or more.** The conventions traders use (finviz's screen, the "high short
  interest" lists) are stated in percent of float. Today's thresholds were
  borrowed from that convention and applied to a larger denominator, so on
  closely held names they read low.
- On the seven names here, moving to float changes no verdict: RIVN, CRCL and
  LOVE were already over 10%, and the rest are under 5%. It would change names
  between roughly 7% and 10% of shares outstanding with a large strategic
  holder.

**The wire.** `ApiShortInterest` gains
`percentOfFloat?: number` and `float?: { shares: number; asOf: string;
excluded: { name: string; shares: number; form: string; filed: string }[] }`.
Each is optional, and absent when there is none.

## 7. Layering

```
routes/api/company/…           unchanged: snapshot composition reads the float
  lib/server/market.ts           joins float into shortInterest (percentOfFloat)
  lib/server/float.ts            the warmer: population, ledger per filer, cursor,
                                 backup load/save; settled apart from everything else
    lib/server/sources/sec.ts    + ownershipFilings(cik, since), form345(cik, acc),
                                   schedule(cik, acc), proxyOwners(cik, acc) —
                                   all through the existing gate, reductions cached
      lib/server/ownershipXml.ts the Form 4 and 13D/G XML and legacy cover-page
                                 parsers, without a DOM (as xbrl.ts reads XBRL)
        lib/domain/shareFloat.ts pure: holder linking, rules 1–8, the reduction,
                                 the sentence and the absent reasons
        lib/domain/floatStore.ts the packed row and the ledger document
```

Vitest cases for `domain/shareFloat.ts`, each from a filing measured here, as
fixtures in `domain/fixtures/`:

- **RIVN**: VW's Form 4 and its 13G/A collapse to one holder; Amazon's 2022 13G
  counts because the proxy names it; Oryx's group figure is the maximum, not a
  sum; Scaringe's Class B is not subtracted from Class A. Expect 963,552,063,
  then 943,998,152 once Uber (a register holder, SIC 7389) is subtracted.
- **Register classification**: Uber and Amazon are operating companies;
  Berkshire (SIC 6331) and Norges Bank are not. A holder already counted from
  a schedule (Amazon) is counted once, joined by CIK.
- **TSLA**: a Form 4 within 45 days beats the 13G that disclaims the award
  (1,123,324,786, not 699,580,882); 2011 13Gs not named in the proxy drop out.
- **GOOGL**: a Class A 13G made of convertible Class B subtracts nothing from
  Class A.
- **CRCL**: General Catalyst's Form 4 group is linked by name to its later 13G/A
  of zero; the exit remainder counts inside twelve months and not after.
- **LOVE**: a 13D and a 13d-1(c) filer are excluded, and a 13d-1(b) adviser is
  kept (or as decision 2 sets).
- **Per-line latest**: an indirect trust line from an older Form 4 survives a
  newer Form 4 that only touches the direct line.
- **Absent**: a foreign filer (no Forms 3/4/5) gives `absent: 'no-insiders'`, a
  fund gives `absent: 'fund'`, and a failed read is `partial`, never absent.
- **Joint filings**: a Form 4 with three reporting owners is one set of lines,
  not three.
- Server tests, as in `sec.test.ts`: the legacy cover-page parser on the Amazon
  and Page documents (rows 9/11, the ticked rule box).

## 8. Risks

1. **It is our judgment, written as rules.** Capital IQ has analysts. Where
   the classification is genuinely contested (LOVE's hedge funds), we land
   wherever our rule puts us, and that can be several points from a vendor. The
   tile's holder list makes this visible rather than hiding it.
2. **Legacy schedules are HTML and text.** The cover-page parser handled every
   pre-2024 schedule on the seven names, but it is regexes over prose. Names
   were unreliable until they were read from `-index.htm` instead. Schedules
   from December 2024 onward are structured XML, so this risk shrinks every
   year.
3. **Holder linking by name.** It is needed for General Catalyst. It gives one
   known false positive (Valor on TSLA, 0.004 points). Fix it by linking only
   when one side is an exit amendment, or by requiring the proxy to name both.
4. **Stock splits.** A pre-split schedule that the proxy still names would be
   subtracted at its pre-split count. The mitigation is to take the proxy's own
   figure for such a holder, which means parsing the proxy table's numbers, not
   only its names. That is not measured here.
5. **Rights inside schedule figures.** Warrants, options and convertibles are
   counted in a schedule's beneficial ownership (Amazon's 3.7M warrant). Small
   on the names read, but they bias the float down.
6. **Freshness.** Insiders are current to two days. 13G holders can be up to a
   quarter and 45 days behind, and a pre-2024 13G holder only as current as the
   proxy. The label's date is the newest filing read, not a promise that every
   holder is that fresh.
7. **Cost.** A three-day backfill against the SEC, and a ledger per filer. Any
   bug in the incremental reduction is invisible until a full re-read, so a
   weekly full recompute from the stored reductions (no network) is worth
   building in.
8. **The sanity bound not built.** `EntityPublicFloat`, in dollars over the
   Q2-end close, gives a ratio of float to outstanding that is up to sixteen
   months old. A float that moved more than about 25 points from it, with no
   new filing to explain the move, could be flagged in the log. It is not
   measured here.

**The honest label:** "Short % of float · float 944.0M, Meridian's reduction
of SEC filings (Forms 3/4/5, 13D/G, proxy, 13F) as of Nov 6". The word "float"
alone would imply a published figure.

## 9. Decisions for the owner

1. **Build it as the hybrid**: SEC reads for insiders and schedules, plus
   the operating companies in the 13F register the Ownership tab already reads
   (section 1a). Run it as a warmer over the screener's $2B population plus
   names opened, stored like the screener's columns, with about a three-day
   first backfill? *(Recommended.)* The alternative is to keep "% of shares
   outstanding". On-demand reads per drawer are not viable at 30–85 seconds.
2. **Hedge funds and activists.** Should a 13D filer, or a 13d-1(c) filer
   whose type is an adviser or a fund (LOVE's Anson and Senvest), be excluded
   from float (strict, measured: LOVE 27.6%) or kept in it? Keeping only the
   (c) fund gives 12.60M and 25.3%. Keeping both gives 13.65M and 23.4%, which
   is finviz's figure. Corporates (VW, Amazon, Oryx), founders, VC and private
   equity under 13d-1(d), and Section 16 insiders are excluded either way.
   *(Recommended: keep advisers and funds that file (c) in float; exclude 13D
   filers.)*
3. **The check moves to float with thresholds unchanged** (10%, or 5% with 20%
   growth), reading shares outstanding, labelled as such, where there is no
   float? *(Recommended.)*
4. **The tile with no float** shows "% of shares outstanding" under that label,
   with a line saying why there is no float *(recommended)*, or a dash.
