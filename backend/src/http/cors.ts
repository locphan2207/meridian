/**
 * Cross-origin access, and the CSRF check that has to come with it.
 *
 * The app is served by Vite on one port and this service listens on another, so
 * every call the browser makes here is cross-origin and none of it works
 * without these headers. Two things follow from that, and they are the whole
 * file:
 *
 * **`Allow-Origin` is echoed, never `*`.** A wildcard and
 * `Allow-Credentials: true` are mutually exclusive by spec, and without
 * credentials the session cookie never leaves the browser. So the request's
 * origin is matched against the configured list and echoed back, with `Vary:
 * Origin` so a cache never serves one origin's response to another.
 *
 * **The same list is the CSRF boundary.** `SameSite=Lax` stops a cross-*site*
 * form post, but the app and this service are same-site by design, so Lax alone
 * would not stop a page on a sibling port. Every cookie-authenticated write is
 * therefore required to carry an `Origin` header from the allowed list. That
 * header cannot be forged by script, which is what makes it worth checking; a
 * request with no `Origin` at all is not a browser and is left to the session
 * token to authenticate.
 */

import type { Config } from '../config.ts';
import { forbidden } from './respond.ts';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

export function isAllowedOrigin(config: Config, origin: string | null): boolean {
	if (!origin) return false;
	return config.allowedOrigins.includes(origin.replace(/\/$/, ''));
}

/** Headers to merge into every response, plus the preflight answer. */
export function corsHeaders(config: Config, origin: string | null): Record<string, string> {
	const headers: Record<string, string> = { Vary: 'Origin' };
	if (isAllowedOrigin(config, origin)) {
		headers['Access-Control-Allow-Origin'] = origin as string;
		headers['Access-Control-Allow-Credentials'] = 'true';
	}
	return headers;
}

/** The `OPTIONS` answer. 204 with no body; the headers are the response. */
export function preflight(config: Config, request: Request): Response {
	const origin = request.headers.get('origin');
	if (!isAllowedOrigin(config, origin)) {
		// Answering 403 rather than 204-without-headers so a misconfigured
		// ALLOWED_ORIGINS shows up as a refusal in the network panel instead of
		// the browser's generic "blocked by CORS policy" with no server trace.
		return new Response(null, { status: 403, headers: { Vary: 'Origin' } });
	}

	return new Response(null, {
		status: 204,
		headers: {
			...corsHeaders(config, origin),
			'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
			'Access-Control-Allow-Headers': 'Content-Type, Authorization',
			'Access-Control-Max-Age': '600'
		}
	});
}

/**
 * Refuses a write that a browser sent from somewhere other than the app.
 *
 * Applied once in `app.ts` for every non-safe method, so no route can forget
 * it, and so it also covers signup and login — where the attack is not reading
 * anything but *logging a victim into an account that is not theirs*.
 *
 * A request with no `Origin` header at all passes: no browser sent it, and the
 * session token (or the absence of one) is doing the authenticating. Requiring
 * an origin from a CLI or a server would break every non-browser caller and
 * defend against nothing, since no cross-site page can set a header this
 * function would then have to trust.
 */
export function assertSameOrigin(config: Config, request: Request): void {
	if (SAFE.has(request.method)) return;

	const origin = request.headers.get('origin');
	if (!origin) {
		// No `Origin` on a state-changing request means no browser sent it. The
		// session token is doing the authenticating in that case, which is what a
		// server-to-server or CLI caller has.
		return;
	}

	if (!isAllowedOrigin(config, origin)) {
		throw forbidden('This request did not come from a recognised origin', 'bad_origin');
	}
}
