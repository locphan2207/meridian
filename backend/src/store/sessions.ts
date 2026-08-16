/**
 * Sessions: issuing a token, recognising one, and taking them away.
 *
 * ## Opaque tokens, not JWTs
 *
 * A signed token is attractive until the first time you need to revoke one. The
 * two things this product actually needs — "sign me out of my other devices"
 * and "changing my password ends every other session" — are one `DELETE` here
 * and are a denylist you have to build and store anyway with a JWT. So the
 * token is 32 random bytes with no structure and no claims: it means nothing
 * except as a key into this table, which is what makes deleting the row
 * sufficient.
 *
 * ## The stored value is a hash
 *
 * `sha256` of the token, not the token. A database file that leaks — a backup
 * on a laptop, a `.db` served by a misconfigured static host — is then a list of
 * hashes rather than a list of live credentials someone can paste into a cookie
 * jar. SHA-256 without a work factor is right here and would be wrong for a
 * password: the input is 256 bits of entropy this service generated, so there
 * is no dictionary to run against it and nothing for a slow hash to buy.
 *
 * ## Lookup is by hash, in one indexed statement
 *
 * The unique index on `token_hash` means recognising a session is a b-tree
 * probe rather than a scan comparing candidates, and the hash is a fixed-length
 * value derived from the whole token, so there is no timing signal in the
 * comparison to exploit.
 */

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { ApiSession } from '../api.ts';
import { iso } from './users.ts';

export interface SessionRow {
	id: string;
	user_id: string;
	token_hash: string;
	created_at: number;
	last_seen_at: number;
	expires_at: number;
	/** The lifetime it was issued with; a rolling renewal reuses it. */
	ttl_ms: number;
	user_agent: string;
	ip: string;
}

/** 32 bytes, base64url — 256 bits, and safe in a cookie without escaping. */
export function newToken(): string {
	return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

export interface IssuedSession {
	row: SessionRow;
	/** The only moment the plaintext token exists. It goes into a `Set-Cookie`. */
	token: string;
}

export function createSession(
	db: DatabaseSync,
	input: { userId: string; ttlMs: number; userAgent: string; ip: string },
	now: number
): IssuedSession {
	const token = newToken();
	const row: SessionRow = {
		id: randomUUID(),
		user_id: input.userId,
		token_hash: hashToken(token),
		created_at: now,
		last_seen_at: now,
		expires_at: now + input.ttlMs,
		ttl_ms: input.ttlMs,
		user_agent: input.userAgent,
		ip: input.ip
	};

	db.prepare(
		`INSERT INTO sessions (id, user_id, token_hash, created_at, last_seen_at, expires_at, ttl_ms, user_agent, ip)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
	).run(
		row.id,
		row.user_id,
		row.token_hash,
		row.created_at,
		row.last_seen_at,
		row.expires_at,
		row.ttl_ms,
		row.user_agent,
		row.ip
	);

	return { row, token };
}

/**
 * The live session for a token, or nothing.
 *
 * An expired row is deleted on sight rather than merely ignored. Expiry is the
 * point at which the row stops being a credential and starts being a record of
 * where somebody was signed in from, and keeping those is not this product's
 * business.
 */
export function sessionForToken(
	db: DatabaseSync,
	token: string,
	now: number
): SessionRow | undefined {
	const row = db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(hashToken(token)) as
		| SessionRow
		| undefined;
	if (!row) return undefined;

	if (row.expires_at <= now) {
		db.prepare('DELETE FROM sessions WHERE id = ?').run(row.id);
		return undefined;
	}

	return row;
}

/**
 * Records that the session was used, at most once a minute.
 *
 * `last_seen_at` drives the "last active" column on the sessions screen, where
 * minute precision is more than enough. Writing on every request would put a
 * transaction behind every read the app makes — including the poll that fires
 * every twenty seconds per open tab.
 */
export function touchSession(db: DatabaseSync, row: SessionRow, now: number): void {
	if (now - row.last_seen_at < 60_000) return;
	db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(now, row.id);
	row.last_seen_at = now;
}

/**
 * Extends a session that is being used, once it is past halfway.
 *
 * A rolling expiry means someone who opens the terminal every day is not signed
 * out on a schedule they cannot see, while a session that has gone quiet still
 * ages out on the clock it was issued with. The halfway test is what keeps this
 * to one write every fifteen days rather than one per request.
 */
export function extendSession(db: DatabaseSync, row: SessionRow, now: number): void {
	const halfway = row.expires_at - row.ttl_ms / 2;
	if (now < halfway) return;
	const expiresAt = now + row.ttl_ms;
	db.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').run(expiresAt, row.id);
	row.expires_at = expiresAt;
}

export function listSessions(db: DatabaseSync, userId: string, now: number): SessionRow[] {
	return db
		.prepare(
			'SELECT * FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_seen_at DESC'
		)
		.all(userId, now) as unknown as SessionRow[];
}

export function publicSession(row: SessionRow, currentId: string): ApiSession {
	const session: ApiSession = {
		id: row.id,
		createdAt: iso(row.created_at),
		lastSeenAt: iso(row.last_seen_at),
		expiresAt: iso(row.expires_at),
		current: row.id === currentId
	};
	// Absent means absent: a session created by a client that sent no
	// `User-Agent` has none, and the screen should say so rather than print an
	// empty row.
	if (row.user_agent) session.userAgent = row.user_agent;
	if (row.ip) session.ip = row.ip;
	return session;
}

/** Revokes one session. Scoped by user so an id from elsewhere matches nothing. */
export function revokeSession(db: DatabaseSync, userId: string, sessionId: string): boolean {
	const result = db
		.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?')
		.run(sessionId, userId);
	return Number(result.changes) > 0;
}

/**
 * Revokes every session for a user, optionally sparing one.
 *
 * The exception is what "sign out my other devices" means, and what a password
 * change uses: ending the session that is doing the changing would sign the
 * person out of the screen they were just on.
 */
export function revokeAllSessions(db: DatabaseSync, userId: string, exceptId?: string): number {
	const result = exceptId
		? db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(userId, exceptId)
		: db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
	return Number(result.changes);
}

/**
 * Drops every expired row.
 *
 * Run on a timer from `main.ts`. Nothing depends on it — `sessionForToken`
 * refuses an expired row whether or not it has been swept — so this is
 * housekeeping, not enforcement, which is the right relationship for anything
 * that runs on a clock.
 */
export function pruneExpiredSessions(db: DatabaseSync, now: number): number {
	const result = db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
	return Number(result.changes);
}
