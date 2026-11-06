/**
 * The daily scrape's runs in Firestore.
 *
 * ```
 * scrapeRuns/{YYYY-MM-DD}   one New York day's run: every target's fields or error
 * ```
 *
 * One write a run, `set` rather than merge, so running the same day again
 * replaces that day. `expireAt` is a Timestamp ninety days after the date —
 * Firestore's TTL acts only on that type, via the policy
 * `deploy/collect-scrape.sh` enables. There is no read yet (the owner's
 * choice, 6 November 2026); a reader, when there is one, filters on
 * `expireAt` too, because TTL can lag a day.
 *
 * Firestore refuses `undefined` anywhere in a document, so a result's absent
 * keys are dropped before the write rather than stored as nulls: absent stays
 * absent.
 *
 * Same deny-all rules and the same Admin SDK client as the other stored
 * datasets; nothing but this process reads the collection.
 */

import type { ScrapeRun } from '$lib/domain/scrape';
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
	return { db: admin.getFirestore(app), Timestamp: admin.Timestamp };
}

export function firestoreScrapeRuns(): ScrapeRunsHistory {
	return {
		name: 'firestore',
		durable: true,

		async put(run) {
			const { db, Timestamp } = await firestore();
			const clean = JSON.parse(JSON.stringify(run)) as ScrapeRun;
			await db
				.collection(COLLECTION)
				.doc(run.date)
				.set({ ...clean, expireAt: Timestamp.fromMillis(run.expireAt) });
		}
	};
}
