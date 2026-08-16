# `src/lib/server/accounts/`

Sign-up, sign-in, sessions, preferences and the personal watchlist. The one
part of Meridian that is not a cached read of something public.

Everything else under `src/lib/server/` fronts an upstream that anybody can
call. This fronts **Identity Platform** and **Firestore**, and it is the only
code in the repository that can read a credential or another person's data.

## The shape

```
routes/api/auth/*        thin: read body, call an operation, answer
routes/api/me/*
  └── index.ts           the operations, and the one place a failure becomes a response
        ├── domain/account.ts   the rules — pure, unit-tested, no cloud
        ├── ports.ts            Identity + AccountStore, as interfaces
        │     ├── identity-gcp.ts     Identity Platform (REST + Admin SDK)
        │     ├── identity-memory.ts  scrypt, in-process, for dev and tests
        │     ├── store-firestore.ts  users/{uid}/…
        │     └── store-memory.ts
        ├── session.ts          the `__Host-session` cookie
        ├── throttle.ts         (ip, email) rate limiting
        └── config.ts           which driver, and the refusal that keeps
                                the memory one out of production
```

`hooks.server.ts` resolves the cookie once per request into
`event.locals.session`, so no route reads a cookie itself.

## Why Identity Platform is called from the server

The idiomatic path is the Firebase JS SDK in the browser. This deliberately
does not take it:

1. **No token is reachable from JavaScript.** The browser holds an `httpOnly`
   cookie and nothing else, so an XSS in the app cannot walk off with a
   credential. The SDK keeps tokens in IndexedDB, which script can read.
2. **One wire contract.** The browser talks to `/api/*` and nothing else — the
   seam `data/api.ts` exists to protect.
3. **We can throttle.** Which we must, because of the cost below.

The cost: every attempt reaches Google from one egress address, so Identity
Platform's own per-IP heuristics see a single client. `throttle.ts` is not
defence in depth — it is the replacement for a defence this architecture turns
off.

## The two drivers

| | Identity | Store |
| --- | --- | --- |
| `gcp` | Identity Platform | Firestore |
| `memory` | scrypt in a `Map` | a `Map` |

`memory` is what a fresh clone runs on, so `npm run dev` and `npm test` need no
credentials and no project. It is chosen automatically when
`IDENTITY_PLATFORM_API_KEY` and `GOOGLE_CLOUD_PROJECT` are absent, it logs a
line at startup saying accounts will not survive a restart, and it **refuses to
start** under `NODE_ENV=production`. A deployment that looks healthy, accepts
sign-ups and loses them at the next revision is the kind of failure discovered
by a user.

It is not a fake: passwords are scrypt-hashed, sessions are opaque handles,
revocation revokes. The one thing it cannot do is send mail, and it says so on
the console rather than pretending a reset link went out.

## What a failed sign-in may say

"Email or password is incorrect", for both, always — and an unknown address
still costs a full scrypt derivation on the memory driver, so the two cannot be
told apart with a stopwatch either. Whether a given person has an account on a
trading product is not public information.

The `Identity` port refuses to *carry* the difference: `signIn` returns `null`
for no-such-user, wrong-password and disabled alike, so no caller can leak it by
accident.

Sign-up cannot keep that promise and does not pretend to — a taken address has
to be reported, or the sign-in afterwards fails mysteriously. The mitigation
there is the throttle.

## Sessions

A five-day `__Host-session` cookie holding an Identity Platform session cookie.
The prefix is enforced by the browser: `Secure`, `Path=/`, and **no `Domain`**,
so no sibling subdomain can plant one.

Verification is a *local* signature check against Google's cached certificates —
no network call, cheap enough for every request including the price poll.
`checkRevoked` costs a round trip and is spent only on writes under `/api/me`.
The residual is stated rather than hidden: a stolen cookie can read profile data
until it expires or a write is attempted.

"Keep me signed in" chooses between a cookie with `Max-Age` and one that dies
with the browser. The server-side lifetime is set either way, because a cookie's
lifetime is a request rather than a promise.

## Testing

`accounts.test.ts` runs the whole flow — sign up, read, patch, replace a list,
sign out, delete — against the in-memory drivers, in-process, in about a second.
`vi.mock` stubs `server/tape` so seeding a new watchlist does not put a real
request on the wire.

That suite is the reason the ports exist. It is not an abstraction over vendors
and should not grow into one: every method is there because a route needs it.
