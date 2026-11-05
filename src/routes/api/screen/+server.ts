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
 * The per-company columns are `screener-columns` in the dormant billing
 * layer. With billing off — how Meridian ships — nothing is gated. If it were
 * on, a caller without them would get the rows without those fields, a filter
 * or sort on one would be refused, and the answer would be `private`.
 */

import { json } from '@sveltejs/kit';
import type { ApiScreen } from '$lib/data/api';
import { COLUMNS, parseQuery } from '$lib/domain/marketScreen';
import { billingFailure, requireFeature } from '$lib/server/billing';
import { billable } from '$lib/server/billing/config';
import { failed, ok } from '$lib/server/respond';
import { search } from '$lib/server/screener';
import type { RequestHandler } from './$types';

export const prerender = false;

const WARMED = Object.entries(COLUMNS)
	.filter(([, spec]) => spec.warmed)
	.map(([key]) => key);
const WARMED_FIELDS = ['peTTM', 'dividendYield', 'beta', 'rsi14', 'ivRank', 'relative5d', 'consensus', 'analystCount'] as const;

export const GET: RequestHandler = async ({ url, locals }) => {
	const parsed = parseQuery(url.searchParams);
	if (!parsed.ok) {
		return json(
			{ error: parsed.error, status: 404 },
			{ status: 404, headers: { 'Cache-Control': 'public, max-age=60' } }
		);
	}
	const q = parsed.value;

	const gated = billable();
	let columns = true;
	if (gated) {
		try {
			await requireFeature(locals.session, 'screener-columns');
		} catch (e) {
			const asks = q.filters.some((f) => WARMED.includes(f.column)) || WARMED.includes(q.sort);
			if (asks) return billingFailure(e);
			columns = false;
		}
	}

	try {
		const result: ApiScreen = await search(q);
		if (!columns) {
			result.rows = result.rows.map((r) => {
				const copy = { ...r };
				for (const k of WARMED_FIELDS) delete copy[k];
				return copy;
			});
		}
		// Under the store's twenty-second tier, so no edge holds a page longer
		// than the prices under it.
		return ok(result, { maxAge: 15, swr: 60, private: gated });
	} catch (e) {
		return failed(e);
	}
};
