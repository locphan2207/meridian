import { MAX_WATCHLIST, SYMBOL } from './account';

/** How long a watchlist removal stays undoable before the toast clears itself. */
export const WATCHLIST_UNDO_MS = 5000;

/**
 * A single watchlist removal that can still be undone.
 *
 * `seq` is monotonic so removing the same ticker twice (after re-adding it)
 * still produces a distinct value for reactive consumers.
 */
export interface WatchlistRemoval {
	readonly seq: number;
	readonly symbol: string;
	readonly listId: string;
	readonly index: number;
}

/**
 * Restores a previously removed symbol at its original index in `symbols`.
 *
 * Pure and non-mutating:
 * - Normalises `symbol` (`trim().toUpperCase()`); refuses malformed tickers.
 * - Never duplicates: if `symbol` is already listed, returns a shallow copy.
 * - Respects `max` (`MAX_WATCHLIST`): if the list is already at capacity, returns a shallow copy.
 * - Clamps `index` to `[0, symbols.length]` (non-finite values append at the end).
 */
export function restoreSymbolAt(
	symbols: readonly string[],
	symbol: string,
	index: number,
	max = MAX_WATCHLIST
): string[] {
	const clean = symbol.trim().toUpperCase();
	if (!SYMBOL.test(clean)) return [...symbols];
	if (symbols.includes(clean)) return [...symbols];
	if (symbols.length >= max) return [...symbols];

	const at = Number.isFinite(index)
		? Math.max(0, Math.min(Math.trunc(index), symbols.length))
		: symbols.length;

	const next = [...symbols];
	next.splice(at, 0, clean);
	return next;
}
