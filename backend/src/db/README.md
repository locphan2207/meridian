# `backend/src/db/`

SQLite, through `node:sqlite`. Two files: `open.ts` opens it and applies the
pragmas, `schema.ts` is the migration list.

## Why SQLite

The data is four small tables with one writer. Postgres would add a process to
run, a connection pool to tune and a container to orchestrate, in exchange for
concurrency this workload does not have. `node:sqlite` also ships with Node,
which is what lets this whole service have no dependencies.

The trade is real and worth stating: one writer means one process. Two instances
of this service pointed at one file is not a supported deployment, and the
rate limiter has the same shape for the same reason.

## The pragmas are not optional

`foreign_keys` is **off** by default in SQLite. Every `ON DELETE CASCADE` in
the schema is decorative until `open.ts` turns it on — deleting an account
would otherwise leave its sessions behind, which is to say leave rows that
authenticate a user who no longer exists. The account-deletion test asserts the
cascade rather than the pragma, which is the version that would notice.

## Migrations

`PRAGMA user_version` — a four-byte integer in the file header that SQLite
itself never touches — records how many entries of `MIGRATIONS` have run. Each
runs once, in order, in its own transaction.

**Append, never edit.** A database that has already run version 1 will never run
it again, so changing that entry produces a file whose shape no version number
describes. Adding a column means adding an entry.

## Shapes worth knowing

- **Ids are UUIDs.** A session id appears in a URL when one is revoked, and
  sequential ids invite trying the neighbours.
- **Timestamps are integer epoch milliseconds.** Every use is arithmetic. They
  become ISO strings at the wire edge and nowhere earlier.
- **Email is stored twice** — lowercased for matching, as typed for display.
- **Booleans are `0`/`1`**, converted in `store/settings.ts`, which is the only
  place the two representations meet.
