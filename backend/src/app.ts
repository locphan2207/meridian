/**
 * The service as one function: `Request` in, `Response` out.
 *
 * Nothing here touches a socket. `main.ts` bridges Node's http server onto this
 * and the tests call it directly, which is what makes the whole HTTP surface —
 * cookies, statuses, CORS, the error bodies — testable in-process with no port
 * to allocate and nothing to tear down.
 *
 * The routing table is also the documentation. Eighteen routes, four groups,
 * and every one of them starts by asking `requireUser` except the four that
 * cannot: health, signup and login (which create the session) and the preflight
 * that precedes them.
 */

import type { DatabaseSync } from 'node:sqlite';
import type { Config } from './config.ts';
import type { ClientInfo, Ctx } from './http/context.ts';
import { assertSameOrigin, corsHeaders, preflight } from './http/cors.ts';
import { RateLimiter } from './http/rate-limit.ts';
import { errorResponse, json } from './http/respond.ts';
import { Router } from './http/router.ts';
import * as auth from './routes/auth.ts';
import * as profile from './routes/profile.ts';
import * as watchlist from './routes/watchlist.ts';

export interface App {
	handle(request: Request, client?: Partial<ClientInfo>): Promise<Response>;
	db: DatabaseSync;
	config: Config;
}

export function buildRouter(): Router {
	const router = new Router();

	// Liveness. No account, no database read — a health check that touches
	// storage reports on storage, and this one is asked "is the process up".
	router.get('/api/health', () => json({ ok: true }));

	router.post('/api/auth/signup', auth.signup);
	router.post('/api/auth/login', auth.login);
	router.post('/api/auth/logout', auth.logout);
	router.post('/api/auth/logout-all', auth.logoutEverywhere);
	router.get('/api/auth/sessions', auth.sessions);
	router.delete('/api/auth/sessions/:id', auth.revoke);

	router.get('/api/me', profile.me);
	router.patch('/api/profile', profile.patchProfile);
	router.put('/api/password', profile.changePassword);
	router.delete('/api/account', profile.deleteAccount);

	router.get('/api/settings', profile.getUserSettings);
	router.patch('/api/settings', profile.patchSettings);

	router.get('/api/watchlist', watchlist.list);
	router.put('/api/watchlist', watchlist.replace);
	router.post('/api/watchlist', watchlist.add);
	router.delete('/api/watchlist/:symbol', watchlist.remove);

	return router;
}

export function createApp(db: DatabaseSync, config: Config, now: () => number = Date.now): App {
	const router = buildRouter();
	const limiter = new RateLimiter(now);

	async function handle(request: Request, client: Partial<ClientInfo> = {}): Promise<Response> {
		const url = new URL(request.url);
		const origin = request.headers.get('origin');
		const extraHeaders = corsHeaders(config, origin);

		// The preflight has to be answered before anything else looks at the
		// request: it carries no cookie, no body and no credentials by design.
		if (request.method === 'OPTIONS') return preflight(config, request);

		try {
			// The CSRF boundary, applied once for every write rather than per
			// route. A handler cannot forget it, and it covers the two writes that
			// have no session to guard yet — signup and login, where the attack is
			// logging a victim into an account that is not theirs.
			assertSameOrigin(config, request);

			const { handler, params } = router.match(request.method, url.pathname);

			const ctx: Ctx = {
				request,
				url,
				params,
				client: { ip: client.ip ?? 'unknown', userAgent: client.userAgent ?? '' },
				db,
				config,
				limiter
			};

			return withHeaders(await handler(ctx), extraHeaders);
		} catch (e) {
			// One place decides what a thrown thing looks like on the wire. An
			// unexpected error is logged here — where the stack still exists — and
			// becomes a bare 500 to the caller.
			if (!isExpected(e)) console.error('[meridian] unhandled', e);
			return withHeaders(errorResponse(e), extraHeaders);
		}
	}

	return { handle, db, config };
}

/**
 * Merges the CORS headers onto a response.
 *
 * A `Response`'s headers are immutable once constructed, so this rebuilds
 * rather than mutates. The body is passed straight through — it is a stream
 * reference, not a copy, so nothing is re-read.
 */
function withHeaders(response: Response, extra: Record<string, string>): Response {
	if (!Object.keys(extra).length) return response;

	const headers = new Headers(response.headers);
	for (const [key, value] of Object.entries(extra)) headers.set(key, value);

	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers
	});
}

/** Whether the throw was one of ours — an `HttpError` — rather than a surprise. */
function isExpected(error: unknown): boolean {
	return error instanceof Error && error.name === 'HttpError';
}
