/**
 * `POST /api/me/email/verify` — send the confirmation link again (#328).
 *
 * Always 204 for a signed-in caller: at most one mail a minute per account,
 * and a call inside the minute sends nothing and answers the same. A write
 * under `/api/me`, so the hooks verified the cookie with `checkRevoked`.
 */

import { accountFailure, sendVerification } from '$lib/server/accounts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const POST: RequestHandler = async (event) => {
	try {
		await sendVerification(event.locals.session);
		return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store, private' } });
	} catch (e) {
		return accountFailure(e);
	}
};
