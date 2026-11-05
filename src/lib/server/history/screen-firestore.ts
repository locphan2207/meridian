/**
 * The screener's saved columns in Firestore.
 *
 * ```
 * screenColumns/latest      the whole table, packed (`domain/screenColumns.ts`)
 * screenColumns/latest-1 …  further parts, only if the table outgrows one document
 * ```
 *
 * Written once after each column pass, read once when the process starts —
 * about sixteen writes a day and a read a release. A save is one batch: every
 * part and the deletion of any part the previous save had beyond this one's
 * count, committed together, so a reader never meets half a save. A reader
 * that somehow does (`unpackColumns`) takes only the parts dated as `latest`.
 *
 * There is no `expireAt` and no TTL policy: the table is one document,
 * overwritten every pass, so nothing accumulates to expire. Age is per row,
 * and a row older than seven days is dropped when the table is loaded.
 *
 * Same deny-all rules and the same Admin SDK client as the other stored
 * datasets; nothing but this process reads the collection.
 */

import { packColumns, packedBytes, partId, unpackColumns } from '$lib/domain/screenColumns';
import { historyConfig } from './config';
import type { ScreenColumnsHistory } from './ports';

const COLLECTION = 'screenColumns';

async function firestore() {
	const { projectId } = historyConfig();
	const [{ getApps, initializeApp, applicationDefault }, admin] = await Promise.all([
		import('firebase-admin/app'),
		import('firebase-admin/firestore')
	]);

	const app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId });
	return admin.getFirestore(app);
}

const partsOf = (raw: unknown) => {
	const n = (raw as { parts?: unknown } | undefined)?.parts;
	return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 1;
};

export function firestoreScreenColumns(): ScreenColumnsHistory {
	return {
		name: 'firestore',
		durable: true,

		async load(now) {
			const db = await firestore();
			const col = db.collection(COLLECTION);
			const head = (await col.doc(partId(0)).get()).data();
			if (!head) return null;
			const n = partsOf(head);
			const rest =
				n > 1
					? await db.getAll(...Array.from({ length: n - 1 }, (_, i) => col.doc(partId(i + 1))))
					: [];
			return unpackColumns([head, ...rest.map((d) => d.data())], now);
		},

		async save(table) {
			const db = await firestore();
			const col = db.collection(COLLECTION);
			const docs = packColumns(table);
			const before = partsOf((await col.doc(partId(0)).get()).data());

			const batch = db.batch();
			for (const d of docs) batch.set(col.doc(partId(d.part)), d);
			for (let i = docs.length; i < before; i++) batch.delete(col.doc(partId(i)));
			await batch.commit();

			return { parts: docs.length, bytes: packedBytes(docs) };
		}
	};
}
