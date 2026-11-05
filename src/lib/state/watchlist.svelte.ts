import { PRIMARY_LIST } from '$lib/data/api';
import { isApiError } from '$lib/data/api';
import { putList } from '$lib/data/account';
import { MAX_WATCHLIST, mergeLists } from '$lib/domain/account';
import { universe } from './universe.svelte';

/** Where an anonymous visitor's rail lives between refreshes. */
const LOCAL_KEY = 'meridian:watchlist';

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
 */
class WatchlistState {
	symbols = $state<string[]>(['NVDA', 'AAPL', 'MSFT', 'TSLA', 'AMD', 'JPM', 'XOM', 'SPY']);
	/** Whether the add-symbol row under the header is expanded. */
	addOpen = $state(false);
	draft = $state('');

	count = $derived(this.symbols.length);

	/**
	 * Suggestions from the live universe, largest first.
	 *
	 * These used to be the thirteen names in the fixture, which was also the set
	 * `add()` would accept — so the rail could only ever hold those thirteen. The
	 * universe is a live snapshot ranked by market cap, so the suggestions are now
	 * the biggest names not already listed.
	 */
	suggestions = $derived.by(() => {
		const query = this.draft.trim().toUpperCase();
		return universe.names
			.map((row) => row.sym)
			.filter((s) => !this.symbols.includes(s))
			.filter((s) => !query || s.startsWith(query))
			.slice(0, 6);
	});

	has(symbol: string): boolean {
		return this.symbols.includes(symbol);
	}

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
		this.draft = '';
		this.#sync();
		return true;
	}

	remove(symbol: string): void {
		const i = this.symbols.indexOf(symbol);
		if (i !== -1) {
			this.symbols.splice(i, 1);
			this.#sync();
		}
	}

	/** Used by the screener's +/✓ column. */
	toggle(symbol: string): void {
		if (this.has(symbol)) this.remove(symbol);
		else this.add(symbol);
	}

	toggleAdd(): void {
		this.addOpen = !this.addOpen;
		if (!this.addOpen) this.draft = '';
	}

	/** The empty state's one offered action: the eight largest names on the tape. */
	addTopEight(): void {
		const top = universe.names.slice(0, 8).map((row) => row.sym);
		if (top.length) {
			this.symbols = top;
			this.#sync();
		}
	}

	/* ---- Persistence ----------------------------------------------------
	 *
	 * Everything below is the write-through. Nothing above it awaits anything,
	 * which is the property being protected: adding a symbol is a local array
	 * mutation and always will be.
	 * ------------------------------------------------------------------- */

	/** Where writes go. Set by `session.svelte.ts` when an account is adopted. */
	#signedIn = false;
	/**
	 * Whether the anonymous rail is a list someone chose, rather than the eight
	 * defaults a visitor is handed.
	 *
	 * Only a chosen list is merged on sign-in. The defaults are not one, and
	 * merging them prepends eight names nobody picked to an account's stored
	 * list and writes the result back, on every fresh device.
	 *
	 * A flag rather than "the `localStorage` key exists", because the key is
	 * only a copy: where storage throws, an anonymous edit is kept in memory
	 * and nowhere else, and is no less chosen for it. Set by any anonymous edit
	 * and by a list read back from storage; cleared when the anonymous list is.
	 */
	#curated = false;
	/** The last state the server acknowledged, for rolling back a failed write. */
	#acknowledged: string[] = [];
	#timer: ReturnType<typeof setTimeout> | undefined;

	/**
	 * How many symbols this account may hold, from `ApiEntitlements`.
	 *
	 * It matters in exactly one place — `mergeLocal`, which *writes back* what it
	 * merged. Capping that at the free limit for a Pro account holding more would
	 * not be a refused write, it would be a silent deletion of the overflow on
	 * the next sign-in. The free cap is the right default because signed out is
	 * the free plan by definition.
	 */
	#limit = MAX_WATCHLIST;

	/** Replaces the rail with a signed-in account's stored list. */
	adopt(stored: string[], limit = MAX_WATCHLIST): void {
		this.#signedIn = true;
		this.#limit = limit;
		this.symbols = [...stored];
		this.#acknowledged = [...stored];
		this.#curated = false;
	}

	/**
	 * The anonymous rail, if a visitor curated it — what `mergeLocal` is given
	 * on sign-in. `undefined` for the untouched defaults, so there is nothing
	 * to merge and nothing is written.
	 */
	curatedLocal(): string[] | undefined {
		return this.#curated ? [...this.symbols] : undefined;
	}

	/**
	 * Folds an anonymous rail into the account just signed into.
	 *
	 * Called only on sign-in, never on a page load: someone who curated a list
	 * before creating an account should not be punished for the order of
	 * operations. If the merge changes nothing, nothing is written.
	 */
	mergeLocal(local: string[]): void {
		const merged = mergeLists(local, this.symbols, this.#limit);
		if (merged.length === this.symbols.length && merged.every((s, i) => s === this.symbols[i])) {
			this.clearLocal();
			return;
		}

		this.symbols = merged;
		this.clearLocal();
		this.#sync();
	}

	/**
	 * Signing out: the rail stays on screen for this page, and becomes the
	 * visitor's only once they edit it.
	 *
	 * It is not persisted and not curated. It is the account's private list,
	 * and whoever signs in next on this browser may be someone else — merging
	 * it would hand one account's watchlist to another. Not writing it is what
	 * makes a reload agree: the next load starts from the defaults rather than
	 * reading back a list that would then count as curated.
	 */
	detach(): void {
		this.#signedIn = false;
		// Back to the free cap — signed out is the free plan by definition.
		this.#limit = MAX_WATCHLIST;
		this.#acknowledged = [];
		this.clearLocal();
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
			const symbols = mergeLists(
				parsed.filter((s): s is string => typeof s === 'string').map((s) => s.toUpperCase()),
				[]
			);
			if (symbols.length) {
				this.symbols = symbols;
				this.#curated = true;
			}
		} catch {
			// A corrupt or unreadable key is not worth an error state — the rail
			// keeps its defaults, which is where an anonymous visitor starts.
		}
	}

	clearLocal(): void {
		this.#curated = false;
		if (typeof localStorage === 'undefined') return;
		try {
			localStorage.removeItem(LOCAL_KEY);
		} catch {
			// Private mode, or a full quota. Nothing here is worth failing over.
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
	#sync(): void {
		if (!this.#signedIn) {
			this.#curated = true;
			this.#writeLocal();
			return;
		}

		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => void this.#push(), SYNC_DEBOUNCE_MS);
	}

	async #push(): Promise<void> {
		const attempted = [...this.symbols];
		const result = await putList(PRIMARY_LIST, attempted);

		if (isApiError(result)) {
			// Roll back to what the server last confirmed — but only if nothing
			// has been edited since this write was sent. Reverting an edit the
			// reader made half a second ago would be a worse surprise than the
			// failed write itself.
			const unchanged =
				this.symbols.length === attempted.length &&
				this.symbols.every((s, i) => s === attempted[i]);
			if (unchanged) this.symbols = [...this.#acknowledged];
			console.warn('[meridian] watchlist did not save:', result.error);
			return;
		}

		this.#acknowledged = result.symbols;
	}
}

export const watchlist = new WatchlistState();
