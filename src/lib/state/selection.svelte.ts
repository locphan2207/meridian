/**
 * The currently selected symbol.
 *
 * This is deliberately *not* derived from the URL alone: the watchlist rail
 * keeps showing a selection while you're on Market map or Screener, where the
 * route carries no symbol. The terminal route syncs the URL into here on load,
 * and navigation is handled by the components that trigger it — keeping
 * `$app/navigation` out of the state layer.
 */
class SelectionState {
	symbol = $state('NVDA');

	select(symbol: string): void {
		this.symbol = symbol;
	}
}

export const selection = new SelectionState();
