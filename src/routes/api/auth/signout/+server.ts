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
		return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store, private' } });
	} catch (e) {
		return accountFailure(e);
	}
};
