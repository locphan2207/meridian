/**
 * `GET /api/earnings/AAPL` — the quarters this symbol has already reported.
 *
 * Distinct from the next-report date, which rides on `/api/company` because it
 * comes from its own page and every drawer wants it. This is the history
 * behind the Earnings tab, it is two more upstream reads — more, cold, while
 * the surprise table is silent and the calendar is searched instead (see
 * `nasdaq.earningsHistory`) — and only one tab asks for it — so it is its own route rather than four more fields on a record
 * every symbol loads.
 *
 * An empty `prints` list is a 200, not a 404. A symbol that has never reported
 * and a fund that never will are both ordinary states, and the tab says "no
 * reported quarters" rather than raising the stale banner. A 404 here would
 * claim the *symbol* is unknown, which is a different and wrong answer.
 *
 * Six hours, because a reported quarter is a settled fact and the only thing
 * that changes this answer is the next print landing. A partial answer — one
 * with `missing` — is held five minutes.
 *
 * **Plus** (`earnings`). The tab is locked whole for a caller who is not
 * entitled, but Signal Read's Earnings check and the chart's "E" badges are
 * free and read this route, so it answers them their inputs and nothing else:
 * each print's period, date and EPS, and `missing`, marked `locked`
 * (`domain/lockedAnswers.ts` `earningsLocked`) — cut **after** the cached
 * full read, so the rail's Signal Read and an entitled reader share one
 * entry. `private` while billing is on, `public` while it is off.
 */

import type { ApiEarningsAnswer } from '$lib/data/api';
import { earningsLocked } from '$lib/domain/lockedAnswers';
import { access, gatedCache } from '$lib/server/billing';
import { earningsHistory } from '$lib/server/market';
import { failed, notFound, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ params, locals }) => {
	const symbol = params.symbol?.toUpperCase() ?? '';
	if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol)) return notFound(symbol || 'symbol');

	try {
		const history = await earningsHistory(symbol);
		// A history with a quarter missing may be missing it behind a failed
		// read, so the edge holds it minutes rather than the six hours a whole
		// one earns.
		const ttl = history.missing ? { maxAge: 300, swr: 0 } : { maxAge: 21600, swr: 43200 };
		const answer: ApiEarningsAnswer =
			(await access(locals, 'earnings')) === 'whole' ? history : earningsLocked(history);
		return ok(answer, gatedCache(locals, ttl));
	} catch (e) {
		return failed(e);
	}
};
