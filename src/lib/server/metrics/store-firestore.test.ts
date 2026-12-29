import { describe, expect, it } from 'vitest';
import {
	firestoreMetricsStore,
	type MetricsDocRef,
	type MetricsFirestore
} from './store-firestore';

/**
 * In-memory stand-in for the narrow Admin SDK subset used by `store-firestore.ts`.
 * Asserts collection path (`metricsDaily/{YYYY-MM-DD}`), transactional read-modify-write,
 * batched `getAll`, `{ merge: true }` on `markEmailed`, and that no `undefined` property
 * ever reaches Firestore.
 */
function fakeFirestore() {
	const docs = new Map<string, Record<string, unknown>>();
	let transactions = 0;
	let getAllCalls = 0;

	function assertNoUndefined(obj: Record<string, unknown>): void {
		for (const [k, v] of Object.entries(obj)) {
			if (v === undefined) throw new Error(`Firestore rejected undefined at field "${k}"`);
			if (v && typeof v === 'object' && !Array.isArray(v)) {
				assertNoUndefined(v as Record<string, unknown>);
			}
		}
	}

	const makeRef = (path: string, id: string): MetricsDocRef & { path: string; id: string } => ({
		path,
		id,
		async get() {
			const data = docs.get(path);
			return { id, data: () => (data ? structuredClone(data) : undefined) };
		},
		async set(data, options) {
			assertNoUndefined(data);
			if (options?.merge) {
				const existing = docs.get(path) ?? {};
				docs.set(path, { ...structuredClone(existing), ...structuredClone(data) });
			} else {
				docs.set(path, structuredClone(data));
			}
		}
	});

	const db: MetricsFirestore = {
		collection: (name) => ({
			doc: (id) => makeRef(`${name}/${id}`, id)
		}),
		async getAll(...refs) {
			getAllCalls += 1;
			return Promise.all(refs.map((r) => r.get()));
		},
		async runTransaction(fn) {
			transactions += 1;
			const writes: Array<{ ref: MetricsDocRef; data: Record<string, unknown> }> = [];
			const result = await fn({
				get: (ref) => ref.get(),
				set(ref, data) {
					assertNoUndefined(data);
					writes.push({ ref, data });
				}
			});
			for (const w of writes) {
				await w.ref.set(w.data);
			}
			return result;
		}
	};

	return {
		docs,
		stats: () => ({ transactions, getAllCalls }),
		store: firestoreMetricsStore(async () => db)
	};
}

describe('firestoreMetricsStore', () => {
	it('writes and transactionally merges deltas under metricsDaily/{YYYY-MM-DD} with no undefined fields', async () => {
		const { docs, stats, store } = fakeFirestore();
		expect(store.name).toBe('firestore');
		expect(store.durable).toBe(true);

		await store.mergeDelta(
			'2026-12-29',
			{
				counts: { visit: 3, 'view.terminal': 2 },
				symbols: { AAPL: 2 },
				visitorHashes: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'],
				userHashes: ['111111111111']
			},
			'2026-12-29T18:00:00.000Z'
		);

		expect(docs.has('metricsDaily/2026-12-29')).toBe(true);
		expect(stats().transactions).toBe(1);

		await store.markEmailed('2026-12-29', '2026-12-30T16:00:00.000Z');

		await store.mergeDelta(
			'2026-12-29',
			{
				counts: { visit: 1, 'auth.signup': 1 },
				symbols: { AAPL: 1, NVDA: 3 },
				visitorHashes: ['bbbbbbbbbbbb', 'cccccccccccc'],
				userHashes: ['222222222222']
			},
			'2026-12-30T16:05:00.000Z'
		);

		expect(stats().transactions).toBe(2);

		const doc = await store.getDay('2026-12-29');
		expect(doc).toEqual({
			date: '2026-12-29',
			counts: { visit: 4, 'view.terminal': 2, 'auth.signup': 1 },
			symbols: { AAPL: 3, NVDA: 3 },
			uniqueVisitors: 3,
			uniqueUsers: 2,
			visitorHashes: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'cccccccccccc'],
			userHashes: ['111111111111', '222222222222'],
			updatedAt: '2026-12-30T16:05:00.000Z',
			emailedAt: '2026-12-30T16:00:00.000Z'
		});
	});

	it('reads multiple days in a single getAll call and omits absent dates', async () => {
		const { stats, store } = fakeFirestore();

		await store.mergeDelta(
			'2026-12-28',
			{ counts: { visit: 5 }, symbols: {}, visitorHashes: ['aaaaaaaaaaaa'], userHashes: [] },
			'2026-12-28T18:00:00.000Z'
		);
		await store.markEmailed('2026-12-27', '2026-12-28T16:00:00.000Z');

		const found = await store.getDays(['2026-12-27', '2026-12-28', '2026-12-28', '2026-12-29']);
		expect(stats().getAllCalls).toBe(1);
		expect([...found.keys()].sort()).toEqual(['2026-12-27', '2026-12-28']);
		expect(found.get('2026-12-27')?.emailedAt).toBe('2026-12-28T16:00:00.000Z');
		expect(found.get('2026-12-27')?.counts).toEqual({});
		expect(found.get('2026-12-28')?.counts.visit).toBe(5);
		expect(await store.getDay('2026-12-29')).toBeNull();

		// Empty dates array skips getAll entirely
		const empty = await store.getDays([]);
		expect(empty.size).toBe(0);
		expect(stats().getAllCalls).toBe(1);
	});
});
