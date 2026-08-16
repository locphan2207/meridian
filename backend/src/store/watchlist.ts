/**
 * The personal watchlist: an ordered set, stored as rows.
 *
 * ## Positions are rewritten, not patched
 *
 * `replaceWatchlist` deletes and re-inserts inside a transaction rather than
 * computing a diff. Fifty rows is nothing to rewrite, and the alternative — a
 * sequence of inserts, deletes and position updates — is where the interesting
 * bugs live: two rows sharing a position, a gap that a later insert lands in,
 * an order that depends on the order the updates were applied in.
 *
 * `add` is the exception and appends at `max + 1`, because adding one symbol is
 * the common write and it should not touch the other forty-nine rows.
 *
 * ## Removing does not renumber
 *
 * Positions are a sort key, not an index. After removing the third of eight,
 * the remaining rows read 0,1,3,4,5,6,7 and sort exactly as before. Renumbering
 * would be seven writes to make a number that nothing reads look tidier.
 */

import type { DatabaseSync } from 'node:sqlite';
import type { ApiWatchlist } from '../api.ts';
import { conflict, unprocessable } from '../http/respond.ts';
import { MAX_WATCHLIST } from '../domain/symbols.ts';
import { iso } from './users.ts';

interface EntryRow {
	symbol: string;
	position: number;
	added_at: number;
}

function rows(db: DatabaseSync, userId: string): EntryRow[] {
	return db
		.prepare(
			'SELECT symbol, position, added_at FROM watchlist_entries WHERE user_id = ? ORDER BY position ASC'
		)
		.all(userId) as unknown as EntryRow[];
}

export function getWatchlist(db: DatabaseSync, userId: string): ApiWatchlist {
	const entries = rows(db, userId);
	const watchlist: ApiWatchlist = { symbols: entries.map((entry) => entry.symbol) };

	// The most recent add is the list's own "changed at". An empty list has no
	// such instant, and reporting one — `now`, or the epoch — would be inventing
	// a fact the table does not hold.
	const latest = entries.reduce((max, entry) => Math.max(max, entry.added_at), 0);
	if (latest) watchlist.updatedAt = iso(latest);

	return watchlist;
}

/** Replaces the whole list, in the order given. Used for reordering and clearing. */
export function replaceWatchlist(
	db: DatabaseSync,
	userId: string,
	symbols: string[],
	now: number
): ApiWatchlist {
	// Preserve the original `added_at` for symbols that survive the replacement:
	// dragging a row up the rail is not adding it again, and the list's
	// "changed at" should not jump because someone sorted it.
	const existing = new Map(rows(db, userId).map((entry) => [entry.symbol, entry.added_at]));

	db.exec('BEGIN');
	try {
		db.prepare('DELETE FROM watchlist_entries WHERE user_id = ?').run(userId);
		const insert = db.prepare(
			'INSERT INTO watchlist_entries (user_id, symbol, position, added_at) VALUES (?, ?, ?, ?)'
		);
		symbols.forEach((symbol, index) => insert.run(userId, symbol, index, existing.get(symbol) ?? now));
		db.exec('COMMIT');
	} catch (e) {
		db.exec('ROLLBACK');
		throw e;
	}

	return getWatchlist(db, userId);
}

/**
 * Appends one symbol.
 *
 * A duplicate is a 409 rather than a silent no-op: the rail's `add()` returns
 * false for a symbol already listed and says so in the UI, and a server that
 * answered 200 to the same request would leave the two halves disagreeing about
 * whether anything happened.
 */
export function addSymbol(
	db: DatabaseSync,
	userId: string,
	symbol: string,
	now: number
): ApiWatchlist {
	const state = db
		.prepare(
			'SELECT COUNT(*) AS count, COALESCE(MAX(position), -1) AS top FROM watchlist_entries WHERE user_id = ?'
		)
		.get(userId) as { count: number; top: number };

	if (state.count >= MAX_WATCHLIST) {
		throw unprocessable(`A watchlist holds up to ${MAX_WATCHLIST} symbols`, {
			code: 'watchlist_full',
			field: 'symbol'
		});
	}

	try {
		db.prepare(
			'INSERT INTO watchlist_entries (user_id, symbol, position, added_at) VALUES (?, ?, ?, ?)'
		).run(userId, symbol, state.top + 1, now);
	} catch (e) {
		if (e instanceof Error && e.message.includes('UNIQUE constraint failed')) {
			throw conflict(`${symbol} is already on your watchlist`, {
				code: 'symbol_listed',
				field: 'symbol'
			});
		}
		throw e;
	}

	return getWatchlist(db, userId);
}

/** Removes one symbol. Returns false when it was not on the list. */
export function removeSymbol(db: DatabaseSync, userId: string, symbol: string): boolean {
	const result = db
		.prepare('DELETE FROM watchlist_entries WHERE user_id = ? AND symbol = ?')
		.run(userId, symbol);
	return Number(result.changes) > 0;
}
