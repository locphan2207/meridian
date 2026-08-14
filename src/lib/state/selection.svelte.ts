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
		if (symbol === this.symbol) return;
		this.symbol = symbol;
		terminal.resetFor();
	}
}

export const selection = new SelectionState();
