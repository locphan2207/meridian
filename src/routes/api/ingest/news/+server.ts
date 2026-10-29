/**
 * `POST /api/ingest/news` — read GDELT's new 15-minute files into the store.
 *
 * The second write endpoint in the market half of this app, and built the
 * same way as the first (`/api/ingest/social`): Cloud Scheduler calls it, every
 * fifteen minutes (`deploy/collect-news.sh`), with the shared secret in
 * `x-ingest-token`. Same token, same constant-time check, same refusal in
 * production when it is unset — the reasoning is in `server/history/config.ts`
 * and applies unchanged: the worst a stranger could do is make us read a
 * public file again and merge items we already hold.
 *
 * The answer is the run's report — slots read, the one it is waiting on, gaps,
 * what was kept and tagged — for the scheduler's log and for a person running
 * it by hand. Never cached: it describes one run, not a resource.
 */

import { json } from '@sveltejs/kit';
import { ingestAllowed } from '$lib/server/history/config';
import { ingest } from '$lib/server/news';
import { failed } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

const HEADER = 'x-ingest-token';

const denied = () =>
	json({ error: 'not authorised' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });

export const POST: RequestHandler = async ({ request }) => {
	if (!ingestAllowed(request.headers.get(HEADER))) return denied();

	try {
		return json(await ingest(), { headers: { 'Cache-Control': 'no-store' } });
	} catch (e) {
		return failed(e);
	}
};
