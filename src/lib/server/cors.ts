/**
 * Letting a browser on another origin read `/api/*`, and only the ones named.
 *
 * Meridian's own deployments serve the pages and the API from one origin, where
 * this file does nothing at all: `ALLOWED_ORIGINS` is unset, no response gains a
 * header, and same-origin requests never needed permission in the first place.
 *
 * It exists for the GitHub Pages deployment, which cannot be single-origin.
 * Pages serves files and runs nothing, so the SPA sits on `github.io` while the
 * API sits wherever `deploy/` put it — and a browser will not let the page read
 * a cross-origin response unless that response says it may. See
 * `deploy/pages/README.md`.
 *
 * ## Named origins, never `*`
 *
 * `Access-Control-Allow-Origin: *` is invalid the moment credentials are
 * involved — a browser rejects the pair outright, so the session cookie would
 * stop working rather than the wildcard being merely sloppy. The header
 * therefore echoes one allowlisted origin, and an origin that is not on the
 * list gets no header and no answer it can read.
 *
 * This is also the whole of the paywall's protection cross-origin: `/api/chain`
 * gates on the session, and the session rides a cookie that only an allowlisted
 * origin can cause to be *read*.
 *
 * ## `Vary: Origin` is not optional here
 *
 * The market routes answer `public, max-age=…`, so a CDN may hold them. A
 * cached response carrying `Access-Control-Allow-Origin: https://a.example`
 * served to a page on `https://b.example` is either a broken app or a leak,
 * depending on which way the mistake falls. `Vary: Origin` is what makes the
 * origin part of the cache key, and it is set on every `/api` response while an
 * allowlist is configured — including the ones that get no `Allow-Origin`,
 * because those are exactly the responses that must not be reused for an origin
 * that would have got one.
 *
 * ## What still stops a cross-site forgery
 *
 * A cross-site deployment costs the session cookie its `SameSite=Lax` (see
 * `accounts/session.ts`), so it is worth naming what replaces it.
 *
 * A request a browser will send cross-site *without asking first* is limited to
 * the CORS-simple content types — `application/x-www-form-urlencoded`,
 * `multipart/form-data` and `text/plain`. SvelteKit refuses all three on
 * `POST`, `PUT`, `PATCH` and `DELETE` from a foreign origin, and that check is
 * on by default and left on. Every route here reads `request.json()`, so
 * `application/json` is the only content type that works — and a JSON request
 * is never simple, so it is preflighted, and the preflight is answered against
 * the allowlist below before the real request is ever made.
 */

import type { RequestEvent } from '@sveltejs/kit';

/** Methods the private routes actually use; `/api/me` is the widest of them. */
const METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';

/**
 * `Content-Type` and nothing else, because that is all the client sends.
 *
 * Echoing `Access-Control-Request-Headers` would be easier and would also be a
 * promise to accept anything asked for. The browser only sends what
 * `data/account.ts` sets, and that is one header.
 */
const HEADERS = 'Content-Type';

/** A day. The preflight for a request the terminal makes constantly. */
const MAX_AGE = '86400';

let cached: Set<string> | undefined;

/**
 * The configured origins, parsed once.
 *
 * Each entry is normalised through `URL` so that a trailing slash or a
 * `:443` — both of which people write and neither of which appears in an
 * `Origin` header — cannot silently produce an allowlist that matches nothing.
 * A malformed entry throws rather than being dropped: an allowlist that quietly
 * lost a line is a deployment where sign-in fails for reasons nobody can see.
 */
function allowlist(): Set<string> {
	if (cached) return cached;

	const raw = process.env.ALLOWED_ORIGINS?.trim() ?? '';
	const origins = raw
		.split(',')
		.map((entry) => entry.trim())
		.filter(Boolean)
		.map((entry) => {
			let url: URL;
			try {
				url = new URL(entry);
			} catch {
				throw new Error(`ALLOWED_ORIGINS contains something that is not a URL: ${entry}`);
			}
			return url.origin;
		});

	cached = new Set(origins);
	return cached;
}

/** Test seam: forgets the parsed allowlist so a suite can vary the environment. */
export function resetCors(): void {
	cached = undefined;
}

/** Whether this deployment serves its API to any origin but its own. */
export function corsConfigured(): boolean {
	return allowlist().size > 0;
}

/**
 * The headers this request has earned, or `null` if it is not a CORS request
 * this deployment answers.
 *
 * A request with no `Origin` is same-origin or is not a browser at all — the
 * Stripe webhook and `deploy/collect.sh` are both in that group — and gets
 * nothing, which is correct: it never needed permission.
 */
function allowFor(event: RequestEvent): Record<string, string> | null {
	const origin = event.request.headers.get('origin');
	if (!origin || !allowlist().has(origin)) return null;

	return {
		'Access-Control-Allow-Origin': origin,
		'Access-Control-Allow-Credentials': 'true'
	};
}

/**
 * The preflight answer, or `null` when this is not a preflight to answer.
 *
 * A rejected preflight is deliberately a plain 204 with no allow headers rather
 * than a 403. There is nothing to tell the caller — the browser is the one
 * reading this, and the absence of the headers is the entire message.
 */
export function preflight(event: RequestEvent): Response | null {
	if (event.request.method !== 'OPTIONS') return null;
	if (!event.request.headers.has('access-control-request-method')) return null;

	const headers = new Headers({
		Vary: 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers',
		'Cache-Control': 'no-store'
	});

	const allow = allowFor(event);
	if (allow) {
		for (const [name, value] of Object.entries(allow)) headers.set(name, value);
		headers.set('Access-Control-Allow-Methods', METHODS);
		headers.set('Access-Control-Allow-Headers', HEADERS);
		headers.set('Access-Control-Max-Age', MAX_AGE);
	}

	return new Response(null, { status: 204, headers });
}

/**
 * Marks a real response as readable by an allowlisted origin.
 *
 * Mutates rather than rebuilds because a `Response` body may be a stream, and
 * copying one to attach two headers is a way to lose the streaming for nothing.
 */
export function allowOrigin(event: RequestEvent, response: Response): Response {
	response.headers.append('Vary', 'Origin');

	const allow = allowFor(event);
	if (allow) {
		for (const [name, value] of Object.entries(allow)) response.headers.set(name, value);
	}

	return response;
}
