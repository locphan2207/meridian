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

import type { Handle, ResolveOptions, ServerInit } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { accounts } from '$lib/server/accounts/drivers';
import { readSessionCookie } from '$lib/server/accounts/session';
import { BEACON_MARKER, beaconTag } from '$lib/server/beacon';
import { posterAllowed, posterTokenConfigured } from '$lib/server/billing/poster';
import { start as startPriceStore } from '$lib/server/prices';
import { start as startColumnWarmer } from '$lib/server/screen';
import { loadTargets, start as startScrapeSchedule } from '$lib/server/scrape';
import { start as loadShortFloat } from '$lib/server/shortFloat';

/**
 * Once at boot: the price store's sweeps (`$lib/server/prices.ts`), the
 * screener's column warmer (`$lib/server/screen.ts`) and the daily scrape's
 * schedule (`$lib/server/scrape.ts`) — after the scrape's targets file is
 * validated whole, which throws on a malformed file so a bad list fails the
 * release rather than a target silently going unread — and the first load of
 * the last finviz run into memory (`$lib/server/shortFloat.ts`).
 */
export const init: ServerInit = async () => {
	loadTargets();
	// Resolves POSTER_TOKEN once, so one under 32 characters is logged at start
	// rather than on the poster's first request.
	posterTokenConfigured();
	startPriceStore();
	startColumnWarmer();
	startScrapeSchedule();
	loadShortFloat();
};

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
 * The page shell's analytics beacon — see `$lib/server/beacon.ts`. Resolved on
 * the first page served rather than at import, so the build never reads the
 * environment, and cached after: the VM restarts the app when it changes.
 */
let beacon: string | undefined;

const page: ResolveOptions = {
	transformPageChunk: ({ html }) => {
		beacon ??= beaconTag(env.CF_BEACON_TOKEN, (m) => console.warn(`[meridian] ${m}`));
		return html.replace(BEACON_MARKER, beacon);
	}
};

export const handle: Handle = async ({ event, resolve }) => {
	// The X poster's token, beside the session, so no route can forget it
	// (`design/plus.md` §3). One line a request it entitles: the path, never
	// the token.
	event.locals.poster = posterAllowed(event.request);
	if (event.locals.poster && event.url.pathname.startsWith('/api/')) {
		console.log(`[meridian] poster token entitles GET ${event.url.pathname}`);
	}

	const cookie = readSessionCookie(event.cookies);

	if (!cookie) {
		event.locals.session = null;
		return resolve(event, page);
	}

	const write =
		MUTATIONS.has(event.request.method) && GUARDED.some((prefix) => event.url.pathname.startsWith(prefix));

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

	return resolve(event, page);
};
