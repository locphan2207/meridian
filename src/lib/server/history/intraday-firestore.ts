/**
 * Intraday sessions in Firestore.
 *
 * ```
 * intradaySessions/{YYYY-MM-DD}   every collected name's closes for one session
 * intradayLedger/recent           names readers asked the chart for, by day
 * ```
 *
 * The shape and its measurements are in `domain/intraday.ts`. A `5D` read is
 * the newest six session documents, held in `cache.ts` and served to every name
 * from there (`server/intraday.ts`).
 *
 * That read lists the whole collection and chooses in code (`newestSessions`).
 * It is one document a session, expired ten days after its date, so six to
 * eight documents — reading all of them costs what reading six does. It is not
 * `orderBy(documentId(), 'desc').limit(n)`: a descending order on `__name__`
 * needs a composite index someone creates by hand, no file in this repository
 * does, and without it the query fails FAILED_PRECONDITION in production while
 * the memory driver and the tests pass. (An ascending order on the id is
 * covered by the automatic index, but returns the oldest first, so a limit
 * could not be applied in the query.) Expiry is filtered in code too, because
 * TTL deletion can lag a day.
 *
 * Every write is a transaction that merges, for the reason `news-firestore.ts`
 * gives: a retry or an overlapping run reads what is there and adds to it, and
 * cannot write a version missing the other's names. A run is one session
 * document; the recent list is one more, at most every fifteen minutes.
 *
 * `expireAt` is a Timestamp — Firestore's TTL only acts on that type — and a
 * TTL policy on it deletes a session ten days after its date, so there is no prune
 * job; `deploy/collect-intraday.sh` enables it. Reads filter by it as well,
 * because TTL deletion can lag a day.
 *
 * Same deny-all rules and the same Admin SDK client as the chatter history;
 * nothing but this process reads these collections.
 */

import {
	mergeSession,
	noteRecent,
	packSession,
	newestSessions,
	unpackSession,
	type RecentRequest
} from '$lib/domain/intraday';
import { historyConfig } from './config';
import type { IntradayHistory } from './ports';

const SESSIONS = 'intradaySessions';
const LEDGER = 'intradayLedger';
const RECENT = 'recent';

async function firestore() {
	const { projectId } = historyConfig();
	const [{ getApps, initializeApp, applicationDefault }, admin] = await Promise.all([
		import('firebase-admin/app'),
		import('firebase-admin/firestore')
	]);

	const app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId });
	return { db: admin.getFirestore(app), admin };
}

/** A Firestore Timestamp, or a number from an earlier write, as epoch ms. */
function millis(value: unknown): number | undefined {
	if (typeof value === 'number') return value;
	if (value && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
		return (value as { toMillis(): number }).toMillis();
	}
	return undefined;
}

const read = (raw: Record<string, unknown> | undefined) =>
	raw ? unpackSession({ ...raw, expireAt: millis(raw.expireAt) }) : null;

export function firestoreIntraday(): IntradayHistory {
	return {
		name: 'firestore',
		durable: true,

		async latest(limit) {
			const { db } = await firestore();
			// The whole collection, unordered and unlimited. See the docblock.
			const snap = await db.collection(SESSIONS).get();
			const packs = snap.docs
				.map((d) => read(d.data()))
				.filter((p): p is NonNullable<typeof p> => p !== null);
			return newestSessions(packs, Date.now(), limit);
		},

		async session(date) {
			const { db } = await firestore();
			return read((await db.collection(SESSIONS).doc(date).get()).data());
		},

		async mergeSession(pack) {
			const { db, admin } = await firestore();
			const ref = db.collection(SESSIONS).doc(pack.date);
			return db.runTransaction(async (tx) => {
				const merged = mergeSession(read((await tx.get(ref)).data()), pack);
				const packed = packSession(merged);
				tx.set(ref, { ...packed, expireAt: admin.Timestamp.fromMillis(packed.expireAt) });
				return { pack: merged, bytes: Buffer.byteLength(JSON.stringify(packed)) };
			});
		},

		async recent() {
			const { db } = await firestore();
			const d = (await db.collection(LEDGER).doc(RECENT).get()).data();
			return parseRecent(d?.names);
		},

		async noteRecent(incoming, today) {
			if (!incoming.length) return;
			const { db } = await firestore();
			const ref = db.collection(LEDGER).doc(RECENT);
			await db.runTransaction(async (tx) => {
				const prior = parseRecent((await tx.get(ref)).data()?.names);
				// `"AAPL 2026-10-30"` — a string per name, as the session rows are.
				const names = noteRecent(prior, incoming, today).map((r) => `${r.symbol} ${r.day}`);
				tx.set(ref, { names, updatedAt: Date.now() });
			});
		}
	};
}

function parseRecent(raw: unknown): RecentRequest[] {
	if (!Array.isArray(raw)) return [];
	return raw.flatMap((r) => {
		if (typeof r !== 'string') return [];
		const [symbol, day] = r.split(' ');
		return symbol && day ? [{ symbol, day }] : [];
	});
}
