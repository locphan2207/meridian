/**
 * `GET /api/map/sessions` — the stored sessions the market map can replay,
 * newest first (`ApiMapSessions`, `server/mapReplay.ts`).
 *
 * Read from the session documents `5D` already reads, held ten minutes on the
 * server; the edge holds the answer five, the shorter of the two. No sessions
 * is a 200 with an empty list and `durable` saying whether any will come; a
 * store that does not answer is a 502 in its own words.
 */

import type { ApiMapSessions } from '$lib/data/api';
import { EDGE_MAX_AGE, sessions } from '$lib/server/mapReplay';
import { failed, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async () => {
	try {
		return ok((await sessions()) satisfies ApiMapSessions, { maxAge: EDGE_MAX_AGE, swr: 600 });
	} catch (e) {
		return failed(e);
	}
};
