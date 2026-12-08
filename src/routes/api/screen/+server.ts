/**
 * `GET /api/screen?f=cap:gt:10000000000&f=sector:is:Technology&sort=pct&dir=desc&page=2`
 * — the screener: every common-stock listing, filtered, sorted and paged here.
 *
 * Answers one page of fifty rows, the total match count, how many names each
 * filter could not check (no value in its column — absent, never zero), and
 * where the prices and the per-company columns stand. No upstream request is
 * made per search; `server/screener.ts` joins what the process holds and
 * `domain/marketScreen.ts` runs the query.
 *
 * **Reject, don't default**: an unknown parameter, column, operator, sort or
 * direction, a number that does not parse or a page that is not a whole
 * number from 1 is a 404 naming what was wrong. A page past the last is an
 * empty page with the count, because a filter can shrink the result under a
 * reader holding it.
 *
 * Free to everyone, the per-company columns included (owner, December 2026),
 * so the same answer for every caller and `public`.
 */

import { json } from '@sveltejs/kit';
import type { ApiScreen } from '$lib/data/api';
import { parseQuery } from '$lib/domain/marketScreen';
import { failed, ok } from '$lib/server/respond';
import { search } from '$lib/server/screener';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ url }) => {
	const parsed = parseQuery(url.searchParams);
	if (!parsed.ok) {
		return json(
			{ error: parsed.error, status: 404 },
			{ status: 404, headers: { 'Cache-Control': 'public, max-age=60' } }
		);
	}
	const q = parsed.value;

	try {
		const result: ApiScreen = await search(q);
		// Under the store's twenty-second tier, so no edge holds a page longer
		// than the prices under it.
		return ok(result, { maxAge: 15, swr: 60 });
	} catch (e) {
		return failed(e);
	}
};
