/**
 * `GET /api/income/META` — the latest filed quarter's income statement, with
 * the same quarter a year earlier, from SEC EDGAR.
 *
 * A name the SEC has nothing for is a 200 with `absent`, not a 404: a fund
 * files no 10-Q and a foreign issuer files a 20-F, and both are ordinary states
 * the Flow view states rather than errors that raise the stale banner. A 404
 * would claim the *symbol* is unknown, which is a different and wrong answer.
 * A malformed symbol is the 404; the SEC down or refusing us is a 502, with
 * the SEC's own status (a 403 or 429) and words in the body.
 *
 * Six hours at the edge, matching the server's cache: a filed quarter changes
 * only when the next 10-Q lands, and the SEC publishes it within minutes of
 * filing, so six hours is the longest a new quarter waits to appear. An answer
 * whose segment read failed is held five minutes on the server, and so for no
 * longer here: `ttlOf` is the one number both read.
 *
 * **Plus** (`earnings`: the Flow is drawn on the Earnings tab). Not entitled
 * is a full `402 payment_required`, checked **before** the read so a refusal
 * costs the SEC nothing — there is no "newest" piece of a statement that
 * would be honest on its own. `private` while billing is on.
 */

import type { ApiIncome } from '$lib/data/api';
import { billingFailure, gatedCache, requireFeature } from '$lib/server/billing';
import { incomeStatement, ttlOf } from '$lib/server/income';
import { failed, notFound, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ params, locals }) => {
	const symbol = params.symbol?.toUpperCase() ?? '';
	if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol)) return notFound(symbol || 'symbol');

	try {
		await requireFeature(locals, 'earnings');
	} catch (e) {
		return billingFailure(e);
	}

	try {
		const income = await incomeStatement(symbol);
		const maxAge = Math.round(ttlOf(income) / 1000);
		return ok(income satisfies ApiIncome, gatedCache(locals, { maxAge, swr: maxAge * 2 }));
	} catch (e) {
		return failed(e);
	}
};
