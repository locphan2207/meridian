# Politicians tab: feasibility and implementation

Status: **issue #126; the owner decided section 11 on 1 November 2026, and phase 1
(the House PTR reader and parser) is built.** Every number below was measured
against the live upstreams on **1 November 2026** from a cloud container, unless
the line says it is an estimate. The House figures are not a sample: all 962
Periodic Transaction Reports (PTRs) the Clerk lists for 2025 and 2026 were
downloaded and read, plus 15 annual reports. The Senate half is **not
measured**: the agreement step was not performed, for the reason in section 3,
and that is the first decision the owner has to make.

The same write-up as a page: https://claude.ai/artifact/UkCmMjmsZwnXf3VKPZoiEC
(private until shared from its Share menu).

## In plain language

The House half can be built, and the trade rows can be read reliably. Every
PTR a member filed electronically has a text layer laid out by one generator;
read by position, 11,312 of 11,313 trade rows across 840 filings came out with
asset, type, dates, amount band and owner, and each filing carries its own
check on how many rows it should have. The paper filings are scanned images
and, as the issue already decided, are listed with a link and never
transcribed.

The catch is where the paper is. By filings it is small, **122 of 962 (12.7%)**.
By trades it is not: paper filings average seven pages to an electronic one's
2.6, and two members, Ro Khanna (621 pages in 21 filings) and Michael McCaul
(92 pages in 19), file almost all of it. Counting rows on sample pages puts
paper at **roughly half of all House trades** (an estimate; section 2). A feed
built from the electronic filings is complete for 127 of the 144 people who
filed a PTR, and silent on the trading of the two most active ones, other than
"21 filings on paper". The page has to say that, and the ranking of most active
members cannot be computed from rows.

The Senate can probably be read the same way from its electronic HTML, but
reading it means our server agreeing, on every session, to the prohibitions in
the Ethics in Government Act. That is the operator's legal attestation, not
code's, so it waits for the owner.

**Recommendation: go, House first, Senate behind the owner's decision.**
About three weeks of work in six pull requests (section 10).

---

## 1. What was measured, and how

| Upstream | What was read | Result |
| --- | --- | --- |
| House Clerk, yearly index | `2025FD.zip` (107,200 B), `2026FD.zip` (65,139 B) | 200, XML + TXT, 2,968 and 1,822 filings |
| House Clerk, PTR PDFs | all 962 PTRs listed for 2025–26, one at a time | 962 × 200, mean 95 KB, mean 0.19 s, no refusal |
| House Clerk, annual PDFs | 15 annual reports (10 electronic, 5 paper) | 15 × 200 |
| House Ethics, instruction guide | 2025 FD Instruction Guide (published 8 July 2026), 161 pages | quoted in section 5 |
| Senate eFD | `/search/` (→ `/search/home/`), terms page | 200, `csrftoken` cookie, form token |
| Senate eFD | agreement POST and the search JSON | **not performed** (section 3) |
| House Clerk, `MemberData.xml` | current members, published 1 October 2026 | 441 seats, 2 vacant, bioguide IDs |
| Senate, `senators_cfm.xml` | current senators | 100, bioguide IDs |
| `unitedstates/congress-legislators` | `legislators-current.json`, `-historical.json` | 539 and 12,231 people |
| bioguide.congress.gov | `/`, `/search/bio/…` | **403** to a plain GET from here |
| Wikidata (P1157 → P18) | one SPARQL query for 144 bioguide IDs | 144 entities, 144 portraits, 0.56 s |
| SEC `company_tickers.json` | the map `sources/sec.ts` already reads | 200 |
| congress.gov API, GovInfo API | unauthenticated GET | 403 / 401 `API_KEY_MISSING` |

The PDFs were read two ways: `pdftotext` for a yes/no on the text layer, and
`pdfjs-dist` 4.10.38 (the Node build) for the rows, because it gives each
string with its page and x/y position and runs in our server without a
native binary. The probe scripts live outside the repository.

## 2. The House

### The index

`https://disclosures-clerk.house.gov/public_disc/financial-pdfs/{YEAR}FD.zip`
holds `{YEAR}FD.xml` and a tab-separated twin. One `<Member>` per filing:
`Prefix`, `Last`, `First`, `Suffix`, `FilingType`, `StateDst` (`CA31`, `AK00`),
`Year`, `FilingDate` (`M/D/YYYY`), `DocID`. **`Year` is the reporting year, not
the filing year**: the annual reports filed in May 2026 for calendar 2025 are
in `2025FD.zip`, and five PTRs filed in January 2026 for December trades are
too. So the ingest reads the current and the previous year's index.

| `FilingType` | 2025 index | 2026 index | Read? |
| --- | ---: | ---: | --- |
| `P` periodic transaction report | 515 | 447 | **yes** |
| `O` annual report (filed May of the next year) | 432 | 0 | **yes**, Schedule A |
| `A` amendment to an annual report | 128 | 46 | yes, replaces the annual |
| `C` candidate report | 927 | 879 | no |
| `X` extension, `D`, `T` termination, `W`, `E`, `G`, `H`, `B` | 966 | 450 | no |

The index file is regenerated about daily (`Last-Modified: Fri, 30 Oct 2026
13:00:29 GMT`, `max-age=31674`) and answers an `ETag`, so a run that finds
nothing new costs one conditional GET. (Phase 2 found the server answers `304`
to `If-Modified-Since` and a full body to `If-None-Match`, so the ingest sends
both.) The newest PTR on 1 November was filed
29 October and was in the 30 October file: about a day from filing to index.

**Volume.** 962 PTRs in 22 months, **1.4 a calendar day**, at most 7 on one
day; 94% of 2026's on weekdays. 145 distinct (name, seat) pairs filed one, which is 144
people. Annual reports arrive in a spike around 15 May (432 in 2026).

### Electronic versus paper, the whole population

| | filings | pages | text layer |
| --- | ---: | ---: | --- |
| `DocID` 8 digits, `200xxxxx` | 840 (87.3%) | 2,211 | **840 of 840** |
| `DocID` 7 digits, `822xxxx` / `911xxxx` | 122 (12.7%) | 862 | **0 of 122** |

**The `DocID` predicts it exactly**, 962 of 962: eight digits starting `200`
is the electronic filing system (producer `EO.Pdf 21.3.18.0`), seven digits is
a scan (several carry `OmniPage CSDK 22` as producer, with no text). The
annual reports follow the same rule with their own ranges: `100xxxxx` is
electronic (402 of 432, 93%), `911xxxx` is paper (30), and the 10 + 5 sampled
read text and image respectively.

**Who files on paper.** 17 members, 14 of them only on paper:

| member | paper PTRs | pages |
| --- | ---: | ---: |
| Ro Khanna (CA17) | 21 | 621 |
| Michael McCaul (TX10) | 19 | 92 |
| Diana Harshbarger (TN01) | 17 | 32 |
| Tony Wied (WI08) | 14 | 25 |
| Hal Rogers (KY05) | 20 | 24 |
| Chuck Fleischmann (TN03) | 9 | 23 |
| eleven others | 22 | 45 |

**Paper by trades, an estimate.** Rows on a scanned page were counted by eye
on three rendered pages: about 15 on a Khanna page, about 30 on a McCaul page,
about 6 on a Rogers page. That puts Khanna near 9,300 rows, McCaul near 2,300
and the rest near 900: **about 12,500 paper rows against 11,313 electronic**,
so roughly half of House trades, nearly all from two people. Treat it as a
range (10,000–14,000); the only way to make it exact is to transcribe, which
the issue has ruled out.

### Reading an electronic PTR

Every electronic PTR is one template: a filer block (`Name`, `Status` — Member
or Former Member — `State/District`), then a table with the columns **ID,
Owner, Asset, Transaction Type, Date, Notification Date, Amount, Cap. Gains >
$200?**, then each row's sub-lines: `Filing Status: New | Amended | Deleted`,
`Subholding Of: …`, `Description: …`, `Comments: …`, `Location: …`.

Two properties decide the parser:

- **Read by position, not by line.** The header words (`Owner`, `Asset`,
  `Transaction`, `Notification`, `Amount`, `Cap.`) give each page's column x;
  a row is anchored on its transaction type at the type column, and every
  string between that anchor and the row's `Filing Status` line belongs to
  it by column. A text-layout parser was tried first and found 574 of 657 rows
  in a 50-filing sample, because a long asset name abuts the type column
  ("Procter & Gamble Company (PG) [ST] S"). The positional parser found 657
  of 657 on the same sample.
- **The filing checks itself.** Every row has exactly one `Filing Status`
  line, so the count of those lines is how many rows the filing should yield.
  A filing whose rows do not equal it is stored as partly read, not as read.

The small-caps headings come out with their lower-case letters missing
(`F S : New` for "Filing Status: New"), so labels are matched on their
capitals and the colon, which is stable across all 840.

**Results over all 840 electronic PTRs** (11,313 `Filing Status` lines):

| field | read | note |
| --- | ---: | --- |
| rows found | **11,312 (99.99%)** | one row missing in one 53-row filing, which the self-check flags |
| type | 11,312 | `P` 5,623, `S` 3,770, `S (partial)` 1,851, `E` 68 |
| transaction and notification dates | 11,312 (100%) | |
| amount, one of the 11 bands | **11,296 (99.86%)** | the other 16 are exact dollar figures the filer typed (`$823.45`); stored as filed |
| owner | 11,312 | blank 5,981 (52.9%), `SP` 2,977, `JT` 1,750, `DC` 604 |
| asset type code (`[ST]`…) | 11,312 | `ST` 9,890, `GS` 830, `OT` 230, `CS` 103, `HN` 66, `OI` 53, `OP` 51, `CT` 38, others 52 |
| ticker in parentheses | 10,014 (88.5%) | **99.9% of `[ST]` rows**; the rest are bonds, funds, crypto and private holdings |
| rows cut by a page break | 138 (1.2%) | stitched to the previous page's last row; without it 133 lost their ticker |
| cap. gains > $200 | **0** | a vector checkbox, not text; not read (and not needed by the design) |

Rows per filing: median 3, mean 13.5, maximum 722 (Gilbert Cisneros,
20030891). Parsing all 840 took 12.6 s of CPU.

**What breaks, and how often:**

- **Page breaks**, above: fixed in the probe, needs a fixture per shape.
- **Multi-line comments.** A `Comments:` block that wraps leaks its second
  line into the asset column ("stock, company-specific holdings into passive
  ETFs…"); 2 rows. Rule: once a labelled sub-line starts, its continuation
  lines belong to it.
- **Location lines** (`Location: US`) occasionally precede a fund name in the
  asset column; 1 row seen. Same rule.
- **Option descriptions** sit in `Description:` ("Call options; Strike price
  $240; Expires 12/19/2025") with the underlying's ticker and `[OP]` on the
  asset line. 51 rows; the description is kept as text, never parsed into a
  strike.
- **Filer errors, kept as filed**: notification date before trade date on 43
  rows; filing date before trade date on 6. Flagged on the row, never
  corrected.

**Filed after.** Filing date (from the index) minus trade date: median 28
days, 90th percentile 65; **1,696 rows (15.0%) were filed more than 45 days
after the trade**. The STOCK Act's limit is 30 days from notification and no
later than 45 days from the transaction, so "filed after" against 45 is the
right measure, and the trade date is what it counts from.

### Amendments

A PTR amendment is **not** an index type: it is a new `P` filing whose rows
say `Filing Status: Amended` or `Deleted`. 26 of 11,313 rows (0.23%), in 19
filings. Those 26 rows, and only those, print a transaction ID in the ID
column (`2000115357`); an original row never prints its own, so **the ID
cannot join an amendment to what it amends**.

Matching on member + trade date + asset name found exactly one earlier row for
13 of the 26 (10 amended, 3 deleted), none with two candidates, and no
candidate for 13 whose originals were filed before 2025 (Kathy Manning's
January 2024 hedge-fund sales, for one). So:

- an `Amended` row with exactly one match **replaces** it, and the row says
  "amended in {filing}";
- a `Deleted` row with exactly one match **hides** it, and the original filing
  still lists it struck through on the member page;
- no match, or more than one: the amending row is shown as its own row,
  marked amended, and nothing is guessed away.

Annual-report amendments are the index's `A` type and replace the annual for
that member and year outright.

### Annual reports (Schedule A, the holdings)

Electronic annuals read cleanly with the same generator: Schedule A columns
are **Asset, Owner, Value of Asset, Income Type(s), Income, Tx. > $1,000?**,
with `Description:` and `Location:` sub-lines. Across the 10 sampled
electronic annuals, 311 assets: `EF` 63, `ST` 46, `MF` 39, `BA` 35, `OL` 32,
`RP` 21, `OT` 17, `HE` 10, `OP` 7, and 12 other codes. At least 110 (35%)
carry a ticker on the same line; about half are listed securities at all. So
the Holdings view is mostly funds, bank accounts and real estate, and the
listed half is what links to the terminal. The value bands differ from the
PTR's (they start at "None (or less than $1,001)") and get their own table in
`domain/`.

Schedule B of the annual repeats the year's transactions; it is not read,
because the PTRs are the authoritative and earlier record of each trade.

*2026-11-01, phase 5a, measured on every annual in the 2025 index:* 560
filings typed `O` or `A` — 526 electronic (`100xxxxx`, all with a text
layer) and 34 paper (`911xxxx`), the DocID rule holding 560 of 560. The PDF
is `public_disc/financial-pdfs/{YEAR}/{DocID}.pdf` (the PTR path answers
404 for them); median 114 KB and 5 pages, largest 1.0 MB and 125 pages. **100
of the 124 electronic `A`s are not annual amendments** but candidates'
amended reports (`Period Covered:` in the header, status "Congressional
Candidate"); the other 24 are complete reports filed again, each listing the
whole Schedule A, so an amendment replaces the original and the last one
filed wins. Over the 425 electronic annuals and annual amendments
(`domain/houseAnnual.ts`): **19,811 assets**, 417 reports with a table and 8
"None disclosed."; median 25 assets, the largest 643 (Gilbert Cisneros); 439
page breaks cut a row, all stitched. Value: 19,566 (98.8%) one of Schedule A's
steps — which are **thirteen**: where the paragraph above has one "None (or
less than $1,001)", the report prints `None` (1,869) and `$1 - $1,000` (472)
as two; the rest are
`Undetermined` (229) or an exact figure (16), kept as filed. Owner: blank
11,100, `SP` 4,888, `JT` 2,823, `DC` 1,002. Asset type: every row (`ST`
6,269, `MF` 4,338, `EF` 3,518, `BA` 1,668, …, with `5F`/`5P` among 46
codes); ticker in parentheses on 12,906 rows and 6,264 of 6,269 `[ST]`.
15,918 rows sit in an account (`Account ⇒ Asset`); 3,729 carry
`Description:`, 1,461 `Location:`, 199 `Comments:`. **The report prints no
row count**, so the check is a second reading: every asset has one value
cell, counted from the Value column alone, against rows anchored on the
Asset column — they agree on all 417 tables, and no row was flagged unread.
A drain of the memory driver on 1 November (18 runs: 7 of PTR backfill, then
annuals) stored the latest report of 427 of the 429 current members with
one in the index — 396 electronic (373 originals, 23 amendments) and 31 on
paper as links — with 18,311 assets, none partial or unread; Nancy Pelosi's
2025 report holds 68. The largest member document, Cisneros's, is 94 KB
packed (9% of the ceiling), so holdings live on `congressMembers/{bioguide}`.
They are kept two years after the report's filing date, not six months: the
latest annual is up to fifteen months old when the next arrives.

### Access

No key, no cookie, no agreement page. Plain GETs; the server sends
`Cache-Control: max-age=301183` on a PDF, which never changes once filed. 1,057
requests in sequence over a few minutes met no throttling. A gate of two in
flight and two starts a second (section 8) keeps it that way.

## 3. The Senate

### What was measured

`GET https://efdsearch.senate.gov/search/` redirects to `/search/home/` and
answers 200 with a `csrftoken` cookie and a form, `agreement_form`, holding a
checkbox `prohibition_agreement=1` and a hidden `csrfmiddlewaretoken`. Ticking
the box submits the form. There is no `robots.txt` (it answers the site's 404
page). The page says reports are available from 2012 and that "Senator reports
are available for six years from the date a Senator ceases to be a Member of
Congress".

The terms, verbatim:

> You must agree to the following to be able to search reports.
>
> Title 1 of the Ethics in Government Act of 1978, as amended, 5 U.S.C. app.
> § 105(c), states that:
>
> It shall be unlawful for any person to obtain or use a report:
> for any unlawful purpose;
> for any commercial purpose, other than by news and communications media for
> dissemination to the general public;
> for determining or establishing the credit rating of any individual; or
> for use, directly or indirectly, in the solicitation of money for any
> political, charitable, or other purpose.
>
> The Attorney General may bring a civil action against any person who obtains
> or uses a report for any purpose prohibited in paragraph (1) of this
> subsection. The court in which such action is brought may assess against such
> person a penalty in any amount not to exceed $10,000. […]
>
> I understand the prohibitions on obtaining and use of financial disclosure
> reports.

The citation is the pre-2022 one; the section is now **5 U.S.C. § 13107(c)**,
same words. Nothing on the page addresses automated access either way.

### What was not measured, and why

The agreement POST, the search endpoint (`/search/report/data/`), the PTR HTML
pages (`/search/view/ptr/{uuid}/`) and the share of paper filings were **not
tried**. Posting the agreement is an attestation that "I understand the
prohibitions", made by whoever runs the server, every time a session starts.
This session's safety controls declined to make that attestation on the
owner's behalf, and that is the right call: it is the owner's to give. So every
Senate figure in this document is either quoted from the page or marked as an
assumption.

What is publicly known about the site, unverified here: it is a Django
application; after the agreement the session cookie lets a POST to
`/search/report/data/` with an `X-CSRFToken` header return DataTables JSON
(`data` rows of name, office, report link, date); electronic PTRs are HTML
tables; paper PTRs are `/search/view/paper/{uuid}/` pages of GIF images, one
per page. If that holds, the Senate parser is an HTML table reader, simpler
than the House's, and its paper filings are handled exactly as the House's.

**To finish the measurement** once the owner decides: half a day, the same
probe as the House's (a month of PTRs, the HTML parse, the paper share), and
this section rewritten with numbers.

### Production result (2026-11-04)

A temporary endpoint (PR #135, since removed) made the three requests once
from the production VM at about 04:15 UTC, with a truthful User-Agent
(`secUserAgent()`, "Meridian (https://meridianstock.app)"):

1. `GET /search/` → 302 to `/search/home/`, 111 ms.
2. `GET /search/home/` → 200, the terms page, 118 ms.
3. `POST /search/home/` (the agreement, `prohibition_agreement=1` plus the CSRF
   token) → **403, Akamai "Access Denied"**, 52 ms.

So the eFD site's Akamai front refuses the agreement POST from the production
address too, as it did from a cloud container on 2026-11-01. Getting past it
would mean posing as a browser, which this project declines (as with
`charting.nasdaq.com`). **Outcome (owner): the Politicians tab stays
House-only. Phase 6, the Senate, is not built.** The owner agreed to the eFD
terms on Meridian's behalf; that consent stays on record if the site ever lets
an identified client through.

### Do the terms allow our use?

This applies to **both chambers**: § 13107(c) covers every report filed under
the chapter, the House's included, even though the Clerk's site asks for no
agreement. Plainly, and not as legal advice:

- **Unlawful purpose, credit rating, solicitation**: none applies. Meridian
  shows the filings; it rates no one and asks no one for money.
- **Commercial purpose**: Meridian is free, has one tier, sells nothing and
  carries no advertising (CLAUDE.md, Billing). Showing public filings to the
  public for free is not obviously commercial, and the exception for "news and
  communications media for dissemination to the general public" is close to
  what the tab does. The exposure is the **dormant billing machinery**: if a
  paid tier is ever switched on, this data must not be behind it, and the
  owner should take advice before Meridian earns anything while showing it.
  The recommendation is that `politicians` never joins `PRO_FEATURES`, and the
  docblock of `domain/congress.ts` says why.

**The page should carry, under the feed and on every member page:**

> From the Periodic Transaction Reports and Financial Disclosure Reports filed
> with the Clerk of the U.S. House of Representatives and the Secretary of the
> Senate. Amounts are the ranges the filer ticked. Federal law (5 U.S.C.
> § 13107(c)) prohibits using these reports for any unlawful or commercial
> purpose other than news dissemination to the general public, to determine
> anyone's credit rating, or to solicit money.

## 4. Alternatives

None that is keyless and authoritative.

- **The House Clerk** publishes the index (XML) and the PDFs; there is no
  machine-readable transaction feed beyond them. Its member search
  (`/FinancialDisclosure/ViewMemberSearchResult`) answers 405 to a GET and
  returns the same PDF links.
- **congress.gov API** (403, `API_KEY_MISSING`) needs a key and carries
  members, bills and votes, not financial disclosures.
- **GovInfo API** (401, `API_KEY_MISSING`) needs a key and has no disclosure
  collection.
- **Third-party aggregators** (Capitol Trades, Quiver, the "stock watcher"
  datasets) transcribe the same PDFs, paper included. Reading them would put a
  third party's transcription where the filing is, which the
  publisher-is-the-source rule forbids. Not an option.

## 5. Owner codes

The 2025 instruction guide, page 15, "Column by column instructions for PTR
disclosure":

> **SP/DC/JT Column** — You **may** indicate that a transaction involves an
> asset that is held by your spouse or dependent children or is jointly held,
> by including an "SP" for spouse, "DC" for dependent children, or "JT" for
> jointly held property. If you use these distinctions on your FD, use them on
> your PTR.

Schedule B (page 54) is firmer about the duty and as loose about the label:
"disclose information regarding the transactions of your spouse or dependent
children to the same extent you disclose your own. You may, but are not
required to, indicate that a transaction involves an asset that is held by your
spouse or dependent children…".

So **a blank owner column does not mean "Self"**. It means the filer did not
use the optional label: the asset may be the member's own, or a spouse's or
child's that was simply not marked. 52.9% of rows are blank. "Self" would be
an inference printed as a fact, which design rule 2 forbids; "Undisclosed"
suggests something was withheld, which the form does not require.

**Recommendation: "Not stated"** in the Trade column (and an absent `owner`
on the wire). The column's header tooltip says the form makes the label
optional. Spouse, Child and Joint stay as designed. The 11-step amount bar is
unaffected; the `Spouse/DC Over $1,000,000` band is the 11th and appeared on
10 rows.

## 6. Members

| need | source | why |
| --- | --- | --- |
| current House: name, party, state, district, bioguide | Clerk `MemberData.xml` | the Clerk publishes it; 441 seats, published 1 Oct 2026 |
| current Senate: the same | `senate.gov/…/senators_cfm.xml` | the Senate publishes it; 100 rows with `bioguide_id` |
| former members | `unitedstates/congress-legislators` | nothing official is keyless and machine-readable |
| portrait | Wikidata P1157 → P18, bytes from Commons | 144 of 144 PTR filers have one |

**Both chambers publish their current members with bioguide IDs**, so the
authoritative-source rule picks them, and the bioguide ID is the member key
everywhere. **bioguide.congress.gov** answered 403 to a plain GET from here, as
the issue saw, and is not needed.

**Former members** are the gap: Kathy Manning (filed as "Former Member" in
2025) is in neither current list. The congress-legislators dataset (public
domain, community-maintained, `legislators-historical.json` 13.5 MB with
12,231 people, last change 24 September 2026) carries bioguide IDs, party and
every term. The trade-off, said on the page's colophon rather than hidden: a
volunteer project can lag an election by days, so it is read **only** for
people the chambers' own lists no longer carry.

**Matching a House filing to a member.** The index gives last name, first name
and `StateDst`. Match on `StateDst` plus normalised last name against the
Clerk's list, then against the dataset's House terms since 2023: **145 of 145
(name, seat) pairs matched, 138 from the Clerk's list and 7 from the dataset,
none ambiguous.** A miss is stored with the name as filed and no member page,
and counted in the ingest report. The Senate's report rows carry first and
last name and office; the same match runs on state and last name.

**Portraits.** One SPARQL query for all 144 bioguide IDs took 0.56 s and found
144 entities, all with P18; two have more than one image, so the choice of
statement follows `domain/profile.ts`'s ranking. `/api/politicians/[member]/portrait`
reads the file through `sources/commons.ts` exactly as `/api/logo` does,
keyed by bioguide ID, never by file name. Official House and Senate portraits
on Commons are generally US-government works; the page credits Wikimedia
Commons as the profile does.

**Party** comes from the chamber list (`R`, `D`, `I`), drawn as the plain
badge the design settled on.

## 7. Mapping assets to securities

From the 11,312 House rows, with the ticker in parentheses as the filer wrote
it and the SEC map already in `sources/sec.ts`:

| case | rows | handling |
| --- | ---: | --- |
| ticker present, in the SEC map, name agrees | 9,452 | symbol, logo, terminal link |
| ticker present, in the map, name disagrees | 70 | see below |
| ticker present, not in the SEC map | 492 (196 tickers) | Nasdaq's universe next; else no link |
| no ticker, `[ST]` | 11 | preferreds and depositary shares; no link |
| no ticker, `[GS]` Treasuries and munis | 830 | no link; the CUSIP stays in the asset text |
| no ticker, `[CS]` corporate bonds | 102 | no link |
| no ticker, `[HN]` `[OI]` `[OL]` `[PS]` `[OT]` private funds and interests | 308 | no link, no logo (the design's "REOF XXX, LLC" case) |
| no ticker, `[CT]` crypto | 36 | no link |
| no ticker, other codes (`[VA]` `[AB]` `[RS]`) | 11 | no link |

**Not in the SEC map** is mostly time and scope, not error: renamed or
acquired companies (ANSS, BERY, K, SNV, WBA, ITCI), ticker changes (FI, MMC,
SQ), ETFs and OTC foreign listings (TNA, MGK, NSRGY, TCTZF, RNMBF). The SEC
map is today's; a filing is from the day it was filed. So resolution happens
**at ingest**, the result is stored on the row, and a name that resolves to
nothing keeps the ticker as filed with no link.

**Name disagrees** is mostly renames (GE Aerospace / GENERAL ELECTRIC CO, MSTR
/ Strategy Inc), which the comparison's normalisation can mostly absorb, and a
few real reassignments: **SATS** is "EchoStar" in the filings and "Strive,
Inc." in today's map. Rule: a ticker whose company name shares no significant
word with the asset is not linked, and the ingest report lists it. A wrong
link would send a reader to the wrong company's chart; a missing one costs a
click.

**No ticker, never a guess.** Name matching was tried for the rows without a
ticker: 11 `[CS]` bond rows matched one SEC name uniquely ("… Note Call Make
Whole 4.70%" is a bond, not the equity), and 2 matched two. A bond is not its
issuer's stock. So **only `[ST]` rows ever resolve, only by the filer's own
ticker**, and everything else is shown as the filer named it. **Options**
(`[OP]`) link to the underlying, labelled "option", with the description kept
as text.

## 8. Store, don't fetch

**Confirmed.** Neither chamber answers per member or per ticker: the House
needs a PDF per filing, and a feed of thirty days is forty PDFs. Per-request
reading would put hundreds of PDF reads behind one page view and hand the
Clerk's server our traffic. This is the fourth dataset in the public
market-data store, beside chatter, news and intraday sessions, under the same
rules: not the accounts store, memory driver allowed in production (the tab
then says nothing is collected), `durable` on the wire, the same
`INGEST_TOKEN`.

```
deploy/collect-politicians.sh  →  POST /api/ingest/politicians  →  lib/server/history/
```

### Documents

```
congressFilings/{H-20030891 | S-<uuid>}   one filing: header + every row as read
congressMonths/{YYYY-MM}                  the feed: compact rows of every trade filed that month
congressMembers/{bioguide}                identity, filings list, latest Schedule A
congressMemberYears/{bioguide}-{YYYY}     one member's compact rows for one trade year
congressLedger/{house|senate}             what has been read, what failed, the index ETag
```

- **A filing is the unit of truth.** Keyed by chamber and the publisher's own
  id, so re-reading it overwrites itself. It holds the rows in full (242
  bytes a row) and the self-check (`expected` and `read` row counts), the PDF
  URL, `paper: true` for a scan (and then no rows), and the member as filed
  and as matched.
- **The feed and the member page read packs, not filings**, the chatter
  history's reasoning: a 1Y feed from filings would be ~500 document reads per
  cold view, from month packs it is 13. Packs are rebuilt from the filings a
  run touched (a pure function in `domain/`), so they cannot drift from them.
  A paper filing appears in its month's pack as one row: member, filed date,
  pages, link.
- **Member-years, not one member document**, because the heaviest trader
  outgrows one: Lisa McClain's 2025 is 1,371 rows and 158 KB compact; six
  years of that is near the 1 MiB ceiling.

### The budget

Measured on the 840 electronic House PTRs of 2025–26 (11,312 rows), compact
rows at 114 bytes:

| document | median | largest measured | ceiling used |
| --- | ---: | ---: | ---: |
| `congressFilings` | 694 B | 178 KB (722 rows) | 17% |
| `congressMonths` | 51 KB | 143 KB (Aug 2025, 1,196 rows) | 14% |
| `congressMemberYears` | 0.9 KB | 158 KB (McClain 2025) | 15% |
| `congressLedger/house` | | ~20 KB (≈1,000 ids a year) | 2% |

| writes a day (Firestore free tier: 20,000) | House, measured | with the Senate, assumed equal |
| --- | ---: | ---: |
| filings | 1.4 (7 on the busiest day) | ~3 (14) |
| month packs | ≤ 2 a run | ≤ 4 a run |
| member-year packs | ≤ 7 | ≤ 14 |
| members (May, annual season) | up to ~100 on 15 May | ~200 |
| ledger | 1 a run | 2 a run |
| **total** | **under 30 a day, ~120 at the annual peak** | **under 60, ~250** |

| reads per page view (free tier: 50,000 a day) | cold | through `cache.ts`, 10 min |
| --- | ---: | ---: |
| feed, 14D / 30D | 1–2 | 0 |
| feed, 90D | 4 | 0 |
| feed, 1Y | 13 | 0 |
| member page | 1 + the trade years shown (≤ 3) | 0 |

Held ten minutes per document in `cache.ts`, the whole deployment reads at
most ~13 documents per ten minutes per window, under 2,000 a day however many
readers. **Storage**: about 2.7 MB of filings, 1.3 MB of month packs and 1.3 MB
of member-years for 22 months, ~3 MB a year against a free 1 GiB.

**Retention and backfill.** Backfill from **1 January 2025**, so the 1Y window
and a member's previous year are full on day one: 962 PTRs and 432 annuals,
about 1,400 PDFs, ~5 minutes of requests at the measured rate, run through
the same route in batches. Keep everything after that, with no TTL; at 3 MB a
year there is nothing to prune for a decade. (The Senate keeps a former
senator's reports public for six years; that is the natural limit if one is
ever wanted.)

### A run

1. Conditional GET of this year's index (and last year's in January–June, for
   the annual reports and late PTRs). `304` ends the run.
2. Diff the `P`, `O` and `A` DocIDs against the ledger. The ledger is the
   **cursor**: a set of ids, not a time, because the index is not ordered by
   arrival and a late-indexed filing must not be skipped.
3. Read at most **40 new PDFs** a run, oldest filing date first; the rest wait
   for the next run (the annual spike drains in a day).
4. For each: an 8-digit `DocID` is parsed; a 7-digit one is stored as
   `paper: true` with its page count and **never transcribed**.
5. Resolve tickers (section 7) and members (section 6) at ingest; the row
   stores the result and the text it came from.
6. Apply amendments (section 2), rebuild the touched packs, write the filings,
   then the packs, then the ledger **last**: a run that dies is read again and
   the upsert makes that harmless.

**Gaps.** A PDF that answers 5xx or times out stays out of the ledger and is
retried next run. One that 404s for seven days is recorded as a gap: the
filing is listed with its link and "could not be retrieved", never dropped.
The run's report says how many were read, paper, partial, failed, unmatched
members and unlinked tickers.

**Request budget.** A new gate for `disclosures-clerk.house.gov` in
`http.ts`: two in flight, two starts a second, cool-down on 403/429 as for
Nasdaq. A normal run is 1–3 requests; the backfill and the May spike are 40
PDFs a run at 2 a second, 20 seconds. The Senate gets its own gate.

**Cadence.** Twice a day, 08:20 and 20:20 New York time: the index changes
about once a day and a filing is a day behind its filing date anyway. That is
the fifth Cloud Scheduler job, another $0.10 a month.

## 9. Parsing quality, layering, wire

### Tests

- **Fixtures are text items, not PDFs.** `sources/houseClerk.ts` turns a PDF
  into `{ page, x, y, text }[]` with pdfjs; `domain/houseReport.ts` turns
  those into rows. The fixtures are the item arrays of real filings, saved as
  JSON (a 1-row filing is about 4 KB), so Vitest exercises the parser without
  pdfjs and the domain stays free of it. One fixture per shape found here: one
  row; many pages; a row cut by a page break (asset, and amount); `S
  (partial)` and `E`; an option with a description; a Treasury with a CUSIP;
  an exact-dollar amount; `Amended` and `Deleted` rows; a wrapped comment; a
  `Former Member`; a Schedule A page.
- **Every fixture asserts the self-check** (rows read = `Filing Status`
  lines) as well as the fields, so a change that loses a row fails loudly.
- **A live driver**, `npm run check:api`'s sibling: read the newest 20
  electronic PTRs and report any whose self-check fails. Never in CI.

### An unreadable row is flagged, not dropped

A row that anchors but cannot fill a field keeps what it read, sets
`unread: ['amount']` (or `'asset'`, `'date'`, `'type'`) with the raw text,
and draws an em dash in that cell with "as filed" linking to the PDF. A
filing whose row count misses its self-check is stored `partial` with
`expected` and `read`, and the member page says "1 of 53 rows could not be
read — see the filing". Nothing is silently fewer.

### Layering (issue question 7)

The issue's shape holds, with the domain split by concern:

```
routes/api/politicians/                    GET the feed: ?window=14D|30D|90D|1Y (else 404)
routes/api/politicians/[member]/           GET one member (bioguide, /^[A-Z]\d{6}$/, else 404)
routes/api/politicians/[member]/portrait/  the image, via Commons
routes/api/ingest/politicians/             POST, INGEST_TOKEN
  lib/server/congress.ts                   compose: store reads, members, settled per chamber
  lib/server/congressIngest.ts             the run: index, PDFs, resolve, write
    lib/server/history/ports.ts            CongressHistory, memory and Firestore drivers
    lib/server/sources/houseClerk.ts       index ZIP (lib/server/zip.ts), PDF → items, MemberData.xml
    lib/server/sources/senateEfd.ts        agreement, search, PTR HTML, senators XML (phase 6)
    lib/server/sources/legislators.ts      former members only
    lib/server/sources/{sec,nasdaq,wikidata,commons}.ts   as today
      lib/domain/congress.ts               bands, owner labels, filed-after, the sentence
      lib/domain/houseReport.ts            items → rows, the self-check, page-break stitching
      lib/domain/congressArchive.ts        documents, packing, amendments, the merge, the ledger
      lib/domain/congressMembers.ts        filing name + seat → bioguide
```

Filters (chamber, party, trade, member search) are `$derived` on the client
from the window's rows; only the window goes to the server, because it changes
which documents are read.

**A fifth destination** in `shell/destinations.ts`: `{ label: 'Politicians',
short: 'Congress', href: '/politicians', match: '/politicians' }`. "Politicians"
is eleven characters and the phone's bottom bar has five slots at 390 px;
`short` exists for that, and `check:ui`'s phone suite decides. Icon: Phosphor
`Gavel` or `IdentificationBadge`, not `Bank`, which Macro uses.

**Dependency.** `pdfjs-dist` (legacy build, 784 KB + 2.3 MB worker on disk,
pure JS), server-only, imported by `sources/houseClerk.ts` alone. Its optional
`@napi-rs/canvas` is not needed for text and should not be installed.

### Wire (`lib/data/api.ts`, additive)

```ts
export type ApiChamber = 'house' | 'senate';

export interface ApiCongressMember {
  id: string;                 // bioguide
  name: string;
  party: 'D' | 'R' | 'I';
  chamber: ApiChamber;
  state: string;              // 'CA'
  district?: number;          // absent for senators and at-large seats
  current: boolean;
  portrait?: true;            // absent: none on Commons
}

export interface ApiCongressTrade {
  member: string;             // bioguide
  chamber: ApiChamber;
  filing: string;             // 'H-20030891'
  traded: string;             // YYYY-MM-DD
  filed: string;
  notified?: string;
  kind: 'purchase' | 'sale' | 'partial-sale' | 'exchange';
  owner?: 'spouse' | 'joint' | 'child';   // absent: not stated on the form
  band?: number;              // 0–10, the form's 11 ranges; absent when filed as an exact figure
  amount: string;             // as filed, always
  asset: string;              // as filed
  assetType?: string;         // 'ST', 'GS', …
  symbol?: string;            // only when resolved (section 7)
  option?: true;
  amended?: string;           // the filing that amended this row
  unread?: ('asset' | 'amount' | 'date' | 'type')[];
}

export interface ApiCongressFiling {
  id: string;
  chamber: ApiChamber;
  member: string;
  filed: string;
  kind: 'ptr' | 'annual';
  paper: boolean;
  pages?: number;
  url: string;
  rows?: { expected: number; read: number };   // absent for paper
}

export interface ApiChamberState {
  state: 'ok' | 'failed' | 'absent';           // design rule 1
  through?: string;           // the newest index date read
  message?: string;           // a failure in the upstream's words
}

export interface ApiPoliticians {
  window: '14D' | '30D' | '90D' | '1Y';
  trades: ApiCongressTrade[];
  paper: ApiCongressFiling[]; // filings in the window with no rows to show
  members: Record<string, ApiCongressMember>;
  chambers: Record<ApiChamber, ApiChamberState>;
  durable: boolean;
}
```

### One chamber failing

The two chambers are separate documents, ledgers and runs, so they degrade
apart. `chambers.house` is `failed` when its store read failed or its last
successful run is more than three days old (with `through` saying how old);
the feed draws the Senate's rows and a one-line notice for the House, and the
header sentence counts only what it has ("…in the Senate; House filings could
not be read"). `absent` is "not collected", which is what the Senate is until
phase 6, and the chamber filter's Senate option says so rather than showing an
empty table.

**The header sentence and the side panel must not rank by rows alone.** With
paper at about half of House trades, "seven by Pete Sessions" can be true of
the rows while Ro Khanna filed three hundred pages that fortnight. The
sentence counts filings where paper is in the window ("…and 4 paper filings
not itemised"), and "most active" ranks by filings, with trades beside it.

## 10. Effort, risks, go / no-go

| phase | PR | days |
| --- | --- | ---: |
| 1 | `domain/houseReport.ts` + `domain/congress.ts` + fixtures; `sources/houseClerk.ts` (index, PDF items) | 3 |
| 2 | `CongressHistory` port, two drivers, `domain/congressArchive.ts`, ingest route, `collect-politicians.sh`, backfill | 3 |
| 3 | members: both chambers' lists, legislators dataset, matching, Wikidata portraits, `/portrait` | 2 |
| 4 | `/api/politicians`, wire types, the feed view, fifth destination, 390 px | 3 |
| 5 | member page: timeline, Transactions / Holdings (Schedule A parser), most-traded | 3 |
| 6 | Senate: measure, then `sources/senateEfd.ts` and its ledger | 3 |
| | **total** | **~17 working days** |

**Risks.**

- **The House changes its generator.** The parser depends on one template
  (`EO.Pdf 21.3.18.0`). The self-check turns that into partial filings in the
  ingest report on the first day, not wrong rows.
- **Paper concentration.** Two members are most of the paper; if either
  switches to electronic filing the tab gets much better overnight, and if a
  heavy e-filer switches to paper it gets worse. Nothing to build; a fact to
  state on screen.
- **Ticker drift.** Resolved at ingest and stored; a rename later does not
  re-point an old row.
- **The Senate's agreement page** could add a CAPTCHA, as other `.gov`
  disclosure sites have. The House half stands alone if it does.
- **Legal reading** of § 13107(c), section 3: the one risk code cannot
  mitigate.

**Go / no-go.**

- **House: go.** 87.3% of PTR filings are electronic, every one of them has a
  text layer, and the positional parser reads 99.99% of their rows with a
  self-check that catches the rest.
- **Senate: go once the owner decides** (section 3), then re-measured before
  it is built.
- **It is not worth building if:** fewer than **two-thirds of House PTR
  filings in the trailing twelve months are electronic** (today 87.3%); or the
  self-check fails on more than **2%** of electronic filings (today 1 of 840);
  or the owner's reading of § 13107(c) does not allow it.
- **And the owner should decide, before phase 4, that a feed which itemises
  roughly half of House trades is still the product**, given that the other
  half is two members' paper and is shown as filings with links.

## 11. Decisions (owner, 1 November 2026)

The seven questions this section asked, as the owner answered them. The
`domain/congress.ts` docblock carries the same list next to the code.

1. **Senate: yes.** Meridian's server may agree to the eFD site's § 13107(c)
   terms on each session. Phase 6 goes ahead once section 3 is measured.
   *2026-11-01: the eFD site's Akamai front refused the agreement POST from a
   cloud address with a truthful User-Agent (403 Access Denied); getting past
   it would mean posing as a browser, which this project declines (as with
   `charting.nasdaq.com`). The Senate waits on a test from the production VM or
   stays out.*
   *2026-11-04: tested once from the production VM, same result — the
   agreement POST answered 403 Akamai "Access Denied" (section 3). **Outcome:
   House-only. Phase 6 (the Senate) is not built.** The owner's consent to the
   terms stays on record if the site ever lets an identified client through.*
2. **Paper filings are not itemised.** They are left out of the feed's table,
   its counts and its header sentence. The member page carries one line, "N
   reports filed on paper, not itemised — view PDFs".
3. **A blank owner column is "Not stated"**, not "Self" (section 5).
4. **Retention is six months**, and the feed's windows are 14D, 30D and 90D,
   with no 1Y. Holdings come from the member's latest annual report whatever
   its age.
5. **Never gated.** The tab stays out of `PRO_FEATURES`.
6. **A fifth Cloud Scheduler job**, twice a day.
7. **No `congress-legislators` dataset.** A former member who is not on the
   chambers' current lists is shown as filed, without a member page.

**Phase 1 is built** (`sources/houseClerk.ts`, `domain/houseReport.ts`,
`domain/congress.ts`, `npm run check:house`). Over all 840 electronic PTRs of
2025–26 it reads **11,313 of 11,313** rows, every filing passing its
self-check. The one row the probe missed was a type the text layer joins to
the asset name ("NiSource Inc Common Stock (NI) [ST] S (partial)"), now split
off where it follows the asset-type code. 11,297 amounts (99.86%) are one of
the eleven bands; the other 16 are exact figures, kept as filed.

*2026-11-04: phase 5 is built.* 5a stored each member's latest annual on
`congressMembers/{bioguide}.holdings`; 5b is the member page,
`/politicians/{bioguide}` and `GET /api/politicians/[member]`, composed in
`lib/server/congress.ts` (`politician`) from the roster, the member-year packs
of the trade years six months can reach, the member document and the ledger,
settled apart; its pure half is `domain/congressMember.ts`. A bioguide ID that
is no sitting member of the House answers 404 (decision 7). No amount is
summed: the board's "Value as filed" tile is dropped rather than drawn as a
sum of ranges.
