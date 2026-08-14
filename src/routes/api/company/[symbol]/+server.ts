/**
 * `GET /api/company/AAPL` — everything the drawer knows about one name.
 *
 * Eight upstream reads composed into one response, cached an hour, because none
 * of it ticks: a P/E, a short-interest report and a price target are the same
 * figures a minute later. That is what leaves the request budget to the price
 * snapshot, which does move.
 *
 * A `null` composition is a 404 rather than an empty record. No upstream having
 * heard of the ticker is a different fact from a company with sparse coverage,
 * and the terminal should leave the previous symbol alone rather than blanking
 * itself for a typo.
 */

import type { ApiCompany } from '$lib/data/api';
import { company } from '$lib/server/market';
import { failed, notFound, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ params }) => {
	const symbol = params.symbol?.toUpperCase() ?? '';
	if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol)) return notFound(symbol || 'symbol');

	try {
		const record = await company(symbol);
		if (!record) return notFound(symbol);

		/*
		 * The missing half of a PEG ratio, added here rather than in the
		 * composition because it is a presentation-driven derivation rather than
		 * an upstream fact.
		 *
		 * Guarded on positive trailing EPS: growth measured from a loss is a
		 * meaningless denominator, and the resulting ratio would read as
		 * "cheap" for a company whose earnings went from negative to less
		 * negative. Absent is the honest answer there.
		 */
		const growth =
			record.epsTTM !== undefined &&
			record.epsTTM > 0 &&
			record.epsForward !== undefined
				? (record.epsForward / record.epsTTM - 1) * 100
				: undefined;

		return ok({ ...record, earningsGrowthForward: growth } satisfies ApiCompany, {
			maxAge: 300,
			swr: 3600
		});
	} catch (e) {
		return failed(e);
	}
};
