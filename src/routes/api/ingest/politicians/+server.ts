/**
 * `POST /api/ingest/politicians` — read the House's new periodic transaction
 * reports into the store.
 *
 * The fourth write endpoint in the market half of this app, built as the
 * other three are (`/api/ingest/social`, `/api/ingest/news`,
 * `/api/ingest/intraday`): Cloud Scheduler calls it twice a day
 * (`deploy/collect-politicians.sh`) with the shared secret in
 * `x-ingest-token`. Same token, same constant-time check, same refusal in
 * production when it is unset — `server/history/config.ts` has the
 * reasoning, and it applies unchanged: the worst a stranger could do is make
 * us read public filings we would read anyway and write the same documents.
 *
 * Each run reads at most forty PDFs, so the six-month backfill is this route
 * called until the report's `backlog` is zero. `?limit=10` reads fewer, for a
 * run by hand; anything but an integer from 1 to 40 is rejected, not clamped.
 *
 * The answer is the run's report — the indexes, what was read, on paper,
 * partial, missing, failed, the unmatched filers and unlinked tickers, the
 * writes, the largest document — for the scheduler's log. A failure keeps
 * its upstream's status. Never cached: it describes one run, not a resource.
 */

import { json } from '@sveltejs/kit';
import { READS_PER_RUN } from '$lib/domain/congressArchive';
import { ingest } from '$lib/server/congressIngest';
import { ingestAllowed } from '$lib/server/history/config';
import { failed, notFound } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

const HEADER = 'x-ingest-token';

const denied = () =>
	json({ error: 'not authorised' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });

export const POST: RequestHandler = async ({ request, url }) => {
	if (!ingestAllowed(request.headers.get(HEADER))) return denied();

	const raw = url.searchParams.get('limit');
	if (raw !== null && !(/^[1-9]\d?$/.test(raw) && Number(raw) <= READS_PER_RUN)) return notFound(`limit ${raw}`);

	try {
		const report = await ingest(raw === null ? {} : { limit: Number(raw) });
		return json(report, { headers: { 'Cache-Control': 'no-store' } });
	} catch (e) {
		return failed(e);
	}
};
