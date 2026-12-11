/**
 * Personal data, in this process, for development and tests.
 *
 * The same collection shapes the Firestore driver uses, so a test that passes
 * here is testing the operations rather than the storage — and the two drivers
 * are held to one set of tests in `accounts.test.ts`.
 *
 * Everything is deep-copied on the way out. An in-memory store that handed back
 * live references would let a caller mutate storage by accident and would make
 * the memory driver behave *better* than the real one, which is the wrong
 * direction for a substitute to differ in.
 */

import { assertNotLastList, assertRoomForList, DEFAULT_PREFS } from '$lib/domain/account';
import { PRIMARY_LIST } from '$lib/data/api';
import type { ApiList, ApiNote, ApiPrefs } from '$lib/data/api';
import { newestFirst, noteIndexRow, sortNoteIndex, withNote, withoutNote } from '$lib/domain/notes';
import type { AccountStore, StoredAccount } from './ports';

const clone = <T>(value: T): T => structuredClone(value);

export function memoryStore(): AccountStore {
	const accounts = new Map<string, StoredAccount>();
	/** uid → symbol → that name's notes: Firestore's `users/{uid}/notes/{SYMBOL}`, one entry a name. */
	const notes = new Map<string, Map<string, ApiNote[]>>();
	const notesOf = (uid: string): Map<string, ApiNote[]> => {
		let names = notes.get(uid);
		if (!names) notes.set(uid, (names = new Map()));
		return names;
	};

	const require_ = (uid: string): StoredAccount => {
		const account = accounts.get(uid);
		if (!account) throw new Error(`no stored account for ${uid}`);
		return account;
	};

	return {
		name: 'memory',

		async read(uid) {
			const account = accounts.get(uid);
			return account ? clone(account) : null;
		},

		async create(input) {
			const prefs: ApiPrefs = { ...DEFAULT_PREFS, updatedAt: input.createdAt };
			const list: ApiList = {
				id: PRIMARY_LIST,
				name: 'Watchlist',
				symbols: [...input.seed],
				updatedAt: input.createdAt
			};

			const account: StoredAccount = {
				uid: input.uid,
				email: input.email,
				emailVerified: input.emailVerified,
				createdAt: input.createdAt,
				lastSeenAt: input.createdAt,
				prefs,
				lists: [list]
			};
			if (input.displayName) account.displayName = input.displayName;
			if (input.trialOwedAt !== undefined) account.trialOwedAt = input.trialOwedAt;

			accounts.set(input.uid, account);
			return clone(account);
		},

		async touch(uid, at) {
			const account = accounts.get(uid);
			if (account) account.lastSeenAt = at;
		},

		async patch(uid, changes, at) {
			const account = require_(uid);
			if (changes.displayName !== undefined) account.displayName = changes.displayName;
			if (changes.prefs) account.prefs = { ...changes.prefs, updatedAt: at };
			return clone(account);
		},

		async readByCustomer(customerId) {
			// A scan, which is correct at this store's size and honest about what it
			// is: the memory driver exists so a clone runs and a suite is fast, and
			// a secondary index maintained here would be a structure the Firestore
			// driver gets from the database rather than from code like this.
			for (const account of accounts.values()) {
				if (account.subscription?.customerId === customerId) return clone(account);
			}
			return null;
		},

		async putSubscription(uid, subscription, extra) {
			const account = require_(uid);
			// The subscription's half only, as the Firestore driver writes it: the
			// card's two fields stay as stored.
			const { cardOnFile: _card, cardUpdatedAt: _cardAt, ...half } = clone(subscription);
			const card = account.subscription;
			account.subscription = {
				...half,
				cardOnFile: card?.cardOnFile ?? false,
				...(card?.cardUpdatedAt !== undefined ? { cardUpdatedAt: card.cardUpdatedAt } : {})
			};
			if (extra?.trialUsedAt !== undefined) account.trialUsedAt = extra.trialUsedAt;
		},

		async putCard(uid, card) {
			const account = require_(uid);
			// `update` on Firestore creates the nested fields on a document with no
			// subscription map; here there is always one, since a card event is
			// only applied to an account found by its customer.
			if (account.subscription) {
				account.subscription.cardOnFile = card.cardOnFile;
				account.subscription.cardUpdatedAt = card.cardUpdatedAt;
			}
		},

		async putList(uid, id, input, at) {
			const account = require_(uid);
			const existing = account.lists.find((entry) => entry.id === id);

			const list: ApiList = {
				id,
				name: input.name ?? existing?.name ?? 'Watchlist',
				symbols: [...input.symbols],
				updatedAt: at
			};

			if (existing) account.lists[account.lists.indexOf(existing)] = list;
			else account.lists.push(list);

			return clone(list);
		},

		async createList(uid, input, at, max) {
			const account = require_(uid);
			assertRoomForList(account.lists.length, max);
			const list: ApiList = { ...input, symbols: [...input.symbols], updatedAt: at };
			account.lists.push(list);
			return clone(list);
		},

		async deleteList(uid, id) {
			const account = require_(uid);
			const index = account.lists.findIndex((entry) => entry.id === id);
			if (index === -1) return false;
			assertNotLastList(account.lists.length);
			account.lists.splice(index, 1);
			return true;
		},

		async deleteAll(uid) {
			accounts.delete(uid);
			notes.delete(uid);
		},

		async readNotes(uid, symbol) {
			return clone(newestFirst(notes.get(uid)?.get(symbol) ?? []));
		},

		async listNoteSymbols(uid) {
			const rows = [...(notes.get(uid) ?? [])].flatMap(([symbol, list]) => noteIndexRow(symbol, list) ?? []);
			return clone(sortNoteIndex(rows));
		},

		async putNote(uid, symbol, note, expect) {
			const names = notesOf(uid);
			const next = withNote(names.get(symbol) ?? [], clone(note), expect);
			if (!next) return null;
			names.set(symbol, next);
			return clone(note);
		},

		async deleteNote(uid, symbol, id) {
			const names = notes.get(uid);
			const next = withoutNote(names?.get(symbol) ?? [], id);
			if (!next) return false;
			if (next.length) names!.set(symbol, next);
			else names!.delete(symbol);
			return true;
		},

		async deleteNotes(uid, symbol) {
			return notes.get(uid)?.delete(symbol) ?? false;
		},

		async setEmail(uid, changes) {
			const account = accounts.get(uid);
			if (!account) return;
			if (changes.email !== undefined) account.email = changes.email;
			if (changes.emailVerified !== undefined) account.emailVerified = changes.emailVerified;
			if (changes.verifySentAt !== undefined) account.verifySentAt = changes.verifySentAt;
		}
	} satisfies AccountStore;
}
