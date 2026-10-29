/**
 * `GET /api/news?symbol=AAPL&limit=40` — the wire, or one company's coverage.
 *
 * Without `symbol`, the market-wide wire that search's News group reads:
 * Nasdaq's RSS, unchanged.
 *
 * With one, the drawer's News tab: Nasdaq's articles for the symbol and the
 * GDELT coverage stored for its company (`server/news.ts`), merged into one
 * list, newest first (`mergeWire`). The two are **settled independently** —
 * either failing leaves the other on screen, and only both failing is an
 * error. A half that failed is not announced in the list, by the owner's
 * choice: it is logged here, and the answer is held at the edge for a minute
 * rather than two so the next read tries again soon.
 */

import type { ApiNews } from '$lib/data/api';
import { mergeWire } from '$lib/domain/newsArchive';
import { forSymbol } from '$lib/server/news';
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

	if (!symbol) {
		try {
			const articles = await news(undefined, limit);
			return ok(articles satisfies ApiNews[], { maxAge: 120, swr: 600 });
		} catch (e) {
			return failed(e);
		}
	}

	const [wire, stored] = await Promise.allSettled([news(symbol, limit), forSymbol(symbol)]);
	if (wire.status === 'rejected' && stored.status === 'rejected') return failed(wire.reason);

	if (wire.status === 'rejected') console.warn(`[news] nasdaq half failed for ${symbol}:`, wire.reason);
	if (stored.status === 'rejected') console.warn(`[news] gdelt half failed for ${symbol}:`, stored.reason);
	const partial = wire.status === 'rejected' || stored.status === 'rejected';

	const articles = mergeWire(
		wire.status === 'fulfilled' ? wire.value : [],
		stored.status === 'fulfilled' ? stored.value : [],
		limit
	);
	return ok(articles satisfies ApiNews[], partial ? { maxAge: 60, swr: 120 } : { maxAge: 120, swr: 600 });
};
