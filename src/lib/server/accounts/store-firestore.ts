/**
 * Personal data in Firestore, reached only through this server.
 *
 * Every access pattern this feature has is "give me everything belonging to
 * this one user" — no joins, no aggregates, no cross-user queries. That is a
 * document store's exact shape, and Firestore adds three things that matter at
 * this size: it costs effectively nothing when idle, it shares an identity
 * model with Identity Platform, and it needs no connection pool, which a
 * scale-to-zero service and a Postgres box famously do not enjoy together.
 *
 * ## Security rules are deny-all
 *
 * Nothing but the Admin SDK inside this process touches the database, and the
 * Admin SDK bypasses rules by design. Authorisation therefore lives in
 * TypeScript, next to the code it protects, rather than in a second language
 * with a second test suite. Every method here takes a `uid` and scopes to it;
 * there is no path in this file that can read another account's document.
 *
 * ## The layout
 *
 * ```
 * users/{uid}                  email, displayName, emailVerified, createdAt, lastSeenAt,
 *                              verifySentAt (#328)
 * users/{uid}/prefs/terminal   one document, merged on write
 * users/{uid}/lists/{listId}   name, order, symbols[], updatedAt
 * users/{uid}/notes/{SYMBOL}   notes[], count, latest, updatedAt
 * ```
 *
 * A name's notes are one document (`design/notes.md`, section 9): at most
 * 100 notes of 2,000 characters, about 200 KB against the 1 MiB ceiling, read
 * whole by the Notes tab and changed by one transaction each, so two tabs
 * saving at once both land and the cap cannot be passed by a race. `count` and
 * `latest` repeat what `notes` holds, rewritten by every transaction, so the
 * index (`listNoteSymbols`) reads them alone through a field mask: one billed
 * document read per name with notes, and about one note's bytes a name rather
 * than up to a hundred. A name whose last note is deleted loses its document,
 * so the index never lists a name with none.
 *
 * `deleteAll`'s `recursiveDelete` takes the notes with the account, as it
 * takes the lists; `store-firestore.test.ts` holds that to a test.
 *
 * A watchlist's symbols are an array field rather than a subcollection: the
 * list is ordered and read whole, so one document read reconstructs the rail
 * exactly as its owner arranged it. Multiple lists get their own documents so
 * that adding one does not grow the hottest document in the database.
 *
 * ## Concurrency
 *
 * Two tabs reordering the same list is last-write-wins on `updatedAt`, and that
 * is the correct trade: a watchlist is a preference, not a ledger, and a
 * transaction to protect it would cost more than the conflict does. Creating
 * and deleting a list are the exception (#317): each is a transaction over the
 * `lists` subcollection, because the cap and the last-list rule are counts.
 */

import { assertNotLastList, assertRoomForList, DEFAULT_PREFS, prefsFromStore } from '$lib/domain/account';
import { isBillingInterval, isSubscriptionStatus } from '$lib/domain/billing';
import { PRIMARY_LIST } from '$lib/data/api';
import type { ApiList, ApiNote, ApiNoteIndexRow, ApiPrefs } from '$lib/data/api';
import { newestFirst, noteFromStore, sortNoteIndex, withNote, withoutNote } from '$lib/domain/notes';
import { accountsConfig } from './config';
import type { AccountStore, StoredAccount, StoredSubscription } from './ports';

const PREFS_DOC = 'terminal';

type Firestore = Awaited<ReturnType<typeof db>>;

/** The client, lazily, once. Same application-default credentials as auth. */
async function db() {
	const { projectId } = accountsConfig();
	const [{ getApps, initializeApp, applicationDefault }, { getFirestore }] = await Promise.all([
		import('firebase-admin/app'),
		import('firebase-admin/firestore')
	]);

	const app = getApps()[0] ?? initializeApp({ credential: applicationDefault(), projectId });
	return getFirestore(app);
}

const number = (value: unknown, fallback: number): number =>
	typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/**
 * The subscription off the user document, or `undefined`.
 *
 * On the user document rather than in a subcollection, for the reason the lists
 * are *not*: there is exactly one per account and it never grows, so it costs
 * nothing to carry and saves a second read on every `/api/me`. `stripeCustomerId`
 * is duplicated to the top level because `readByCustomer` queries on it, and an
 * equality filter on a top-level field is served by Firestore's automatic
 * single-field index — a nested or subcollection field would need one declared.
 *
 * An unrecognised `status` reads as no subscription at all. That is the fail-
 * closed direction: a document written by a later version, or corrupted, must
 * cost someone their paid features until it is fixed rather than hand out the
 * product on the strength of a string nobody validated.
 */
export function readSubscription(data: Record<string, unknown> | undefined): StoredSubscription | undefined {
	const stored = (data ?? {}) as Record<string, unknown>;
	if (typeof stored.customerId !== 'string' || !stored.customerId) return undefined;
	if (!isSubscriptionStatus(stored.status)) return undefined;

	const subscription: StoredSubscription = {
		customerId: stored.customerId,
		status: stored.status,
		cancelAtPeriodEnd: stored.cancelAtPeriodEnd === true,
		// A document written before #358 has no card fact, and a card nobody has
		// said is on file is not on file.
		cardOnFile: stored.cardOnFile === true,
		updatedAt: number(stored.updatedAt, 0)
	};
	if (typeof stored.subscriptionId === 'string') subscription.subscriptionId = stored.subscriptionId;
	if (typeof stored.priceId === 'string' && stored.priceId) subscription.priceId = stored.priceId;
	// An interval we do not know is no interval: it only labels the plan.
	if (isBillingInterval(stored.interval)) subscription.interval = stored.interval;
	for (const field of ['trialEnd', 'currentPeriodEnd', 'endedAt', 'cardUpdatedAt'] as const) {
		const value = stored[field];
		if (typeof value === 'number' && Number.isFinite(value)) subscription[field] = value;
	}
	return subscription;
}

/**
 * The fields a preferences write sends, given the complete preferences after a
 * patch.
 *
 * The write is a merge, and a merge leaves alone any field it does not mention,
 * so a pin cleared from the object would stay in the document and come back on
 * the next read. `prefs` is always complete, which makes an absent optional
 * field a removal; it is written as `remove` (Firestore's `FieldValue.delete()`).
 */
export function prefsWrite<Remove>(
	prefs: Omit<ApiPrefs, 'updatedAt'>,
	at: number,
	remove: Remove
): Record<string, unknown> {
	return { ...prefs, defaultSymbol: prefs.defaultSymbol ?? remove, updatedAt: at };
}

function readList(id: string,data: Record<string, unknown> | undefined): ApiList {
	const stored = (data ?? {}) as Partial<ApiList> & { order?: number };
	return {
		id,
		name: typeof stored.name === 'string' ? stored.name : 'Watchlist',
		symbols: Array.isArray(stored.symbols) ? stored.symbols.filter((s) => typeof s === 'string') : [],
		updatedAt: number(stored.updatedAt, 0)
	};
}

/** A name's notes off its document, newest first; a damaged entry is left out rather than sent. */
function readNoteList(data: Record<string, unknown> | undefined): ApiNote[] {
	const raw = Array.isArray(data?.notes) ? data.notes : [];
	return newestFirst(raw.flatMap((entry) => noteFromStore(entry) ?? []));
}

/** The document a name's notes are written as. Every optional is absent rather than `null`. */
function notesWrite(notes: ApiNote[], at: number): Record<string, unknown> {
	return { notes: notes.map((n) => ({ ...n })), count: notes.length, latest: { ...notes[0] }, updatedAt: at };
}

async function readAll(store: Firestore, uid: string): Promise<StoredAccount | null> {
	const user = store.collection('users').doc(uid);
	const [profile, prefs, lists] = await Promise.all([
		user.get(),
		user.collection('prefs').doc(PREFS_DOC).get(),
		user.collection('lists').orderBy('order').get()
	]);

	if (!profile.exists) return null;
	const data = profile.data() ?? {};

	const account: StoredAccount = {
		uid,
		email: typeof data.email === 'string' ? data.email : '',
		emailVerified: data.emailVerified === true,
		createdAt: number(data.createdAt, 0),
		lastSeenAt: number(data.lastSeenAt, 0),
		prefs: prefsFromStore(prefs.data(), number(data.createdAt, 0)),
		lists: lists.docs.map((doc) => readList(doc.id, doc.data()))
	};
	if (typeof data.displayName === 'string' && data.displayName) account.displayName = data.displayName;
	if (typeof data.verifySentAt === 'number' && Number.isFinite(data.verifySentAt)) {
		account.verifySentAt = data.verifySentAt;
	}

	const subscription = readSubscription(data.subscription as Record<string, unknown> | undefined);
	if (subscription) account.subscription = subscription;
	if (typeof data.trialUsedAt === 'number' && Number.isFinite(data.trialUsedAt)) {
		account.trialUsedAt = data.trialUsedAt;
	}
	if (typeof data.trialOwedAt === 'number' && Number.isFinite(data.trialOwedAt)) {
		account.trialOwedAt = data.trialOwedAt;
	}

	return account;
}

/**
 * The subscription's half of the record as `subscription.*` field paths —
 * every field but the card's two, an absent one written `null` so a field the
 * subscription no longer has (a trial's end after it converted) does not
 * linger from an earlier write.
 */
export function subscriptionFields(subscription: StoredSubscription): Record<string, unknown> {
	return {
		'subscription.customerId': subscription.customerId,
		'subscription.subscriptionId': subscription.subscriptionId ?? null,
		'subscription.status': subscription.status,
		'subscription.priceId': subscription.priceId ?? null,
		'subscription.interval': subscription.interval ?? null,
		'subscription.trialEnd': subscription.trialEnd ?? null,
		'subscription.currentPeriodEnd': subscription.currentPeriodEnd ?? null,
		'subscription.endedAt': subscription.endedAt ?? null,
		'subscription.cancelAtPeriodEnd': subscription.cancelAtPeriodEnd,
		'subscription.updatedAt': subscription.updatedAt
	};
}

export function firestoreStore(): AccountStore {
	return {
		name: 'firestore',

		async read(uid) {
			return readAll(await db(), uid);
		},

		async create(input) {
			const store = await db();
			const user = store.collection('users').doc(input.uid);

			// One batch: an account without a preferences document is a shape the
			// rest of the code is entitled to assume cannot exist, and three
			// separate writes would make that assumption depend on nothing failing
			// in between.
			const batch = store.batch();
			batch.set(user, {
				email: input.email,
				displayName: input.displayName ?? null,
				emailVerified: input.emailVerified,
				createdAt: input.createdAt,
				lastSeenAt: input.createdAt,
				...(input.trialOwedAt !== undefined ? { trialOwedAt: input.trialOwedAt } : {})
			});
			batch.set(user.collection('prefs').doc(PREFS_DOC), {
				...DEFAULT_PREFS,
				updatedAt: input.createdAt
			});
			batch.set(user.collection('lists').doc(PRIMARY_LIST), {
				name: 'Watchlist',
				order: 0,
				symbols: input.seed,
				updatedAt: input.createdAt
			});
			await batch.commit();

			return (await readAll(store, input.uid)) as StoredAccount;
		},

		async touch(uid, at) {
			const store = await db();
			// `update` rather than `set`, so a touch can never resurrect a profile
			// that a concurrent delete has just removed.
			await store.collection('users').doc(uid).update({ lastSeenAt: at }).catch(() => {});
		},

		async patch(uid, changes, at) {
			const store = await db();
			const user = store.collection('users').doc(uid);

			const writes: Promise<unknown>[] = [];
			if (changes.displayName !== undefined) {
				writes.push(user.update({ displayName: changes.displayName }));
			}
			if (changes.prefs) {
				// Merged rather than replaced: the caller already applied its patch
				// onto the current values, and merging means a field this version
				// does not know about survives a write from this version.
				const { FieldValue } = await import('firebase-admin/firestore');
				writes.push(
					user
						.collection('prefs')
						.doc(PREFS_DOC)
						.set(prefsWrite(changes.prefs, at, FieldValue.delete()), { merge: true })
				);
			}
			await Promise.all(writes);

			return (await readAll(store, uid)) as StoredAccount;
		},

		async readByCustomer(customerId) {
			const store = await db();
			const found = await store
				.collection('users')
				.where('stripeCustomerId', '==', customerId)
				.limit(1)
				.get();

			const doc = found.docs[0];
			return doc ? readAll(store, doc.id) : null;
		},

		async putSubscription(uid, subscription, extra) {
			const store = await db();
			// `update` rather than `set`: a webhook arriving just after someone
			// deleted their account must not recreate a bare user document holding
			// nothing but a subscription. It throws for a missing document, and the
			// caller already treats an unknown customer as nothing to do.
			//
			// Field paths, not a `subscription` map: replacing the map would put
			// back whatever `cardOnFile` this process read before a concurrent
			// `customer.updated` wrote it. Each half writes its own fields only.
			await store
				.collection('users')
				.doc(uid)
				.update({
					// Duplicated to the top level so `readByCustomer` can query it —
					// the nested copy is what `readSubscription` reads back.
					stripeCustomerId: subscription.customerId,
					...subscriptionFields(subscription),
					...(extra?.trialUsedAt !== undefined ? { trialUsedAt: extra.trialUsedAt } : {})
				});
		},

		async putCard(uid, card) {
			const store = await db();
			await store.collection('users').doc(uid).update({
				'subscription.cardOnFile': card.cardOnFile,
				'subscription.cardUpdatedAt': card.cardUpdatedAt
			});
		},

		async putList(uid, id, input, at) {
			const store = await db();
			const doc = store.collection('users').doc(uid).collection('lists').doc(id);

			const existing = await doc.get();
			const list: ApiList = {
				id,
				name: input.name ?? (existing.data()?.name as string | undefined) ?? 'Watchlist',
				symbols: input.symbols,
				updatedAt: at
			};

			await doc.set(
				{
					name: list.name,
					order: number(existing.data()?.order, 0),
					symbols: list.symbols,
					updatedAt: at
				},
				{ merge: true }
			);

			return list;
		},

		async createList(uid, input, at, max) {
			const store = await db();
			const lists = store.collection('users').doc(uid).collection('lists');

			// A transaction, so the count the cap is checked against is the one the
			// write commits over: a second tab's create retries and then refuses.
			return store.runTransaction(async (tx) => {
				const existing = await tx.get(lists);
				assertRoomForList(existing.size, max);
				const order = existing.docs.reduce((top, doc) => Math.max(top, number(doc.data().order, 0)), -1) + 1;
				tx.set(lists.doc(input.id), {
					name: input.name,
					order,
					symbols: input.symbols,
					updatedAt: at
				});
				return { ...input, updatedAt: at } satisfies ApiList;
			});
		},

		async deleteList(uid, id) {
			const store = await db();
			const lists = store.collection('users').doc(uid).collection('lists');

			return store.runTransaction(async (tx) => {
				const existing = await tx.get(lists);
				if (!existing.docs.some((doc) => doc.id === id)) return false;
				assertNotLastList(existing.size);
				tx.delete(lists.doc(id));
				return true;
			});
		},

		async deleteAll(uid) {
			const store = await db();
			// `recursiveDelete` walks the subcollections, which a plain document
			// delete does not — an orphaned `lists` subcollection under a deleted
			// user is the classic Firestore footgun, and it means "delete my
			// account" quietly leaving the data behind.
			await store.recursiveDelete(store.collection('users').doc(uid));
		},

		async readNotes(uid, symbol) {
			const store = await db();
			const doc = await store.collection('users').doc(uid).collection('notes').doc(symbol).get();
			return doc.exists ? readNoteList(doc.data()) : [];
		},

		async listNoteSymbols(uid) {
			const store = await db();
			// The field mask is the point: `notes` is up to a hundred notes a name,
			// and the index needs one of them.
			const found = await store.collection('users').doc(uid).collection('notes').select('count', 'latest').get();
			const rows: ApiNoteIndexRow[] = [];
			for (const doc of found.docs) {
				const data = doc.data();
				const latest = noteFromStore(data.latest);
				const count = number(data.count, 0);
				if (latest && count > 0) rows.push({ symbol: doc.id, count, latest });
			}
			return sortNoteIndex(rows);
		},

		async putNote(uid, symbol, note, expect) {
			const store = await db();
			const ref = store.collection('users').doc(uid).collection('notes').doc(symbol);
			return store.runTransaction(async (tx) => {
				const current = await tx.get(ref);
				const next = withNote(readNoteList(current.data()), note, expect);
				if (!next) return null;
				tx.set(ref, notesWrite(next, Date.now()));
				return note;
			});
		},

		async deleteNote(uid, symbol, id) {
			const store = await db();
			const ref = store.collection('users').doc(uid).collection('notes').doc(symbol);
			return store.runTransaction(async (tx) => {
				const current = await tx.get(ref);
				const next = withoutNote(readNoteList(current.data()), id);
				if (!next) return false;
				if (next.length) tx.set(ref, notesWrite(next, Date.now()));
				else tx.delete(ref);
				return true;
			});
		},

		async deleteNotes(uid, symbol) {
			const store = await db();
			const ref = store.collection('users').doc(uid).collection('notes').doc(symbol);
			return store.runTransaction(async (tx) => {
				if (!(await tx.get(ref)).exists) return false;
				tx.delete(ref);
				return true;
			});
		},

		async setEmail(uid, changes) {
			const store = await db();
			const fields: Record<string, unknown> = {};
			if (changes.email !== undefined) fields.email = changes.email;
			if (changes.emailVerified !== undefined) fields.emailVerified = changes.emailVerified;
			if (changes.verifySentAt !== undefined) fields.verifySentAt = changes.verifySentAt;
			if (!Object.keys(fields).length) return;
			// `update`, like `touch`: a link applied after the account was deleted
			// must not bring back a profile with nothing else in it.
			await store
				.collection('users')
				.doc(uid)
				.update(fields)
				.catch((e: { code?: number }) => {
					if (e?.code !== 5) throw e; // NOT_FOUND: no profile, nothing to write
				});
		}
	} satisfies AccountStore;
}
