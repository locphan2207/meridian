/**
 * What the watchlist will accept as a ticker.
 *
 * The pattern is the app's, character for character — `state/watchlist.svelte.ts`
 * and `server/respond.ts` both carry `/^[A-Z]{1,6}([.-][A-Z]{1,2})?$/`, letters
 * with at most one dotted or hyphenated class suffix, which is what covers
 * `BRK.B` and `RDS-A` without admitting a URL.
 *
 * Keeping the two in step matters more than it looks. The rail refuses what it
 * cannot price, and this refuses what it will not store; if the server were the
 * stricter of the two, a symbol the app had already added to the list would
 * fail to persist and reappear as a phantom on the next reload.
 *
 * What this deliberately does **not** do is check that the symbol is listed.
 * That answer lives upstream at Nasdaq, behind a request that can time out, and
 * a watchlist that could not be edited while a data source was down would be a
 * worse product than one that briefly holds a ticker nobody trades. The rail
 * already knows how to draw a row it cannot price.
 */

import { unprocessable } from '../http/respond.ts';

export const SYMBOL = /^[A-Z]{1,6}([.-][A-Z]{1,2})?$/;

/**
 * The rail's ceiling.
 *
 * Every symbol on the list is a row that polls, so the cap is a real cost and
 * not a storage worry: 50 names at a 20-second refresh is already 150 upstream
 * requests a minute for one signed-in browser.
 */
export const MAX_WATCHLIST = 50;

/**
 * The eight names a new account starts with.
 *
 * The same eight `state/watchlist.svelte.ts` hard-codes as its default, moved
 * here so that a fresh signup lands on the list the signed-out app already
 * shows rather than on an empty rail. It is a starting point, not a
 * recommendation, and the first `PUT /api/watchlist` replaces it wholesale.
 */
export const DEFAULT_WATCHLIST = ['NVDA', 'AAPL', 'MSFT', 'TSLA', 'AMD', 'JPM', 'XOM', 'SPY'];

/** `' brk.b '` -> `'BRK.B'`, or a 422 naming the field. */
export function normaliseSymbol(raw: unknown, field = 'symbol'): string {
	const symbol = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
	if (!SYMBOL.test(symbol)) {
		throw unprocessable('That is not a ticker we can store', { code: 'symbol_invalid', field });
	}
	return symbol;
}

/**
 * A whole list, normalised: deduplicated, order preserved, capped.
 *
 * Deduplication keeps the *first* occurrence, because the array is an ordering
 * and the first position is the one the owner put it in.
 */
export function normaliseSymbolList(raw: unknown, field = 'symbols'): string[] {
	if (!Array.isArray(raw)) {
		throw unprocessable('Send the watchlist as an array of symbols', {
			code: 'symbols_invalid',
			field
		});
	}
	if (raw.length > MAX_WATCHLIST) {
		throw unprocessable(`A watchlist holds up to ${MAX_WATCHLIST} symbols`, {
			code: 'watchlist_full',
			field
		});
	}

	const seen = new Set<string>();
	for (const entry of raw) seen.add(normaliseSymbol(entry, field));
	return [...seen];
}
