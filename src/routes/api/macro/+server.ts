/**
 * `GET /api/macro` — the policy view.
 *
 * One route for four upstreams, because they answer one question between them
 * and the panel has nothing to draw until the schedule and the target range
 * arrive together. They are settled independently inside `server/macro.ts`, so
 * a dead release feed costs the calendar and leaves the band, the meetings and
 * the curve current — `partial` names what failed and the panel scopes its
 * error to that block.
 *
 * No symbol, and that is the shape of the thing: this is a fact about the rates
 * everything else is priced off, not about any one listing.
 *
 * Five minutes at the edge. The composition's own reads are held far longer —
 * a day for the schedule, six hours for the curve, half an hour for the rates —
 * and the header has to be the shorter of the two or a CDN would serve a band
 * the server already considers stale. Five minutes is also about how long it
 * should take for a release that just printed to reach the panel.
 *
 * **Plus** (`macro`). Not entitled is the free slice: the next decision, with
 * its press-conference and projections tags, and the current target range
 * (`macroPreview`). `private` while billing is on.
 */

import type { ApiMacroAnswer } from '$lib/data/api';
import { macroPreview } from '$lib/domain/previews';
import { access, gatedCache } from '$lib/server/billing';
import { macro } from '$lib/server/macro';
import { failed, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ locals }) => {
	try {
		const view = await macro();
		const answer: ApiMacroAnswer = (await access(locals, 'macro')) === 'whole' ? view : macroPreview(view);
		return ok(answer, gatedCache(locals, { maxAge: 300, swr: 1800 }));
	} catch (e) {
		return failed(e);
	}
};
