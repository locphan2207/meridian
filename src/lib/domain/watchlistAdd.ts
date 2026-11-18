import type { SearchAction } from './search';

/**
 * The name a result adds to the watchlist when search was opened from the
 * rail's Plus: a plain symbol result only. A section, an article or an option
 * contract is not a name to keep, so choosing one just does what it always did.
 */
export function watchlistAddOf(action: SearchAction): string | undefined {
	return action.to === 'symbol' ? action.symbol : undefined;
}
