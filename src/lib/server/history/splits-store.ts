/**
 * The kept splits (`ports.ts` `SplitsHistory`), both drivers.
 *
 * ```
 * splits/recent   { rows: Split[], at }   overwritten when the kept set changes
 * ```
 *
 * A few dozen rows at most — the calendar lists about forty splits over three
 * weeks, and only those in effect for the last fourteen days are kept — so
 * one small document. Same deny-all rules and Admin SDK client as the other
 * stored datasets.
 */

import type { Split } from '$lib/domain/splits';
import { historyConfig } from './config';
import type { SplitsHistory } from './ports';

const COLLECTION = 'splits';
const DOC = 'recent';

/** Rows as read back: anything not shaped as a split is dropped, not repaired. */
function rowsOf(raw: unknown): Split[] {
	const rows = (raw as { rows?: unknown } | undefined)?.rows;
	if (!Array.isArray(rows)) return [];
	return rows.filter(
		(r): r is Split =>
			typeof r?.symbol === 'string' &&
			typeof r?.date === 'string' &&
			/^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
			typeof r?.factor === 'number' &&
			r.factor > 0 &&
			typeof r?.ratio === 'string'
	);
}

export function memorySplits(): SplitsHistory {
	let held: Split[] = [];
	return {
		name: 'memory',
		durable: false,
		async load() {
			return structuredClone(held);
		},
		async save(splits) {
			held = structuredClone([...splits]);
		}
	};
}

async function firestore() {
	const { projectId } = historyConfig();
	const [{ getApps, initializeApp, applicationDefault }, admin] = await Promise.all([
		import('firebase-admin/app'),
		import('firebase-admin/firestore')
	]);
	const app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId });
	return admin.getFirestore(app);
}

export function firestoreSplits(): SplitsHistory {
	return {
		name: 'firestore',
		durable: true,
		async load() {
			const db = await firestore();
			return rowsOf((await db.collection(COLLECTION).doc(DOC).get()).data());
		},
		async save(splits) {
			const db = await firestore();
			await db
				.collection(COLLECTION)
				.doc(DOC)
				.set({ rows: splits.map((s) => ({ ...s })), at: Date.now() });
		}
	};
}

export { rowsOf as splitRowsOf };
