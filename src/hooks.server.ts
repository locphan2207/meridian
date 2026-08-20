/**
 * Who is making this request, and whether their browser is allowed to read the
 * answer.
 *
 * Runs before every route, resolves the session cookie once, and puts the
 * result on `event.locals` so no handler has to think about cookies. A route
 * that needs an account reads `locals.session`; a route that does not ignores
 * it. There is no redirect here and no gate: the terminal is public by design —
 * the app is `ssr = false`, so a server-side gate could not be enforced anyway,
 * and the market data behind it is public.
 *
 * ## Why the verification is usually free
 *
 * `verifySessionCookie` without `checkRevoked` is a *local* signature check
 * against Google's cached public certificates. No network call, which is what
 * makes it affordable on every request — including the price poll that fires
 * every twenty seconds per open tab.
 *
 * `checkRevoked` costs one round trip to Identity Platform, so it is spent only
 * on writes under `/api/me`, where a revoked session actually matters and one
 * trip per mutation is nothing. The residual is stated rather than hidden: a
 * stolen cookie can *read* profile data until it expires or a write is
 * attempted.
 *
 * ## The CORS half, and when it is nothing at all
 *
 * With `ALLOWED_ORIGINS` unset — every deployment in `deploy/` — none of this
 * runs and no response gains a header. It is here for the one topology that
 * cannot be single-origin: a GitHub Pages build, where the SPA is on
 * `github.io` and the API is wherever it was deployed. `lib/server/cors.ts`
 * holds the reasoning, including what replaces `SameSite=Lax` once the cookie
 * has to be cross-site.
 */

import { building } from '$app/environment';
import type { Handle, RequestEvent, ServerInit } from '@sveltejs/kit';
import { accounts } from '$lib/server/accounts/drivers';
import { readSessionCookie } from '$lib/server/accounts/session';
import { allowOrigin, corsConfigured, preflight } from '$lib/server/cors';

const MUTATIONS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

/**
 * Prefixes whose writes are worth a revocation round trip.
 *
 * `/api/billing` joins `/api/me` because opening a checkout or a portal session
 * on a revoked cookie is worse than reading a profile on one: the portal is
 * where a card is changed and a subscription is cancelled. The webhook is a
 * `POST` under this prefix and carries no cookie at all, so it never reaches the
 * check — its authentication is the HMAC, not a session.
 */
const GUARDED = ['/api/me', '/api/billing'];

/**
 * Parse the allowlist at startup rather than on the first request.
 *
 * A malformed `ALLOWED_ORIGINS` throws either way; the difference is whether it
 * throws where a deploy will notice or on some visitor's sign-in. This is the
 * same argument the accounts layer makes about its in-memory driver, one size
 * smaller.
 */
export const init: ServerInit = () => {
	if (corsConfigured()) {
		console.info('[meridian] serving CORS to the origins in ALLOWED_ORIGINS');
	}
};

async function resolveSession(event: RequestEvent) {
	const cookie = readSessionCookie(event.cookies);
	if (!cookie) return null;

	const write =
		MUTATIONS.has(event.request.method) &&
		GUARDED.some((prefix) => event.url.pathname.startsWith(prefix));

	try {
		return await accounts().identity.verifySession(cookie, write);
	} catch (e) {
		// The drivers already return `null` for every "this cookie is not valid"
		// case, so reaching here means the *identity service* failed — a network
		// fault, or credentials the process cannot load. Signing everyone out is
		// the right answer to that, and it must not take the market routes down
		// with it, which is why this is caught rather than thrown.
		console.error('[meridian] session verification failed', e);
		return null;
	}
}

export const handle: Handle = async ({ event, resolve }) => {
	// There is no visitor during a build, and asking who this one is breaks the
	// Pages target outright.
	//
	// `BUILD_TARGET=pages` renders its SPA fallback by putting one synthetic
	// request through this very pipeline, in a build process where `NODE_ENV` is
	// `production` and no Identity Platform credentials exist — so merely
	// *reading* the cookie name resolves the accounts config, which is designed
	// to refuse exactly that combination. It is right to refuse it; a build is
	// not a deployment, and this is the line that says so.
	if (building) {
		event.locals.session = null;
		return resolve(event);
	}

	// Only `/api` is cross-origin readable. The pages are a different deployment
	// entirely in the split topology, and there is no base path on the build that
	// serves this, so a literal prefix is the whole test.
	const cors = corsConfigured() && event.url.pathname.startsWith('/api/');

	// Before anything else: a preflight carries no cookie, needs no session, and
	// would otherwise reach a route with no `OPTIONS` handler and collect a 405,
	// which a browser reads as "denied" for every request behind it.
	if (cors) {
		const answer = preflight(event);
		if (answer) return answer;
	}

	event.locals.session = await resolveSession(event);

	const response = await resolve(event);
	return cors ? allowOrigin(event, response) : response;
};
