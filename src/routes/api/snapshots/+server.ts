/**
 * `GET /api/snapshots?symbols=AAPL,NVDA` — the price tape.
 *
 * Every row is priced from the server's price store (`server/prices.ts`),
 * Nasdaq's batch quote swept every 20 s for the fast tier and every five
 * minutes for the rest; each row carries the price's time and its tier. The
 * one route the browser calls on a timer, so `max-age` is the store's fast
 * cadence or less: a CDN holding a price longer than the store keeps it would
 * show one the server has already replaced.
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
