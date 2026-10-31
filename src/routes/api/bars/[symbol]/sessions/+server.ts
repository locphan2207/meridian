/**
 * `GET /api/bars/AAPL/sessions` — the intraday sessions stored for one name,
 * which `5D` draws (`ApiIntradayHistory`).
 *
 * Read out of the newest few session documents, held in `cache.ts` for ten
 * minutes and shared by every name, so a request costs no database read of
 * its own (`server/intraday.ts`). The edge holds it for five, the shorter of
 * the two. Public: the chart is the terminal's core, not a Pro feature.
 *
 * A name with nothing stored is a 200 with no sessions, not a 404 — "not
 * collected yet" is an answer, and `durable` says whether it ever will be. A
 * store that could not be read is a 500 in its own words, and is never
 * answered as an empty one.
 */

import type { ApiIntradayHistory } from '$lib/data/api';
import { sessionsFor } from '$lib/server/intraday';
import { failed, notFound, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ params }) => {
	const symbol = params.symbol?.toUpperCase() ?? '';
	if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol)) return notFound(symbol || 'symbol');

	try {
		return ok((await sessionsFor(symbol)) satisfies ApiIntradayHistory, { maxAge: 300, swr: 600 });
	} catch (e) {
		return failed(e);
	}
};
