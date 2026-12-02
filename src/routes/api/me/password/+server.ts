/**
 * `POST /api/me/password` — change a signed-in account's password (#327).
 *
 * `{ current?, next }`. `current` is needed only when the session's sign-in is
 * over ten minutes old (`reauthDue`). 204 on success, with a fresh cookie for
 * this browser and every other session signed out; a missing or wrong current
 * password is the sign-in failure's 401, a `next` that breaks the rule a 422
 * naming it, too many attempts the throttle's 429. The order, and why, is
 * `changePassword` in `lib/server/accounts/index.ts`.
 */

import { accountFailure, callerOf, changePassword, readBody } from '$lib/server/accounts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const POST: RequestHandler = async (event) => {
	try {
		const body = await readBody<{ current?: unknown; next?: unknown }>(event.request);
		await changePassword(body, callerOf(event), event.locals.session);
		return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store, private' } });
	} catch (e) {
		return accountFailure(e);
	}
};
