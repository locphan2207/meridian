/**
 * `GET /api/overview` — the market-wide read.
 *
 * Sectors, breadth, the session status and CNN's fear & greed, from one
 * read of the price store (`server/prices.ts`) at one moment. That the map's sector averages and the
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
		// The price store's fast tier, every member of the map, reprices every
		// 20 s; no edge holds the map longer than that.
		return ok(tape satisfies ApiOverview, { maxAge: 20, swr: 300 });
	} catch (e) {
		return failed(e);
	}
};
