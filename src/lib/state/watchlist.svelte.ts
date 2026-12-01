import { PRIMARY_LIST } from '$lib/data/api';
import { isApiError } from '$lib/data/api';
import { putList } from '$lib/data/account';
import { seedList } from '$lib/domain/account';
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
 */
class WatchlistState {
	symbols = $state<string[]>([...DEFAULTS]);

	count = $derived(this.symbols.length);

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
	/** The last state the server acknowledged, for rolling back a failed write. */
	#acknowledged: string[] = [];
	#timer: ReturnType<typeof setTimeout> | undefined;

	/**
	 * Replaces the rail with a signed-in account's stored list.
	 *
	 * Nothing is merged and nothing is written: the account's list is shown as
	 * stored, and the browser's stays in `localStorage` for after sign-out.
	 */
	adopt(stored: string[]): void {
		this.#signedIn = true;
		this.symbols = [...stored];
		this.#acknowledged = [...stored];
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
		clearTimeout(this.#timer);
		this.#signedIn = false;
		this.#acknowledged = [];
		this.#curated = false;
		this.symbols = [...DEFAULTS];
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
