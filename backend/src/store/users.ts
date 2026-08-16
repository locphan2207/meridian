/**
 * Accounts: the rows, and the four writes that touch them.
 *
 * The store layer is where SQL lives, and the only place it lives. Routes deal
 * in these functions and never in statements, which is what keeps a column
 * rename inside one file and makes "does anything read the password hash"
 * answerable by grep.
 *
 * Functions here take the database as their first argument rather than closing
 * over a singleton, for the reason `context.ts` gives: two tests, two in-memory
 * databases, one process, no reset step.
 */

import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { ApiUser } from '../api.ts';
import { conflict } from '../http/respond.ts';
import { initialsOf, type Email } from '../domain/credentials.ts';
import { DEFAULT_SETTINGS } from '../domain/settings.ts';
import { DEFAULT_WATCHLIST } from '../domain/symbols.ts';

/** A row of `users`, exactly as stored. Carries the hash; never leaves this layer. */
export interface UserRow {
	id: string;
	email: string;
	display_email: string;
	full_name: string;
	password_hash: string;
	created_at: number;
	updated_at: number;
	password_changed_at: number;
}

export const iso = (ms: number): string => new Date(ms).toISOString();

/** The row as its owner is allowed to see it — the one place the hash is dropped. */
export function publicUser(row: UserRow): ApiUser {
	return {
		id: row.id,
		email: row.display_email,
		fullName: row.full_name,
		initials: initialsOf(row.full_name),
		createdAt: iso(row.created_at),
		passwordChangedAt: iso(row.password_changed_at)
	};
}

export function findUserByEmail(db: DatabaseSync, key: string): UserRow | undefined {
	return db.prepare('SELECT * FROM users WHERE email = ?').get(key) as UserRow | undefined;
}

export function findUserById(db: DatabaseSync, id: string): UserRow | undefined {
	return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
}

/**
 * Creates an account, its settings row and its starting watchlist.
 *
 * All three in one transaction, because a user with no settings row is a shape
 * the rest of the code is entitled to assume cannot exist. Doing it in three
 * calls from the route would make that assumption depend on nothing failing
 * in between.
 *
 * The uniqueness of the email is enforced by the index, not by a `SELECT`
 * first: two signups for the same address arriving together would both pass the
 * check and one would still have to lose at the write. Catching the constraint
 * is the version with no race in it.
 */
export function createUser(
	db: DatabaseSync,
	input: { email: Email; fullName: string; passwordHash: string },
	now: number
): UserRow {
	const id = randomUUID();

	db.exec('BEGIN');
	try {
		db.prepare(
			`INSERT INTO users (id, email, display_email, full_name, password_hash, created_at, updated_at, password_changed_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
		).run(id, input.email.key, input.email.display, input.fullName, input.passwordHash, now, now, now);

		db.prepare(
			`INSERT INTO user_settings (user_id, default_view, default_symbol, chart_range, drawer_tab, show_greeks, stream_when_available, refresh_seconds, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
		).run(
			id,
			DEFAULT_SETTINGS.defaultView,
			null,
			DEFAULT_SETTINGS.chartRange,
			DEFAULT_SETTINGS.drawerTab,
			DEFAULT_SETTINGS.showGreeks ? 1 : 0,
			DEFAULT_SETTINGS.streamWhenAvailable ? 1 : 0,
			DEFAULT_SETTINGS.refreshSeconds,
			now
		);

		const insertSymbol = db.prepare(
			'INSERT INTO watchlist_entries (user_id, symbol, position, added_at) VALUES (?, ?, ?, ?)'
		);
		DEFAULT_WATCHLIST.forEach((symbol, index) => insertSymbol.run(id, symbol, index, now));

		db.exec('COMMIT');
	} catch (e) {
		db.exec('ROLLBACK');
		if (isUniqueViolation(e, 'users.email')) {
			throw conflict('That email already has an account', {
				code: 'email_taken',
				field: 'email'
			});
		}
		throw e;
	}

	return findUserById(db, id) as UserRow;
}

export function updateProfile(
	db: DatabaseSync,
	id: string,
	changes: { fullName?: string; email?: Email },
	now: number
): UserRow {
	const fields: string[] = [];
	const values: (string | number)[] = [];

	if (changes.fullName !== undefined) {
		fields.push('full_name = ?');
		values.push(changes.fullName);
	}
	if (changes.email !== undefined) {
		fields.push('email = ?', 'display_email = ?');
		values.push(changes.email.key, changes.email.display);
	}

	if (fields.length) {
		fields.push('updated_at = ?');
		values.push(now, id);
		try {
			db.prepare(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`).run(...values);
		} catch (e) {
			if (isUniqueViolation(e, 'users.email')) {
				throw conflict('That email already has an account', {
					code: 'email_taken',
					field: 'email'
				});
			}
			throw e;
		}
	}

	return findUserById(db, id) as UserRow;
}

export function updatePassword(db: DatabaseSync, id: string, hash: string, now: number): void {
	db.prepare(
		'UPDATE users SET password_hash = ?, password_changed_at = ?, updated_at = ? WHERE id = ?'
	).run(hash, now, now, id);
}

/**
 * Deletes the account.
 *
 * Sessions, settings and watchlist rows go with it through `ON DELETE CASCADE`
 * — which is only true because `open.ts` turns foreign keys on. There is no
 * soft-delete flag: an account nobody can sign into but whose email is still
 * taken is a support ticket waiting to happen, and "delete my account" that
 * quietly means "hide my account" is not the thing that was asked for.
 */
export function deleteUser(db: DatabaseSync, id: string): void {
	db.prepare('DELETE FROM users WHERE id = ?').run(id);
}

/**
 * Whether a failed write was the unique index on `column` and not something else.
 *
 * node:sqlite reports constraint failures as an `Error` whose message names the
 * index — `UNIQUE constraint failed: users.email`. Matching the column is what
 * keeps this from swallowing an unrelated constraint and reporting it to
 * someone as "that email is taken".
 */
function isUniqueViolation(error: unknown, column: string): boolean {
	if (!(error instanceof Error)) return false;
	return error.message.includes('UNIQUE constraint failed') && error.message.includes(column);
}
