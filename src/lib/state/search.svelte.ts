import { DEFAULT_RECENTS, RECENTS_KEPT, searchModel, type SearchResult } from '$lib/domain/search';
import { lookup } from './lookup.svelte';
import { universe } from './universe.svelte';

/**
 * The search overlay: whether it's open, what's typed, and where the keyboard
 * cursor sits.
 *
 * The results are still `$derived` from the query, even though half of them now
 * come off a network. That works because the awaiting happens in
 * `lookup.svelte.ts` and lands as plain state: this reads the answer so far,
 * and re-derives when a better one arrives. Nothing here needs an effect.
 */
class SearchState {
	open = $state(false);
	/**
	 * Opened from the watchlist rail's Plus: choosing a name also adds it to the
	 * list. Set by `show`, cleared by `close`, so every other way in is unchanged.
	 */
	adding = $state(false);
	q = $state('');
	/** Flat index across every group. */
	index = $state(0);
	/** Symbols opened from search, most recent first. */
	recents = $state<string[]>([...DEFAULT_RECENTS]);

	model = $derived(
		searchModel(
			this.q,
			this.recents,
			{
				symbols: lookup.symbols,
				query: lookup.resolved,
				headlines: lookup.headlines,
				loading: lookup.loading,
				available: lookup.available
			},
			// The head of the rows the screener searches, priced from the same
			// store, so a ticker found here carries the price the screener shows.
			// A pure read: the shell loads it.
			universe.names
		)
	);
	count = $derived(this.model.count);

	/**
	 * Clamped on read rather than on write: the result set reshapes on every
	 * keystroke, so an index that was valid a moment ago may not be now.
	 */
	cursor = $derived(Math.min(this.index, Math.max(0, this.model.count - 1)));
	active = $derived<SearchResult | undefined>(this.model.flat[this.cursor]);

	show(adding = false): void {
		this.open = true;
		this.adding = adding;
		this.index = 0;
		// Headlines are matched locally over a list that has to be fetched
		// first, so the wire is pulled on open rather than on the first word.
		lookup.warm();
	}

	close(): void {
		this.open = false;
		this.adding = false;
		this.q = '';
		this.index = 0;
		lookup.reset();
	}

	toggle(): void {
		if (this.open) this.close();
		else this.show();
	}

	clear(): void {
		this.q = '';
		this.index = 0;
		lookup.query('');
	}

	setQuery(q: string): void {
		this.q = q;
		this.index = 0;
		// Told rather than watched: an $effect here would fire on any read of
		// `q`, and the debounce belongs to the keystroke that caused it.
		lookup.query(q);
	}

	/** ↑↓ wrap through all groups as one list. */
	move(delta: number): void {
		const n = this.model.count;
		if (n > 0) this.index = (this.cursor + delta + n) % n;
	}

	/** Only symbol results are remembered. */
	pushRecent(symbol: string): void {
		this.recents = [symbol, ...this.recents.filter((s) => s !== symbol)].slice(0, RECENTS_KEPT);
	}
}

export const search = new SearchState();
