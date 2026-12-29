/**
 * `POST /api/auth/signin` — exchange credentials for a session cookie.
 *
 * The interesting behaviour is not in this file. What a failure is allowed to
 * say, and why an unknown address costs the same as a wrong password, is
 * argued in `lib/server/accounts/index.ts`.
 */

import type { ApiAccount } from '$lib/data/api';
import { accountFailure, callerOf, privateJson, readBody, signIn } from '$lib/server/accounts';
import { markAfterAuth } from '$lib/server/billing/preview';
import { recordServerEvent } from '$lib/server/metrics';
import type { RequestHandler } from './$types';

export const prerender = false;

export const POST: RequestHandler = async (event) => {
	try {
		const body = await readBody<Record<string, unknown>>(event.request);
		const account = await signIn(body, callerOf(event));
		// A `PLUS_PREVIEW` account's browser is marked now, so the page reloads
		// into the preview; anyone else's response is unchanged.
		markAfterAuth(event.cookies, event.url, account.user);
		recordServerEvent(event.locals, 'auth.signin', account.user.email);
		return privateJson(account satisfies ApiAccount);
	} catch (e) {
		return accountFailure(e);
	}
};
