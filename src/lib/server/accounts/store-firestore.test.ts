import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiNote } from '$lib/data/api';
import { applyPrefsPatch, DEFAULT_PREFS } from '$lib/domain/account';
import { NOTES_PER_SYMBOL } from '$lib/domain/notes';
import { firestoreStore, prefsWrite, readSubscription } from './store-firestore';

const REMOVE = Symbol('delete');

describe('prefsWrite', () => {
	it('removes a cleared pin rather than leaving it to the merge', () => {
		const pinned = applyPrefsPatch({ ...DEFAULT_PREFS }, { defaultSymbol: 'NVDA' });
		const unpinned = applyPrefsPatch(pinned, { defaultSymbol: null });

		expect(prefsWrite(unpinned, 1, REMOVE).defaultSymbol).toBe(REMOVE);
	});

	it('writes a pin and every other field as given', () => {
		const pinned = applyPrefsPatch({ ...DEFAULT_PREFS }, { defaultSymbol: 'nvda' });

		expect(prefsWrite(pinned, 7, REMOVE)).toEqual({ ...pinned, defaultSymbol: 'NVDA', updatedAt: 7 });
	});
});

/* ---- Notes against a fake Firestore (#314) --------------------------------
 *
 * No emulator runs in CI, so the driver is driven against an in-process
 * stand-in that keeps Firestore's one property these tests lean on: a
 * document is a path, and `recursiveDelete` removes the document and every
 * path under it, subcollections included — which is what the real call does
 * and a plain `delete` does not. What is proved is that the notes live under
 * `users/{uid}`, so deleting the account takes them; and that the index reads
 * through a field mask that leaves `notes` behind.
 */

const fake = vi.hoisted(() => {
	const docs = new Map<string, Record<string, unknown>>();
	const masks: string[][] = [];
	const clone = <T>(v: T): T => structuredClone(v);

	const snap = (path: string, fields?: string[]) => {
		const data = docs.get(path);
		const masked = data && fields ? Object.fromEntries(fields.filter((f) => f in data).map((f) => [f, data[f]])) : data;
		return { id: path.split('/').pop()!, exists: data !== undefined, data: () => (masked ? clone(masked) : undefined) };
	};

	type Ref = {
		path: string;
		id: string;
		get: () => Promise<ReturnType<typeof snap>>;
		update: (data: Record<string, unknown>) => Promise<void>;
		collection: (n: string) => Coll;
	};
	type Coll = ReturnType<typeof coll>;

	const ref = (path: string): Ref => ({
		path,
		id: path.split('/').pop()!,
		get: async () => snap(path),
		// Firestore's `update`: dotted keys are field paths into nested maps, and
		// a missing document is an error.
		update: async (data: Record<string, unknown>) => {
			const doc = docs.get(path);
			if (!doc) throw new Error('NOT_FOUND');
			for (const [key, value] of Object.entries(data)) {
				const parts = key.split('.');
				let target = doc as Record<string, unknown>;
				for (const part of parts.slice(0, -1)) {
					if (typeof target[part] !== 'object' || target[part] === null) target[part] = {};
					target = target[part] as Record<string, unknown>;
				}
				target[parts[parts.length - 1]] = clone(value);
			}
		},
		collection: (name: string) => coll(`${path}/${name}`)
	});

	function coll(path: string) {
		const children = (fields?: string[]) =>
			[...docs.keys()]
				.filter((p) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes('/'))
				.sort()
				.map((p) => snap(p, fields));
		const query = (fields?: string[]) => ({ get: async () => ({ docs: children(fields) }) });
		return {
			doc: (id: string) => ref(`${path}/${id}`),
			orderBy: () => query(),
			select: (...fields: string[]) => {
				masks.push(fields);
				return query(fields);
			},
			get: async () => ({ docs: children() })
		};
	}

	const firestore = {
		collection: (name: string) => coll(name),
		batch: () => {
			const writes: [string, Record<string, unknown>][] = [];
			return {
				set: (r: Ref, data: Record<string, unknown>) => writes.push([r.path, clone(data)]),
				commit: async () => writes.forEach(([p, d]) => docs.set(p, d))
			};
		},
		runTransaction: async <T>(run: (tx: unknown) => Promise<T>) =>
			run({
				get: (r: Ref) => r.get(),
				set: (r: Ref, data: Record<string, unknown>) => docs.set(r.path, clone(data)),
				delete: (r: Ref) => docs.delete(r.path)
			}),
		recursiveDelete: async (r: Ref) => {
			for (const p of [...docs.keys()]) if (p === r.path || p.startsWith(`${r.path}/`)) docs.delete(p);
		}
	};

	return { docs, masks, firestore };
});

vi.mock('firebase-admin/app', () => ({ getApps: () => [{}], initializeApp: () => ({}), applicationDefault: () => ({}) }));
vi.mock('firebase-admin/firestore', () => ({ getFirestore: () => fake.firestore, FieldValue: { delete: () => null } }));
vi.mock('./config', () => ({ accountsConfig: () => ({ projectId: 'test' }) }));

describe('firestoreStore notes', () => {
	const note = (id: string, writtenAt: number, extra: Partial<ApiNote> = {}): ApiNote => ({
		id,
		text: `note ${id} #bullish`,
		writtenAt,
		about: '2026-11-28',
		...extra
	});

	async function account(uid: string) {
		const store = firestoreStore();
		await store.create({ uid, email: `${uid}@desk.com`, emailVerified: false, createdAt: 1, seed: [] });
		return store;
	}

	beforeEach(() => {
		fake.docs.clear();
		fake.masks.length = 0;
	});

	it('keeps one document a name at users/{uid}/notes/{SYMBOL}, newest first', async () => {
		const store = await account('ada');
		await store.putNote('ada', 'AAPL', note('a', 1, { price: 355.58, basis: 'close' }), 'new');
		await store.putNote('ada', 'AAPL', note('b', 2), 'new');

		const doc = fake.docs.get('users/ada/notes/AAPL')!;
		expect(doc.count).toBe(2);
		expect((doc.latest as ApiNote).id).toBe('b');
		// Absent stays absent in the document too: no `price: null` on a note sent without one.
		expect((doc.notes as Record<string, unknown>[])[0]).not.toHaveProperty('price');
		expect((await store.readNotes('ada', 'AAPL')).map((n) => n.id)).toEqual(['b', 'a']);
	});

	it('reads the index through a mask of count and latest, never the notes', async () => {
		const store = await account('ada');
		await store.putNote('ada', 'AAPL', note('a', 1), 'new');
		await store.putNote('ada', 'NVDA', note('n', 5), 'new');

		const rows = await store.listNoteSymbols('ada');
		expect(fake.masks).toEqual([['count', 'latest']]);
		expect(rows.map((r) => [r.symbol, r.count, r.latest.id])).toEqual([
			['NVDA', 1, 'n'],
			['AAPL', 1, 'a']
		]);
	});

	it('edits in place, refuses to resurrect a deleted note, and drops the document with the last note', async () => {
		const store = await account('ada');
		await store.putNote('ada', 'AAPL', note('a', 1), 'new');
		expect(await store.putNote('ada', 'AAPL', { ...note('a', 1), text: 'edited', editedAt: 3 }, 'existing')).toMatchObject({
			text: 'edited'
		});
		expect(await store.deleteNote('ada', 'AAPL', 'a')).toBe(true);
		expect(fake.docs.has('users/ada/notes/AAPL')).toBe(false);
		expect(await store.putNote('ada', 'AAPL', note('a', 1), 'existing')).toBeNull();
		expect(fake.docs.has('users/ada/notes/AAPL')).toBe(false);
		expect(await store.deleteNote('ada', 'AAPL', 'a')).toBe(false);
		expect(await store.listNoteSymbols('ada')).toEqual([]);
	});

	it('deletes a name’s every note with its record, and says when there were none', async () => {
		const store = await account('ada');
		await store.putNote('ada', 'AAPL', note('a', 1), 'new');
		await store.putNote('ada', 'AAPL', note('b', 2), 'new');
		await store.putNote('ada', 'NVDA', note('n', 3), 'new');
		expect(await store.deleteNotes('ada', 'AAPL')).toBe(true);
		expect(fake.docs.has('users/ada/notes/AAPL')).toBe(false);
		expect((await store.listNoteSymbols('ada')).map((r) => r.symbol)).toEqual(['NVDA']);
		expect(await store.deleteNotes('ada', 'AAPL')).toBe(false);
	});

	it('holds a name to the cap inside the transaction', async () => {
		const store = await account('ada');
		for (let i = 0; i < NOTES_PER_SYMBOL; i++) await store.putNote('ada', 'AAPL', note(`n${i}`, i), 'new');
		await expect(store.putNote('ada', 'AAPL', note('x', 999), 'new')).rejects.toMatchObject({ code: 'notes_full' });
		expect(fake.docs.get('users/ada/notes/AAPL')!.count).toBe(NOTES_PER_SYMBOL);
	});

	it('deleteAll’s recursiveDelete takes the notes subcollection with the account, and only that account’s', async () => {
		const ada = await account('ada');
		const grace = await account('grace');
		await ada.putNote('ada', 'AAPL', note('a', 1), 'new');
		await ada.putNote('ada', 'NVDA', note('n', 2), 'new');
		await grace.putNote('grace', 'AAPL', note('g', 1), 'new');

		await ada.deleteAll('ada');

		expect([...fake.docs.keys()].filter((p) => p.startsWith('users/ada'))).toEqual([]);
		expect(await ada.readNotes('ada', 'AAPL')).toEqual([]);
		expect(await ada.listNoteSymbols('ada')).toEqual([]);
		expect((await grace.readNotes('grace', 'AAPL')).map((n) => n.id)).toEqual(['g']);
	});
});

describe('firestoreStore subscription (#358)', () => {
	beforeEach(() => fake.docs.clear());

	async function account(uid: string) {
		const store = firestoreStore();
		await store.create({ uid, email: `${uid}@desk.com`, emailVerified: false, createdAt: 1, seed: [] });
		return store;
	}

	const trial = {
		customerId: 'cus_1',
		subscriptionId: 'sub_1',
		status: 'trialing' as const,
		priceId: 'price_m',
		interval: 'month' as const,
		trialEnd: 9_000,
		currentPeriodEnd: 9_000,
		cancelAtPeriodEnd: false,
		cardOnFile: false,
		updatedAt: 1_000
	};

	it('round-trips every field, with trialUsedAt in the same write', async () => {
		const store = await account('ada');
		await store.putSubscription('ada', trial, { trialUsedAt: 1_000 });

		const read = await store.read('ada');
		expect(read?.subscription).toEqual(trial);
		expect(read?.trialUsedAt).toBe(1_000);
		expect(fake.docs.get('users/ada')).toMatchObject({ stripeCustomerId: 'cus_1', trialUsedAt: 1_000 });
	});

	it('writes each half without touching the other', async () => {
		const store = await account('ada');
		await store.putSubscription('ada', trial);
		await store.putCard('ada', { cardOnFile: true, cardUpdatedAt: 2_000 });
		// A subscription write carrying a stale card fact leaves the stored one alone.
		await store.putSubscription('ada', { ...trial, status: 'active', cardOnFile: false, updatedAt: 3_000 });

		expect((await store.read('ada'))?.subscription).toMatchObject({
			status: 'active',
			cardOnFile: true,
			cardUpdatedAt: 2_000,
			updatedAt: 3_000
		});
	});

	it('clears a field the subscription no longer has', async () => {
		const store = await account('ada');
		await store.putSubscription('ada', trial);
		const { trialEnd: _gone, ...converted } = trial;
		await store.putSubscription('ada', { ...converted, status: 'active', updatedAt: 2_000 });
		expect((await store.read('ada'))?.subscription).not.toHaveProperty('trialEnd');
	});

	it('will not create a user document for a deleted account', async () => {
		await expect(firestoreStore().putSubscription('gone', trial)).rejects.toThrow();
		await expect(firestoreStore().putCard('gone', { cardOnFile: true, cardUpdatedAt: 1 })).rejects.toThrow();
		expect(fake.docs.has('users/gone')).toBe(false);
	});
});

describe('readSubscription', () => {
	it('reads a document written before #358 as no card on file', () => {
		expect(
			readSubscription({
				customerId: 'cus_1',
				subscriptionId: 'sub_1',
				status: 'active',
				currentPeriodEnd: 5,
				cancelAtPeriodEnd: false,
				updatedAt: 1
			})
		).toEqual({
			customerId: 'cus_1',
			subscriptionId: 'sub_1',
			status: 'active',
			currentPeriodEnd: 5,
			cancelAtPeriodEnd: false,
			cardOnFile: false,
			updatedAt: 1
		});
	});

	it('fails closed: an unknown status is no subscription; odd fields are absent', () => {
		expect(readSubscription({ customerId: 'cus_1', status: 'suspended', updatedAt: 1 })).toBeUndefined();
		expect(readSubscription({ status: 'active' })).toBeUndefined();
		const read = readSubscription({
			customerId: 'cus_1',
			status: 'trialing',
			interval: 'week',
			trialEnd: '9000',
			endedAt: null,
			cardOnFile: 'yes',
			priceId: '',
			updatedAt: 1
		});
		expect(read).toEqual({ customerId: 'cus_1', status: 'trialing', cancelAtPeriodEnd: false, cardOnFile: false, updatedAt: 1 });
	});
});
