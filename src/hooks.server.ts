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
import { headFor, rewriteHead } from '$lib/domain/pageHead';
import { heldName } from '$lib/server/sources/nasdaq';
import { BILLING_OFF_HREF } from '$lib/domain/plusPlans';
import { posterAllowed, posterTokenConfigured } from '$lib/server/billing/poster';
import { previewFor, previewList } from '$lib/server/billing/preview';
import { plusTerms } from '$lib/server/billing/terms';
import { start as startPriceStore } from '$lib/server/prices';
import { start as startColumnWarmer } from '$lib/server/screen';
import { loadTargets, start as startScrapeSchedule } from '$lib/server/scrape';
import { start as loadShortFloat } from '$lib/server/shortFloat';
import { recordActiveSession, startMetrics } from '$lib/server/metrics';
import { startDigestSchedule } from '$lib/server/metrics/digest';
import { startJobs } from '$lib/server/jobs';

/**
 * Once at boot: the price store's sweeps (`$lib/server/prices.ts`), the
 * screener's column warmer (`$lib/server/screen.ts`), the daily scrape's
 * schedule (`$lib/server/scrape.ts`) — after the scrape's targets file is
 * validated whole, which throws on a malformed file so a bad list fails the
 * release rather than a target silently going unread — the first load of
 * the last finviz run into memory (`$lib/server/shortFloat.ts`), the daily
 * product metrics flush loop and 08:00 PT email digest schedule
 * (`$lib/server/metrics`), and the in-process market warmers and collectors
 * (`$lib/server/jobs.ts`).
 */
export const init: ServerInit = async () => {
	keepUpOnUnhandledRejection();
	loadTargets();
	// Resolves POSTER_TOKEN once, so one under 32 characters is logged at start
	// rather than on the poster's first request.
	posterTokenConfigured();
	// Parses PLUS_PREVIEW once and logs how many addresses it names, never which.
	previewList();
	startPriceStore();
	startColumnWarmer();
	startScrapeSchedule();
	loadShortFloat();
	startMetrics();
	startDigestSchedule();
	startJobs();
};

/**
 * The last resort for a rejection nobody listened to: one log line, with its
 * stack, and the process stays up. Node's default is to exit, and here that
 * cost a restart — the price store's two-minute refill, the column warmer's
 * pass and any scrape run in progress — for what is, in this server, always
 * an upstream read nobody awaited: `profile.ts` started Nasdaq's read and
 * awaited the SEC's first, and a refusal from the cooling gate rejected in
 * between. That was fixed where it was made; this listener is not the fix and
 * must not become one. Each line names a bug to fix the same way, which is why
 * it carries the stack. Vitest never runs `init`, so a test still fails on
 * one. Rejections only: a thrown exception can leave state half-written, and
 * still ends the process.
 */
function keepUpOnUnhandledRejection(): void {
	const key = Symbol.for('meridian.unhandledRejection');
	const flags = globalThis as unknown as Record<symbol, true | undefined>;
	// `init` can run again when the dev server reloads this file.
	if (flags[key]) return;
	flags[key] = true;
	process.on('unhandledRejection', (reason) => {
		const text = reason instanceof Error ? (reason.stack ?? reason.message) : String(reason);
		console.error(`[unhandled] a rejection nobody listened to — a bug to fix where it was made: ${text}`);
	});
}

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

/**
 * The page shell for one request: the beacon, and the head's unfurl tags for
 * this path (`domain/pageHead.ts`, #424) — from the path and the roster the
 * process already holds (`heldName`), synchronously. A crawler never runs the
 * bundle, so this is the only place a link's card can be per page; and it
 * must never wait on, or spend, an upstream.
 */
function page(pathname: string): ResolveOptions {
	return {
		transformPageChunk: ({ html }) => {
			beacon ??= beaconTag(env.CF_BEACON_TOKEN, (m) => console.warn(`[meridian] ${m}`));
			return rewriteHead(html, headFor(pathname, heldName)).replace(BEACON_MARKER, beacon);
		}
	};
}

export const handle: Handle = async ({ event, resolve }) => {
	// The X poster's token, beside the session, so no route can forget it
	// (`design/plus.md` §3). One line a request it entitles: the path, never
	// the token.
	event.locals.poster = posterAllowed(event.request);
	if (event.locals.poster && event.url.pathname.startsWith('/api/')) {
		console.log(`[meridian] poster token entitles GET ${event.url.pathname}`);
	}

	const cookie = readSessionCookie(event.cookies);
	event.locals.session = cookie ? await verified(cookie, event) : null;

	// The owner's preview of Plus (`PLUS_PREVIEW`, `billing/preview.ts`). For
	// everyone it does not name this sets `null` and touches nothing. Visitor
	// answers the account as a signed-out reader: no session past this line,
	// the grant kept so the "View as" control can still be reached.
	event.locals.preview = await previewFor(event.locals.session, event.cookies, event.url);
	if (event.locals.preview && event.locals.session) {
		event.locals.session =
			event.locals.preview.view.as === 'visitor' ? null : { ...event.locals.session, preview: event.locals.preview.view };
	}

	recordActiveSession(event.locals);

	// Direct hits to `/plus` when billing is off (#456). Because `+layout.ts`
	// sets `ssr = false`, SvelteKit does not run `+page.server.ts` on the initial
	// document request — it serves the blank SPA shell with 200 and defers the
	// load to `/plus/__data.json`. Redirecting here returns a real HTTP 302
	// before any HTML is sent; `+page.server.ts` covers client-side navigation.
	const method = event.request.method;
	if ((method === 'GET' || method === 'HEAD') && (event.url.pathname === '/plus' || event.url.pathname === '/plus/')) {
		const terms = await plusTerms(Date.now(), event.locals.preview?.view);
		if (!terms.billable) {
			return new Response(null, {
				status: 302,
				headers: {
					location: BILLING_OFF_HREF,
					'cache-control': 'private, no-store'
				}
			});
		}
	}

	const response = await resolve(event, page(event.url.pathname));
	if (event.locals.preview && (event.url.pathname === '/plus' || event.url.pathname === '/plus/')) {
		response.headers.set('cache-control', 'private, no-store');
	}
	return response;
};

async function verified(cookie: string, event: Parameters<Handle>[0]['event']) {
	const write =
		MUTATIONS.has(event.request.method) && GUARDED.some((prefix) => event.url.pathname.startsWith(prefix));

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
