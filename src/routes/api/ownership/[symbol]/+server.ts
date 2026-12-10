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
 *
 * **Plus** (`ownership`). Not entitled is the free slice: the five largest
 * holders and the insider check's finding, judged here on the whole record so
 * Signal Read's sentence does not change by plan (`ownershipPreview`).
 * `partial` survives the trim. `private` while billing is on.
 */

import type { ApiOwnershipAnswer } from '$lib/data/api';
import { ownershipPreview } from '$lib/domain/previews';
import { access, gatedCache } from '$lib/server/billing';
import { ownership } from '$lib/server/ownership';
import { failed, notFound, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ params, locals }) => {
	const symbol = params.symbol?.toUpperCase() ?? '';
	if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol)) return notFound(symbol || 'symbol');

	try {
		const record = await ownership(symbol);
		// The insider check counts its ninety days to the UTC day, on the
		// server here exactly as in the browser (`checks.ts` `isoDay`).
		const answer: ApiOwnershipAnswer =
			(await access(locals, 'ownership')) === 'whole'
				? record
				: ownershipPreview(record, new Date().toISOString().slice(0, 10));
		return ok(answer, gatedCache(locals, { maxAge: 3600, swr: 21600 }));
	} catch (e) {
		return failed(e);
	}
};
