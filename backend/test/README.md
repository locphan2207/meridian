# `backend/test/`

The HTTP surface, end to end, with no network and no ports.

```bash
npm test        # these, plus the unit tests beside src/domain/
```

| File | Covers |
| --- | --- |
| `helpers.ts` | A browser in forty lines: an in-memory app, and a client with a cookie jar. |
| `auth.test.ts` | Signup, login, sessions, the CORS/CSRF boundary, routing. |
| `profile.test.ts` | Renaming, changing the email, changing the password, deleting the account. |
| `settings.test.ts` | Defaults, partial writes, and every value the server refuses. |
| `watchlist.test.ts` | Add, remove, reorder, the cap, and that a list is private to its owner. |
| `server.test.ts` | The one suite that opens a socket. |

## Why almost none of it uses a socket

`createApp` is a function from `Request` to `Response`, so a test can call it
directly. Each suite gets its own `:memory:` database, they run in one process
without interfering, and there is no port to allocate or teardown to forget.

`server.test.ts` exists because that leaves `main.ts` untested, and `main.ts` is
where the subtle failures live: a `Set-Cookie` joined into one header, a body
read without a cap, a `HEAD` that writes bytes. Those are invisible in-process
and obvious to a browser. It binds `PORT=0` and asks the OS for a free port.

## The cookie jar is the point

`Client` stores what the server sets and sends it back, including honouring a
`Max-Age=0` deletion. That is what lets a test read the way the flow actually
goes — sign up, then call something — rather than threading a token through
every request, and it is why "sign out ends this session but not the other one"
is three lines.

## What these suites are really asserting

Some of the properties under test are not visible in a response body, and those
are the ones worth keeping:

- a wrong password and an unknown address produce byte-identical answers
- no response ever contains anything hash-shaped
- a cookie-authenticated write from an unknown origin is refused
- a bearer token with no `Origin` at all still works, which is what a CLI has
- deleting an account really does take the sessions, settings and watchlist with
  it — the assertion is on the rows, because the cascade only fires if the
  `foreign_keys` pragma was applied
