import { PRIMARY_LIST } from '$lib/data/api';
import { isApiError, isLockedList, type ApiError, type ApiList, type ApiLockedList } from '$lib/data/api';
import { createList, deleteList, loadAccount, putList } from '$lib/data/account';
import {
	activeListOf,
	canAddList,
	canDeleteList,
	FREE_LISTS,
	InvalidInput,
	nextListName,
	normaliseListName,
	seedList
} from '$lib/domain/account';
import { newListOffer, type NewListOffer } from '$lib/domain/plusKept';
import { restoreSymbolAt, WATCHLIST_UNDO_MS, type WatchlistRemoval } from '$lib/domain/watchlistUndo';
import { metrics } from './metrics.svelte';
import { universe } from './universe.svelte';

/**
 * This browser's own list, kept between refreshes while signed out.
 *
 * It is never the account's: signed in, writes go to the server and this key
 * is left as it was, so signing out brings the browser's list back.
 */
const LOCAL_KEY = 'meridian:watchlist';

/** What a visitor who never edited the rail is handed. */
const DEFAULTS = ['NVDA', 'AAPL', 'MSFT', 'TSLA', 'AMD', 'JPM', 'XOM', 'SPY'];

/** A list as the rail holds it: the wire's, less the server's timestamp. */
export type RailList = Pick<ApiList, 'id' | 'name' | 'symbols'>;

/** The one list a signed-out rail has, named as the first list of an account is. */
const browserRail = (symbols: string[]): RailList => ({ id: PRIMARY_LIST, name: 'Watchlist', symbols });

/**
 * Rapid edits collapse into one request. The number is the design's: long
 * enough that dragging four rows is one write, short enough that closing the
 * tab immediately after an edit almost never loses it.
 */
const SYNC_DEBOUNCE_MS = 750;

/**
 * Shared reactive state lives in a `.svelte.ts` file — the extension is what
 * lets runes work outside a component.
 *
 * Note the shape: a class exported as a singleton, not a bare `export let
 * symbols = $state([])`. Svelte cannot track reassignment across a module
 * boundary, so exporting a reassignable `$state` variable is a compile error.
 * Fields on an object are read through the proxy every time, so they work.
 *
 * ## Persistence is a write-through behind this, not a rewrite of it
 *
 * `symbols` stays the render source of truth and every mutation stays
 * synchronous — `add()` is still `push`, and the rail still updates in the same
 * frame. What changed is that each mutation also calls `#sync()`, which
 * debounces a whole-array `PUT` to `/api/me/lists/watchlist` when signed in, or
 * writes `localStorage` when not.
 *
 * A failed write **rolls the array back** to the last acknowledged state. That
 * is the difference between this and preferences, which are allowed to fail
 * quietly: a watchlist that silently disagrees with the server is one a reader
 * will curate twice, and discover on another machine.
 *
 * ## The browser's list and the account's are never merged
 *
 * (Owner, 30 November 2026.) Signing in shows the account's list and leaves
 * the browser's in `localStorage` untouched; signing out shows the browser's
 * again. The one crossing is sign-up: `browserList` is sent as the new
 * account's seed, so a list curated before making an account is its first.
 *
 * ## Two lists, one source of truth (#317)
 *
 * `lists` is every list the account has, as the rail holds it, and `symbols`
 * is the active one's — the list on show, which every add goes to. The account
 * page counts `lists` too, so its "2 watchlists, 14 names" follows a rail edit
 * in the same frame rather than trailing it by a debounce, or by a reload.
 * Signed out there is one list, the browser's, and nothing to switch to.
 */
class WatchlistState {
	/**
	 * Where writes go, and whether there can be more than one list. Set by
	 * `session.svelte.ts` when an account is adopted. Declared first because
	 * the fields derived below read it.
	 */
	#signedIn = $state(false);

	lists = $state<RailList[]>([browserRail([...DEFAULTS])]);

	/**
	 * Lists the account keeps past its plan's cap — lists 3–10 on Free after
	 * Plus ended (`ApiLockedList`): a name and a count, no symbols, never
	 * shown on the rail and never written. The switcher and the account page
	 * draw them behind the lock with their counts (#362); choosing one opens
	 * the lock card, never its symbols. Deleting one is allowed.
	 */
	locked = $state<ApiLockedList[]>([]);

	/** How many lists the plan keeps open — `ApiEntitlements.lists`, set on adopt. */
	cap = $state(FREE_LISTS);

	/** The list on show, as chosen; `active` is what it resolves to. */
	activeId = $state(PRIMARY_LIST);

	/** An id the account no longer has resolves to the first list. */
	active = $derived(activeListOf({ activeList: this.activeId }, this.lists) ?? this.lists[0]!);

	/** The active list's symbols — the rail's rows, and where adds go. */
	get symbols(): string[] {
		return this.active.symbols;
	}

	set symbols(next: string[]) {
		this.active.symbols = next;
	}

	count = $derived(this.active.symbols.length);

	/** Signed in: more than one list is possible, so the header switches. */
	switchable = $derived(this.#signedIn);
	/**
	 * Whether "New list" is offered — signed in and under the plan's cap,
	 * counting the lists kept behind the lock, as the server does.
	 */
	canAdd = $derived(this.#signedIn && canAddList(this.lists.length + this.locked.length, this.cap));
	/**
	 * What "New list" is (#362): `open` makes one; `plus` keeps its place with
	 * a PLUS chip at Free's cap and opens the reason under it; `full` is the
	 * most any plan keeps. `undefined` signed out. While billing is off the
	 * cap is ten, so it is never `plus`.
	 */
	newList = $derived<NewListOffer | undefined>(
		newListOffer(this.#signedIn, this.lists.length + this.locked.length, this.cap)
	);
	/** Whether the rail draws a delete icon: never on the last list. */
	canDelete = $derived(this.#signedIn && canDeleteList(this.lists.length));

	has(symbol: string): boolean {
		return this.symbols.includes(symbol);
	}

	/** Most recent removal eligible for Undo, or `undefined` once cleared or expired. */
	removed = $state<WatchlistRemoval | undefined>(undefined);
	#undoSeq = 0;
	#undoTimer: ReturnType<typeof setTimeout> | undefined = undefined;

	/**
	 * Adds a symbol. Returns false only if it is malformed or already listed.
	 *
	 * The membership test was `s in DB` — the thirteen-name fixture — so typing a
	 * real ticker the app could price was silently rejected. Any well-formed US
	 * ticker is fetchable now, so the only remaining reasons to refuse are shape
	 * and duplication.
	 */
	add(symbol: string): boolean {
		const s = symbol.trim().toUpperCase();
		if (!/^[A-Z]{1,6}([.-][A-Z]{1,2})?$/.test(s) || this.symbols.includes(s)) return false;
		// `$state` proxies arrays deeply, so mutating methods are reactive —
		// no need for the `symbols = [...symbols, s]` dance React requires.
		this.symbols.push(s);
		if (this.removed?.symbol === s && this.removed.listId === this.active.id) {
			this.dismissUndo();
		}
		this.#sync();
		metrics.track('watchlist.add');
		return true;
	}

	remove(symbol: string): void {
		const i = this.symbols.indexOf(symbol);
		if (i !== -1) {
			const listId = this.active.id;
			this.symbols.splice(i, 1);
			this.#sync(listId);
			this.#offerUndo({ seq: ++this.#undoSeq, symbol, listId, index: i });
			metrics.track('watchlist.remove');
		}
	}

	/**
	 * Restores the most recently removed symbol at its previous position in the
	 * same list and clears the undo toast immediately.
	 */
	undoRemoval(): boolean {
		const entry = this.removed;
		if (!entry) return false;
		this.dismissUndo();
		const list = this.lists.find((l) => l.id === entry.listId);
		if (!list) return false;
		const next = restoreSymbolAt(list.symbols, entry.symbol, entry.index);
		if (next.length === list.symbols.length) return false;
		list.symbols = next;
		this.#sync(entry.listId);
		return true;
	}

	/** Clears any open removal undo toast and cancels its auto-dismiss timer. */
	dismissUndo(): void {
		clearTimeout(this.#undoTimer);
		this.#undoTimer = undefined;
		this.removed = undefined;
	}

	#offerUndo(entry: WatchlistRemoval): void {
		clearTimeout(this.#undoTimer);
		this.removed = entry;
		this.#undoTimer = setTimeout(() => {
			this.#undoTimer = undefined;
			this.removed = undefined;
		}, WATCHLIST_UNDO_MS);
	}

	/** Used by the screener's +/✓ column. */
	toggle(symbol: string): void {
		if (this.has(symbol)) this.remove(symbol);
		else this.add(symbol);
	}

	/** The empty state's one offered action: the eight largest names on the tape. */
	addTopEight(): void {
		const top = universe.names.slice(0, 8).map((row) => row.sym);
		if (top.length) {
			this.symbols = top;
			if (this.removed && this.removed.listId === this.active.id && top.includes(this.removed.symbol)) {
				this.dismissUndo();
			}
			this.#sync();
		}
	}

	/* ---- Persistence ----------------------------------------------------
	 *
	 * Everything below is the write-through. Nothing above it awaits anything,
	 * which is the property being protected: adding a symbol is a local array
	 * mutation and always will be.
	 * ------------------------------------------------------------------- */

	/**
	 * Whether the anonymous rail is a list someone chose, rather than the eight
	 * defaults a visitor is handed.
	 *
	 * Only a chosen list seeds a new account. The defaults are not one: sent as
	 * a seed they would replace the live tape's eight largest names, which is
	 * what an account with no list of its own starts from, with eight names
	 * typed into a constant.
	 *
	 * A flag rather than "the `localStorage` key exists", because the key is
	 * only a copy: where storage throws, an anonymous edit is kept in memory
	 * and nowhere else, and is no less chosen for it. Set by any anonymous edit
	 * and by a list read back from storage.
	 */
	#curated = false;
	/** Each list's last state the server acknowledged, for rolling back a failed write. */
	#acknowledged = new Map<string, RailList>();
	/** One debounce per list, so an edit to one never delays or drops the other's. */
	#timers = new Map<string, ReturnType<typeof setTimeout>>();

	/**
	 * Replaces the rail with a signed-in account's stored lists, on the one
	 * `prefs.activeList` names, or the first.
	 *
	 * Nothing is merged and nothing is written: the account's lists are shown as
	 * stored, and the browser's stays in `localStorage` for after sign-out.
	 *
	 * Only the open lists reach the rail; a `prefs.activeList` naming a locked
	 * one resolves to the first open list without being rewritten, so renewing
	 * Plus returns the reader to it.
	 */
	adopt(stored: readonly (ApiList | ApiLockedList)[], activeList?: string, cap = FREE_LISTS): void {
		this.#cancelWrites();
		this.dismissUndo();
		this.#signedIn = true;
		this.cap = cap;
		this.locked = stored.filter(isLockedList);
		const lists = stored.filter((list): list is ApiList => !isLockedList(list)).map(({ id, name, symbols }) => ({ id, name, symbols: [...symbols] }));
		// The store never writes an account with no list; were one read, the
		// rail still has somewhere to add to, and the first write creates nothing.
		this.lists = lists.length ? lists : [browserRail([])];
		this.#acknowledged = new Map(lists.map((list) => [list.id, { ...list, symbols: [...list.symbols] }]));
		this.activeId = activeListOf({ activeList }, this.lists)?.id ?? PRIMARY_LIST;
	}

	/** Shows another of the account's lists. Remembered by the prefs watcher. */
	select(id: string): void {
		if (id === this.activeId) return;
		if (this.lists.some((list) => list.id === id)) {
			this.activeId = id;
			metrics.track('watchlist.list_switch');
		}
	}

	/**
	 * Renames a list in place — the active one unless `id` names another (the
	 * account page renames either). Answers the reason when the name is
	 * refused (blank, too long), for the field to say, and writes nothing then.
	 * The write is the list's own whole-list `PUT`, debounced with its symbols.
	 */
	rename(raw: string, id: string = this.active.id): string | undefined {
		const list = this.lists.find((entry) => entry.id === id);
		if (!list) return undefined;
		let name: string;
		try {
			name = normaliseListName(raw);
		} catch (e) {
			if (e instanceof InvalidInput) return e.message;
			throw e;
		}
		if (name === list.name) return undefined;
		list.name = name;
		this.#sync(id);
		return undefined;
	}

	/**
	 * A new, empty list, made active. Waits for the server, which sets the id
	 * and refuses past the plan's cap (a 402 on Free, a 422 past ten); the
	 * failure is handed back to be said.
	 */
	async create(): Promise<ApiError | RailList> {
		if (!this.canAdd) return { error: 'You have as many watchlists as you can keep', code: 'lists_full' };
		const result = await createList(nextListName(this.lists));
		if (isApiError(result)) return result;
		const list = { id: result.id, name: result.name, symbols: [...result.symbols] };
		this.lists.push(list);
		this.#acknowledged.set(list.id, { ...list, symbols: [...list.symbols] });
		this.activeId = list.id;
		return list;
	}

	/**
	 * Deletes a list once its confirm is answered. Waits for the server; on
	 * success a deleted active list hands the rail to the other one.
	 */
	async delete(id: string): Promise<ApiError | undefined> {
		const result = await deleteList(id);
		if (isApiError(result)) return result;
		const lockedAt = this.locked.findIndex((list) => list.id === id);
		if (lockedAt !== -1) {
			// A list kept behind the lock: it goes, and nothing on the rail changes.
			this.locked.splice(lockedAt, 1);
			return undefined;
		}
		clearTimeout(this.#timers.get(id));
		this.#timers.delete(id);
		this.#acknowledged.delete(id);
		if (this.removed?.listId === id) this.dismissUndo();
		const index = this.lists.findIndex((list) => list.id === id);
		if (index !== -1) this.lists.splice(index, 1);
		if (this.activeId === id) this.activeId = this.lists[0]?.id ?? PRIMARY_LIST;
		// On Free, deleting an open list opens the next kept one (Settled, 3),
		// whose symbols only the server holds: read the lists again.
		if (this.locked.length) void this.#reopen();
		return undefined;
	}

	/** Re-reads the account's lists after the open set changed on the server. */
	async #reopen(): Promise<void> {
		const loaded = await loadAccount();
		// An edit still waiting to be written is not dropped for it: the lists
		// are read again on the next account read instead.
		if (!loaded || isApiError(loaded) || !this.#signedIn || this.#timers.size) return;
		this.adopt(loaded.lists, this.activeId, loaded.entitlements.lists);
	}

	#cancelWrites(): void {
		for (const timer of this.#timers.values()) clearTimeout(timer);
		this.#timers.clear();
	}

	/**
	 * This browser's list, if a visitor curated it — what sign-up sends as the
	 * new account's seed. Empty for the untouched defaults, and when signed in.
	 *
	 * Read back from `localStorage` first: arriving at the sign-up page by its
	 * URL never mounts the shell, so the rail in memory may still be the
	 * defaults rather than what the visitor curated.
	 */
	browserList(): string[] {
		if (this.#signedIn) return [];
		this.restoreLocal();
		return this.#curated ? [...this.symbols] : [];
	}

	/**
	 * Signing out, or the account deleted: the rail goes back to this
	 * browser's own list, which signing in left untouched, or to the defaults
	 * where the browser has none.
	 */
	detach(): void {
		// A write still waiting is the account's, and there is no session left
		// to send it with; its failure would roll the browser's list back.
		this.#cancelWrites();
		this.dismissUndo();
		this.#signedIn = false;
		this.#acknowledged = new Map();
		this.#curated = false;
		this.locked = [];
		this.cap = FREE_LISTS;
		this.lists = [browserRail([...DEFAULTS])];
		this.activeId = PRIMARY_LIST;
		this.restoreLocal();
	}

	/** Reads the anonymous rail back after a refresh. */
	restoreLocal(): void {
		if (typeof localStorage === 'undefined') return;

		try {
			const raw = localStorage.getItem(LOCAL_KEY);
			if (!raw) return;
			const parsed: unknown = JSON.parse(raw);
			if (!Array.isArray(parsed)) return;
			// Validated on the way in: this is the one input to the rail that a
			// user can hand-edit, and a malformed entry would reach a URL later.
			const symbols = seedList(parsed);
			if (symbols.length) {
				this.symbols = symbols;
				this.#curated = true;
			}
		} catch {
			// A corrupt or unreadable key is not worth an error state — the rail
			// keeps its defaults, which is where an anonymous visitor starts.
		}
	}

	#writeLocal(): void {
		if (typeof localStorage === 'undefined') return;
		try {
			localStorage.setItem(LOCAL_KEY, JSON.stringify(this.symbols));
		} catch {
			// As above: a rail that cannot be persisted still renders.
		}
	}

	/**
	 * Schedules the write.
	 *
	 * Signed out this is `localStorage` and immediate — there is no request to
	 * collapse. Signed in it is a debounced whole-list `PUT`, which is
	 * idempotent, so a retry or an overlapping write cannot produce an order
	 * nobody asked for.
	 */
	#sync(id: string = this.active.id): void {
		if (!this.#signedIn) {
			this.#curated = true;
			this.#writeLocal();
			return;
		}

		clearTimeout(this.#timers.get(id));
		this.#timers.set(id, setTimeout(() => void this.#push(id), SYNC_DEBOUNCE_MS));
	}

	async #push(id: string): Promise<void> {
		this.#timers.delete(id);
		const list = this.lists.find((entry) => entry.id === id);
		if (!list) return;
		const attempted = { name: list.name, symbols: [...list.symbols] };
		const result = await putList(id, attempted);

		if (isApiError(result)) {
			// Roll back to what the server last confirmed — but only if nothing
			// has been edited since this write was sent. Reverting an edit the
			// reader made half a second ago would be a worse surprise than the
			// failed write itself.
			const unchanged =
				list.name === attempted.name &&
				list.symbols.length === attempted.symbols.length &&
				list.symbols.every((s, i) => s === attempted.symbols[i]);
			const acknowledged = this.#acknowledged.get(id);
			if (unchanged && acknowledged && this.lists.includes(list)) {
				list.name = acknowledged.name;
				list.symbols = [...acknowledged.symbols];
			}
			console.warn('[meridian] watchlist did not save:', result.error);
			return;
		}

		this.#acknowledged.set(id, { id, name: result.name, symbols: result.symbols });
	}
}

export const watchlist = new WatchlistState();
