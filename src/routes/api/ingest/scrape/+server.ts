/**
 * `POST /api/ingest/scrape` — start the daily scrape by hand.
 *
 * The server runs it itself every morning (`server/scrape.ts` `start`); this
 * is the manual trigger, guarded as the other ingest routes are: the shared
 * secret in `x-ingest-token`, the same constant-time check, the same refusal
 * in production when it is unset (`server/history/config.ts`). It takes no
 * body and no query — the targets file is the only thing that names a URL —
 * so holding the token can make the run happen again and nothing else.
 *
 * A run over every listing is about ninety minutes, so it is started in the
 * background: **202** with when it started, or **409** while a run is already
 * going (the schedule's or an earlier request's). The run's progress and its
 * end are in the server's log. Never cached.
 */

import { json } from '@sveltejs/kit';
import { ingestAllowed } from '$lib/server/history/config';
import { current, startScrape } from '$lib/server/scrape';
import type { RequestHandler } from './$types';

export const prerender = false;

const HEADER = 'x-ingest-token';
const NO_STORE = { 'Cache-Control': 'no-store' };

export const POST: RequestHandler = async ({ request }) => {
	if (!ingestAllowed(request.headers.get(HEADER))) {
		return json({ error: 'not authorised' }, { status: 401, headers: NO_STORE });
	}

	const started = startScrape();
	if (!started) {
		return json(
			{ error: 'a scrape is already running', startedAt: current()?.startedAt, status: 409 },
			{ status: 409, headers: NO_STORE }
		);
	}
	return json({ started: true, startedAt: started.startedAt }, { status: 202, headers: NO_STORE });
};
