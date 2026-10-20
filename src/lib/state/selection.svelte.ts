/**
 * The currently selected symbol.
 *
 * This is deliberately *not* derived from the URL alone: the watchlist rail
 * keeps showing a selection while you're on Market map or Screener, where the
 * route carries no symbol. The terminal route syncs the URL into here on load,
 * and navigation is handled by the components that trigger it — keeping
 * `$app/navigation` out of the state layer.
 */
import { terminal } from './terminal.svelte';

class SelectionState {
	symbol = $state('NVDA');

	/**
	 * Whether this page load has picked a symbol — the URL named one, or the
	 * reader clicked a rail row, a search result, a tile or a screener row.
	 *
	 * The account's opening symbol arrives with `/api/me`, which can be after
	 * any of those, and must not take a choice back. Never reset: a later page
	 * load starts from a fresh module.
	 */
	chosen = $state(false);

	/**
	 * Every symbol change in the app comes through here — the rail, the map, a
	 * screener row, a search result, and the terminal route syncing its URL.
	 * That is what makes it the right place to drop the view state that belonged
	 * to the symbol being left; see `terminal.resetFor()` for what and why.
	 *
	 * Guarded on an actual change, because several of those callers fire on
	 * every render and re-selecting the open symbol must not throw away an
	 * expiry the user just clicked.
	 */
	select(symbol: string): void {
		this.chosen = true;
		if (symbol === this.symbol) return;
		this.symbol = symbol;
		terminal.resetFor();
	}

	/**
	 * Opens on the account's symbol, unless this page load already chose one.
	 *
	 * Not a choice itself, so `chosen` stays as it was. `undefined` — an
	 * account with nothing pinned and an empty list — keeps what is open.
	 */
	suggest(symbol: string | undefined): void {
		if (!symbol || this.chosen || symbol === this.symbol) return;
		this.symbol = symbol;
		terminal.resetFor();
	}
}

export const selection = new SelectionState();
