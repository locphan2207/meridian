/**
 * `POST /api/auth/signout` — clear the cookie, and optionally revoke everything.
 *
 * `{ "everywhere": true }` revokes every session the account has, which is the
 * "someone else may know my password" button. Without it this signs out one
 * browser.
 *
 * A `POST` rather than a `GET` because it changes state, and `SameSite=Lax`
 * would send the cookie on a cross-site top-level `GET` — a link on another
 * site could otherwise sign someone out.
 */

import { accountFailure, callerOf, signOut } from '$lib/server/accounts';
import { PREVIEW_COOKIE } from '$lib/domain/plusPreview';
import { clearView } from '$lib/server/billing/preview';
import { recordServerEvent } from '$lib/server/metrics';
import type { RequestHandler } from './$types';

export const prerender = false;

export const POST: RequestHandler = async (event) => {
	try {
		// The body is optional here, so an empty one is not an error.
		const everywhere = await event.request
			.json()
			.then((body: unknown) => (body as { everywhere?: unknown })?.everywhere === true)
			.catch(() => false);

		await signOut(callerOf(event), event.locals.session, everywhere);
		// The owner's preview state goes with the session; only a browser that
		// had one is sent the deletion.
		if (event.cookies.get(PREVIEW_COOKIE) !== undefined) clearView(event.cookies, event.url);
		if (event.locals.session) {
			recordServerEvent(event.locals, 'auth.signout');
		}
		return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store, private' } });
	} catch (e) {
		return accountFailure(e);
	}
};
