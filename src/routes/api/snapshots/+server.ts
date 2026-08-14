/**
 * `GET /api/snapshots?symbols=AAPL,NVDA` — the price tape.
 *
 * The one route the browser calls on a timer, so it is also the one whose cache
 * headers matter most. `max-age` is deliberately shorter than the upstream
 * TTL in `sources/cboe.ts`: a CDN holding a quote longer than the process that
 * fetched it would show a price the server itself considers expired.
 */

import type { ApiSnapshot } from '$lib/data/api';
import { snapshots } from '$lib/server/market';
import { failed, ok, symbolList } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ url }) => {
	const symbols = symbolList(url.searchParams.get('symbols'));

	// An empty list is a valid question with an empty answer, not an error —
	// the rail asks this on first paint before a watchlist has been restored.
	if (!symbols.length) return ok([] as ApiSnapshot[], { maxAge: 15, swr: 60 });

	try {
		const rows = await snapshots(symbols);
		return ok(rows satisfies ApiSnapshot[], { maxAge: 15, swr: 60 });
	} catch (e) {
		return failed(e);
	}
};
