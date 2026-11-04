/**
 * `GET /api/politicians/P000197` — one sitting member's page: identity, six
 * months of trades, the filings behind them and the latest annual report's
 * holdings.
 *
 * The ID is a bioguide ID, `/^[A-Z]\d{6}$/`; anything else is a 404, never a
 * search. An ID that is no sitting member of the House on the Clerk's own
 * list is a 404 too — a former member has no page (owner's decision), and is
 * shown in the feed as filed. A matched member with no trades in the six
 * months still has a page: their filings, if any, and their holdings.
 *
 * The transactions and the record (filings and holdings) are separate stored
 * documents and each is reported as its own part, so one failing never takes
 * the other down (`server/congress.ts`, `politician`). Five minutes at the
 * edge under the reads' ten; a minute when any read failed.
 */

import { BIOGUIDE } from '$lib/domain/congressMembers';
import { politician } from '$lib/server/congress';
import { failed, notFound, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ params }) => {
	const id = params.member ?? '';
	if (!BIOGUIDE.test(id)) return notFound(id || 'member');

	try {
		const answer = await politician(id);
		if (!answer) return notFound(id);
		return ok(answer.view, answer.degraded ? { maxAge: 60, swr: 60 } : { maxAge: 300, swr: 300 });
	} catch (e) {
		return failed(e);
	}
};
