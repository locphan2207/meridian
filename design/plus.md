# Meridian Plus — technical design

Status: **draft for the owner's approval**, 8 December 2026. No product code
until it is approved. The plan is #367 and its issues #357–#366; the screens
are the private Design artifact "Meridian Plus canvas". Every product decision
in this file is the owner's (4–8 December 2026) or the lead's call named in
the brief; nothing here reopens one.

**Revised 10 December 2026: the whole feature is locked.** The owner: "for
the Plus feature lock UI. I want to lock the entire feature. Rather than now
some pages would show a little sneak peek." This reverses the free slices of
4 December. A reader without a Plus feature sees the feature's showcase and nothing
else of it; a gated route answers `200` only where a **free** feature reads the
same response, and then carries only that feature's inputs, marked `locked`
(`domain/lockedAnswers.ts`). §1's table and marker and §2 are rewritten to
that; the rest of this file is the design as built on 8 December, and where
it still says "slice" (§6–§8, Settled 1, 4 and 8, Risks 3) it is history.

**In one paragraph.** The dormant billing layer turns on with a new feature
table — `earnings`, `ownership`, `macro`, `congress`, `notes`, `lists` — and
the four features it gates today come off. Every gated route reads its full,
cached composition exactly as now and then, for a caller who is not entitled,
either answers only what a free feature reads from it (a `200` whose body
carries `locked`) or refuses with `402 payment_required`, and the panel draws
the feature's showcase, with framed product shots of example data. Signal Read keeps reading the whole, because the cut
happens in the route, after the cache, and the one check that would lose its
input (insider activity) travels in the locked answer already judged. The X poster gets a `POSTER_TOKEN` that entitles its GETs. Stripe
gets two prices, Checkout with the account's email, a 90-day no-card trial
created by our server at sign-up, and three more fields from the webhook.
Lists 3–10 and notes outlive Plus in the store, listed but locked.

## 1. The feature table, the plan and the wire

### Names (lead's call 1)

`pro` becomes `plus` everywhere, in one rename in #357:

| Today | After |
| --- | --- |
| `PLANS = ['free', 'pro']` | `PLANS = ['free', 'plus']` |
| `PRO_FEATURES`, `ProFeature` | `PLUS_FEATURES`, `PlusFeature` |
| `PRO_WATCHLIST = 250` | deleted — every list is `MAX_WATCHLIST` (50) on both plans |
| `MAX_LISTS = 2` | `FREE_LISTS = 2`, `PLUS_LISTS = 10` (`domain/account.ts`) |
| "Meridian Pro" in sentences and logs | "Meridian Plus" |
| `STRIPE_PRICE_PRO` | `STRIPE_PRICE_PLUS_MONTHLY`, `STRIPE_PRICE_PLUS_YEARLY` |

Nothing stored carries a plan name (the plan is derived from the Stripe
status), so the rename touches no Firestore document.

### The table (`src/lib/data/api.ts`, judged in `src/lib/domain/billing.ts`)

```ts
export const PLUS_FEATURES = ['earnings', 'ownership', 'macro', 'congress', 'notes', 'lists'] as const;
export type PlusFeature = (typeof PLUS_FEATURES)[number];
```

| Feature | Routes | Free answer | Entitled answer |
| --- | --- | --- | --- |
| `earnings` | `GET /api/earnings/{s}` | 200, every print's period, date and EPS + `missing` + `locked` (Signal Read, the chart's badges) | whole |
| `earnings` | `GET /api/income/{s}` (Flow) | **402** | whole |
| `ownership` | `GET /api/ownership/{s}` | 200, the insider check's finding + `partial` + `locked` (Signal Read) | whole |
| `macro` | `GET /api/macro` | 200, the 2Y and 10Y on the latest curve, its date, the next decision's days + `locked` (the rail's Rates block) | whole |
| `congress` | `GET /api/politicians?window=` | **402** | whole |
| `congress` | `GET /api/politicians/{bioguide}` | **402** | whole |
| `notes` | `GET /api/me/notes/{s}` | **402** | whole |
| `notes` | `GET /api/me/notes` | 200, each name and its count + `locked` (the account page, to delete by) | whole |
| `notes` | `POST`, `PATCH /api/me/notes/{s}…` | **402** | as today |
| `notes` | `DELETE /api/me/notes/{s}`, `…/{s}/{id}` | allowed | allowed |
| `lists` | `POST /api/me/lists` past two | **402** | 422 past ten |
| `lists` | `PUT /api/me/lists/{id}` on list 3–10 | **402** | as today |

Income rides `earnings`: the Flow is drawn on the Earnings tab and the lock
card names it there. It is a full 402 — nothing free reads it.

Opened up (gates removed, `requireFeature` calls deleted, `Cache-Control`
back to `public`): `api/chain/[symbol]`, `api/screen` (its column-stripping
branch and `WARMED_FIELDS` go), `api/extended/[symbol]`, `api/social/[symbol]`.
The "never gated" note in `domain/congress.ts` (point 5 of its docblock) is
rewritten, since Congress is now Plus.

### `domain/billing.ts`

- `planOf(subscription)` → `'plus' | 'free'`, unchanged rule: `active`,
  `trialing`, `past_due` entitle; nothing else does.
- `entitlements(plan)` → `{ plan, features, lists, watchlistSize }`:
  `free` is `{ features: [], lists: FREE_LISTS, watchlistSize: MAX_WATCHLIST }`,
  `plus` is `{ features: [...PLUS_FEATURES], lists: PLUS_LISTS, watchlistSize: MAX_WATCHLIST }`.
- `allows(plan, feature)` unchanged in shape.
- `DENIALS` rewritten per feature — the sentence a 402 renders, e.g.
  "The income statement is part of Meridian Plus", "Congress member pages are
  part of Meridian Plus", "Notes are part of Meridian Plus", "Free keeps two
  watchlists — Plus keeps ten".
- `openLists(lists, plan)`: which list ids are writable — all on Plus, the
  first `FREE_LISTS` **in stored order** on Free (§6).
- `supersedes` unchanged.

Tests (`billing.test.ts`): every status × every feature; `lists` 2 vs 10;
`watchlistSize` 50 on both; `openLists` on 1, 2, 3 and 10 lists; the
fail-closed guard for a status Stripe might invent.

### The entitlement wire

`ApiAccount` already carries `entitlements` (always) and `subscription`
(when one was ever created). The brief's fields land across the two, because
"what may this account do" must exist for an account that never subscribed
and "what does Stripe say" must not be invented for one:

```ts
export interface ApiEntitlements {
  plan: Plan;                 // 'free' | 'plus'
  features: PlusFeature[];    // empty on free while billing is on; all of them while it is off
  lists: number;              // 2 or 10 — the cap the switcher says "n of …" against
  watchlistSize: number;      // 50, both plans
  billable: boolean;          // false: this build sells nothing, nothing is gated
}

export interface ApiSubscription {
  status: SubscriptionStatus;
  interval?: 'month' | 'year';     // from the subscription's price; absent if unreadable
  trialEnd?: number;               // epoch ms, Stripe's trial_end
  currentPeriodEnd?: number;
  cancelAtPeriodEnd: boolean;
  endedAt?: number;                // Stripe's ended_at — "Plus ended on …"
  cardOnFile: boolean;             // the customer has a default payment method (§4)
}
```

The **offer state** is not on either: it is a fact about the deployment and
the date, and the surfaces that show it are mostly signed out (lock cards,
sign-up, the plans page, the corner card). It is one field on one public
endpoint, below.

### `GET /api/plus` — the terms, public

```ts
export interface ApiPlusTerms {
  billable: boolean;
  /** Read from Stripe's own price objects; absent when billing is off or the read failed. */
  prices?: { month: ApiPrice; year: ApiPrice };
  /** Present only while the launch offer runs. The one field every offer surface reads. */
  offer?: { trialDays: 90; until?: string /* YYYY-MM-DD, New York, inclusive */ };
}
export interface ApiPrice { amount: number /* minor units: 200 */; currency: string /* 'usd' */ }
```

Same answer for everyone, so `public, max-age=300`. Prices come from Stripe
(`GET /v1/prices/{id}`, held an hour in `cache.ts`) because Stripe is what
publishes the amount it charges — #363's "prices from configuration, not
literals" — and the memory driver answers USD 200 / 2000. On the client,
`state/plus.svelte.ts` loads it once; signed out, `features` is `[]` when
`billable`, else every feature; signed in, it is `/api/me`'s.

**Two readers, two jobs.** Chips, nav dots and the upgrade sheet read
`features`. A **panel** draws from its own response: `locked` present or a
`402` → the feature's showcase; neither → the whole. Panels
always request. That is what lets the X poster's signed-out browser, carrying
the token, draw the whole Flow, and what keeps a lock from ever standing in
for "none" (#360's acceptance).

### The `locked` marker (lead's call 2, revised 10 December 2026)

```ts
export type Whole<T> = T & { locked?: never };
export function isLocked<T extends { locked?: unknown }>(x: T): x is Extract<T, { locked: PlusFeature }>;

export type ApiEarningsAnswer  = Whole<ApiEarningsHistory> | ApiEarningsLocked;
export type ApiOwnershipAnswer = Whole<ApiOwnership>       | ApiOwnershipLocked;
export type ApiMacroAnswer     = Whole<ApiMacro>           | ApiMacroLocked;
export type ApiNoteIndexAnswer = Whole<ApiNoteIndex>       | ApiNoteIndexLocked;
```

Each locked type carries `locked: '<feature>'` and **omits** what it
withholds rather than emptying it — an empty `trades` on the whole type keeps
meaning "nobody filed", which is the rule "absent means absent" protects.
No count of what was withheld travels (the slices' `total` is gone). The
Congress feed and one name's notes have no locked type: they are 402s.

## 2. The gated routes

### One pattern

```ts
// src/lib/server/billing/index.ts
export async function access(locals: App.Locals, feature: PlusFeature): Promise<'whole' | 'locked'>;
export async function requireFeature(locals: App.Locals, feature: PlusFeature): Promise<void>; // 402
export function gatedCache(locals, spec: CacheSpec): CacheSpec; // private: billable()
```

- **Billing off** → `'whole'`, no store read, `public` as today.
- **Poster token on a GET** (`locals.poster`, §3) → `'whole'` for `earnings`,
  `ownership`, `macro`, `congress`; never for `notes` or `lists`.
- **No session** → `'locked'` / 402, no store read.
- **Session** → the plan from the account store, through a 60-second
  in-process memo keyed by uid, dropped by `applyEvent` and by sign-up. One
  VM serves production (`deploy/README.md`), so the memo cannot disagree with
  another process.

**The rule (owner, 10 December 2026): the whole feature is locked.** A
reader who is not entitled sees the feature's **showcase**
(`plus/PlusShowcase.svelte`; owner, 11 December 2026: "Think of this
similarly to product marketing page, when the feature is locked, we show case
them what the feature can be for") — a "Meridian Plus" eyebrow, a headline
about what the reader gets, a lede, three points, the button for their state —
and nothing of the feature: no figure, row, date, count or "N more". The copy
for every surface is one table, `src/lib/data/plusShowcase.ts`. Beside it
(under it below 720px of its own box) are the **product shots** (owner, 10
December 2026: "I still want the fake screenshot to be shown … that should
just be fake screenshots rather than real data"; 11 December: "the pictures
that is like a product advertisement screenshots"; and again: "people might
think they are real actual data … make it clear visually that they are just
like a product sneak peak"): a desktop shot in a browser window and a phone
shot in a phone over its corner, from `static/plus/`, on a stage of the
`--showcase-*` tokens no panel uses, small enough that their text reads as a
thumbnail, chipped "Preview · example data". The pictures are
the feature's own components drawn from `src/lib/data/samples.ts` — Example
Corp (`EXMPL`), fictional holders, insiders and members, a 2029–2031 sample
year, no publisher credited — on the dev page `/dev/plus-shots`, retaken by
`npm run plus:shots`. They are static files: nothing in them comes from the
route, and nothing below changes for them. So a route has two answers for that
reader:

- **Something free reads it** → `200` with that free feature's inputs and
  nothing else, cut **after** the cached full read by a pure function in
  **`src/lib/domain/lockedAnswers.ts`** (tested in `lockedAnswers.test.ts`,
  which also proves Signal Read's sentence is the same by plan). `cache.ts`
  still single-flights one composition per key, `server/read.ts` (the rail's
  `/api/read`) still sees the whole, and the poster and Plus readers share
  the entry.
- **Nothing free reads it** → `402` **before** the read (`requireFeature`),
  so a refusal costs Nasdaq, the SEC and Firestore nothing.

Every gated route answers `Cache-Control: private` whenever `billable()` —
entitled or not — and `public` when billing is off. A 402 is
`billingFailure`'s `no-store`. `partial` survives every locked answer, cut to
the reads it still carries, so a feed that is down reads as down.

### 402 body

`billingFailure` gains `source`, so the shape is the repo's
`{ error, source, status }` with the code beside it:

```json
{ "error": "The income statement is part of Meridian Plus", "source": "plus", "status": 402, "code": "payment_required" }
```

### Earnings — `GET /api/earnings/{s}`

```ts
export type ApiEarningsMark = Pick<ApiEarningsPrint, 'period' | 'reported' | 'epsEstimate' | 'epsActual'>;
export interface ApiEarningsLocked extends Pick<ApiEarningsHistory, 'symbol' | 'missing'> {
  prints: ApiEarningsMark[];   // every print, in the history's order
  locked: 'earnings';
}
```

- **Two free readers.** Signal Read's Earnings check judges the newest print
  (`newestPrint`) on its period, date and EPS, and fires "reported but could
  not be dated" from `missing`; the price chart's "E" badges and their tips
  run the same `printFinding` over every print (`chartPrints`). A mark is
  exactly those four fields, and is assignable to `ApiEarningsPrint`, so both
  read a locked answer as they read a whole one.
- Withheld: revenue, the span (`quarters`), `origin`, `at` — and the tab
  draws none of it.
- Cache: unchanged TTLs (six hours; five minutes when `missing`).

### Income (the Flow) — `GET /api/income/{s}`

Full 402 before `incomeStatement` is called. The page does not ask once the
earnings answer is locked; a 402 in the race draws the Flow's showcase.

### Ownership — `GET /api/ownership/{s}`

```ts
export interface ApiOwnershipLocked extends Pick<ApiOwnership, 'symbol' | 'partial'> {
  insider: ApiCheckFinding;      // the insider check, judged on the whole record
  locked: 'ownership';
}
export interface ApiCheckFinding { verdict: ApiVerdict; detail: string; value: string; failed?: true }
```

- **Signal Read.** The insider check counts the Form 4 rows, which are
  withheld, so the server runs the same `insiderCheck` over the whole record
  and ships its finding; `checksFor` uses it verbatim when the ownership
  input is locked. `partial` is kept: a failed Form 4 read still reads as
  "failed" in the check, never as a lock.
- Withheld: holders, `trades`, `insiderSummary`, `institutional`, both
  sentences, `net`, `modalFiling`, `at`.

### Macro — `GET /api/macro`

```ts
export interface ApiMacroLocked extends Pick<ApiMacro, 'today' | 'partial'> {
  next?: Pick<ApiFomcMeeting, 'start' | 'end'>;
  curve?: { latest?: ApiCurveDay };  // its 2Y and 10Y points only
  locked: 'macro';
}
```

- **One free reader: the rail's Rates block** (right rail from 1600, the
  watchlist rail below it), the doorway to Macro. It draws the 10- and 2-year
  par yields, the curve's date and the next decision with its countdown from
  `today` — exactly these fields. (Before this, the block read the whole view
  only and drew dashes for a Free reader, since the slice withheld the curve.)
- Withheld: the target range, EFFR and SOFR, the meetings, releases, median
  path, the comparison curve, `sessions` and the sentence. `partial` is cut to
  `fed/` and `treasury/`.
- `rangeSince` ("Set [date]", the free card's only reader) and its New York
  Fed history read are removed.

### Congress feed — `GET /api/politicians?window=`

Nothing free reads the feed, so it is **402 before the read**, as the member
page is. A window that is not `14D`/`30D`/`90D` is still a 404 first.

### Member page — `GET /api/politicians/{bioguide}`

A malformed bioguide is still a 404; then **402 before the read**, so a free
reader following any old link — those posted to X included — lands on the
lock, never a 404 for a member the store would have found. The portrait route
stays free.

### Notes — `/api/me/notes…`

```ts
export interface ApiNoteIndexLocked {
  rows: { symbol: string; count: number }[];     // no note, no date
  locked: 'notes';
}
```

- Signed out stays 401, malformed symbol 404, as today.
- `GET /api/me/notes/{s}`: **402** before the store is read. The Notes tab
  draws its showcase, the same for a reader who never had Plus and one whose
  Plus ended; the chart draws no pin and the tab no count.
- `GET /api/me/notes`: the names and counts, for the account page, which
  lists each kept name ("NVDA · 3 notes · kept") with Delete.
- `DELETE /api/me/notes/{s}` (new) removes every note on a name, and
  `DELETE …/{s}/{id}` one note, whatever the plan (Settled, 2). `POST` and
  `PATCH` answer 402, checked before validation so the 402 is what is said.
- `no-store, private` as every `/api/me` answer is.

### Lists — `/api/me/lists`, `/api/me`

Unchanged: account management, not a preview.

- `POST /api/me/lists`: not entitled and already holding `FREE_LISTS` →
  **402**; otherwise the store's own transaction caps at `entitlements.lists`
  (10, or 2 for a race on Free) and answers the existing 422 `lists_full`.
- `PUT /api/me/lists/{id}` on a list `openLists` leaves out → **402**.
- `GET /api/me` lists, §6.

## 3. The X poster's token

**Where it is checked.** `src/hooks.server.ts`, once per request, beside the
session: `event.locals.poster = posterAllowed(event.request)` from a new
`src/lib/server/billing/poster.ts`; `App.Locals` gains `poster: boolean`.
`access()` reads it (§2). Hooks rather than each route so a route can no more
forget it than it can forget the session.

- Header `x-meridian-poster`. True only when `POSTER_TOKEN` is set, the
  method is `GET` or `HEAD`, and the header matches.
- Compared in constant time: `timingSafeEqual(sha256(header), sha256(token))`,
  equal-length digests whatever was sent.
- A `POSTER_TOKEN` shorter than 32 characters is logged once at startup and
  treated as unset — reject, don't default.
- It never reaches `/api/me/*` or `/api/billing/*`: there is no session, and
  `access()` grants only the four market features.
- Every response it unlocks is `private` (all gated routes are, while billing
  is on).
- One log line a request it entitles, with the path and never the token.

**The poster** (`scripts/post/run.mjs`):

- `api(path)` adds the header when `POSTER_TOKEN` is set.
- The browser context **scopes** the header to the site rather than using
  `extraHTTPHeaders`, which Playwright sends to every host the page touches
  (Google Fonts, Wikimedia Commons): `ctx.route(`${BASE}/api/**`, r =>
  r.continue({ headers: { ...r.request().headers(), 'x-meridian-poster': token } }))`.
- At start it reads `/api/plus` and logs one of: `billing off — nothing gated`,
  `billing on, POSTER_TOKEN set`, or `billing on, POSTER_TOKEN unset — flow
  posts will be refused`; a 402 from `/api/income` or `/api/earnings` is
  logged as the token being missing or not accepted, and the candidate is
  skipped as any other failed read is.
- `.github/workflows/post-x.yml` passes `POSTER_TOKEN: ${{ secrets.POSTER_TOKEN }}`
  to the run step; `scripts/README.md` lists the secret and that the VM's
  `.env` must hold the same value.

## 4. Stripe

Test mode until the owner's dashboard steps in #358 are done; no SDK, as now.

### Configuration (`src/lib/server/billing/config.ts`, lead's call 3)

Required for the `stripe` driver: `STRIPE_SECRET_KEY`,
`STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PLUS_MONTHLY`,
`STRIPE_PRICE_PLUS_YEARLY`, and `SITE_URL` in production. All four keys or
the driver is `off` (404s, nothing gated), exactly as today's three-or-none;
`BILLING_DRIVER=stripe` with any missing names them and refuses to start. A
set `STRIPE_PRICE_PRO` is logged as retired and ignored. The memory driver
still refuses `NODE_ENV=production`. `.env.example` and `SETUP.md` list them.

### Checkout — `POST /api/billing/checkout`

Body `{ interval: 'month' | 'year', returnTo: string }`. A missing or other
`interval` is a 422 naming `interval`; `returnTo` must be a same-site path
matching the app's own routes (a pure `returnPath` in `domain/billing.ts`:
`/terminal/{SYMBOL}/{tab}`, `/macro`, `/politicians…`, `/plus`, `/account`)
or it is `/terminal` — this is a redirect target handed to Stripe, so it is
never a URL. Then, as today: 401 signed out, throttle, 409 if `planOf` is
already `plus` (a trialing account keeps Plus through the portal, below), the
customer created and mapped **before** the redirect. The session:

```
mode=subscription  customer=<cus>  line_items[0][price]=<monthly|yearly>
success_url=<SITE_URL>/plus/welcome?return=<returnTo>
cancel_url=<SITE_URL><returnTo>?checkout=closed
client_reference_id=<uid>  subscription_data[metadata][uid]=<uid>
customer_update[name]=never   (the email is the customer's, shown and not editable)
```

No `automatic_tax`, and no "tax added at checkout" line on any screen (lead's
call, 8 December 2026). Stripe Tax is an optional step on the owner's #358
dashboard checklist; turning it on later is its own small change.

Passing `customer` is what locks the email: Checkout shows the customer's
address and does not let it be changed. #358 also updates the customer's
email when the account's email changes (`POST /v1/customers/{id}`), so the
receipt address follows the account. The return page asks `/api/me` every two
seconds until `subscription.status` entitles, and says so after a minute
(#364, state F); `success_url` still writes nothing.

### The launch trial — created by our server at sign-up, no Checkout

In `signUp`, after the account is stored and only when `offerOn(now)` (§5):

1. `ensureCustomer` (idempotency key `customer:<uid>`, as today).
2. `POST /v1/subscriptions` with `customer`, `items[0][price]=<monthly>`,
   `trial_period_days=90`,
   `trial_settings[end_behavior][missing_payment_method]=cancel`,
   `payment_settings[save_default_payment_method]=on_subscription`,
   `metadata[uid]`, idempotency key `trial:<uid>`. No payment method is needed
   for a trialing subscription; with none at `trial_end`, Stripe cancels it.
3. `putSubscription` with the API's answer (status `trialing`, `trialEnd`,
   `updatedAt` = the subscription's `created`), and `trialUsedAt` on the
   account in the same write.

**Who may write a subscription** now reads: the signed webhook, and our
server's own authenticated call to Stripe — never the browser. The API answer
is as trustworthy as the webhook (our secret key, Stripe's TLS); the webhook
for the same subscription arrives later stamped no earlier, so `supersedes`
applies it as a no-op or an update. This is what lets sign-up return
`trialing` with its end date (#366's acceptance).

If Stripe fails, the sign-up still succeeds as a Free account and the failure
is logged — a sign-up must not fail because a payment provider was slow, the
same rule as the tape seed. `trialUsedAt` is then not written, and the trial
is **retried** (lead's call, 8 December 2026: a new account must not lose the
launch offer to a transient failure): on the next sign-in or the next
`GET /api/me`, while `offerOn`, `trialUsedAt` is unset and the account has no
subscription, the same three steps run again with the same idempotency key
`trial:<uid>`, so a retry after a call Stripe did complete returns that
subscription rather than a second one. A retry that fails again is logged and
leaves the read answering Free; it never fails the sign-in or `/api/me`.
Single-flight per uid in process, so a burst of `/api/me` reads is one call.

**One per account.** `StoredAccount.trialUsedAt?: number`. Sign-up happens
once per uid, so it is structurally one already; the field makes it a stored
fact for any later path and for the export. A deleted and re-created address
is a new uid and a new trial (accepted, #366).

**Keeping Plus after the trial.** "Keep Plus after the trial" opens the
Customer Portal with `flow_data[type]=payment_method_update`: a card added
there becomes the customer's default, the trial converts at `trial_end` on
the monthly price, and the portal's plan switch (configured with both prices)
moves it to yearly. No second subscription.

### Webhook — `POST /api/billing/webhook`

Handled (`event.ts` `HANDLED`):

| Event | What is written |
| --- | --- |
| `customer.subscription.created` / `.updated` / `.deleted` | status, period end, cancel-at-period-end — as today — plus `trial_end`, `ended_at`, `interval` (`items.data[0].price.recurring.interval`), `priceId` |
| `customer.updated` | `cardOnFile` = `invoice_settings.default_payment_method` is set |

`supersedes(event.at, stored.updatedAt)` guards the subscription fields as
today; `cardOnFile` has its own stamp (`cardUpdatedAt`) so a customer event
and a subscription event cannot overwrite each other's facts.
`customer.subscription.trial_will_end` and everything else are acknowledged
204 and ignored (the reminder is in-app, computed from `trialEnd`). A
subscription whose price is neither configured price is stored with no
`interval`. The dashboard endpoint subscribes to exactly those four types.

### Portal — `POST /api/billing/portal`

Return URL becomes `<SITE_URL>/account#billing` (Account › Plan & billing).
Optional body `{ flow: 'payment_method_update' }` for the trial and past-due
buttons; anything else is a 422. Deleting an account still cancels first and
may fail the delete (unchanged; it covers a trial too, since a trial has a
`subscriptionId`).

### Stored shape (`accounts/ports.ts`, both stores)

```ts
interface StoredSubscription {
  customerId: string; subscriptionId?: string; status: SubscriptionStatus;
  priceId?: string; interval?: 'month' | 'year';
  trialEnd?: number; currentPeriodEnd?: number; endedAt?: number;
  cancelAtPeriodEnd: boolean; cardOnFile: boolean;
  updatedAt: number; cardUpdatedAt?: number;
}
interface StoredAccount { …; trialUsedAt?: number }
```

`store-firestore.ts` `readSubscription` reads the new fields with the same
fail-closed parsing; a document written before them reads `cardOnFile: false`.

## 5. The offer switch

Parsed once at startup by a pure `parseOffer(env)` in a new
**`src/lib/domain/offer.ts`** (tested), read by `server/billing/terms.ts`:

- `LAUNCH_OFFER` unset or `off` → off. `on` → on. Anything else (`yes`, `ON `
  after trimming is fine; `true`, `1`) → **logged and off**.
- `LAUNCH_OFFER_UNTIL` unset → no end date. Set, it must be a real
  `YYYY-MM-DD` calendar date or the **whole offer is off** and the reason is
  logged: a typo must never run the offer forever.
- `offerOn(config, now)`: on, billing not `off`, and New York's date
  (`easternDate` in `domain/extendedBasis.ts`) on or before `until` — the end date is the offer's last day.
  Evaluated per request, so it ends at New York midnight without a restart.
- The one wire field: `ApiPlusTerms.offer`, present only while `offerOn`.
  Lock buttons, the sign-up box, the plans page line and the corner card read
  it through `state/plus.svelte.ts`; none reads an environment variable or a
  date of its own. Without `until`, no surface prints "Offer ends …".
- Sign-up decides by the same `offerOn` on the server, so a page loaded
  before the end date and submitted after it creates a Free account.

The trial's end date the sign-up box prints before the account exists is
`today + trialDays` on the reader's clock; the account page prints Stripe's
`trialEnd` afterwards.

## 6. Kept but locked

**Stored.** Nothing changes in the store when Plus ends: lists stay in
`users/{uid}` in their order, notes stay in `users/{uid}/notes/{SYMBOL}`.
No job runs at period end; the lock is computed on every read from `planOf`.

**Which lists are open.** On Free, `openLists` opens the first `FREE_LISTS`
lists in stored order (the first is always `watchlist`); lists 3–10 are
locked. Deleting an open list opens the next one — Free keeps two, whichever
two are first.

**`GET /api/me` lists**:

```ts
export interface ApiLockedList { id: string; name: string; count: number; updatedAt: number; locked: true }
// ApiAccount.lists: (ApiList | ApiLockedList)[]
```

A locked list's symbols are withheld (the server is the gate), its name and
count are not — the switcher draws "Dividend 12" with a PLUS chip, and
choosing it opens the lock card.

**Refused while locked:** `PUT` on a locked list, `POST` a third list,
`POST`/`PATCH` a note — 402. **Allowed:** `DELETE` of a locked list or a
kept note (Settled, 2), deleting the account, the download.

**Active list.** `activeListOf(prefs, openLists)` — a `prefs.activeList`
naming a locked list reads as the first open list. `prefs.activeList` is
**not** rewritten, so renewing Plus returns the reader to the list they left.

**The download.** `exportAccount` reads `stored.lists` and every note
directly, never the trimmed `/api/me` view, so it always holds every list's
symbols and every note's text. A test pins this.

**Drafts.** `state/notes.svelte.ts` keeps no `localStorage` draft for a
symbol whose notes read is refused (revised 10 December 2026: the tab is the
Notes showcase, with no composer).

## 7. CLAUDE.md, `design/account.md` and the README (#357)

An outline; the text is written in #357 with the owner's dates.

- **CLAUDE.md, `## Billing`** — replaced: Meridian has two tiers, Free and
  Plus, $2 a month or $20 a year (owner, 4–8 December 2026, reversing
  2026-10-31). The six features, the free slices and where they are trimmed;
  `preview` and 402; `private`; the poster token; the trial written by our own
  API call as the second allowed writer; `LAUNCH_OFFER`; kept-but-locked. The
  surviving paragraphs (no SDK, subscription in the accounts store, no `plan`
  field, `past_due` entitles, gate only in `routes/api/`, `private`, signed
  webhook, delete cancels first, `off` gates nothing) stay, renamed. It says
  that the 60-second plan memo assumes one server process, as production runs.
- **"Things that are deliberate", "Meridian has one tier"** — replaced by
  "Plus holds six things and every lock shows a real slice"; the four
  formerly-gated features named as free.
- **One-tier mentions elsewhere**: the Accounts section's list cap ("two
  lists… a paid tier would raise it") becomes Free 2 / Plus 10 × 50; the
  `PRO_WATCHLIST` sentence goes; the layering block's
  `routes/api/billing/` line ("dormant") is rewritten; the X poster section
  gains the token.
- **`design/account.md`** — decision 1 ("One tier") and decision 5's "a plan
  or billing tab" are struck through with the owner's reversal and a pointer
  to #365 and this file; §6 (lists) and §7 (download includes locked data).
- **README "Known gaps, all deliberate"** — the one-tier line rewritten.
- `domain/congress.ts` point 5 and `data/api.ts`'s "paid tier (dormant)"
  header rewritten.

## 8. The implementation split

Waves run in order; issues inside a wave touch disjoint files and can run in
parallel sessions. A file listed under one issue is that issue's alone within
its wave.

### Wave 1 — #357 alone

**#357 Feature table and server gates.** The contract and the server, and
just enough client to compile and keep Signal Read whole. Billing is off in
production until #358's keys, so nothing a reader sees changes when it lands.

- `src/lib/data/api.ts` — every Plus type in this document, including the
  `ApiSubscription` fields #358 fills and `ApiPlusTerms.offer` #366 fills.
- `src/lib/domain/billing.ts` (+ test), `domain/account.ts` (+ test:
  `FREE_LISTS`, `PLUS_LISTS`), new `domain/previews.ts` (+ test),
  `domain/earnings.ts` (`newestPrint`), `domain/checks.ts` (+ test: exported
  `insiderCheck`, `CheckInput.insider`), `domain/congress.ts` (docblock).
- `src/lib/server/billing/index.ts` (`access`, `requireFeature(locals,…)`,
  memo, `billingFailure` `source`), `entitlements.ts`, new `poster.ts`, new
  `terms.ts` (`billable` only at first).
- `src/hooks.server.ts`, `src/app.d.ts`.
- Routes: `api/chain/[symbol]`, `api/screen`, `api/extended/[symbol]`,
  `api/social/[symbol]` (opened); `api/earnings/[symbol]`,
  `api/income/[symbol]`, `api/ownership/[symbol]`, `api/macro`,
  `api/politicians`, `api/politicians/[member]`, `api/me/notes/**`,
  `api/me/lists/**`; new `api/plus`.
- `src/lib/server/accounts/index.ts` (list and note gates, `toAccount` lists,
  export untouched and pinned), `accounts.test.ts`.
- Client, minimal: the stores of the five gated reads typed as their unions
  (`state/earningsHistory`, `ownership`, `macro`, `politicians`, `notes`),
  `state/watchlist.svelte.ts` (open lists only, locked ones carried),
  `state/signalReads.svelte.ts` (`bandInputs` passes the preview's
  `insider`); panels treat a slice as not-yet-drawn until waves 3.
- `scripts/post/run.mjs`, `.github/workflows/post-x.yml`, `scripts/README.md`.
- `CLAUDE.md`, `design/account.md`, `README.md`.

Acceptance as written in the issue, with `BILLING_DRIVER=memory` for the curl
runs, and `npm run check`, `npm run test`.

### Wave 2 — #358 and #359 in parallel

**#358 Stripe.** `server/billing/config.ts` (+ test), `ports.ts`
(`checkoutUrl` takes the price, new `createTrial`, `prices`), `payments-stripe.ts`,
`payments-memory.ts`, `event.ts`, `index.ts` (checkout body, portal flow and
return URL, `applyEvent` fields, `startTrial` for #366 to call),
`billing.test.ts`, `server/billing/terms.ts` (prices),
`accounts/ports.ts`, `store-firestore.ts` (+ test), `store-memory.ts`,
`routes/api/billing/checkout`, `portal`; the email sync in
`accounts/index.ts`'s email-change path; `.env.example`, `SETUP.md`,
`deploy/README.md`. Owner list for the dashboard, from #358, sent when this
PR opens.

**#359 Lock UI.** New `src/lib/ui/PlusChip.svelte`, `LockCard.svelte`,
`LockedTile.svelte` (no product knowledge: copy and the action come in as
props and snippets); new `src/lib/state/plus.svelte.ts` (terms, the
signed-in/out `features`, `openSheet(intent)` — the seam #364 fills; until
then it navigates to `/plus`); chips and dots in `lib/shell/TopBar.svelte`,
`BottomTabs.svelte`, `shell/destinations.ts`, `terminal/drawer/Drawer.svelte`;
tokens in `src/styles/tokens.css` if the chip needs one. Phone check in
`check:ui`.

### Wave 3 — two groups, each starting when its dependencies have merged

Following the owner's order in #367: **#360, #361, #362** start once #357
and #359 have merged; **#363, #364, #365** start once #358 has merged (and
#359, for `state/plus`). The groups may overlap in time; their files do not.

| Issue | Owns | Notes |
| --- | --- | --- |
| #360 Earnings and Ownership | `terminal/drawer/EarningsTab.svelte`, `OwnershipTab.svelte`, `IncomeFlow.svelte` (402 → tile), `domain/chartOverlays.ts` (`chartPrints`, + test), the two `prints={…}` props in `routes/(app)/terminal/[[symbol]]/+page.svelte` | the page's other lines are nobody else's in this wave |
| #361 Macro and Congress | `routes/(app)/macro/+page.svelte`, `routes/(app)/politicians/+page.svelte`, `politicians/[member]/+page.svelte`, their components under `lib/` | 402 on a member page draws the lock in place |
| #362 Notes and lists | `terminal/drawer/NotesTab.svelte`, `state/notes.svelte.ts`, `shell/watchlist/ListHeader.svelte`, `account/ListsSection.svelte`, `state/watchlist.svelte.ts` (the "New list" reason) | server half landed in #357 |
| #363 Plans page | new `routes/(app)/plus/+page.svelte`, `lib/plus/PlanCards.svelte`, `PlanTable.svelte` | reads `state/plus` only |
| #364 Upgrade sheet and return | new `lib/plus/UpgradeSheet.svelte`, `routes/(app)/plus/welcome/+page.svelte`, the sheet's mount and the `checkout=closed` toast in `routes/(app)/+layout.svelte`, `openSheet` in `state/plus.svelte.ts`, the post-sign-up continuation in `routes/(auth)/signup/+page.svelte` and `state/auth.svelte.ts` | only wave-3 issue that edits `state/plus` and the layout |
| #365 Plan & billing | new `lib/account/PlanSection.svelte`, `routes/(app)/account/+page.svelte`, new pure `domain/plan.ts` (`billingState`: active · trial · past_due · ending · free; + test) | |

Moves against the issues as written: the list and note **server** gates move
from #362 into #357 (they are the same gate code); the PLUS chips' placement
in the drawer and nav is #359's, not #360/#361's; `api.ts` is #357's alone.

### Wave 4 — #366 alone

**#366 Launch offer.** New `domain/offer.ts` (`parseOffer`, `offerOn`,
`trialReminder` — from 7 days before `trialEnd`, trialing, no card;
`cornerCardDue` — signed out, offer on, second stock opened, not on a lock,
not dismissed; + tests), `server/billing/terms.ts` (offer), the trial in
`accounts/index.ts` `signUp` and its retry in `signIn` / `readAccount`
(calling #358's `startTrial`), the sign-up box in
`routes/(auth)/signup/+page.svelte`, the lock button's offer state in
`lib/ui/LockCard` consumers via `state/plus`, new
`lib/plus/OfferCorner.svelte` mounted in `routes/(app)/+layout.svelte`, the
reminder in `lib/shell/AccountNotice.svelte`.

## Settled (lead, 8 December 2026)

1. **Macro "Set [date]"** is `rangeSince`, derived by #361 from the New York
   Fed's reference-rate history; where that cannot establish it, the card
   reads "Effective {date}". No owner wording needed.
2. **Deleting** a kept note or a locked list is allowed, for privacy. Create
   and edit are refused with 402.
3. **Free's open lists** are the first two in stored order; deleting one
   opens the next.
4. **E badges** stay for older prints through `earlier` — intended, per #360.
5. **Stripe down at sign-up**: the account is Free and logged, and the trial
   is retried on the next sign-in or `GET /api/me` while the offer runs,
   `trialUsedAt` is unset and no subscription exists, with the same
   idempotency key (§4).
6. **Tax**: built without `automatic_tax` and without the "tax added at
   checkout" line; Stripe Tax is an optional owner step in #358.
7. **The 60-second plan memo** on one VM is accepted; CLAUDE.md says it
   assumes one process.
8. **The insider check's "today"** on a slice is the server's New York date,
   accepted.
9. **Wave timing** follows the owner's order (§8).

## Risks that remain

1. **Card on file** depends on `customer.updated`. The portal sets the
   customer's default payment method, so it arrives; if one were missed, the
   trial reminder would show for a trial that will in fact convert. The
   account page's trial state reads Stripe's status either way.
2. **One process.** The plan memo and the trial retry's single-flight are
   in-process; a second production instance would need both moved, and
   CLAUDE.md will say so.
3. **`rangeSince`'s source.** If the New York Fed's history read is shorter
   than the time since the last change, the date cannot be established and the
   card falls back to "Effective {date}" — correct, but less than the screen.
