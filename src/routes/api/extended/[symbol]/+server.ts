/**
 * `GET /api/extended/AAPL` — the pre- or post-market print.
 *
 * Always answers, even mid-session: `session: 'closed'` with no price is the
 * correct reading between 09:30 and 16:00 ET, and is different from a failure.
 * The quote header uses that distinction to decide whether to show the
 * after-hours line at all, rather than showing one derived from nothing — which
 * is what it did before.
 */

import type { ApiExtended } from '$lib/data/api';
import { billingFailure, requireFeature } from '$lib/server/billing';
import { failed, notFound, ok } from '$lib/server/respond';
import { extendedHours } from '$lib/server/sources/nasdaq';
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
		const print = await extendedHours(symbol);
		if (!print) return notFound(symbol);
		// Shorter than the server's minute: the terminal re-asks every 20 seconds
		// in an extended session, and a browser serving its own stale copy
		// (the old `swr: 300`) left the print a minute or two behind the server's.
		return ok(print satisfies ApiExtended, { maxAge: 15, swr: 15, private: true });
	} catch (e) {
		return failed(e);
	}
};
