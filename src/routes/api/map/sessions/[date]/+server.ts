/**
 * `GET /api/map/sessions/2026-11-05` — one stored session as the map's
 * frames (`ApiMapReplay`, `server/mapReplay.ts`).
 *
 * A date that is not `YYYY-MM-DD` is a 404; so is a well-formed date with no
 * replayable session stored (a holiday, expired, never collected, stored
 * without bases), in our words. A store that does not answer is a 502 in its
 * own. The edge holds a body five minutes, shorter than the server's ten.
 */

import { json } from '@sveltejs/kit';
import type { ApiMapReplay } from '$lib/data/api';
import { isSessionDate } from '$lib/domain/mapReplay';
import { EDGE_MAX_AGE, MissingSession, replay } from '$lib/server/mapReplay';
import { failed, notFound, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ params }) => {
	const date = params.date ?? '';
	if (!isSessionDate(date)) return notFound(date ? `session ${date}` : 'session');

	try {
		return ok((await replay(date)) satisfies ApiMapReplay, { maxAge: EDGE_MAX_AGE, swr: 600 });
	} catch (e) {
		if (e instanceof MissingSession) {
			return json({ error: e.message }, { status: 404, headers: { 'Cache-Control': 'public, max-age=60' } });
		}
		return failed(e);
	}
};
