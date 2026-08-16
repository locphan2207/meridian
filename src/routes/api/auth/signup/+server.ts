/**
 * `POST /api/auth/signup` — create an account, seed its watchlist, sign in.
 *
 * 201 with the same `ApiAccount` shape `/api/me` returns, so the client has one
 * hydration path rather than a sign-up path and a separate load.
 */

import type { ApiAccount } from '$lib/data/api';
import { accountFailure, callerOf, privateJson, readBody, signUp } from '$lib/server/accounts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const POST: RequestHandler = async (event) => {
	try {
		const body = await readBody<Record<string, unknown>>(event.request);
		const account = await signUp(body, callerOf(event));
		return privateJson(account satisfies ApiAccount, 201);
	} catch (e) {
		return accountFailure(e);
	}
};
