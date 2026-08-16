/**
 * `GET /api/social` — the loudest names on Reddit right now.
 *
 * The market-wide half of the chatter feature, and the one that answers "what
 * is everyone talking about" without being asked about a symbol first. It is a
 * reduction of the same hourly snapshot `/api/social/[symbol]` reads, which is
 * the map-and-screener pattern applied to one more dataset: one computation,
 * two consumers, no way for them to disagree.
 *
 * Never 404s. An empty market is a legitimate answer — it is what a fresh
 * deployment sees before its first collection — and the response carries
 * `origin` and `durable` so the panel can say which of the several ordinary
 * reasons applies rather than rendering a bare empty state.
 */

import type { ApiMarketSocial } from '$lib/data/api';
import { failed, ok } from '$lib/server/respond';
import { market } from '$lib/server/social';
import type { RequestHandler } from './$types';

export const prerender = false;

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 200;

export const GET: RequestHandler = async ({ url }) => {
	// Clamped rather than rejected, matching `/api/universe`. A bound is not an
	// enum: `limit=5000` still means "as many as you have" and answering with
	// 200 of them mislabels nothing, where a defaulted `range` would put a
	// number under a period that disagrees with it.
	const raw = Number(url.searchParams.get('limit'));
	const limit = Number.isFinite(raw) && raw > 0 ? Math.min(raw, MAX_LIMIT) : DEFAULT_LIMIT;

	try {
		const reading = await market(limit);
		// Half the collection cadence, so a CDN cannot hold a snapshot past the
		// point where a newer one exists.
		return ok(reading satisfies ApiMarketSocial, { maxAge: 1800, swr: 3600 });
	} catch (e) {
		return failed(e);
	}
};
