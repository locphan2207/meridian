/**
 * The signed-in reader's notes: one name's timeline at a time, the index of
 * every name with notes, the writes, and a draft per name kept in this browser.
 *
 * ## Signed out it holds nothing and asks for nothing
 *
 * Notes are private data and exist only on an account (`design/notes.md`,
 * decision 8: no local notes, so no merge). Every loader returns at once
 * without an account, every read answers as if nothing were loaded, and when
 * the session turns anonymous — a sign-out, an account deleted — the one
 * `$effect.root` here drops what is in memory and the drafts in
 * `localStorage`, so the next person at this browser finds none of it. It
 * watches `session` rather than being called by it, so `session.svelte.ts`
 * needs no line for notes. Everything is also held against the account it was
 * read for (`#owner`), so an answer that lands after a sign-out is discarded.
 *
 * ## "Not loaded", "none" and "failed" are three answers
 *
 * `status(symbol)` says which. The design draws no pins and no dot on a
 * failure, rather than claiming there are none, so `count` is `undefined` —
 * not `0` — unless a read actually answered. `0` means the server said none.
 *
 * ## Loaders as in `resource.svelte.ts`
 *
 * Reads are pure; `load` / `loadIndex` are idempotent and TTL-gated, safe to
 * call from an `$effect` on every render, with an in-flight set so a burst is
 * one request, and the checks inside them read through `untrack` so the
 * calling effect does not subscribe to what the call writes. `force` skips the
 * TTL for a Retry.
 *
 * ## A failed write keeps what was there
 *
 * Writes are not optimistic: the timeline changes when the server has
 * answered, and a failure changes nothing — the caller gets the `ApiError` to
 * show in place ("Not saved. Your text is still here." · Retry). Unsaved text
 * lives in `draft(symbol, slot)`, written through to `localStorage` on every
 * change, and is cleared only by a save of that slot that succeeded.
 *
 * Design rules for the feature, which the components honour and this module
 * does not get in the way of: no new motion; sentiment's only colour is the
 * tags in the text; Phosphor icons, cyan for controls only; confirms in
 * place, never a dialog; every surface drawn at 390px.
 */

import { untrack as peek } from 'svelte';
import { isApiError, isPreview, type ApiError, type ApiNote, type ApiNoteCreate, type ApiNoteIndexRow } from '$lib/data/api';
import { deleteNote, fetchNoteIndex, fetchNotes, patchNote, postNote } from '$lib/data/notes';
import type { Failure } from '$lib/domain/failure';
import { session } from './session.svelte';

/**
 * How long a read stands. Notes change by this reader's own writes, which
 * update the store directly, so the TTL only bounds how stale another
 * device's writes can look.
 */
const NOTES_TTL_MS = 5 * 60_000;

/** Where unsaved text waits, one key for every name: `{ owner, drafts }`. */
const DRAFTS_KEY = 'meridian:noteDrafts';

/** The draft slot for the Notes tab's box. Chart composers use the day; edits `edit:<id>`. */
export const NEW_NOTE = 'new';
export const editSlot = (id: string) => `edit:${id}`;

/**
 * - `signed-out`: no account; nothing is held or asked for.
 * - `idle`: signed in, not asked yet.
 * - `loading`: the first read is out (or a retry with nothing in hand).
 * - `ready`: a read answered — possibly with no notes.
 * - `failed`: the read failed and nothing is in hand.
 */
export type NotesStatus = 'signed-out' | 'idle' | 'loading' | 'ready' | 'failed';

interface Entry<T> {
	value?: T;
	at: number;
	failure?: Failure;
}

class NotesState {
	/** The account everything below was read for; `null` signed out. */
	#owner = $state<string | null>(null);
	/** One name's notes, newest first, by upper-cased symbol. */
	#lists = $state<Record<string, Entry<ApiNote[]>>>({});
	#index = $state<Entry<ApiNoteIndexRow[]> | undefined>(undefined);
	#inFlight = $state<Record<string, true>>({});
	/** `symbol` → `slot` → text. Mirrors `localStorage`. */
	#drafts = $state<Record<string, Record<string, string>>>({});
	/** Bumped on every reset, so an answer from before one is dropped. */
	#generation = 0;

	constructor() {
		if (typeof window === 'undefined') return;
		$effect.root(() => {
			$effect(() => {
				const uid = session.signedIn ? (session.user?.uid ?? null) : null;
				const anonymous = session.status === 'anonymous';
				peek(() => this.#follow(uid, anonymous));
			});
		});
	}

	/* ---- Reads: pure, never start a request ----------------------------- */

	/** Whether this module will hold anything at all. */
	get active(): boolean {
		return this.#current() !== null;
	}

	/** A name's notes, newest first: `[]` when it has none, `undefined` when not known. */
	notes(symbol: string): ApiNote[] | undefined {
		if (!this.#current()) return undefined;
		return this.#lists[key(symbol)]?.value;
	}

	status(symbol: string): NotesStatus {
		return this.#statusOf(this.#lists[key(symbol)], key(symbol));
	}

	/** Why the last read of this name failed, or `undefined`. */
	failure(symbol: string): Failure | undefined {
		return this.#current() ? this.#lists[key(symbol)]?.failure : undefined;
	}

	/** Every name with notes, or `undefined` when not known. */
	get index(): ApiNoteIndexRow[] | undefined {
		return this.#current() ? this.#index?.value : undefined;
	}

	get indexStatus(): NotesStatus {
		return this.#statusOf(this.#index, INDEX);
	}

	get indexFailure(): Failure | undefined {
		return this.#current() ? this.#index?.failure : undefined;
	}

	/**
	 * How many notes a name has — from its own list when read, else the index.
	 * `undefined` when neither has answered (or both failed): the band's dot
	 * and the rail's icon draw nothing rather than claim there are none.
	 */
	count(symbol: string): number | undefined {
		if (!this.#current()) return undefined;
		const own = this.#lists[key(symbol)]?.value;
		if (own) return own.length;
		const rows = this.#index?.value;
		if (!rows) return undefined;
		return rows.find((row) => row.symbol === key(symbol))?.count ?? 0;
	}

	/** The unsaved text for a name's box (`NEW_NOTE`), a chart day, or an edit (`editSlot(id)`). */
	draft(symbol: string, slot: string = NEW_NOTE): string {
		if (!this.#current()) return '';
		return this.#drafts[key(symbol)]?.[slot] ?? '';
	}

	/* ---- Loaders: idempotent, TTL-gated --------------------------------- */

	load(symbol: string, force = false): void {
		const k = key(symbol);
		if (!k) return;
		const owner = this.#adoptCurrent();
		if (!owner) return;
		if (this.#blocked(() => this.#lists[k], k, force)) return;

		this.#inFlight[k] = true;
		const generation = this.#generation;
		void fetchNotes(k).then((result) => {
			if (generation !== this.#generation) return;
			delete this.#inFlight[k];
			// A free slice (#357) is not a list of notes: held as not-yet-read
			// until the lock UI draws it (#362), never as "no notes".
			this.#lists[k] = settle(this.#lists[k], result, (body) => (isPreview(body) ? undefined : body.notes));
		});
	}

	loadIndex(force = false): void {
		const owner = this.#adoptCurrent();
		if (!owner) return;
		if (this.#blocked(() => this.#index, INDEX, force)) return;

		this.#inFlight[INDEX] = true;
		const generation = this.#generation;
		void fetchNoteIndex().then((result) => {
			if (generation !== this.#generation) return;
			delete this.#inFlight[INDEX];
			this.#index = settle(this.#index, result, (body) => (isPreview(body) ? undefined : body.rows));
		});
	}

	/* ---- Drafts ---------------------------------------------------------- */

	/** Keeps unsaved text, here and in `localStorage`. Empty text removes the draft. */
	setDraft(symbol: string, text: string, slot: string = NEW_NOTE): void {
		const k = key(symbol);
		if (!k || !this.#adoptCurrent()) return;
		const slots = { ...(this.#drafts[k] ?? {}) };
		if (text) slots[slot] = text;
		else delete slots[slot];
		if (Object.keys(slots).length) this.#drafts[k] = slots;
		else delete this.#drafts[k];
		this.#writeDrafts();
	}

	clearDraft(symbol: string, slot: string = NEW_NOTE): void {
		this.setDraft(symbol, '', slot);
	}

	/* ---- Writes: the store changes only when the server has answered ------ */

	/**
	 * Saves a new note. On success it heads the name's timeline, the index is
	 * updated, and the slot's draft is cleared; on failure nothing changes and
	 * the error comes back to be shown in place.
	 */
	async create(symbol: string, input: ApiNoteCreate, slot: string = NEW_NOTE): Promise<ApiNote | ApiError> {
		const k = key(symbol);
		const owner = this.#adoptCurrent();
		if (!owner) return SIGNED_OUT;
		const generation = this.#generation;

		const result = await postNote(k, input);
		if (isApiError(result) || generation !== this.#generation) return result;

		const list = this.#lists[k];
		if (list?.value) this.#lists[k] = { ...list, value: [result, ...list.value] };
		this.#indexAfter(k, (row) => ({
			symbol: k,
			count: (row?.count ?? 0) + 1,
			latest: result
		}));
		this.clearDraft(k, slot);
		return result;
	}

	/** Replaces a note's text. On success the note keeps its place; its edit draft is cleared. */
	async edit(symbol: string, id: string, text: string): Promise<ApiNote | ApiError> {
		const k = key(symbol);
		if (!this.#adoptCurrent()) return SIGNED_OUT;
		const generation = this.#generation;

		const result = await patchNote(k, id, { text });
		if (isApiError(result) || generation !== this.#generation) return result;

		const list = this.#lists[k];
		if (list?.value) {
			this.#lists[k] = {
				...list,
				value: list.value.map((note) => (note.id === id ? result : note))
			};
		}
		this.#indexAfter(k, (row) => (row && row.latest.id === id ? { ...row, latest: result } : row));
		this.clearDraft(k, editSlot(id));
		return result;
	}

	/** Deletes a note. `true` once the server has; on failure the note stays. */
	async remove(symbol: string, id: string): Promise<true | ApiError> {
		const k = key(symbol);
		if (!this.#adoptCurrent()) return SIGNED_OUT;
		const generation = this.#generation;

		const result = await deleteNote(k, id);
		if (isApiError(result)) return result;
		if (generation !== this.#generation) return true;

		const list = this.#lists[k];
		const remaining = list?.value?.filter((note) => note.id !== id);
		if (list && remaining) this.#lists[k] = { ...list, value: remaining };
		this.clearDraft(k, editSlot(id));

		if (remaining) {
			this.#indexAfter(k, (row) =>
				remaining.length ? { symbol: k, count: remaining.length, latest: remaining[0] } : undefined
			);
		} else if (this.#index?.value) {
			// The new latest is not known without the name's list: ask again.
			const row = this.#index.value.find((r) => r.symbol === k);
			if (row?.latest.id === id || (row && row.count <= 1)) this.loadIndex(true);
			else this.#indexAfter(k, (r) => (r ? { ...r, count: r.count - 1 } : r));
		}
		return true;
	}

	/* ---- Internals ------------------------------------------------------- */

	/** The account, if the session has one — reactive, for reads. */
	#current(): string | null {
		const uid = session.signedIn ? (session.user?.uid ?? null) : null;
		return uid !== null && uid === this.#owner ? uid : null;
	}

	/**
	 * Called from loaders and writes, never from a read: makes sure what is
	 * held belongs to the session's account, resetting if it does not.
	 */
	#adoptCurrent(): string | null {
		return peek(() => {
			const uid = session.signedIn ? (session.user?.uid ?? null) : null;
			this.#follow(uid, session.status === 'anonymous');
			return uid;
		});
	}

	/** Brings the store in line with who is signed in. */
	#follow(uid: string | null, anonymous: boolean): void {
		// Signed out, no draft outlives the account it was written on — including
		// one left by a session that expired rather than signed out.
		if (anonymous) removeStoredDrafts();
		if (uid === this.#owner) return;
		this.#reset();
		this.#owner = uid;
		if (uid) this.#readDrafts(uid);
	}

	#reset(): void {
		this.#generation += 1;
		this.#lists = {};
		this.#index = undefined;
		this.#inFlight = {};
		this.#drafts = {};
	}

	#statusOf<T>(entry: Entry<T> | undefined, k: string): NotesStatus {
		if (!this.#current()) return 'signed-out';
		if (entry?.value !== undefined) return 'ready';
		if (this.#inFlight[k]) return 'loading';
		return entry?.failure ? 'failed' : 'idle';
	}

	#blocked<T>(read: () => Entry<T> | undefined, k: string, force: boolean): boolean {
		return peek(() => {
			if (this.#inFlight[k]) return true;
			const entry = read();
			if (force || !entry) return false;
			return Date.now() - entry.at < NOTES_TTL_MS;
		});
	}

	/** Rewrites one index row, or drops it when `next` answers `undefined`. Untouched if no index is held. */
	#indexAfter(symbol: string, next: (row: ApiNoteIndexRow | undefined) => ApiNoteIndexRow | undefined): void {
		const index = this.#index;
		if (!index?.value) return;
		const rows = index.value.filter((row) => row.symbol !== symbol);
		const row = next(index.value.find((r) => r.symbol === symbol));
		if (row) rows.push(row);
		rows.sort((a, b) => b.latest.writtenAt - a.latest.writtenAt);
		this.#index = { ...index, value: rows };
	}

	#readDrafts(uid: string): void {
		try {
			const raw = localStorage.getItem(DRAFTS_KEY);
			if (!raw) return;
			const parsed = JSON.parse(raw) as { owner?: unknown; drafts?: unknown };
			// Another account's drafts are not this one's to see.
			if (parsed.owner !== uid) {
				removeStoredDrafts();
				return;
			}
			this.#drafts = cleanDrafts(parsed.drafts);
		} catch {
			// Unreadable or blocked storage: drafts live in memory only.
		}
	}

	#writeDrafts(): void {
		const owner = peek(() => this.#owner);
		if (!owner) return;
		try {
			const drafts = peek(() => $state.snapshot(this.#drafts));
			if (Object.keys(drafts).length) localStorage.setItem(DRAFTS_KEY, JSON.stringify({ owner, drafts }));
			else localStorage.removeItem(DRAFTS_KEY);
		} catch {
			// Private mode or a full quota: the draft is still in memory.
		}
	}
}

const INDEX = '\u0000index';
const SIGNED_OUT: ApiError = {
	error: 'Sign in to keep notes on a name.',
	status: 401
};

const key = (symbol: string) => symbol.trim().toUpperCase();

/** A settled read: the new value, or the old one kept beside the failure. */
function settle<B, T>(
	previous: Entry<T> | undefined,
	result: B | ApiError,
	pick: (body: B) => T | undefined
): Entry<T> {
	if (isApiError(result)) {
		return {
			value: previous?.value,
			at: Date.now(),
			failure: { message: result.error, status: result.status }
		};
	}
	return { value: pick(result), at: Date.now() };
}

function cleanDrafts(raw: unknown): Record<string, Record<string, string>> {
	const out: Record<string, Record<string, string>> = {};
	if (typeof raw !== 'object' || raw === null) return out;
	for (const [symbol, slots] of Object.entries(raw)) {
		if (typeof slots !== 'object' || slots === null) continue;
		const kept: Record<string, string> = {};
		for (const [slot, text] of Object.entries(slots)) if (typeof text === 'string' && text) kept[slot] = text;
		if (Object.keys(kept).length) out[key(symbol)] = kept;
	}
	return out;
}

function removeStoredDrafts(): void {
	try {
		localStorage.removeItem(DRAFTS_KEY);
	} catch {
		// Nothing to fail over.
	}
}

export const notes = new NotesState();
