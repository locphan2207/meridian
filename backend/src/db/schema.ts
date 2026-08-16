/**
 * The schema, as a list of migrations.
 *
 * Each entry is applied once, in order, inside a transaction, and
 * `PRAGMA user_version` records how far the file has got. Adding a column later
 * means appending an entry — never editing one that has shipped, because a
 * database that already ran version 1 will never run it again and would end up
 * with a shape no version number describes.
 *
 * ## Shape decisions worth stating
 *
 * **Ids are UUIDs, not autoincrement.** A session id appears in a URL when one
 * is revoked, and sequential ids in a URL are an invitation to try the
 * neighbours. They also make it impossible to read the number of accounts off
 * the API.
 *
 * **Timestamps are integer epoch milliseconds.** Every use is arithmetic —
 * "has this expired", "how long since last seen" — and SQLite has no date type,
 * so a text column would mean parsing on every comparison. They become ISO
 * strings at the wire edge and nowhere earlier.
 *
 * **Email is stored twice.** `email` is the lowercased key everything matches
 * on and carries the unique index; `display_email` is what was typed. Folding
 * case for comparison and preserving it for display are different jobs, and a
 * single column has to fail one of them.
 *
 * **The watchlist is rows, not a JSON blob.** Order is a column, membership is
 * a primary key, and "is NVDA on this list" is an index lookup rather than a
 * parse. It also makes the duplicate impossible to write rather than merely
 * unlikely.
 */

export const MIGRATIONS: string[] = [
	// 1 — accounts, sessions, settings, watchlist.
	`
	CREATE TABLE users (
		id TEXT PRIMARY KEY,
		email TEXT NOT NULL UNIQUE,
		display_email TEXT NOT NULL,
		full_name TEXT NOT NULL,
		password_hash TEXT NOT NULL,
		created_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL,
		password_changed_at INTEGER NOT NULL
	);

	CREATE TABLE sessions (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		-- The token itself is never stored. A stolen database backup is then a
		-- list of hashes, not a list of live credentials.
		token_hash TEXT NOT NULL UNIQUE,
		created_at INTEGER NOT NULL,
		last_seen_at INTEGER NOT NULL,
		expires_at INTEGER NOT NULL,
		-- The lifetime this session was issued with, so a rolling extension can
		-- renew it by its own clock. "Keep me signed in" is the long one; without
		-- it this is a few hours and the cookie also dies with the browser.
		ttl_ms INTEGER NOT NULL,
		user_agent TEXT NOT NULL DEFAULT '',
		ip TEXT NOT NULL DEFAULT ''
	);
	CREATE INDEX sessions_by_user ON sessions(user_id, last_seen_at DESC);
	CREATE INDEX sessions_by_expiry ON sessions(expires_at);

	CREATE TABLE user_settings (
		user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
		default_view TEXT NOT NULL,
		-- Nullable, and null means "no symbol pinned" — the terminal opens on
		-- whatever is first on the watchlist. Absent is not the empty string.
		default_symbol TEXT,
		chart_range TEXT NOT NULL,
		drawer_tab TEXT NOT NULL,
		show_greeks INTEGER NOT NULL,
		stream_when_available INTEGER NOT NULL,
		refresh_seconds INTEGER NOT NULL,
		updated_at INTEGER NOT NULL
	);

	CREATE TABLE watchlist_entries (
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		symbol TEXT NOT NULL,
		position INTEGER NOT NULL,
		added_at INTEGER NOT NULL,
		PRIMARY KEY (user_id, symbol)
	);
	CREATE INDEX watchlist_in_order ON watchlist_entries(user_id, position);
	`
];
