# `backend/src/store/`

The only place SQL lives. Routes call these functions and never write a
statement, which keeps a column rename inside one file and makes "does anything
read the password hash" answerable by grep.

| File | Holds |
| --- | --- |
| `users.ts` | The account row, `publicUser` (the one place the hash is dropped), and signup's transaction. |
| `sessions.ts` | Issuing, recognising, touching, extending and revoking sessions. |
| `settings.ts` | The preferences row, and the `0`/`1` ↔ boolean conversion. |
| `watchlist.ts` | The ordered set of symbols. |

Every function takes the database as its first argument rather than closing over
a singleton. That is what lets each test build its own in-memory database and
run in the same process as the others.

## Three things these functions do that a caller should not repeat

**Uniqueness is enforced by the index, not by a `SELECT` first.** Two signups
for one address arriving together would both pass a check and one would still
lose at the write. `createUser` catches the constraint failure and turns it into
a 409, which is the version with no race in it.

**A user is never created without settings and a watchlist.** All three inserts
are one transaction, so "every user has a settings row" is an invariant the rest
of the code may assume rather than a sequence that usually completes.

**Watchlist positions are a sort key, not an index.** Removing the third of
eight leaves 0,1,3,4,5,6,7, which sorts identically. Renumbering would be seven
writes to tidy a number nothing reads.

## `publicUser` is the boundary

`UserRow` carries `password_hash`. It is the type the store returns and it must
not reach a response — `publicUser` is the only function that converts one, and
every route answers with its output. The auth suite asserts that no signup or
login response contains anything hash-shaped, which is the test that would
notice a route that started returning the row directly.
