/**
 * `GET /api/news?symbol=AAPL&limit=40` — the wire, or one company's coverage.
 *
 * One route for both because upstream it is one feed: the per-symbol form is
 * the same source filtered on the tickers each article is tagged with. Omitting
 * `symbol` gives the market-wide wire that search's News group reads.
 */

import type { ApiNews } from '$lib/data/api';
import { failed, ok } from '$lib/server/respond';
import { news } from '$lib/server/tape';
import type { RequestHandler } from './$types';

export const prerender = false;

const DEFAULT_LIMIT = 40;
const MAX_LIMIT = 60;

export const GET: RequestHandler = async ({ url }) => {
	const rawSymbol = (url.searchParams.get('symbol') ?? '').toUpperCase();
	const symbol = /^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(rawSymbol) ? rawSymbol : undefined;

	const rawLimit = Number(url.searchParams.get('limit'));
	const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, MAX_LIMIT) : DEFAULT_LIMIT;

	try {
		const articles = await news(symbol, limit);
		return ok(articles satisfies ApiNews[], { maxAge: 120, swr: 600 });
	} catch (e) {
		return failed(e);
	}
};
