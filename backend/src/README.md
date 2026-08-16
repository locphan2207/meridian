# `backend/src/`

Four layers and three files. Imports flow one way — nothing lower imports
anything above it:

```
routes/          handlers: validate, call a store, answer
  └── store/     the only place SQL lives
        └── db/        opening SQLite, pragmas, migrations
  └── domain/    pure rules — no database, no request
  └── http/      router, cookies, CORS, rate limit, response shapes
```

`app.ts` assembles them into one function from `Request` to `Response`.
`main.ts` bridges that onto a socket. `config.ts` resolves the environment once.
`api.ts` is types only.

## `domain/` is the floor

The same rule the app keeps for `src/lib/domain/`: pure TypeScript over plain
arguments. What counts as an email, what a password must satisfy, which settings
values exist, what shape a ticker has — all of it is a function you can call.
That is why those tests live beside the source as `*.test.ts` and need no
server, and why the route tests are free to be about routing.

The one thing `domain/` imports from outside itself is `http/respond.ts`, for
the `unprocessable` throw. A validator that returned a result type would push a
branch into every call site for the case none of them do anything different
about.

## Why handlers take a context object

`Ctx` carries the database, the config and the rate limiter rather than each
module importing a singleton. It costs one parameter and buys the test suite:
every suite builds its own in-memory database and runs in the same process as
the others, with no reset step and nothing shared.

## Where the interesting decisions are written down

Each file's header comment explains why it is the way it is, and those are the
ones worth reading before changing anything:

| File | The decision |
| --- | --- |
| `domain/password.ts` | scrypt, self-describing hashes, and why verification never throws |
| `store/sessions.ts` | opaque tokens over JWTs, and why only the hash is stored |
| `http/cors.ts` | why the CORS allowlist is also the CSRF boundary |
| `http/cookies.ts` | why `Max-Age` is conditional and the server keeps its own expiry |
| `db/schema.ts` | why email is stored twice and the watchlist is rows, not JSON |
| `routes/auth.ts` | why a wrong password and an unknown address answer identically |
