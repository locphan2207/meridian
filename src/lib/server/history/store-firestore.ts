/**
 * Chatter history in Firestore.
 *
 * Two top-level collections, and the document ids are the design:
 *
 * ```
 * socialSnapshots/{YYYY-MM-DDTHH}   the whole market at that hour, packed
 * socialSeries/{SYMBOL}             one name's hourly points, trimmed to a fortnight
 * ```
 *
 * ## The document shape is what makes this free
 *
 * The obvious layout — a document per ticker per hour — is about 19,000 writes
 * a day against a free allowance of 20,000, before accounts have written
 * anything. Packing the entire market into one document an hour is **24**. The
 * measurement behind that: 801 tickers are 107 KiB as the upstream sends them
 * and 9.7 KiB packed, against Firestore's 1 MiB per-document ceiling, so the
 * whole tape's chatter fits in one write with two orders of magnitude to spare.
 * `packSnapshot` and `packPoints` in `domain/social.ts` do the packing and are
 * tested there, including against the one shape Firestore refuses.
 *
 * The per-name series is the other half of the same budget. Answering "show me
 * NVDA's fortnight" out of snapshots alone would mean reading 336 documents per
 * query; a series document answers it in one. It costs a write per tracked name
 * per hour, which is why `SERIES_FLOOR` exists to keep that number near eighty
 * rather than near eight hundred.
 *
 * ## No index, by construction
 *
 * Both lookups — newest snapshot, and everything older than a cutoff — are
 * ordered by document id, which Firestore indexes automatically. Sorting ISO
 * hour strings lexicographically *is* sorting them chronologically, so there is
 * no composite index to declare, no `firestore.indexes.json`, and nothing to
 * deploy alongside the code.
 *
 * ## Deny-all rules, same as accounts
 *
 * Nothing but the Admin SDK in this process touches these collections. The data
 * is public and would be harmless to read directly, but there is no browser
 * path to it and adding one would mean a second authorisation model in a second
 * language. The client reads `/api/social`, like it reads everything else.
 */

import {
	appendPoint,
	hourBucket,
	hourKey,
	packPoints,
	packSnapshot,
	SERIES_HOURS,
	unpackPoints,
	unpackSnapshot,
	type SocialSnapshot
} from '$lib/domain/social';
import { historyConfig } from './config';
import type { SocialHistory, StoredSeries } from './ports';

const SNAPSHOTS = 'socialSnapshots';
const SERIES = 'socialSeries';

/**
 * How many stale snapshots one prune may delete.
 *
 * A scheduler paused for a month comes back to hundreds of expired documents.
 * Deleting them all in one run would spend a large slice of the day's write
 * allowance on housekeeping; at 200 an hour the backlog clears within a day and
 * the ingest it shares a request with still completes.
 */
const PRUNE_LIMIT = 200;

/** The client, lazily, once. Same application-default credentials as accounts. */
async function db() {
	const { projectId } = historyConfig();
	const [{ getApps, initializeApp, applicationDefault }, { getFirestore }] = await Promise.all([
		import('firebase-admin/app'),
		import('firebase-admin/firestore')
	]);

	const app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId });
	return getFirestore(app);
}

/** Document-id ordering, which is chronological for these keys. */
async function byId() {
	const { FieldPath } = await import('firebase-admin/firestore');
	return FieldPath.documentId();
}

export function firestoreHistory(): SocialHistory {
	return {
		name: 'firestore',
		durable: true,

		async latest() {
			const store = await db();
			// By `at`, not by id. The two order identically, but Firestore indexes
			// every plain field both ways on its own, while a descending order on
			// the document id needs a composite index created by hand — and
			// without one this query fails and every read falls back to live.
			const snap = await store.collection(SNAPSHOTS).orderBy('at', 'desc').limit(1).get();

			const doc = snap.docs[0];
			// Read through the domain's defensive unpacker rather than casting: a
			// document written by an earlier revision has to survive being read by
			// a later one, and a row we cannot parse is a row we do not have.
			return doc ? unpackSnapshot(doc.data()) : null;
		},

		async putSnapshot(snapshot) {
			const store = await db();
			// `set` on the hour's own id, so an ingest that runs twice in one hour
			// overwrites rather than appends.
			await store.collection(SNAPSHOTS).doc(hourKey(snapshot.at)).set(packSnapshot(snapshot));
		},

		async series(symbol): Promise<StoredSeries> {
			const key = symbol.toUpperCase();
			const store = await db();
			const doc = await store.collection(SERIES).doc(key).get();

			return { symbol: key, points: unpackPoints(doc.data()?.points) };
		},

		async putPoints(at, rows) {
			if (!rows.length) return;

			const store = await db();
			const bucket = hourBucket(at);
			const refs = rows.map((r) => store.collection(SERIES).doc(r.symbol.toUpperCase()));

			// One `getAll` rather than a read per name: the batch is ~80 documents
			// and the round trips are what would make this slow, not the reads.
			const existing = await store.getAll(...refs);
			const batch = store.batch();

			rows.forEach((row, i) => {
				const points = appendPoint(
					unpackPoints(existing[i].data()?.points),
					{ ...row.point, at: bucket },
					SERIES_HOURS
				);
				batch.set(refs[i], {
					symbol: row.symbol.toUpperCase(),
					updatedAt: bucket,
					points: packPoints(points)
				});
			});

			await batch.commit();
		},

		async prune(before) {
			const store = await db();
			const stale = await store
				.collection(SNAPSHOTS)
				.orderBy(await byId())
				.endBefore(hourKey(before))
				.limit(PRUNE_LIMIT)
				.get();

			if (stale.empty) return 0;

			const batch = store.batch();
			for (const doc of stale.docs) batch.delete(doc.ref);
			await batch.commit();

			return stale.size;
		}
	};
}
