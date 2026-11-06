/**
 * `POST /api/ingest/scrape` — the daily scrape: every target in
 * `scrape/targets.json`, read once and stored as `scrapeRuns/{YYYY-MM-DD}`.
 *
 * The fifth write endpoint in the market half of this app, built as the
 * others are (`/api/ingest/news`, `/api/ingest/intraday`): Cloud Scheduler
 * calls it daily at 06:20 New York time (`deploy/collect-scrape.sh`) with the
 * shared secret in `x-ingest-token`. Same token, same constant-time check,
 * same refusal in production when it is unset (`server/history/config.ts`).
 * It takes no body and no query: the targets file is the only thing that
 * names a URL, so a caller holding the token can make the run happen again
 * and nothing else.
 *
 * The answer is the run's report — the date, how many targets, which failed
 * and why — for the scheduler's log. A target that failed is a stored result,
 * not a failed run; only a store that refused the write is, and answers 500.
 * Never cached: it describes one run, not a resource.
 */

import { json } from '@sveltejs/kit';
import { ingestAllowed } from '$lib/server/history/config';
import { runScrape } from '$lib/server/scrape';
import { failed } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

const HEADER = 'x-ingest-token';

const denied = () =>
	json({ error: 'not authorised' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });

export const POST: RequestHandler = async ({ request }) => {
	if (!ingestAllowed(request.headers.get(HEADER))) return denied();

	try {
		return json(await runScrape(), { headers: { 'Cache-Control': 'no-store' } });
	} catch (e) {
		return failed(e);
	}
};
