/**
 * `POST /api/ingest/intraday` — store the session Nasdaq's chart feed is
 * serving, once it has closed.
 *
 * The third write endpoint in the market half of this app, built as the other
 * two are (`/api/ingest/social`, `/api/ingest/news`): Cloud Scheduler calls it
 * after the close on trading days (`deploy/collect-intraday.sh`) with the
 * shared secret in `x-ingest-token`. Same token, same constant-time check,
 * same refusal in production when it is unset — `server/history/config.ts`
 * has the reasoning, and it applies unchanged: the worst a stranger could do
 * is make us read a public feed again and merge closes we already hold.
 *
 * `?limit=25` reads only the first names of the population, funds first —
 * for a run by hand. Anything but a positive integer is rejected, not
 * defaulted.
 *
 * The answer is the run's report — the session, the population, what was
 * stored and what was a gap, the document's size — for the scheduler's log.
 * A session still in progress is not a failure: the report says so and
 * nothing is written. A probe the feed refused is, and keeps its status.
 * Never cached: it describes one run, not a resource.
 */

import { json } from '@sveltejs/kit';
import { ingestAllowed } from '$lib/server/history/config';
import { ingest } from '$lib/server/intraday';
import { failed, notFound } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

const HEADER = 'x-ingest-token';

const denied = () =>
	json({ error: 'not authorised' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });

export const POST: RequestHandler = async ({ request, url }) => {
	if (!ingestAllowed(request.headers.get(HEADER))) return denied();

	const raw = url.searchParams.get('limit');
	if (raw !== null && !/^[1-9]\d{0,3}$/.test(raw)) return notFound(`limit ${raw}`);

	try {
		const report = await ingest(raw === null ? {} : { limit: Number(raw) });
		return json(report, { headers: { 'Cache-Control': 'no-store' } });
	} catch (e) {
		return failed(e);
	}
};
