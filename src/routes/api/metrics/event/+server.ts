/**
 * `POST /api/metrics/event` — batched, rate-limited client product metrics ingest.
 *
 * Accepts `{ events: ApiMetricEvent[] }` (up to 50 allow-listed client events),
 * rejects malformed payloads and server-only event names with `400`, enforces
 * same-origin in production (`403`) and per-IP fixed-window throttling (`429`),
 * silently skips excluded owner/poster traffic (`204`), and buffers everything
 * else in memory with `Cache-Control: private, no-store`.
 */

import { json } from '@sveltejs/kit';
import { parseMetricBatch } from '$lib/domain/metrics';
import {
	checkMetricsRateLimit,
	isExcludedRequest,
	metricsConfig,
	recordActiveUser,
	recordEvent,
	recordVisitor
} from '$lib/server/metrics';
import type { RequestHandler } from './$types';

export const prerender = false;

const NO_STORE = { 'Cache-Control': 'private, no-store' } as const;

/** 50 allow-listed events + optional 10-char tickers is at most ~3 KB; 32 KB rejects abuse cheaply. */
const MAX_BODY_BYTES = 32_768;

function originOf(raw: string | undefined): string | null {
	if (!raw) return null;
	try {
		return new URL(raw).origin;
	} catch {
		return null;
	}
}

function isSameOrigin(request: Request, url: URL): boolean {
	const secFetchSite = request.headers.get('sec-fetch-site');
	if (secFetchSite !== null && secFetchSite.trim().toLowerCase() !== 'same-origin') {
		return false;
	}

	const rawOrigin = request.headers.get('origin');
	if (rawOrigin !== null) {
		const presented = originOf(rawOrigin);
		if (!presented) return false;
		const allowed = new Set<string>([url.origin]);
		const configured = originOf(process.env.SITE_URL?.trim());
		if (configured) allowed.add(configured);
		if (!allowed.has(presented)) return false;
	}

	return true;
}

function clientIp(event: Parameters<RequestHandler>[0]): string {
	try {
		return event.getClientAddress() || 'unknown';
	} catch {
		return 'unknown';
	}
}

export const POST: RequestHandler = async (event) => {
	if (metricsConfig().production && !isSameOrigin(event.request, event.url)) {
		return json({ error: 'Cross-origin metrics request rejected' }, { status: 403, headers: NO_STORE });
	}

	const ip = clientIp(event);
	const rate = checkMetricsRateLimit(ip);
	if (!rate.allowed) {
		return json(
			{ error: 'Too many requests' },
			{
				status: 429,
				headers: {
					...NO_STORE,
					'Retry-After': String(rate.retryAfterSeconds)
				}
			}
		);
	}

	let parsed: unknown;
	try {
		// Read as text so both `application/json` fetch and `text/plain` sendBeacon work.
		const text = await event.request.text();
		if (text.length > MAX_BODY_BYTES) {
			return json({ error: 'Request body too large' }, { status: 400, headers: NO_STORE });
		}
		parsed = JSON.parse(text);
	} catch {
		return json({ error: 'Malformed JSON body' }, { status: 400, headers: NO_STORE });
	}

	const batch = parseMetricBatch(parsed);
	if (!batch.ok) {
		return json({ error: batch.error }, { status: 400, headers: NO_STORE });
	}

	if (isExcludedRequest(event.locals)) {
		return new Response(null, { status: 204, headers: NO_STORE });
	}

	for (const item of batch.events) {
		recordEvent(item.name, item.symbol ? { symbol: item.symbol } : undefined);
	}

	const userAgent = event.request.headers.get('user-agent') ?? '';
	recordVisitor(ip, userAgent);

	if (event.locals.session?.uid) {
		recordActiveUser(event.locals.session.uid);
	}

	return new Response(null, { status: 204, headers: NO_STORE });
};
