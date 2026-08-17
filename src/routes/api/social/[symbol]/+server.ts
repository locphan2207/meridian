/**
 * `GET /api/social/AAPL` — one name's Reddit chatter, now and over time.
 *
 * **A name nobody is posting about is a 200, not a 404**, which is the opposite
 * of `/api/crowd/[symbol]` and the difference is worth stating. Stocktwits has
 * no record at all for a symbol with no stream, so there is genuinely nothing
 * to return. Here there is: we hold a complete snapshot of the whole market for
 * this hour and the name is verifiably not in it. "We looked and it is not
 * being discussed" is information, and it is the ordinary state of most
 * listings — the counts come back absent and the panel renders an em dash.
 *
 * A malformed symbol is still a 404, because that is a question we cannot
 * answer rather than one whose answer is "none".
 */

import type { ApiSymbolSocial } from '$lib/data/api';
import { billingFailure, requireFeature } from '$lib/server/billing';
import { failed, notFound, ok } from '$lib/server/respond';
import { forSymbol } from '$lib/server/social';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ params, locals }) => {
	const symbol = params.symbol?.toUpperCase() ?? '';
	if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol)) return notFound(symbol || 'symbol');

	// The accumulated series is what is gated, and it is the half of this reading
	// that costs anything to have: `deploy/collect.sh` runs whether or not anyone
	// is looking. The market-wide `/api/social` stays free.
	try {
		await requireFeature(locals.session, 'chatter-history');
	} catch (e) {
		return billingFailure(e);
	}

	try {
		const reading = await forSymbol(symbol);
		// Half the collection cadence, so a cache cannot hold an hour's reading
		// past the point where the next one exists.
		return ok(reading satisfies ApiSymbolSocial, { maxAge: 1800, swr: 3600, private: true });
	} catch (e) {
		return failed(e);
	}
};
