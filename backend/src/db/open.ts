/**
 * Opening the database, and the four pragmas that make it behave.
 *
 * `node:sqlite` ships with Node, which is the reason this service has no
 * dependencies at all. It is marked experimental in Node 22 and the warning is
 * silenced in the npm scripts rather than here, so that anyone running the file
 * directly still sees it.
 *
 * ## The pragmas
 *
 * - **`foreign_keys = ON`** — SQLite defaults it *off*, so every `ON DELETE
 *   CASCADE` in the schema is decorative until this runs. Deleting an account
 *   would otherwise leave its sessions behind: rows that authenticate a user
 *   that no longer exists.
 * - **`journal_mode = WAL`** — readers stop blocking the writer. With one
 *   process this matters less than it looks, but a `GET /api/me` arriving
 *   during a signup is exactly the case, and it costs nothing.
 * - **`busy_timeout`** — wait for a lock rather than throwing `SQLITE_BUSY` at
 *   whoever asked. Five seconds is far longer than any statement here takes.
 * - **`synchronous = NORMAL`** — the WAL-appropriate setting: durable across a
 *   process crash, which is the failure this can actually have, rather than
 *   fsyncing per transaction to survive a power cut.
 */

import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS } from './schema.ts';

export function openDatabase(path: string): DatabaseSync {
	if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });

	const db = new DatabaseSync(path);

	db.exec('PRAGMA foreign_keys = ON');
	db.exec('PRAGMA busy_timeout = 5000');
	if (path !== ':memory:') {
		db.exec('PRAGMA journal_mode = WAL');
		db.exec('PRAGMA synchronous = NORMAL');
	}

	migrate(db);
	return db;
}

/**
 * Applies whatever migrations this file has not yet seen.
 *
 * `user_version` is a four-byte integer in the database header that SQLite
 * itself never touches — the canonical place to keep a schema version without a
 * table to bootstrap first. Each step runs in its own transaction, so a
 * migration that throws leaves the version where it was rather than half
 * applied.
 */
export function migrate(db: DatabaseSync): number {
	const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined;
	let version = row?.user_version ?? 0;

	while (version < MIGRATIONS.length) {
		const sql = MIGRATIONS[version] as string;
		db.exec('BEGIN');
		try {
			db.exec(sql);
			// Interpolated because PRAGMA does not take a bound parameter. The value
			// is a loop counter over a literal array, never anything from a request.
			db.exec(`PRAGMA user_version = ${version + 1}`);
			db.exec('COMMIT');
		} catch (e) {
			db.exec('ROLLBACK');
			throw e;
		}
		version++;
	}

	return version;
}
