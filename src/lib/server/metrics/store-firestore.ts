/**
 * Daily product metrics in Firestore.
 *
 * ```
 * metricsDaily/{YYYY-MM-DD}   one compact document per Pacific Time day
 * ```
 *
 * ## Why one document per day
 *
 * The in-memory accumulator flushes every 5 minutes (~288 writes/day against
 * Firestore's 20,000/day free allowance). Each `mergeDelta` runs inside a
 * Firestore transaction reading the current day's document, reducing with pure
 * `mergeDailyDelta`, and writing it back so overlapping flushes across a
 * rolling restart never lose increments or duplicate hashes.
 *
 * ## Deny-all rules, zero PII
 *
 * Only the Admin SDK inside this process reads or writes `metricsDaily`, and
 * no composite index is required because every lookup is by document ID (`get`
 * or `getAll`). The Firestore connection is injectable so unit tests verify
 * transactions, `getAll`, `markEmailed`, and absence of `undefined` fields
 * against an in-memory stand-in.
 */

import {
	mergeDailyDelta,
	unpackDailyMetrics,
	type DailyMetricsDoc
} from '$lib/domain/metrics';
import { metricsConfig } from './config';
import type { MetricsStore } from './ports';

const COLLECTION = 'metricsDaily';

export interface MetricsDocSnap {
	id?: string;
	data(): Record<string, unknown> | undefined;
}

export interface MetricsDocRef {
	get(): Promise<MetricsDocSnap>;
	set(data: Record<string, unknown>, options?: { merge?: boolean }): Promise<unknown>;
}

export interface MetricsTransaction {
	get(ref: MetricsDocRef): Promise<MetricsDocSnap>;
	set(ref: MetricsDocRef, data: Record<string, unknown>): unknown;
}

/** The narrow subset of `firebase-admin/firestore` this driver uses. */
export interface MetricsFirestore {
	collection(name: string): {
		doc(id: string): MetricsDocRef;
	};
	getAll(...refs: MetricsDocRef[]): Promise<MetricsDocSnap[]>;
	runTransaction<T>(fn: (tx: MetricsTransaction) => Promise<T>): Promise<T>;
}

async function connect(): Promise<MetricsFirestore> {
	const { projectId } = metricsConfig();
	const [{ getApps, initializeApp, applicationDefault }, { getFirestore }] = await Promise.all([
		import('firebase-admin/app'),
		import('firebase-admin/firestore')
	]);
	const app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId });
	return getFirestore(app) as unknown as MetricsFirestore;
}

export function firestoreMetricsStore(
	open: () => Promise<MetricsFirestore> = connect
): MetricsStore {
	let connection: Promise<MetricsFirestore> | undefined;
	const db = () => (connection ??= open());

	return {
		name: 'firestore',
		durable: true,

		async mergeDelta(date, delta, updatedAt) {
			const store = await db();
			const ref = store.collection(COLLECTION).doc(date);

			await store.runTransaction(async (tx) => {
				const snap = await tx.get(ref);
				const existing = unpackDailyMetrics(snap.data(), date);
				const merged = mergeDailyDelta(existing, date, delta, updatedAt);
				tx.set(ref, merged as unknown as Record<string, unknown>);
			});
		},

		async getDay(date) {
			const store = await db();
			const snap = await store.collection(COLLECTION).doc(date).get();
			return unpackDailyMetrics(snap.data(), date);
		},

		async getDays(dates) {
			const unique = [...new Set(dates.filter(Boolean))];
			const result = new Map<string, DailyMetricsDoc>();
			if (unique.length === 0) return result;

			const store = await db();
			const col = store.collection(COLLECTION);
			const refs = unique.map((date) => col.doc(date));
			const snaps = await store.getAll(...refs);

			unique.forEach((date, i) => {
				const unpacked = unpackDailyMetrics(snaps[i]?.data(), date);
				if (unpacked) result.set(date, unpacked);
			});

			return result;
		},

		async markEmailed(date, at) {
			const store = await db();
			await store
				.collection(COLLECTION)
				.doc(date)
				.set({ date, emailedAt: at, updatedAt: at }, { merge: true });
		}
	};
}
