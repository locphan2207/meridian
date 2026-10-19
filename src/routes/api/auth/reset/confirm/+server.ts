/**
 * `POST /api/auth/reset/confirm` — set a new password from a reset link.
 *
 * The reset mail links to our `/reset` page rather than Identity Platform's
 * hosted one, so the new password passes the same rule as a sign-up's before it
 * is sent on. 204 on success; a weak password is a 422 naming the field, and a
 * used or expired link a 400.
 */

import { accountFailure, callerOf, confirmPasswordReset, readBody } from '$lib/server/accounts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const POST: RequestHandler = async (event) => {
	try {
		const body = await readBody<{ code?: unknown; password?: unknown }>(event.request);
		await confirmPasswordReset(body, callerOf(event));
		return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store, private' } });
	} catch (e) {
		return accountFailure(e);
	}
};
