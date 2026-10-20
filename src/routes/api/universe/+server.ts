/**
 * `GET /api/universe?limit=250` — the screener's population.
 *
 * Price, day move, market cap, sector and volume for the largest listings —
 * the roster in one upstream read, the prices twenty names to a request,
 * because the roster's own prices are a session late (`nasdaq.universe()`).
 * What is deliberately *not* here is anything per-symbol:
 * P/E, yield, RSI and analyst consensus are separate reads each, so the
 * screener hydrates them for the rows it is displaying through `/api/rows`
 * rather than this route pretending to know them for thousands of names.
 */

import type { ApiUniverseRow } from '$lib/data/api';
import { failed, ok } from '$lib/server/respond';
import { screenerUniverse } from '$lib/server/tape';
import type { RequestHandler } from './$types';

export const prerender = false;

/** Enough to filter and sort against without shipping a megabyte to the browser. */
const DEFAULT_LIMIT = 250;
const MAX_LIMIT = 1000;

export const GET: RequestHandler = async ({ url }) => {
	const raw = Number(url.searchParams.get('limit'));
	const limit = Number.isFinite(raw) && raw > 0 ? Math.min(raw, MAX_LIMIT) : DEFAULT_LIMIT;

	try {
		const rows = await screenerUniverse(limit);
		// Under the batch quotes' 60s, so no edge holds a price the server has
		// already let go of.
		return ok(rows satisfies ApiUniverseRow[], { maxAge: 30, swr: 300 });
	} catch (e) {
		return failed(e);
	}
};
