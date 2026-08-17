/**
 * `GET /api/chain/AAPL?expiry=2026-08-14` — one expiry of the option chain.
 *
 * The upstream payload is ~1.6 MB and 3,600 contracts for a liquid name, which
 * is the whole reason this is a route rather than a browser fetch: the window
 * around the money is applied here, and what crosses the wire is the twenty or
 * so strikes the grid draws.
 *
 * `null` means the symbol has no listed options. That is a normal state for
 * most listings and is reported as a 404 so the tab can say so plainly rather
 * than rendering an empty grid that looks like a failure.
 */

import type { ApiChain } from '$lib/data/api';
import { billingFailure, requireFeature } from '$lib/server/billing';
import { optionChain } from '$lib/server/chain';
import { failed, notFound, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ params, url, locals }) => {
	const symbol = params.symbol?.toUpperCase() ?? '';
	if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol)) return notFound(symbol || 'symbol');

	const expiry = url.searchParams.get('expiry') ?? undefined;
	// A malformed expiry is rejected rather than quietly ignored: falling back to
	// the nearest expiry would answer a different question than the one asked,
	// and the caller would have no way to tell.
	if (expiry !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
		return notFound(`expiry ${expiry}`);
	}

	// Before the upstream read, not after: a refusal should not cost Cboe a
	// 1.6 MB fetch. It is also a no-op on a deployment that sells nothing.
	try {
		await requireFeature(locals.session, 'chain');
	} catch (e) {
		return billingFailure(e);
	}

	try {
		const view = await optionChain(symbol, expiry);
		if (!view) return notFound(`options for ${symbol}`);
		// `private`: this answer depends on who asked, so a CDN must not hand one
		// subscriber's chain to the next caller. See `CacheSpec.private`.
		return ok(view satisfies ApiChain, { maxAge: 120, swr: 600, private: true });
	} catch (e) {
		return failed(e);
	}
};
