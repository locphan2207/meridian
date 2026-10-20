/**
 * `GET /api/overview` — the market-wide read.
 *
 * Sectors, breadth, the session status and CNN's fear & greed, from one
 * universe snapshot taken at one moment. That the map's sector averages and the
 * breadth count come from the same rows is what makes them incapable of
 * disagreeing — the version this replaced computed them from two hand-written
 * constants that already did.
 */

import type { ApiOverview } from '$lib/data/api';
import { failed, ok } from '$lib/server/respond';
import { overview } from '$lib/server/tape';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async () => {
	try {
		const tape = await overview();
		// Under the batch quotes' 60s, so no edge holds a price the server has
		// already let go of.
		return ok(tape satisfies ApiOverview, { maxAge: 30, swr: 300 });
	} catch (e) {
		return failed(e);
	}
};
