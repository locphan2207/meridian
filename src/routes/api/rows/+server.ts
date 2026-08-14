/**
 * `GET /api/rows?symbols=AAPL,NVDA` — the screener's per-symbol columns.
 *
 * Batched because a screener page is twenty rows and twenty round trips for
 * them would be twenty round trips. Capped because each symbol costs five
 * upstream reads, so an uncapped list is a way to ask this server to make a
 * thousand requests on one click.
 *
 * See `src/lib/server/screen.ts` for why this does not simply call the company
 * composition: that one pulls a 1.6 MB option chain per symbol.
 */

import type { ApiRow } from '$lib/data/api';
import { failed, ok, symbolList } from '$lib/server/respond';
import { screenRows } from '$lib/server/screen';
import type { RequestHandler } from './$types';

export const prerender = false;

/** One screen of rows, with room to spare. `symbolList` enforces it. */
const MAX_SYMBOLS = 40;

export const GET: RequestHandler = async ({ url }) => {
	const symbols = symbolList(url.searchParams.get('symbols'), MAX_SYMBOLS);
	if (!symbols.length) return ok([] as ApiRow[], { maxAge: 300, swr: 3600 });

	try {
		const rows = await screenRows(symbols);
		return ok(rows satisfies ApiRow[], { maxAge: 300, swr: 3600 });
	} catch (e) {
		return failed(e);
	}
};
