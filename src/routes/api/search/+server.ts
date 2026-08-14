/**
 * `GET /api/search?q=app` — listing lookup across every US ticker.
 *
 * Identity only. A lookup answers "what is this called", never "what is it
 * worth" — pricing the handful of rows about to render is a separate snapshot
 * call, because a search that priced every match would spend far more than the
 * results are worth.
 *
 * Queries under two characters never reach an upstream. They match thousands of
 * listings and rank meaninglessly, so the honest answer is nothing.
 */

import type { ApiMatch } from '$lib/data/api';
import { failed, ok } from '$lib/server/respond';
import { search } from '$lib/server/tape';
import type { RequestHandler } from './$types';

export const prerender = false;

const MIN_QUERY = 2;
const LIMIT = 12;

export const GET: RequestHandler = async ({ url }) => {
	const query = (url.searchParams.get('q') ?? '').trim();
	if (query.length < MIN_QUERY) return ok([] as ApiMatch[], { maxAge: 300 });

	try {
		const matches = await search(query, LIMIT);
		return ok(matches satisfies ApiMatch[], { maxAge: 300 });
	} catch (e) {
		return failed(e);
	}
};
