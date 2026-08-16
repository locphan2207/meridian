# `src/routes/api/`

Nineteen endpoints, in two halves that share nothing but a prefix.

**Eleven market routes** — the reason this app has a server at all: none of the
upstreams behind them sends a CORS header, so a browser cannot read them
directly. They are cached, public, and identical for every visitor.

**Eight account routes** (`auth/*`, `me/*`) — the opposite of that in every
respect. No cache, no upstream anyone else could call, and a session. They are
the only code in this repository that can read a credential or one person's
private data, and everything interesting about them is in
[`$lib/server/accounts/`](../../lib/server/accounts/README.md).

## Routes are thin on purpose

Every handler here is the same four moves, and nothing else:

```ts
export const GET: RequestHandler = async ({ params, url }) => {
  // 1. validate — reject, never default
  if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol)) return notFound(symbol);

  try {
    // 2. call exactly one composition function from $lib/server/
    const record = await company(symbol);
    // 3. absent is a 404, not an empty body
    if (!record) return notFound(symbol);
    // 4. answer with a cache spec matching the data's real TTL
    return ok(record satisfies ApiCompany, { maxAge: 300, swr: 3600 });
  } catch (e) {
    return failed(e);
  }
};
```

Fetching, retrying, caching and composing all live in `$lib/server/`. If a
handler here grows a second upstream call or a derivation, it belongs down
there instead — the one exception is the PEG denominator in `company`, which is
a presentation-driven derivation and says so.

## The endpoints

| Route | Query | Fresh | SWR |
| --- | --- | --- | --- |
| `GET /api/snapshots` | `symbols=` (≤40) | 15s | 60s |
| `GET /api/extended/[symbol]` | — | 60s | 300s |
| `GET /api/company/[symbol]` | — | 300s | 3600s |
| `GET /api/bars/[symbol]` | `range=` (`1D` …) | 60s / 900s | 300s / 3600s |
| `GET /api/chain/[symbol]` | `expiry=YYYY-MM-DD` | 120s | 600s |
| `GET /api/crowd/[symbol]` | — | 300s | 900s |
| `GET /api/overview` | — | 60s | 300s |
| `GET /api/universe` | `limit=` (≤1000, default 250) | 60s | 300s |
| `GET /api/rows` | `symbols=` (≤40) | 300s | 3600s |
| `GET /api/search` | `q=` (≥2 chars) | 300s | — |
| `GET /api/news` | `symbol=`, `limit=` (≤60) | 120s | 600s |

`/api/bars` carries two specs: a `1D` range is still filling in, while daily
ranges cover sessions that have closed and cannot change again.

## The account routes

| Route | Does | Session |
| --- | --- | --- |
| `POST /api/auth/signup` | Create the account, seed its watchlist from the live tape, sign in. | — |
| `POST /api/auth/signin` | Exchange credentials for a session cookie. | — |
| `POST /api/auth/signout` | Clear it; `{ everywhere: true }` revokes every session. | required |
| `POST /api/auth/reset` | Send the reset mail. | — |
| `GET /api/me` | Profile, preferences and lists in one read. | required |
| `PATCH /api/me` | Display name, preferences, or both. | required |
| `DELETE /api/me` | Everything: the Firestore subtree and the Identity Platform record. | required |
| `PUT /api/me/lists/watchlist` | Replace a list's symbols wholesale. | required |

Every one answers `Cache-Control: no-store, private`. The table above has no
freshness column because there is no correct value for one: an account is not
something a CDN may hold, and the market routes' whole design question — what
TTL is honest for this figure — has no counterpart here.

Two behaviours are worth knowing before reading the handlers:

- **`POST /api/auth/reset` always answers 204**, whether or not the address has
  an account. It needs no password to call, so an answer that distinguished the
  two would be a membership oracle open to anyone.
- **No `GET` in this app mutates anything.** That is what makes `SameSite=Lax`
  sufficient: Lax withholds the cookie from cross-site writes but permits a
  top-level `GET` navigation.

For **what each route fills and which upstream answers it**, see
`$lib/data/README.md`. For **how it is fetched and cached**, see
`$lib/server/README.md`.

## Reject, don't default

A malformed symbol, an unknown `range` and a non-ISO `expiry` are all 404s
rather than quietly-substituted defaults. Answering `3M` for a mistyped range
would put a number under a label that disagrees with it, and the caller would
have no way to tell — which is the exact defect class this data layer was
rewritten to remove.

## What a status means

| Status | Means |
| --- | --- |
| `200` | Answered. An empty array is a valid answer — the rail asks for snapshots before a watchlist is restored. |
| `404` | **No such thing**, and that is usually normal: an unknown ticker, a name with no listed options, nobody posting about it. Held 60s so a typo doesn't rescan every upstream per keystroke. The UI states the absence; it does not raise an error. |
| `502` | **The feed is down.** An upstream refused us or never completed. This is what raises the stale banner. A 5xx or a never-completed request from upstream becomes a 502 here, because their 5xx is not ours. |
| `4xx` | Passed through from the upstream — their refusal, their status. |
| `500` | A bug in our own code. Anything that isn't an `UpstreamError` lands here. |

Failures answer `{ error, source, status }` with the upstream's own words, and
those words are rendered — in the status chip's tooltip and search's footer.
Every error response is `no-store`.

## `prerender = false`, on every route

The app is a client-rendered SPA (`ssr = false` in `src/routes/+layout.ts`) but
it ships on `adapter-node`, not a static host. These routes are live request
handlers and must never be captured at build time — a prerendered quote is a
quote frozen at the moment of the build.

## Batched vs per-symbol

`/api/snapshots` and `/api/rows` take a `symbols` list because the callers are
a watchlist and a screener page — twenty round trips for twenty rows would be
twenty round trips. Both cap at 40 through `symbolList`, which also uppercases,
dedupes and drops anything that isn't ticker-shaped. The cap matters: a screener
row costs five upstream reads, so an uncapped list is a way to ask this server
to make a thousand requests on one click.

Everything genuinely per-symbol stays a path parameter, so it caches per symbol
at the edge.

## Colocation

The `[symbol]` folders hold nothing but `+server.ts`. Non-`+` files in a route
folder — this README included — are ignored by the router.
