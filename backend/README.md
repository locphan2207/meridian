# `backend/`

The account half of Meridian: sign up, sign in, settings, and the personal
watchlist. A separate Node service with **no dependencies** — Node's own SQLite,
crypto and HTTP server — and its own database, port and lifecycle.

The app above it reads market data through `src/routes/api/`, which exists
because the upstreams send no CORS headers. This service exists for the opposite
reason: it holds the one thing that is *not* public. Nothing here calls Cboe,
Nasdaq, CNN or Stocktwits, and nothing there reads a user.

## Running

```bash
cd backend
npm start          # http://127.0.0.1:5175, creates data/meridian.db on first run
npm run dev        # the same, restarting on edit
npm test           # 90 tests, no network, about five seconds
npm run check      # tsc --noEmit (the only thing that needs npm install)
```

No `npm install` is required to run or test it. The two devDependencies are
TypeScript and its Node types, and they exist for `npm run check` alone — the
service itself imports nothing outside `node:`.

Nothing needs configuring either. `.env.example` documents every knob and every
one has a working default; see it for the cookie and origin settings that a
real deployment does need to set.

## Why a second service rather than more `src/routes/api/`

SvelteKit could serve these routes. The reason they are not there:

- **The app is `ssr = false` and deploys as static files.** `src/routes/api/` is
  a cache in front of four public upstreams — it holds nothing, and losing it
  loses nothing. Accounts are the opposite: durable state that has to be backed
  up, migrated and kept when the front end is rebuilt or redeployed.
- **Different blast radius.** This process is the only thing that can read a
  password hash or a session token. Keeping it out of the bundle that also
  proxies four third-party APIs is worth a port.
- **Different scaling.** The market cache wants to be everywhere; the account
  database wants to be one writer. Those are opposite deployment shapes.

## How it runs TypeScript with no build

`node --experimental-strip-types` erases the types and runs the file. That is
why imports name `.ts` files, and why there is no `dist/`, no bundler and no
build step between an edit and a running server. It also means the code avoids
the TypeScript that cannot be erased — no enums, no namespaces, no parameter
properties — which `erasableSyntaxOnly` in `tsconfig.json` enforces.

`node:sqlite` is experimental in Node 22 and its warning is silenced in the npm
scripts, not in the code, so running a file directly still shows it.

## The API

Everything is JSON under `/api`, everything answers `Cache-Control: no-store`,
and every failure is `{ error, status, code?, field? }` — the same shape the
app's own `isApiError` guard already reads.

| Method | Path | Does |
| --- | --- | --- |
| `GET` | `/api/health` | Liveness. Touches no storage. |
| `POST` | `/api/auth/signup` | Creates the account, its settings and its starting watchlist. Signs in. |
| `POST` | `/api/auth/login` | Signs in. |
| `POST` | `/api/auth/logout` | Ends this session. |
| `POST` | `/api/auth/logout-all` | Ends every session, this one included. |
| `GET` | `/api/auth/sessions` | Where you are signed in, current one marked. |
| `DELETE` | `/api/auth/sessions/:id` | Revokes one of them. |
| `GET` | `/api/me` | User, settings and watchlist in one read. |
| `PATCH` | `/api/profile` | Name, and email (which re-asks for the password). |
| `PUT` | `/api/password` | Changes it, and ends the other sessions unless told not to. |
| `DELETE` | `/api/account` | Deletes everything. Re-asks for the password. |
| `GET` `PATCH` | `/api/settings` | Preferences. A patch changes only the keys it carries. |
| `GET` | `/api/watchlist` | The rail, in order. |
| `PUT` | `/api/watchlist` | Replaces it — the reorder and the clear. |
| `POST` | `/api/watchlist` | Appends one symbol. |
| `DELETE` | `/api/watchlist/:symbol` | Removes one. |

Signup, login and `/api/me` all answer with the same `ApiAccount` — user,
settings and watchlist together — so a client hydrates the whole shell in one
request instead of three. Every watchlist route answers with the whole list for
the same reason.

`src/api.ts` is the contract, and is the file to read first.

## Sessions

A session is 32 random bytes in an `HttpOnly` cookie, stored as a SHA-256 hash.
No JWT: the two things this product actually needs — "sign out my other devices"
and "changing my password ends every other session" — are a `DELETE` here and a
denylist you would have to build and store anyway with a signed token.

A token may also be presented as `Authorization: Bearer`, which is what makes
the API usable from something that is not a browser.

Because a cookie is attached to a cross-site request automatically, every write
that carries an `Origin` has to carry one this service recognises — checked once
in `app.ts`, so no route can forget it, and so it also covers login itself. A
request with no `Origin` at all was not sent by a browser and is authenticated
by its token alone.

## Passwords

scrypt at N=32768, salted per password, parameters stored alongside the hash so
the cost can be raised later and old hashes upgraded on the next successful
sign-in. The rule is the one the signup form already states — at least ten
characters, one of them not a letter — and not a character more, because a
server that quietly wanted a symbol too would reject a password the form had
just marked as good.

A sign-in against an unknown address still spends a full scrypt derivation, and
gets the same sentence as a wrong password. Whether a given person has an
account here is not public information, and a stopwatch should not answer it.

## Wiring it to the app

The app does not call this service yet — `state/auth.svelte.ts` is still form
state with a `goto('/terminal')` behind it, and `state/watchlist.svelte.ts`
still holds an array that resets on reload. The seams are deliberate:

| App | Route |
| --- | --- |
| `AuthForm.svelte`'s submit | `POST /api/auth/signup` or `/api/auth/login` |
| `watchlist.add()` / `.remove()` | `POST` / `DELETE /api/watchlist` |
| `watchlist.addTopEight()`, reordering | `PUT /api/watchlist` |
| `terminal.range`, `.tab`, `.showGreeks` | `PATCH /api/settings` |
| First paint of a signed-in shell | `GET /api/me` |

Every call needs `credentials: 'include'`, and `ALLOWED_ORIGINS` has to name the
app's origin — that list is both the CORS allowance and the CSRF boundary.

## Layout

| Path | Holds |
| --- | --- |
| `src/api.ts` | The wire contract. Types only. |
| `src/app.ts` | The routing table and `Request -> Response`. No sockets. |
| `src/main.ts` | The `node:http` adapter, and the only file that knows sockets exist. |
| `src/config.ts` | Every knob, resolved once, all with defaults. |
| `src/http/` | Router, cookies, CORS, rate limiting, request parsing, response shapes. |
| `src/db/` | Opening SQLite, the pragmas, and the migrations. |
| `src/domain/` | Pure rules: passwords, credentials, settings, symbols. Unit tested. |
| `src/store/` | The only place SQL lives. |
| `src/routes/` | The handlers. Thin — validate, call a store, answer. |
| `test/` | The HTTP surface, in-process, plus one suite over a real socket. |

## Known gaps, all deliberate

- **No password reset and no email verification.** Both need a mail transport,
  and this service has none. A "reset" that printed a token to a log, or a
  `verified` column nothing could ever set, would be a claim the product does
  not keep — the same reason the app's top bar stopped saying `SIMULATED DATA`.
  The sign-in screen's "Forgot password?" is still inert.
- **No OAuth.** The design draws "Continue with Google" and "Single sign-on".
  Both need a registered client with a third party, which is the one thing this
  repository has so far never required of anyone running it.
- **The rate limiter is per process.** Two instances behind a load balancer each
  enforce their own copy, and a restart forgives everyone. Fine for one
  container; the fix for two is a shared store, not a bigger map.
- **Sessions store an IP address.** It is shown back to its owner on the
  sessions screen, which is what it is for. Nothing else reads it.
- **One watchlist per account.** The rail draws one, so there is one. Multiple
  named lists would be a schema with a `watchlists` table and a UI that does not
  exist.
