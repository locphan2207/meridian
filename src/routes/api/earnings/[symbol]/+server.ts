/**
 * `GET /api/earnings/AAPL` — the quarters this symbol has already reported.
 *
 * Distinct from the next-report date, which rides on `/api/company` because it
 * comes from the calendar scan and every drawer wants it. This is the history
 * behind the Earnings tab, it is two more upstream reads, and only one tab asks
 * for it — so it is its own route rather than four more fields on a record
 * every symbol loads.
 *
 * An empty `prints` list is a 200, not a 404. A symbol that has never reported
 * and a fund that never will are both ordinary states, and the tab says "no
 * reported quarters" rather than raising the stale banner. A 404 here would
 * claim the *symbol* is unknown, which is a different and wrong answer.
 *
 * Six hours, because a reported quarter is a settled fact and the only thing
 * that changes this answer is the next print landing.
 */

import type { ApiEarningsHistory } from '$lib/data/api';
import { earningsHistory } from '$lib/server/market';
import { failed, notFound, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ params }) => {
	const symbol = params.symbol?.toUpperCase() ?? '';
	if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol)) return notFound(symbol || 'symbol');

	try {
		const history = await earningsHistory(symbol);
		return ok(history satisfies ApiEarningsHistory, { maxAge: 21600, swr: 43200 });
	} catch (e) {
		return failed(e);
	}
};
