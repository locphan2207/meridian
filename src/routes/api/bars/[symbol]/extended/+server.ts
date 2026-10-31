/**
 * `GET /api/bars/AAPL/extended` — the `1D` day's pre-market and after-hours
 * bars, oldest first, each marked `session: 'pre' | 'post'`.
 *
 * The chart draws them as its grey line beside the regular session that
 * `/api/bars/AAPL?range=1D` answers. They are a route of their own rather than
 * extra rows on that one because extended-hours prices are Meridian Pro: folded
 * into `/api/bars`, the public `1D` would answer differently to different
 * callers and have to give up its edge cache for everyone. Split, the regular
 * session stays `public` and only this half is `private`.
 *
 * An empty list is a 200: a name that did not trade outside hours today has no
 * extended bars, and that is an answer, not a failure.
 */

import type { ApiBar } from '$lib/data/api';
import { billingFailure, requireFeature } from '$lib/server/billing';
import { extendedBars } from '$lib/server/market';
import { failed, notFound, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ params, locals }) => {
	const symbol = params.symbol?.toUpperCase() ?? '';
	if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol)) return notFound(symbol || 'symbol');

	try {
		await requireFeature(locals.session, 'extended-hours');
	} catch (e) {
		return billingFailure(e);
	}

	try {
		const rows = await extendedBars(symbol);
		// The same cadence as the public `1D`, and `private` because the answer
		// depends on who asked — see `requireFeature`.
		return ok(rows satisfies ApiBar[], { maxAge: 60, swr: 300, private: true });
	} catch (e) {
		return failed(e);
	}
};
