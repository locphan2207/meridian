/**
 * `POST /api/ingest/social` — collect one hour of chatter.
 *
 * The only write endpoint in the market half of this app, and the only route
 * anywhere outside `api/auth` and `api/me` that changes stored state. Cloud
 * Scheduler calls it hourly; see `deploy/collect.sh`.
 *
 * ## Why an endpoint rather than a worker
 *
 * `deploy/warm.sh` established the pattern: Cloud Scheduler pointed at an HTTP
 * path, no second process, no queue, no container to keep alive. The same
 * reasoning applies here with one addition — the collection has to run *inside*
 * a process that already holds the upstream cache and the Firestore client, and
 * a request handler is exactly that process.
 *
 * ## POST, and guarded
 *
 * The warmers are GETs against public read routes and need no protection
 * because they change nothing. This changes something, on a service that is
 * deliberately `--allow-unauthenticated` because it serves a public terminal.
 * So it checks the caller itself: a shared secret in `INGEST_TOKEN`, compared
 * in constant time, required in production and absent-means-open only on a
 * developer's machine. The full reasoning, including why this rather than OIDC
 * validation, is in `server/history/config.ts`.
 *
 * A 401 here is deliberately terse and uncached. It says nothing about whether
 * a token was configured, because that is not information a stranger needs.
 */

import { json } from '@sveltejs/kit';
import { ingestAllowed } from '$lib/server/history/config';
import { failed } from '$lib/server/respond';
import { ingest } from '$lib/server/social';
import type { RequestHandler } from './$types';

export const prerender = false;

/** Cloud Scheduler sends this; any other caller has to know the secret too. */
const HEADER = 'x-ingest-token';

const denied = () =>
	json({ error: 'not authorised' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });

export const POST: RequestHandler = async ({ request }) => {
	if (!ingestAllowed(request.headers.get(HEADER))) return denied();

	try {
		const result = await ingest();

		// The result is a report for whoever triggered it — the scheduler logs it,
		// and a human running it by hand wants to see what landed. Never cached:
		// it describes one run, not a resource.
		return json(result, { headers: { 'Cache-Control': 'no-store' } });
	} catch (e) {
		return failed(e);
	}
};
