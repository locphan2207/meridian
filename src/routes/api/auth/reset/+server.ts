/**
 * `POST /api/auth/reset` — send the password-reset mail.
 *
 * Always 204, whether or not the address has an account. This endpoint needs no
 * password to call, so an answer that distinguished the two would be a
 * membership oracle open to anyone.
 *
 * Identity Platform composes and delivers the mail; there is no template or
 * transport in this repository. On the in-memory driver nothing is sent and a
 * line is logged instead, which is the honest behaviour for a driver with no
 * mail server behind it.
 */

import { accountFailure, callerOf, readBody, requestPasswordReset } from '$lib/server/accounts';
import { recordServerEvent } from '$lib/server/metrics';
import type { RequestHandler } from './$types';

export const prerender = false;

export const POST: RequestHandler = async (event) => {
	try {
		const body = await readBody<{ email?: unknown }>(event.request);
		await requestPasswordReset(body, callerOf(event));
		const email = typeof body.email === 'string' ? body.email : undefined;
		recordServerEvent(event.locals, 'auth.password_reset', email);
		return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store, private' } });
	} catch (e) {
		return accountFailure(e);
	}
};
