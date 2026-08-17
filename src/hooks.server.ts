/**
 * Who is making this request.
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
 */

import type { Handle } from '@sveltejs/kit';
import { accounts } from '$lib/server/accounts/drivers';
import { readSessionCookie } from '$lib/server/accounts/session';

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

export const handle: Handle = async ({ event, resolve }) => {
	const cookie = readSessionCookie(event.cookies);

	if (!cookie) {
		event.locals.session = null;
		return resolve(event);
	}

	const write =
		MUTATIONS.has(event.request.method) &&
		GUARDED.some((prefix) => event.url.pathname.startsWith(prefix));

	try {
		event.locals.session = await accounts().identity.verifySession(cookie, write);
	} catch (e) {
		// The drivers already return `null` for every "this cookie is not valid"
		// case, so reaching here means the *identity service* failed — a network
		// fault, or credentials the process cannot load. Signing everyone out is
		// the right answer to that, and it must not take the market routes down
		// with it, which is why this is caught rather than thrown.
		console.error('[meridian] session verification failed', e);
		event.locals.session = null;
	}

	return resolve(event);
};
