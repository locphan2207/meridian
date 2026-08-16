# `backend/src/routes/`

The handlers. Thin by construction: validate the input with `domain/`, call one
or two functions from `store/`, answer. Anything longer than that belongs in one
of those two layers.

| File | Serves |
| --- | --- |
| `guard.ts` | `requireUser` — every route below except signup and login starts with it. |
| `auth.ts` | `/api/auth/*` — signup, login, logout, the session list. |
| `profile.ts` | `/api/me`, `/api/profile`, `/api/password`, `/api/settings`, `/api/account`. |
| `watchlist.ts` | `/api/watchlist`. |
| `snapshot.ts` | The composite `ApiAccount` that signup, login and `/api/me` all return. |

The routing table itself is in `../app.ts`.

## Which writes re-ask for the password

Changing the email and deleting the account both do. A session says *this
browser was signed in at some point*; it does not say who is at the keyboard
now, and an unlocked laptop is exactly the case those two defend against.

Changing the display name does not, because the harm of a stranger renaming you
is a strange name.

The password change asks twice over: the current password to prove who is
asking, and then it ends every *other* session, because the usual reason to
change a password is that somebody else might know the old one. The current
session survives — signing someone out of the screen they were on, immediately
after they did the responsible thing, teaches them not to do it again.

## What a failed sign-in is allowed to say

"Email or password is incorrect", for both, always — and an unknown address
still spends a full scrypt derivation so the two cannot be told apart with a
stopwatch. Whether a given person has an account on a trading product is not
public information.

Signup cannot keep that promise and does not pretend to: an address that is
taken has to be reported as taken, or the sign-in afterwards would fail
mysteriously. The mitigation there is the rate limit.

## Every write answers with the settled state

`PATCH /api/settings` returns the whole settings object; every watchlist route
returns the whole list. A client never has to guess what the server made of a
partial write, and an optimistic UI reconciles against one response instead of
issuing a follow-up read.
