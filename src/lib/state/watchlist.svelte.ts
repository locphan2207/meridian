import { COVERED, DB } from '$lib/data/mock/db';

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

	/** Covered names not already listed, narrowed by whatever's been typed. */
	suggestions = $derived.by(() => {
		const query = this.draft.trim().toUpperCase();
		return COVERED.filter((s) => !this.symbols.includes(s))
			.filter((s) => !query || s.startsWith(query))
			.slice(0, 6);
	});

	has(symbol: string): boolean {
		return this.symbols.includes(symbol);
	}

	/** Adds a covered symbol. Returns false if unknown or already present. */
	add(symbol: string): boolean {
		const s = symbol.trim().toUpperCase();
		if (!(s in DB) || this.symbols.includes(s)) return false;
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

	/** The empty state's one offered action. */
	addTopEight(): void {
		this.symbols = COVERED.slice(0, 8);
	}
}

export const watchlist = new WatchlistState();
