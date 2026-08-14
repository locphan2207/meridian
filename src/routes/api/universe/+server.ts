/**
 * `GET /api/universe?limit=250` — the screener's population.
 *
 * Price, day move, market cap, sector and volume for the largest listings, in
 * one upstream read. What is deliberately *not* here is anything per-symbol:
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
		return ok(rows satisfies ApiUniverseRow[], { maxAge: 60, swr: 300 });
	} catch (e) {
		return failed(e);
	}
};
