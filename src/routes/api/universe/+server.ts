/**
 * `GET /api/universe` — the largest listings, for the search box's instant
 * matches and the watchlist rail's suggestions.
 *
 * The same rows the screener searches (`server/screener.ts`), priced from the
 * store, so a ticker found in the search box carries the price the screener
 * shows. Not the screener's population: that is every listing, searched on
 * the server through `/api/screen`. This is the head of it, small enough to
 * hold in every tab and match on each keystroke without a round trip.
 */

import type { ApiScreenRow } from '$lib/data/api';
import { failed, ok } from '$lib/server/respond';
import { largest } from '$lib/server/screener';
import type { RequestHandler } from './$types';

export const prerender = false;

/** Enough for any large-cap ticker to match on the first keystroke; the lookup covers the rest. */
const LARGEST = 250;

export const GET: RequestHandler = async () => {
	try {
		const rows = await largest(LARGEST);
		return ok(rows satisfies ApiScreenRow[], { maxAge: 15, swr: 300 });
	} catch (e) {
		return failed(e);
	}
};
