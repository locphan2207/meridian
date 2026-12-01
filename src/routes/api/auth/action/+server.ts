/**
 * `POST /api/auth/action` `{ mode, oobCode }` — apply a mail link's code.
 *
 * Confirm, change-email and undo codes, for the `/account/action` page (#324).
 * Answers `{ mode, email? }`; an unknown mode is a 404, and a code that cannot
 * be used a 400 in the page's own words, the same for every cause. A reset
 * keeps `POST /api/auth/reset/confirm`, because it carries a password.
 */

import type { ApiActionResult } from '$lib/data/api';
import { accountFailure, applyActionCode, callerOf, privateJson, readBody } from '$lib/server/accounts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const POST: RequestHandler = async (event) => {
	try {
		const body = await readBody<{ mode?: unknown; oobCode?: unknown }>(event.request);
		const result = await applyActionCode(body, callerOf(event));
		return privateJson(result satisfies ApiActionResult);
	} catch (e) {
		return accountFailure(e);
	}
};
