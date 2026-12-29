/**
 * `POST /api/ingest/metrics-digest` — manual / backstop trigger for the daily
 * product metrics email digest.
 *
 * Guarded by the shared `INGEST_TOKEN` in `x-ingest-token` (constant-time
 * comparison; fails shut in production when unset, matching every other
 * `/api/ingest/*` route).
 *
 * Query parameters:
 * - `?date=YYYY-MM-DD` — target Pacific Time day (defaults to yesterday PT;
 *   invalid format or impossible calendar dates are rejected with `404`).
 * - `?dryRun=1` (or `true`) — returns the formatted `summary`, `subject`,
 *   `text`, and `html` without sending email or stamping `emailedAt`. Works
 *   even when `METRICS_SMTP_USER` / `METRICS_SMTP_PASS` are unset.
 * - `?force=1` (or `true`) — re-sends even if `emailedAt` is already stamped.
 */

import { json } from '@sveltejs/kit';
import { isValidMetricsDay } from '$lib/domain/metricsDigest';
import { ingestAllowed } from '$lib/server/history/config';
import { runDailyDigest } from '$lib/server/metrics/digest';
import type { RequestHandler } from './$types';

export const prerender = false;

const HEADER = 'x-ingest-token';
const NO_STORE = { 'Cache-Control': 'no-store' } as const;

function parseFlag(raw: string | null): boolean {
	if (!raw) return false;
	const normalized = raw.trim().toLowerCase();
	return normalized === '1' || normalized === 'true';
}

export const POST: RequestHandler = async ({ request, url }) => {
	if (!ingestAllowed(request.headers.get(HEADER))) {
		return json({ error: 'not authorised' }, { status: 401, headers: NO_STORE });
	}

	let date: string | undefined;
	if (url.searchParams.has('date')) {
		const rawDate = url.searchParams.get('date');
		if (!isValidMetricsDay(rawDate)) {
			return json(
				{ error: 'invalid date: expected a valid YYYY-MM-DD calendar date' },
				{ status: 404, headers: NO_STORE }
			);
		}
		date = rawDate;
	}

	const dryRun = parseFlag(url.searchParams.get('dryRun'));
	const force = parseFlag(url.searchParams.get('force'));

	try {
		const result = await runDailyDigest({ date, dryRun, force });
		return json(result, { status: 200, headers: NO_STORE });
	} catch (e) {
		const message = e instanceof Error ? e.message : 'failed to send daily metrics digest';
		console.error(`[meridian] metrics digest route failed: ${message}`);
		return json({ error: message }, { status: 502, headers: NO_STORE });
	}
};
