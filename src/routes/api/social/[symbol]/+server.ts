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
 *
 * **Only the history is Meridian Pro.** A free caller gets the same 200 with
 * the series withheld and `withheld` saying why — see `withholdHistory`.
 */

import type { ApiSymbolSocial } from '$lib/data/api';
import { withholdHistory } from '$lib/domain/social';
import { billingFailure, requireFeature } from '$lib/server/billing';
import { BillingError } from '$lib/server/billing/ports';
import { failed, notFound, ok } from '$lib/server/respond';
import { forSymbol } from '$lib/server/social';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ params, locals }) => {
	const symbol = params.symbol?.toUpperCase() ?? '';
	if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol)) return notFound(symbol || 'symbol');

	// The accumulated series is what is gated, and it is the half of this reading
	// that costs anything to have: `deploy/collect.sh` runs whether or not anyone
	// is looking. The current hour is not — the market-wide `/api/social`
	// publishes it for every name — so a caller without the plan gets this
	// hour's reading with the series withheld, not a 402 for the lot. Any other
	// refusal (the account store failing) still fails the request.
	let withheld: string | undefined;
	try {
		await requireFeature(locals.session, 'chatter-history');
	} catch (e) {
		if (!(e instanceof BillingError && e.status === 402)) return billingFailure(e);
		withheld = e.message;
	}

	try {
		const reading = await forSymbol(symbol);
		const answer = withheld === undefined ? reading : withholdHistory(reading, withheld);
		// Half the collection cadence, so a cache cannot hold an hour's reading
		// past the point where the next one exists. `private` because the answer
		// depends on who asked: a CDN must not hand a subscriber's series to the
		// next free caller, nor a free caller's empty one to a subscriber.
		return ok(answer satisfies ApiSymbolSocial, { maxAge: 1800, swr: 3600, private: true });
	} catch (e) {
		return failed(e);
	}
};
