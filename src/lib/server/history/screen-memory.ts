/**
 * The screener's saved columns in the process, for development and tests.
 *
 * Gone when the process stops, and allowed to be — see `ports.ts`. It stores
 * the packed documents themselves, not the table, so a load here goes through
 * the same `unpackColumns` as one from Firestore: the seven-day limit, the
 * torn-save rule and the rounding are what a developer sees too. It reports
 * `durable: false`, because one process's memory is not a backup.
 */

import { packColumns, packedBytes, unpackColumns, type PackedColumns } from '$lib/domain/screenColumns';
import type { ScreenColumnsHistory } from './ports';

export function memoryScreenColumns(): ScreenColumnsHistory {
	let docs: PackedColumns[] = [];

	return {
		name: 'memory',
		durable: false,

		async load(now) {
			return unpackColumns(structuredClone(docs), now);
		},

		async save(table) {
			docs = packColumns(table);
			return { parts: docs.length, bytes: packedBytes(docs) };
		}
	};
}
