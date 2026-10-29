# GDELT news coverage: design

Status: **approved by the owner and built** (29 October 2026); the owner's
decisions are in section 8. Not yet deployed: `deploy/collect-news.sh` is the
one thing to run after the release. Every number below was measured on one
real day of GDELT files (28 October 2026, all 96 quarter-hour files, 120,123
articles), not estimated, unless it says otherwise. The figures in sections 3
and 4 are from the proposal; section 5's budget is re-measured with the code as
built (3,146 allow-listed articles, 1,169 tagged, 694 `about`, 466 companies).

## In plain language

The News tab shows only Nasdaq's articles today. GDELT reads news from across
the web and publishes, every 15 minutes, a file listing every article it saw,
with its headline and the organisations it found in it. A job reads those files
on a schedule, keeps the articles from a short list of real news outlets,
works out which listed companies each one is about, and stores the headline,
link, outlet, time and company tags for two weeks. The News tab then shows
those headlines next to Nasdaq's, newest first, each linking to the publisher.

On the measured day this adds about **730 headlines a day that are clearly about
a company, across about 320 companies** (more in the variant in section 3),
for roughly **1,700 database writes a day** against a free allowance
of 20,000.

---

## 1. Goal and non-goals

**Goal.** For any listed name, the News tab shows recent headlines that are
*about* that company from reputable outlets beyond Nasdaq's wire, with the
publisher named and the article one tap away.

**Non-goals.**

- **No backfill.** The archive starts when the job first runs, and the very
  first run starts from now: it reads the same bounded catch-up window as every
  other run (the last 8 slots, two hours, section 2), never GDELT's history.
  GDELT has years of files, but reading them is a one-off bulk job with its own
  costs and no reader asked for last year's headlines in a News tab.
- **Fourteen days of retention** (`NEWS_RETENTION_DAYS`, a named constant with
  a docblock). A news list is read for its last few days; two weeks covers a
  quiet name's whole recent story and keeps every per-company document small.
  Older items are dropped by a Firestore TTL policy, and reads ignore anything
  past the window regardless (section 5).
- **Headline, link, domain, time and tags only. Never article text.** GDELT's
  files carry no text and nothing will fetch it. Headlines belong to their
  publishers; we print them as a link to the publisher's own page, the same way
  the tab already treats Nasdaq's items.
- **No live per-symbol GDELT lookups.** GDELT's search API allows about one
  request every five seconds per address. Production reaches every upstream
  from one address (CLAUDE.md, the gate), so a handful of readers opening the
  News tab would exhaust it, and the failure would land on whichever reader
  came next. The raw 15-minute files have no such limit and are the same data,
  so the work moves to one scheduled reader and every page view reads our
  store. This is the chatter history's reasoning again: read the upstream once
  for everyone.
- **No sentiment, no scoring, no summaries.** A row is a published headline and
  a link, nothing computed beside it.

## 2. Data source

**The file.** `https://data.gdeltproject.org/gdeltv2/YYYYMMDDHHMM00.gkg.csv.zip`,
the Global Knowledge Graph 2.1, one per 15-minute slot. About 3.2–5 MB zipped
(492 MB for the 96 files of the measured day), about 16 MB unzipped, ~1,250
articles each. `lastupdate.txt` names the newest. The names are deterministic,
so the job knows every file that should exist without having seen it listed.

**The columns** (zero-based, tab-separated, 27 columns, no header, no quoting —
`QUOTE_NONE`), checked against the GKG 2.1 codebook and the files:

| # | Codebook name | Used for |
| - | --- | --- |
| 1 | `V2.1DATE` | when GDELT processed it (`YYYYMMDDHHMMSS`, UTC) |
| 3 | `V2SOURCECOMMONNAME` | publisher domain, for the allow-list and the source label |
| 4 | `V2DOCUMENTIDENTIFIER` | the article URL |
| 11 | `V1PERSONS` | people named, only to stop "Allison Pearson" tagging Pearson plc |
| 13 | `V1ORGANIZATIONS` | organisations found in the article, lowercase, de-duplicated |
| 26 | `V2EXTRASXML` | `<PAGE_TITLE>…</PAGE_TITLE>`, the headline |

**Headline versus body.** Column 14, `V2ENHANCEDORGANIZATIONS`, gives a
character offset per mention and was checked as a way to tell headline from
body. It cannot: the offsets index GDELT's extracted body text. Sampling eight
of the day's files, of 5,523 mentions of an organisation whose name is in the
page title, only 586 had an offset inside the title's length. So the headline
is read from `PAGE_TITLE` and matched as text (section 3), and the body's
organisations come from the de-duplicated V1 list. Every row of the day had a
page title.

**Titles are cleaned, not rewritten.** Entities decoded (`&#x2014;` → —), and
the site's own name trimmed where a leading or trailing segment names the
domain ("Why Celestica Stock Jumped Today | The Motley Fool"). That matters
for tagging too: left in, "… Analysis | Morningstar" would tag Morningstar, Inc.

**Each run reads only what is newer than the last run.** The ledger holds a
**cursor**: the last slot read. A run reads the slots after the cursor, oldest
first, up to the newest one `lastupdate.txt` names (or the clock's, if that
read fails), and adds what they hold. Then the cursor moves to the last slot
it read. Three cases bound that:

- **The job was down.** A run reads at most **8 slots (2 hours)**. If the
  cursor is further behind than that, the run starts 8 slots before the newest,
  and the slots it jumped over are recorded as **gaps**. There is no catching up
  on a whole outage. The first run ever has no cursor and is the same case: it
  starts from now.
- **A file is late.** The newest listed file sometimes 404s for a few minutes
  (the lead saw `20261029051500` do so while `…044500` worked). A 404 **stops
  the advance there**: the cursor stays on the slot before it, and the next run
  asks for that slot again first. It is retried, not skipped.
- **A file never appears.** So that one missing file cannot hold the cursor
  forever, a slot still 404ing once it is more than 8 slots behind the newest
  is given up: it is recorded as a gap, and the cursor moves past it.

A gap is fifteen minutes we did not read. It is counted and reported in the
ingest result, the same stance as the chatter history's `gaps`, and never
treated as "no news". A slot with no matching articles still advances the
cursor and still writes its (empty) pack, so "nothing relevant" and "never
read" stay different. The URL-keyed upsert (section 5) stays as the safety
net: a retry, an overlapping run or a cursor write that was lost re-adds items
that are already there, and that changes nothing. Bound per run: at most 8 files, read one at a time (one ~16 MB string in
memory, never all eight), through a gate for `data.gdeltproject.org` like every
other host.

**Citation.** GDELT's terms: free for any use, with a citation of the GDELT
Project and a link to `https://www.gdeltproject.org/`. The News tab carries it
once, under the list, whenever a GDELT item is drawn (section 7), and the
README's sources table lists it.

## 3. Tagging: which companies an article is about

**The name index** is built at ingest from two sources the app already reads:
Nasdaq's universe (every common-equity listing, the screener's population,
5,322 rows) and the SEC's `company_tickers.json` (`sources/sec.ts` loads it
already). The SEC map supplies a second spelling of the name and the filer
(CIK), which is what joins share classes: GOOGL and GOOG are one company and
are tagged together, as the map treats Alphabet. Where the SEC has no row,
listings whose names normalise alike ("Alphabet Inc. Class A", "… Class C") are
grouped instead. A name two different companies normalise to belongs to
neither and is dropped. Index size on the day: 6,753 names.

**Normalisation.** Lowercase, accents and possessives off, `&` → "and",
punctuation → space; legal and security words dropped (Inc, Corp, Co, Ltd, plc,
Holdings, Group, The, Class A, Common Stock, ADS…). A short form is indexed as
well when a name ends in a descriptor headlines usually leave off ("Marvell
Technology" → "Marvell", "Lennox International" → "Lennox").

**Exact match only, never substring.** The headline's words are matched
longest-first against whole normalised names. "Amazon Labor Union" normalises
to `amazon labor union`, which is no company.

**Alias table** (reviewed, ~40 entries): short forms no filing name contains —
google → GOOGL/GOOG, facebook → META, aws → AMZN, tsmc → TSM, exxon → XOM,
disney → DIS, jpmorgan → JPM, ford → F … Only forms that mean the listed
company and nothing else (not `youtube`, not `instagram`).

**The rules, in order.**

1. **Explicit ticker wins.** `(NASDAQ: NVDA)` or `(BKR:NASDAQ)` in a headline
   tags the listing, and the exchange's name is then not read as Nasdaq, Inc.
2. **One-word names need corroboration.** "Pearson" or "Oracle" in a headline
   is tagged only if GDELT's own extraction found that organisation in the
   article. Names of two words or more ("Baker Hughes", "Dollar General") are
   specific enough alone. *Variant proposed below.*
3. **A name inside someone else's name is not the company.** If GDELT found a
   person or organisation in the article whose name contains the match and is
   not the company ("Allison Pearson", "Amazon Labor Union"), the match is
   dropped.
4. **A one-word name in lower case is the word.** "shell companies", "power".
5. **Common words need context** (the ambiguity table). Built from data: every
   one-word name in the index that appeared *in lower case* somewhere in the
   day's 120,123 headlines — "people" 584 times, "next" 680, "target" 197,
   "visa" 56, "apple" 6 — then read by hand into two kinds:
   - **cue** (38, e.g. apple, amazon, meta, target, visa, ford, shell, intel,
     oracle, block, snap, arm, carnival): tagged only with GDELT's agreement
     **and** a headline that reads as company news — a business word (shares,
     earnings, revenue, CEO, deal, layoffs…) or one of the company's own words
     (iPhone, AWS, Instagram, F-150…).
   - **never** (~120, e.g. nasdaq, dow, news, people, next, power, star): the
     bare word is never the company — "Nasdaq" in a headline is the index. The
     company is still tagged by a fuller form ("Nasdaq Inc.") or its ticker.

**Two tiers.** `about`: named in the headline under the rules above.
`mentions`: GDELT found the company in the body and the headline does not name
it (bare common words excluded). Both are stored with the tier; the News tab
shows only `about`. On the day, with rule 2 as written: **3,214 allow-listed
articles → 1,217 tagged → 733 `about` (323 companies) and 484 `mentions`-only.**

**The port and versioning.** A small `NewsTagger` interface
(`tag(article) → { symbols, tier }[]`) with this rules driver now and room for a
model-based driver later. Every stored article records the tagger's name and
version (`rules@1`), and the 15-minute packs keep each allow-listed article's
title, organisations and people (section 5), so the archive can be re-tagged
by a later tagger instead of mixing two judgements. All of it is pure code in
`lib/domain/` (`gkg.ts`, `newsTagger.ts`, `newsDomains.ts`), unit-tested
against a small trimmed fixture of real GKG rows — no invented rows.

### Real examples, accepted

| Outlet | Headline | Tagged |
| --- | --- | --- |
| rttnews.com | Wendy's Shares Jump On $1.4 Bln Takeover Offer From Trian Group, Affiliates | WEN |
| seekingalpha.com | GE HealthCare stock rises after Q3 beat (GEHC:NASDAQ) | GEHC |
| investors.com | Boston Scientific Stock Crashes As Cybersecurity Attack Weighs On Guidance | BSX |
| businessinsider.com | Google Earnings: Search Revenue Miss Is a Big Red Flag | GOOGL, GOOG |
| 247wallst.com | OpenAI Is Buying Google's AI Chips, a Hit to Nvidia's Biggest Customer Bond | GOOGL/GOOG, NVDA |
| rttnews.com | South Korea Fines Google And Apple Over App Store Payment Restrictions | GOOGL/GOOG, AAPL |
| proactiveinvestors.com | Ford beats third-quarter profit estimates, raises low end of annual outlook | F |
| digitimes.com | Micron recruits in South Korea for Taiwan roles as Taoyuan strike dispute persists | MU |
| cnbc.com | DOJ questions Nvidia's $12.9 billion Hugging Face deal | NVDA |
| fool.com | Better Cruise Stock Buy: Carnival or a 50/50 Split of Royal Caribbean and Norwegian Cruise Line? | CCL, NCLH |

### Real examples, rejected or demoted

| Headline (outlet) | Naive match | What the rules do |
| --- | --- | --- |
| "Indian Shares Seen Tad Higher" brief, orgs microsoft, google | MSFT, GOOGL | `mentions` only — not in the headline |
| B.C.'s next premier must jump-start plans to combat money laundering through **shell companies** (theglobeandmail.com) | SHEL | rejected, rule 4 (lower case). This *was* tagged before rule 4 existed |
| Allison **Pearson** said to be negotiating exit from Daily Telegraph (theguardian.com) | PSO | not tagged: GDELT lists the person, and rules 2–3 both stand in the way |
| Commercial Bancgroup, Inc. (**NASDAQ**:CBK) Stock to Pay Quarterly Dividend | NDAQ | rejected: rule 1 strips the exchange; and the domain is not allowed |
| FTC Sues Dollar General For Overcharging \| KISS 98.3 Winchester (iheart.com) | DG | domain not allowed (syndicated local radio) |
| Kaplan Fox Encourages Investors of Honeywell Aerospace Inc. (pr-inside.com) | HONA | domain not allowed (law-firm solicitation) |
| I've tested the Asus ProArt P16 … its powerful **Nvidia** chip (techradar.com) | NVDA | domain not allowed (consumer reviews) |
| **Everest**: The Other Side review … (theguardian.com) | EG | rejected by rule 2 (GDELT found no such company in the article) |
| Ken Burns wins $250,000 prize for bringing **American** history to life (abcnews.com) | AIG | rejected by rule 2 and the ambiguity table |

### Known misses, and the variant to decide

With rule 2 as written, some real company headlines are missed because GDELT's
extraction did not list the organisation: "**Dropbox** Drops the Layoffs
Hammer", "**Uber** Falls to a Fresh 52-Week Low", "**UBS** meets expectations
with US$2.7 billion Q3 profit", "**Apple** announces new iMac, MacBook Pro with
M6". Dropping rule 2 entirely raised `about` from 733 to 988 headlines a day
and found all four — but also let in "**Nov.** 5 federal budget" (NOV Inc.),
"**Everest**" the film, "Bolsonaro lands in **Miami**" (MIAX), "**Harmony**"
in a book title. So the proposal is a narrower relaxation, to be measured
before it ships:

- a company's **own full one-word name** (not a short form or alias) is
  tagged without GDELT's agreement when the headline also carries a business
  word (adding price-move verbs: falls, jumps, surges, 52-week…);
- an **ambiguous** name is tagged without agreement when the headline carries
  one of the company's *own* words (iMac/MacBook for Apple), which are
  specific enough alone;
- short forms always need agreement.

Two more fixes found while measuring: auto-generated quote pages ("Revolution
Medicines (RVMD) Stock Price, News & Analysis" on 247wallst.com, "PCAR - PACCAR
Inc Analysis" on morningstar.com) are not articles and are dropped by URL path
(`/companies/…`, `/stocks/…/analysis`); and the same headline under two URLs is
shown once.

## 4. The outlet allow-list

GDELT covered 6,472 domains on the day; the proposal allows about 60 (3,214
articles a day, 2.7%). An allow-list, not a block-list, because the failure
modes are not symmetric: a missing outlet costs a few headlines, a junk one puts
machine-written pages under a real company's name, and junk multiplies (one
syndication network is hundreds of domains). It starts strict.

**In**, five classes:

- **Business and markets press** — CNBC, Business Insider, Forbes, Fortune,
  Investor's Business Daily, the Motley Fool, Seeking Alpha's news desk,
  Morningstar, RTTNews, 24/7 Wall St, Proactive, City A.M., The Globe and Mail,
  Financial Post, BNN Bloomberg, AFR, Nikkei, Business Times (SG), and the
  MarketWatch/Barron's/WSJ/FT family (absent from GDELT on the day).
- **Wire services** — Reuters, AP, Bloomberg, UPI. GDELT reached none of them
  on the day; listed so that the day it does they appear without a change.
- **Technology and industry trade press** — The Verge, TechCrunch, Ars
  Technica, Wired, Engadget, ZDNet, SiliconANGLE, The Register, DIGITIMES, The
  Next Platform, Tom's Hardware, 9to5Mac, InsideEVs, Telecompaper, OilPrice,
  Rigzone, Upstream, Aviation Week, FlightGlobal, Retail Dive, American Banker,
  InvestmentNews.
- **General papers of record** with business desks — BBC, the Guardian, NYT,
  NPR, CBS, NBC and ABC News, LA Times.

**Out, with the measured reason**: Big News Network's place-name syndication
domains ("Microsoft moves to shed quarter of workforce" ~60 times in a day);
iHeart local stations (the largest domain, 9,725 articles, wire copies);
AOL reposts; machine-written ticker pages (themarketsdaily.com,
dailypolitical.com, tickerreport.com); press-release wires (PR Newswire,
Business Wire, GlobeNewswire, PR-Inside — the company's own words, plus
law-firm solicitations); entertainment and consumer reviews (Screen Rant,
Collider, TechRadar, Tom's Guide); the Indian business press for now
(Moneycontrol, Mint, Business Standard write about Reliance Industries, which
collides by name with Reliance, Inc., a US steel distributor); court records,
aggregators and blogs (indiankanoon.org, wn.com, ZeroHedge).

**Adding an outlet** is a one-line change to a reviewed constant in
`lib/domain/newsDomains.ts`, with its class, in a PR that shows a sample of
that outlet's tagged headlines from real files. An outlet goes in if it writes
its own copy about companies; it stays out if its pages are copies, generated,
or the company's own releases.

## 5. Storage

In the **public market-data store** (`lib/server/history/`), beside the
chatter history and sharing nothing with the accounts store. Its own port and
collections; a memory driver that a fresh clone runs on; `durable` reported on
the wire exactly as social does. With no database configured the News tab
simply shows Nasdaq's articles.

**Measured volume (one day):** 3,214 allow-listed articles; 1,217 tagged
(1,423 under the variant); 475 distinct companies tagged in any tier, 323 in
`about`; at most 60 tagged articles in one slot; 252 bytes per stored item on
average; the busiest company (SK Hynix, on its results day) 12 KB of items in a
day, so ~170 KB for 14 days.

**The shape: a pack per slot, plus a rolling document per company** — the
chatter history's design again, keyed by company rather than by ticker.

```
newsCompanies/{companyId}   one company's tagged items for 14 days
newsSlots/{YYYYMMDDHHMM}    every allow-listed article of one 15-minute slot
newsLedger/cursor           the last slot read, and the gaps of the last 14 days
```

### Company ids

A **company**, not a ticker, is the unit, so GOOGL and GOOG share one document
and a merge writes it once.

- **`companyId` = the SEC CIK, zero-padded to 10 digits**: `0001652044` for
  Alphabet. That is the filer key the name index already uses to join share
  classes, so the index and the store cannot disagree about what a company is.
- **A listing with no SEC row** falls back to **`T-{PRIMARY}`**. On the measured
  day 7 of the 5,716 listings in Nasdaq's universe had none, all of them banks
  that file with their bank regulator instead of the SEC — First Bank (FRBA),
  TowneBank (TOWN), Hingham Institution for Savings (HIFS) — plus MSG
  Knickerbockers (MSGK). Without a CIK, listings whose names normalise alike are
  one group (section 3). **The primary ticker of a group is its shortest
  symbol, ties broken alphabetically**, separators removed for the comparison:
  `T-TOWN`. Chosen to be stable rather than meaningful — a rule on market cap
  would move the id, and orphan the document, whenever two classes swapped
  places.

**The resolver** is one pure function in `lib/domain/`, built with the name
index from the same two cached reads (Nasdaq's universe and the SEC map):

- `companyOf(symbol)` → `companyId`, or `undefined` for a ticker in neither.
  Accepts any spelling (`BRK.B`, `BRK/B`, `BRK-B`). Tested: GOOGL and GOOG
  resolve to `0001652044`; a no-CIK listing resolves to its `T-` id; an unknown
  ticker resolves to nothing, never to a guess.
- **A lookup by company name** would go name index → `companyId`: the name is
  normalised exactly as headlines are (section 3), looked up among the index's
  names and aliases, and answers the same id — "Alphabet", "Alphabet Inc." and
  "Google" all reach `0001652044`. No route exposes that yet; it is noted so
  that one added later uses this path rather than a second mapping.

### Item keys and URL normalisation

Inside `items` — in company documents and slot packs alike — each item is
keyed by **the first 16 hex characters of the SHA-256 of its normalised URL**.
The full `url` stays a field on the item: the key is for merging, the URL is
what the row opens. 64 bits makes a collision among a document's few hundred
items vanishingly unlikely. The normalisation, in order:

1. Parse the URL; anything that is not `http:` or `https:` is not stored.
2. **Ignore the scheme**: `http://` and `https://` give the same key.
3. **Lowercase the host, drop a leading `www.`** and a default port.
4. **Drop the fragment** (`#…`).
5. **Drop tracking parameters**: every `utm_*`, `mod`, and a reviewed list of
   the others found in the files — `fbclid`, `gclid`, `msclkid`, `mc_cid`,
   `mc_eid`, `cmpid`, `smid`, `ref`, `ref_src`, `ncid`, `taid`, `guccounter`.
   Any other parameter is kept, sorted by name, because some sites put the
   article id in the query.
6. **Drop a trailing slash** from the path (not from a bare `/`). The path's
   case is kept: paths are case-sensitive.
7. The key is `host + path + ("?" + query, if any)`.

So `https://www.businessinsider.com/google-q3-2026-earnings-ai-advancements-search-revenue-lags-2026-10?utm_source=x`
normalises to `businessinsider.com/google-q3-2026-earnings-ai-advancements-search-revenue-lags-2026-10`
and keys as `8fdd6c040f54dd70`.

### The documents, with real items from 28 October

`newsCompanies/0001652044`

```jsonc
{
  "companyId": "0001652044",           // string: CIK, 10 digits, or "T-…"
  "name": "Alphabet",                  // string: the company's display name, from Nasdaq
  "symbols": ["GOOG", "GOOGL"],        // string[]: every share class, sorted
  "updatedAt": 1793230200000,          // number: epoch ms of the last merge's slot
  "expireAt": Timestamp("2026-11-11T23:30:00Z"),  // Firestore Timestamp (TTL needs that type):
                                       //   newest item's `at` + 14 days
  "items": {                           // map: item key -> item
    "8fdd6c040f54dd70": {
      "url": "https://www.businessinsider.com/google-q3-2026-earnings-ai-advancements-search-revenue-lags-2026-10",
      "title": "Google Earnings: Search Revenue Miss Is a Big Red Flag",
      "domain": "businessinsider.com",
      "at": 1793230200000,             // number: epoch ms, GDELT's processing time
      "tier": "about",                 // "about" | "mentions"
      "tagger": "rules@1"              // string: name@version
    },
    "eebffc6b47d566da": {
      "url": "https://247wallst.com/investing/2026/10/28/openai-is-buying-googles-ai-chips-a-hit-to-nvidias-biggest-customer-bond/",
      "title": "OpenAI Is Buying Google's AI Chips, a Hit to Nvidia's Biggest Customer Bond",
      "domain": "247wallst.com",
      "at": 1793187900000,
      "tier": "about",
      "tagger": "rules@1"
    }
  }
}
```

`newsSlots/202610281145`

```jsonc
{
  "slot": 1793187900000,               // number: epoch ms of the slot's start
  "key": "20261028114500",             // string: GDELT's file name for it
  "read": 1793188800000,               // number: when the run read it
  "rows": 1262,                        // number: articles in the file
  "kept": 31,                          // number: articles on allowed outlets
  "expireAt": Timestamp("2026-11-11T11:45:00Z"),  // slot + 14 days
  "items": {                           // map: item key -> item; every allowed article,
    "eebffc6b47d566da": {              //   tagged or not, so a later tagger can re-tag
      "url": "https://247wallst.com/investing/2026/10/28/openai-is-buying-googles-ai-chips-a-hit-to-nvidias-biggest-customer-bond/",
      "title": "OpenAI Is Buying Google's AI Chips, a Hit to Nvidia's Biggest Customer Bond",
      "domain": "247wallst.com",
      "at": 1793187900000,
      "orgs": ["openai", "google", "nvidia"],   // string[]: GDELT's V1 organisations
      "persons": [],                            // string[]: GDELT's V1 persons
      "tags": [                                 // {companyId, tier}[], possibly empty
        { "companyId": "0001652044", "tier": "about" },
        { "companyId": "0001045810", "tier": "about" }
      ],
      "tagger": "rules@1"
    }
  }
}
```

(`rows`, `kept` and the `orgs` shown are illustrative of the shape; the item's
URL, title, domain, time and tags are the real ones.)

`newsLedger/cursor`

```jsonc
{
  "cursor": 1793230200000,             // number: the last slot read, epoch ms
  "cursorKey": "20261028233000",       // string: the same, as GDELT names it
  "updatedAt": 1793231100000,          // number: when the run that moved it finished
  "gaps": [1793100600000],             // number[]: slots given up in the last 14 days,
                                       //   trimmed past the window on every write
  "tagger": "rules@1"                  // string: what the current run tags with
}
```

### How a run writes

- **Every run is additive, never a rewrite.** A run merges only the items from
  the slots it read into the documents that hold them: the slot's pack, and the
  document of each company it tagged. Each is a Firestore transaction per
  document: read, merge by item key, trim items past 14 days, write. Re-running
  a slot, a scheduler retry, or a cursor write that was lost therefore replaces
  an item with itself: nothing is duplicated, and no item already held is
  dropped by a run that did not read its slot. **One write per company per
  merge** — the run groups its new items by `companyId` before writing, so an
  Alphabet headline is one write, not one for GOOGL and one for GOOG. The merge
  is a pure function in `lib/domain/` with its own tests.
- **Packed documents, not one per article,** because a News tab read is then
  one document read and needs no composite index. One document per article
  would be similar in writes but needs an index on (company, time), a query per
  read, and a read per article to stay idempotent on a re-run.
- **The ledger is written last.** If a run dies after writing items and before
  moving the cursor, the next run reads those slots again and the upsert makes
  that harmless.
- **Expiry by TTL, no prune job.** `expireAt` is a Firestore Timestamp on both
  collections: a slot's start + 14 days, and a company's newest item + 14 days,
  pushed forward by every merge. A Firestore TTL policy on `expireAt` deletes
  them, so a company that goes quiet for two weeks disappears with no job of
  ours. Items past the window inside a live company document are trimmed
  whenever that document is merged. TTL deletion can run a day or so after
  expiry, so every read also filters out items past the window: a read never
  depends on the deletion having happened. The memory driver has no TTL and
  trims on write instead, with the same window. The TTL policy is enabled once
  by the deploy script (section 6).

### The budget

Against Firestore's free 20,000 writes and 20,000 deletes a day, re-measured
on the same 96 files with the code as built (strict rule 2, the quote-page and
person fixes of section 8), counted **per company** now that share classes
share a document:

| | writes/day |
| --- | --- |
| slot packs | 96 |
| company documents, `about` + `mentions` (measured company-slot merges) | 1,509 |
| ledger (cursor) | 96 |

| | deletes/day |
| --- | --- |
| slot packs, by TTL | 96 |
| company documents gone quiet for 14 days, by TTL | at most ~466 |

TTL deletes count against the free delete quota like any other. The company
figure is a ceiling, not a measurement: the day's files tag 466 distinct
companies, and a company document can only be deleted after it was created, so
steady-state deletes cannot exceed the rate at which new companies arrive,
which is at most that. The real figure needs two weeks of running and will
show on Firestore's usage page. Trims inside a live document are writes,
already counted above.

So **~1,700 writes and at most ~560 deletes a day**, beside social's ~2,000
writes. (`mentions` are kept in the company documents — decision 2.)

## 6. Ingest and schedule

- **Route**: `POST /api/ingest/news`, guarded by the same `INGEST_TOKEN` and
  `x-ingest-token` header as `/api/ingest/social` (constant-time comparison,
  closed in production when unset). It reads `lastupdate.txt` (falling back to
  the clock if that fails), reads the missing slots oldest-first, writes, prunes,
  and answers a report: slots read, slots still missing (404), gaps, articles
  kept, tagged, companies touched, store, `durable`.
- **Index refresh**: the name index is rebuilt from Nasdaq's universe (already
  cached for hours) and the SEC map (cached a day). If either read fails, the
  run uses the other; if both fail the run fails rather than store untagged
  items, and the slots are retried next run.
- **Cadence**: every 15 minutes, round the clock (news has no market hours).
- **Script**: a sibling `deploy/collect-news.sh`, same flags as `collect.sh`
  (`--on`, `--off`, `--now`), reusing the token `collect.sh` already keeps on
  the VM — a separate file so the hourly chatter job and its documentation stay
  readable on their own.
- **Cost note**: Cloud Scheduler's first three jobs are free and three are in
  use (two warmers and the chatter job); a fourth is **$0.10 a month**.
- **What the owner runs after release**: `./deploy/collect-news.sh` (which
  also enables the TTL policy on `expireAt` for both collections, once), then
  `./deploy/collect-news.sh --now` to see one run's report. The Firestore
  project and the token already exist.

## 7. Read path and UI

**`GET /api/news?symbol=X`** resolves the ticker to its company
(`companyOf`, section 5, from the already-cached Nasdaq and SEC reads), reads
that one `newsCompanies` document, keeps its items inside the 14-day window —
both tiers, the owner's decision — and merges them with Nasdaq's articles for
the same ticker. The two are
**settled independently**: either failing leaves the other
on screen; both failing is the error it is today. Merged, de-duplicated by
normalised URL and then by identical headline, newest first, capped at the
current limit. The market-wide form (no `symbol`, which search reads) is
unchanged.

**Wire changes** (`lib/data/api.ts`, additive, absent means absent):
`ApiNews.origin?: 'gdelt'` (absent for Nasdaq items, so nothing existing
changes meaning) and `ApiNews.tier?: 'about' | 'mentions'`. A GDELT item has
no category, which stays absent, and an empty `summary`, which the row already
draws as no summary line.

**In the News tab** a GDELT item is the same row as a Nasdaq one: the publisher
domain as the source (`cnbc.com`), the age, the headline, the row opens the
article. No summary line. Under the list, once, when any GDELT item is drawn:
"Further coverage collected from the GDELT Project", linking to
gdeltproject.org. At
390px the row keeps today's stacked layout (meta over headline) and the
citation wraps; the `check:ui` phone suite has to pass on it.

**Failure and degrade states.**
- No database configured (memory driver, fresh clone): Nasdaq's articles only,
  no citation, nothing implies there should be more.
- Store unreadable: Nasdaq's articles, response held at the edge for a minute
  rather than two, logged server-side. No notice in the list (decision 3).
- Nasdaq failing: GDELT items alone, same short hold.
- Scheduler stopped: the stored items stay valid — they are dated articles, not
  a live figure — and simply age; the ingest report and the gap count are where
  it shows.

## 8. Decisions (owner, 29 October 2026)

1. **Tagging: strict.** Rule 2 as written — a one-word name needs GDELT's own
   extraction to agree. GDELT's tagging is trusted; the relaxation is not
   shipped. Misses like "Dropbox Drops the Layoffs Hammer" are the accepted
   cost.
2. **Mentions: stored and shown.** An article that mentions a company is that
   company's news, so the News tab draws both tiers, newest first. `tier` stays
   on every item for later use. Re-measured with the code as built: 1,509
   company merges a day, so **~1,700 writes a day** with the slot packs and the
   cursor, and at most ~560 TTL deletes (96 packs + up to 466 quiet companies).
3. **Partial results: hidden.** `/api/news` stays an array. A failed GDELT half
   means Nasdaq's items only, a one-minute edge cache, and a server log line.
4. **Cadence: every 15 minutes**, the fourth Cloud Scheduler job at $0.10/month
   accepted.
5. **Sports and entertainment** about listed companies: accepted, no rule.
6. **Retention: 14 days** (`NEWS_RETENTION_DAYS`).
7. **Outlets: the strict allow-list as proposed.**

Also decided: no route searches by company name or time — the News tab's
lookup only (symbol → companyId → one document, newest first, 14 days); and
schema B as in section 5.

Found while building, and fixed rather than deferred: GDELT lists a surname as
an organisation when a person carries it ("allison pearson" → `pearson`),
which, with mentions shown, would have put that Guardian story on Pearson
plc's tab — an organisation contained in a person GDELT also found is now not
read as a company; quote pages (247wallst.com `/companies/…`, Morningstar
`/stocks/…/analysis`) are not articles; and a name match may not start or end
on "and", so "Stock Price, News & Analysis" is not News Corp.
