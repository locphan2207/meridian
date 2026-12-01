/**
 * `POST /api/me/email` `{ current?, email }` — send the change-email link (#328).
 *
 * 204 whether the new address is free or already has an account: the answer
 * is the same for both, so this form cannot be used to learn who has one. A
 * malformed address is a 422; a wrong current password, asked for once the
 * session's sign-in is ten minutes old, the sign-in form's 401. A write under
 * `/api/me`, so the hooks verified the cookie with `checkRevoked`.
 */

import { accountFailure, callerOf, readBody, requestEmailChange } from '$lib/server/accounts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const POST: RequestHandler = async (event) => {
	try {
		const body = await readBody<{ current?: unknown; email?: unknown }>(event.request);
		await requestEmailChange(event.locals.session, body, callerOf(event));
		return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store, private' } });
	} catch (e) {
		return accountFailure(e);
	}
};
