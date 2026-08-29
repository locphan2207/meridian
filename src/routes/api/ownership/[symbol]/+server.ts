/**
 * `GET /api/ownership/NVDA` — the 13F register and the Form 4s.
 *
 * An empty answer is a 200, not a 404. A fund has no insiders and a recent
 * listing has no institutional register, and both are ordinary states that must
 * leave the rest of the terminal alone — a 404 here would claim the *symbol* is
 * unknown, which is a different and wrong answer. The tab tells an empty
 * register from a failed upstream through `partial`.
 *
 * An hour at the edge, against a six-hour cache underneath. Form 4s are filed
 * within two business days and land in batches through the day, so an hour is
 * the point at which a new filing is worth going back for; the longer server
 * cache is what keeps that from becoming an upstream request per viewer.
 */

import type { ApiOwnership } from '$lib/data/api';
import { ownership } from '$lib/server/ownership';
import { failed, notFound, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ params }) => {
	const symbol = params.symbol?.toUpperCase() ?? '';
	if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol)) return notFound(symbol || 'symbol');

	try {
		const record = await ownership(symbol);
		return ok(record satisfies ApiOwnership, { maxAge: 3600, swr: 21600 });
	} catch (e) {
		return failed(e);
	}
};
