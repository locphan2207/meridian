/**
 * The daily scrape's latest run in Firestore.
 *
 * ```
 * scrapeRuns/{targetId}-latest-{n}   a part of that target's results
 * scrapeRuns/{targetId}-latest       its header, written after the parts
 * ```
 *
 * Every write is a `set`, so a run replaces the last one in place; the
 * header names the run its parts must carry (`domain/scrape.ts`). Parts past
 * the new run's count are found by `targetId` — a single-field equality, an
 * index Firestore keeps by default — and deleted after the header. No
 * `expireAt` and no TTL policy: one overwritten set has nothing to
 * accumulate.
 *
 * Firestore refuses `undefined` anywhere in a document, so a result's absent
 * keys are dropped before the write rather than stored as nulls: absent stays
 * absent.
 *
 * Same deny-all rules and the same Admin SDK client as the other stored
 * datasets; nothing but this process reads the collection.
 */

import { headerId, partId, type ScrapeHeader } from '$lib/domain/scrape';
import { historyConfig } from './config';
import type { ScrapeRunsHistory } from './ports';

const COLLECTION = 'scrapeRuns';

async function firestore() {
	const { projectId } = historyConfig();
	const [{ getApps, initializeApp, applicationDefault }, admin] = await Promise.all([
		import('firebase-admin/app'),
		import('firebase-admin/firestore')
	]);

	const app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId });
	return admin.getFirestore(app);
}

const clean = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function firestoreScrapeRuns(): ScrapeRunsHistory {
	return {
		name: 'firestore',
		durable: true,

		async putPart(part) {
			const db = await firestore();
			await db.collection(COLLECTION).doc(partId(part.targetId, part.part)).set(clean(part));
		},

		async putHeader(header) {
			const db = await firestore();
			await db.collection(COLLECTION).doc(headerId(header.targetId)).set(clean(header));
		},

		async header(targetId) {
			const db = await firestore();
			const data = (await db.collection(COLLECTION).doc(headerId(targetId)).get()).data();
			return data ? (data as ScrapeHeader) : null;
		},

		async deletePartsFrom(targetId, from) {
			const db = await firestore();
			const snap = await db.collection(COLLECTION).where('targetId', '==', targetId).get();
			const stale = snap.docs.filter((d) => {
				const n = d.get('part');
				return typeof n === 'number' && n >= from;
			});
			if (!stale.length) return;
			const batch = db.batch();
			for (const d of stale) batch.delete(d.ref);
			await batch.commit();
		}
	};
}
