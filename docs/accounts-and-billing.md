# Accounts & Meridian Plus Billing

> Moved from `CLAUDE.md` during agent file cleanup. See [AGENTS.md](../AGENTS.md) for the summary and rules.

## Accounts

Identity Platform for credentials, Firestore for personal data, both reached
only from `lib/server/accounts/`. The browser holds a five-day `__Host-session`
cookie and nothing else.

**The cookie is verified on every request, and that is affordable** because
`verifySessionCookie` without `checkRevoked` is a local signature check against
Google's cached certificates — no network call. `checkRevoked` costs a round trip
and is spent only on writes under `/api/me`. The residual is stated rather than
hidden: a stolen cookie can read profile data until it expires or a write is
attempted. `hooks.server.ts` resolves it once into `locals.session`; no route
reads a cookie itself.

**Notes are private data in the same store** (`design/notes.md`, section 9):
`users/{uid}/notes/{SYMBOL}`, one document a name holding at most 100 notes,
each save, edit or delete one transaction on it (a name's every note too,
`DELETE /api/me/notes/{SYMBOL}`), `deleteAll`'s
`recursiveDelete` taking them with the account; `/api/me/notes` is 401 signed
out, 404 for a malformed symbol or an unknown id, 422 naming the field, and
the index reads each name's `count` and `latest` through a field mask, never
its notes.

**A failed sign-in says "Email or password is incorrect", for both, always** —
and an unknown address still costs a full password derivation, so the two cannot
be told apart with a stopwatch either. Whether a given person has an account on a
trading product is not public information. The `Identity` port refuses to *carry*
the difference: `signIn` returns `null` for no-such-user, wrong-password and
disabled alike, so no caller can leak it by accident. `POST /api/auth/reset`
answers 204 either way for the same reason. Sign-up cannot keep that promise and
does not pretend to — a taken address has to be reported — and the mitigation
there is the throttle.

**Throttling is not defence in depth here.** Calling Identity Platform from our
server means every attempt reaches Google from one egress address, so its own
per-IP heuristics see a single client. `throttle.ts` replaces a defence this
architecture switches off, keyed on both the address *and* the email so a
distributed spray against one account still runs out.

**Two drivers behind each port.** `gcp` is Identity Platform and Firestore;
`memory` is an in-process implementation that a fresh clone runs on, so
`npm run dev` and `npm test` need no credentials and no project. It is not a
fake — passwords are scrypt-hashed, revocation revokes — but it announces itself
at startup and **refuses to start under `NODE_ENV=production`**, because a
deployment that looks healthy, accepts sign-ups and loses them at the next
revision is a failure discovered by a user.

**The password rule is the form's rule**, to the character: at least ten
characters, one of them not a letter. It lives in `domain/account.ts`, the hint's
green state reads the same function, and Identity Platform's own policy has to be
configured to match. A server that quietly wanted more would reject a password
the form had just marked as acceptable. That policy can say "ten characters" but
not "one of them not a letter", so a reset does not use Google's hosted page:
the mail links to our `/reset`, and `POST /api/auth/reset/confirm` checks the
whole rule before Identity Platform sees the password.

**Persistence is a write-through, not a rewrite.** `watchlist.symbols` is still
the render source of truth and `add()` is still `push` — the network write
happens behind it, debounced, as a whole-list `PUT`. Wholesale because order is
part of the value and a whole-array write is idempotent, so a retry cannot
produce an order nobody asked for. A failed write rolls back to the last
acknowledged state *unless the rail was edited since*; preferences are allowed to
fail quietly, a watchlist is not, because one that silently disagrees with the
server is one you curate twice.

**An account keeps two lists on Free and ten on Plus, fifty names each on
both** (`FREE_LISTS`, `PLUS_LISTS` and `MAX_WATCHLIST` in `domain/account.ts`,
read through `entitlements`; owner, 4 December 2026). Lists past the plan's
cap — lists 3–10 after Plus ends — are kept, never deleted: `GET /api/me`
lists them as `ApiLockedList` (name, count, date, no symbols), a `PUT` on one
or a third list on Free is a 402, a `DELETE` is allowed and opens the next
(`openLists`: the first two in stored order). And
`watchlist.lists` is the one copy of them on the client: the rail draws the
active one (`watchlist.symbols`, where every add goes — the Viewing row's
"Keep on Semis", search opened from the +, the screener's +) and the account
page counts all of them, so neither trails the other. `prefs.activeList`
remembers the list on show; an id the account no longer has is its first.
`POST /api/me/lists` creates one with a server-set id, `DELETE
/api/me/lists/{id}` removes one, and a rename rides the list's own `PUT`;
past ten, or the last list, is a 422, checked by each store inside the
write. A `prefs.activeList` naming a locked list reads as the first open one
and is not rewritten, so renewing returns the reader to it. Signed out there is one list, the browser's, and no switcher.

Signed out, the same path writes `localStorage`, and that is **the browser's
list, never merged with an account's** (owner, 30 November 2026). Signing in
shows the account's list as stored, writes nothing back and leaves the
browser's list untouched, so signing out shows it again.

**A new account seeds from the browser's list** when the visitor curated one:
sign-up sends it, and the server keeps what `seedList` in `domain/account.ts`
accepts — `SYMBOL`-shaped, deduplicated, at most `MAX_WATCHLIST`, malformed
entries dropped rather than refused. No list, or nothing left of it, and the
account seeds from the live tape — the eight largest names, the gesture the
rail's empty state already offers — rather than eight tickers typed into a
constant. If the tape read fails the list starts empty, because a sign-up must
not fail because Nasdaq was slow.

## Billing: Meridian Plus

**Meridian has two tiers, Free and Plus** — $2 a month or $20 a year (owner,
4–8 December 2026). This **reverses** the owner's decision of 2026-10-31
("treat everything the same tier for now"), under which the billing machinery
was built and kept dormant. The design is `design/plus.md`; the plan is #367
and its issues #357–#366. Production keeps billing **off** — nothing gated,
`/api/billing/*` answering 404 — until the owner adds the Stripe keys (#358).

**Plus holds six things** (`PLUS_FEATURES` in `data/api.ts`): the Earnings tab
(its four prints and the income-statement Flow), the Ownership tab (the whole
13F register, its changes, the insider counters and Form 4 rows), Macro
(meetings, the median path, releases, the curve, EFFR and SOFR), Congress
(every window, member pages, holdings), Notes (up to 100 a name), and ten
watchlists (Free keeps two; fifty names each either way). **Everything else is
free to everyone**, including the four things the dormant layer once named —
the option chain, the screener's per-symbol columns, extended-hours prices and
the chatter history — and **Signal Read, whole**: its sentence does not change
by plan.

**A locked feature is a showcase of it** (owner, 10 December 2026: "I want to
lock the entire feature. Rather than now some pages would show a little sneak
peek." — reversing the free slices of 4 December; 11 December: "Think of this
similarly to product marketing page … A product marketing page, a landing
page. Make it nice."). A reader who is not entitled sees
`plus/PlusShowcase.svelte`, a small landing-page section for the feature: a
"Meridian Plus" eyebrow with the lock, a headline about what the reader gets, a
lede, three points with icons, and the button for their state — no figure,
row, date, count or "N more" from the feature. Every word of it, for all seven
surfaces, is one table, `data/plusShowcase.ts`. Beside the copy (from 720px of
its own box; under it, narrower) are the **product shots** (owner: "the
pictures that is like a product advertisement screenshots"), framed so they
never read as the page's content: the desktop shot in a browser window, the
phone shot in a phone over its corner, on a stage of their own
(`--showcase-*` in `tokens.css`), capped so their text is thumbnail-sized, with
a "Preview · example data" chip; both lazy, with `alt` text. The pictures are
the app's own components drawn from `data/samples.ts` — one fictional company,
Example Corp (`EXMPL`), made-up holders, insiders and members of Congress,
every date in a 2029–2031 sample year, fixed values typed by the `Api*` wire
types — on the dev-only page `/dev/plus-shots/{shot}`, through each
component's `sample` prop, which no app page passes; `npm run plus:shots`
(`scripts/plus-shots.mjs`) retakes them after a design change and they are
committed. No picture names a real company, fund, member or person, and none
credits a publisher (no "From the SEC", no Clerk disclosure, no sources line,
no "Treasury curve"). The lock asks for nothing but its two images, and the server
is unchanged by it. The
trim is still the server's, never the browser's, and a route has two answers
for that reader. **Where a free feature reads the same response, it answers
`200` with that feature's inputs and nothing else**: the route reads its full
composition through `cache.ts` as before, asks `access(locals, feature)`, and
cuts with a pure function in `domain/lockedAnswers.ts` — a body marked
`locked` that **omits** the withheld fields rather than emptying them, so an
empty list on a whole body still means "none". What travels, and for whom:
`/api/earnings`, every print's period, date and EPS and `missing` — Signal
Read's Earnings check and the price chart's "E" badges; `/api/ownership`, the
insider check's finding, judged on the server over the whole record
(`CheckInput.insider`) — Signal Read; `/api/macro`, the 2- and 10-year yields
on the latest curve, its date and the next decision's days — the rail's Rates
block; `/api/me/notes`, each kept name and its count — the account page, which
lists them to delete. `partial` survives — a feed that is down reads as down,
never as a lock. **Where nothing free reads it, the route refuses before its
read** with `402`, `{ error, source: 'plus', status: 402, code:
'payment_required' }`: the income statement, the Congress feed and member
pages, one name's notes. Note writes and a third list are the same 402.
Because the cut is after the cache, the rail's `/api/read` still reads the
whole, and `lockedAnswers.test.ts` proves Signal Read's sentence is the same
by plan.

**When Plus ends, nothing is deleted** (owner, 7 December 2026). Notes and
lists 3–10 stay in the store; the lock is computed on every read from
`planOf`. Reads answer the lock — a name's notes a 402, the index each kept
name and its count, `/api/me` the locked lists by name and count; writes are a
402; deleting a kept note, a name's kept notes (the account page's Delete) or
a locked list is allowed (lead, 8 December 2026);
the account download reads the store directly and always holds everything
(`exportAccount`, pinned by a test).

**Who is entitled.** Billing off: everyone, to everything. A signed-out caller:
locked — Plus needs an account. A session: its plan, read from the accounts
store through a **sixty-second in-process memo** keyed by uid, dropped by the
webhook's write and by sign-up. **The memo assumes one server process**, which
is how production runs (one VM); a second instance would need it moved. The X
poster: `POSTER_TOKEN` (below, and `## Posting to X`).

**Gated responses are `private` while billing is on, entitled or not, and
`public` while it is off** (`gatedCache`). A gated route answers different
things to different callers, so `public` on `/api/ownership` would let a CDN
hand one reader's whole register to the next reader's lock — a paywall
defeated by a cache header. Only the *edge* cache is lost; `cache.ts` still
holds and single-flights the upstream read. `/api/plus`, the terms, is the
same for everyone and `public`.

Stripe for subscriptions, driven from `lib/server/billing/` over its REST API —
no SDK, for the reason `identity-gcp.ts` calls Identity Platform by hand. The
browser never holds a publishable key, a client secret or a card field: Checkout
and the Customer Portal are Stripe-hosted pages, our server asks for a URL and
the browser follows it. `/api/*` stays the only origin the page talks to, and no
card number is ever in scope here.

**The subscription lives in the accounts store, not a store of its own.** What
someone pays for is their private data, and "`lib/server/accounts/` is the only
code that can read private data" is a sentence this repository keeps true. The
billing layer drives Stripe and has no database.

**There is no `plan` field.** There is a Stripe status, and `planOf` in
`domain/billing.ts` is the only thing that turns one into access — so a lapsed
subscription stops entitling the moment its status changes, with no second write
to forget. `trialing` entitles. `past_due` deliberately still entitles: Stripe
retries a failed renewal for about two weeks, the usual cause is an expired
card, and cutting someone off on the first failed attempt costs more than two
weeks of service. `unpaid` is what it becomes when those retries are exhausted,
and that does not.

**The launch offer** (#366): while `LAUNCH_OFFER=on` runs (through
`LAUNCH_OFFER_UNTIL`, a New York date) and billing sells, an account created
then gets 90 days of Plus with no card — `startTrial` from `signUp`, retried
on the next sign-in or `/api/me` while it still runs and only for accounts
created during it (`trialOwedAt`) — and `ApiPlusTerms.offer` is the one field
the sign-up box, the lock buttons, the plans page and the corner card read
(`domain/offer.ts`; reminder in-app only, from seven days before the end).

**The gate is in `routes/api/`, and can only be there.** The app is
`ssr = false`, so anything the client does with `ApiEntitlements` is
presentation — a hidden button is a hidden button, not a locked door, and
`/api/ownership/NVDA` is one `curl` away regardless. `access` and
`requireFeature` are the paywall; the wire's `features` list exists so the UI
draws its chips from the same table the server refuses from, and a panel draws
from its own response (`locked`, a 402, or the whole), never from `features`.

**The X poster's token.** `POSTER_TOKEN` (at least 32 characters; shorter is
logged and treated as unset), sent as `x-meridian-poster`, turns into
`locals.poster` in `hooks.server.ts` — GET and HEAD only, compared in constant
time over SHA-256 digests — and entitles the four market features (earnings,
ownership, macro, congress), never notes or lists. No account, no Stripe
record; one log line a request it entitles, never the token.

**Only a signed webhook grants access.** `success_url` is a redirect target
anyone can visit, so reaching it proves nothing and writes nothing. The HMAC in
`signature.ts` is the entire authentication of `POST /api/billing/webhook` — that
route has no session, because Stripe calls it from its own servers. Stripe
delivers unordered and at-least-once, so every write is guarded by the *event's*
timestamp (`supersedes`); that is also what makes redelivery idempotent without a
processed-event table. The second allowed writer is our server's own authenticated call to Stripe
that creates the launch trial (`startTrial`, built in #358, called from sign-up
by #366): an answer as trustworthy as the webhook — our secret key, Stripe's
TLS — stored through the webhook's own merge and stamped with the
subscription's `created`, so the webhook for it lands as a no-op or an update.
`cardOnFile`, from `customer.updated`, carries its own stamp, so a card event
and a subscription event cannot overwrite each other.

**Deleting an account cancels the subscription first, and may fail the delete.**
The customer id lives in the record the deletion erases, and once it is gone
nothing can reach the portal to stop the charges. It is the one ordered pair of
operations in the private API.

**With no Stripe keys configured, nothing is gated** — the opposite of the
accounts layer's refusal, and deliberate. A gate is a promise there is a way
through it; with no checkout page, gating would not be a paywall but a feature
that stopped working on `git clone`. `ApiEntitlements.billable` and
`ApiPlusTerms.billable` are how the client tells "you could upgrade" from "this
build sells nothing", the same job `durable` does for chatter history. The
`memory` billing driver, which grants Plus to anyone who asks, refuses to start
under `NODE_ENV=production`.

**The owner's preview** (`PLUS_PREVIEW`, a list of email addresses;
`server/billing/preview.ts`, `domain/plusPreview.ts`) lets the owner see Plus in
production before Stripe: a signed-in account whose listed address is verified
is answered as if billing were on, in the state a "View as" chip picks (Free,
Plus, Trial, Past due, Plus ended, Visitor; the offer on or off), through the
same `access`, locks and entitlements. "Verified" is the store's copy,
which only our `/account/action` page writes; a stored `false` is checked
against Identity Platform (one lookup by uid, on sign-in and at most once a
minute on reads, `domain/verifiedSync.ts`) and repaired toward `true` only,
because a link opened on Google's hosted page confirms the address there
alone. It is safe because it is per request
and per account: everyone else's answers, headers and cookies are unchanged,
`billable()` and `/api/billing/*` are untouched, the state is the owner's own
cookie and is never written to the account, and every answer it changes is
`private, no-store`.


