import { screener } from './screener.svelte';

/**
 * Shared reactive state lives in a `.svelte.ts` file — the extension is what
 * lets runes work outside a component.
 *
 * Note the shape: a class exported as a singleton, not a bare `export let
 * symbols = $state([])`. Svelte cannot track reassignment across a module
 * boundary, so exporting a reassignable `$state` variable is a compile error.
 * Fields on an object are read through the proxy every time, so they work.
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
		return screener.all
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
		return true;
	}

	remove(symbol: string): void {
		const i = this.symbols.indexOf(symbol);
		if (i !== -1) this.symbols.splice(i, 1);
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
		const top = screener.all.slice(0, 8).map((row) => row.sym);
		if (top.length) this.symbols = top;
	}
}

export const watchlist = new WatchlistState();
