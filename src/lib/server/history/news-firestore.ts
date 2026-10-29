/**
 * News coverage in Firestore.
 *
 * ```
 * newsCompanies/{companyId}   one company's items for fourteen days
 * newsSlots/{YYYYMMDDHHMM}    every allow-listed article of one 15-minute file
 * newsLedger/cursor           the last slot read, and the gaps
 * ```
 *
 * The document shape is the design, and `domain/newsArchive.ts` has it with
 * the measurements: a News tab read is one `newsCompanies` document, by id,
 * with no query and so no index to declare.
 *
 * ## Every write is a transaction that merges
 *
 * Read the document, upsert the incoming items by key, write it back — inside
 * one transaction per document, so two runs that overlap cannot each write a
 * version missing the other's items. A run touches ~20 companies a slot; their
 * transactions run a few at a time.
 *
 * ## Expiry is Firestore's
 *
 * `expireAt` is a Timestamp on both collections — TTL policies only act on
 * that type — and a TTL policy on it deletes what has expired, so there is no
 * prune job. `deploy/collect-news.sh` enables the policy. TTL deletion can lag
 * expiry by a day or so, so reads filter by the window themselves
 * (`readable`), and TTL deletes count against the free tier's 20,000 a day
 * like any other: 96 slot packs, plus one per company that goes quiet.
 *
 * Same deny-all rules and the same Admin SDK client as the chatter history;
 * nothing but this process reads these collections.
 */

import {
	mergeCompany,
	mergeSlot,
	unpackCompany,
	type NewsCursor,
	type SlotPack
} from '$lib/domain/newsArchive';
import { historyConfig } from './config';
import type { NewsHistory } from './ports';

const COMPANIES = 'newsCompanies';
const SLOTS = 'newsSlots';
const LEDGER = 'newsLedger';
const CURSOR = 'cursor';

/** Company transactions in flight at once. */
const PARALLEL = 6;

async function db() {
	const { projectId } = historyConfig();
	const [{ getApps, initializeApp, applicationDefault }, { getFirestore }] = await Promise.all([
		import('firebase-admin/app'),
		import('firebase-admin/firestore')
	]);

	const app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId });
	return getFirestore(app);
}

async function timestamp(ms: number) {
	const { Timestamp } = await import('firebase-admin/firestore');
	return Timestamp.fromMillis(ms);
}

/** A Firestore Timestamp, or a number from an earlier write, as epoch ms. */
function millis(value: unknown): number | undefined {
	if (typeof value === 'number') return value;
	if (value && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
		return (value as { toMillis(): number }).toMillis();
	}
	return undefined;
}

/** `20261028114500` → `202610281145`, the document id. */
const slotId = (key: string) => key.slice(0, 12);

export function firestoreNews(): NewsHistory {
	return {
		name: 'firestore',
		durable: true,

		async cursor() {
			const doc = await (await db()).collection(LEDGER).doc(CURSOR).get();
			const d = doc.data();
			if (!d || typeof d.cursor !== 'number') return null;
			return {
				cursor: d.cursor,
				gaps: Array.isArray(d.gaps) ? d.gaps.filter((g: unknown): g is number => typeof g === 'number') : [],
				updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : 0,
				tagger: typeof d.tagger === 'string' ? d.tagger : ''
			} satisfies NewsCursor;
		},

		async putCursor(next) {
			await (await db()).collection(LEDGER).doc(CURSOR).set({ ...next });
		},

		async mergeSlot(pack: SlotPack) {
			const store = await db();
			const ref = store.collection(SLOTS).doc(slotId(pack.key));
			const expireAt = await timestamp(pack.expireAt);

			await store.runTransaction(async (tx) => {
				const snap = await tx.get(ref);
				// Only the items are carried over; everything else is this read's.
				const merged = mergeSlot(snap.data() as SlotPack | undefined, pack);
				tx.set(ref, { ...merged, expireAt });
			});
		},

		async mergeCompanies(incoming, now) {
			if (!incoming.length) return;
			const store = await db();
			const queue = [...incoming];

			const worker = async () => {
				for (let doc = queue.shift(); doc; doc = queue.shift()) {
					const next = doc;
					const ref = store.collection(COMPANIES).doc(next.companyId);
					await store.runTransaction(async (tx) => {
						const snap = await tx.get(ref);
						const raw = snap.data();
						const prior = raw ? unpackCompany({ ...raw, expireAt: millis(raw.expireAt) }) : null;
						const merged = mergeCompany(prior, next, now);
						tx.set(ref, { ...merged, expireAt: await timestamp(merged.expireAt) });
					});
				}
			};

			await Promise.all(Array.from({ length: Math.min(PARALLEL, incoming.length) }, worker));
		},

		async company(companyId) {
			const doc = await (await db()).collection(COMPANIES).doc(companyId).get();
			const raw = doc.data();
			return raw ? unpackCompany({ ...raw, expireAt: millis(raw.expireAt) }) : null;
		}
	};
}
