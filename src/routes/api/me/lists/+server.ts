/**
 * `POST /api/me/lists` — a new watchlist (#317).
 *
 * `{ name, symbols? }`; the server sets the id. Answers 201 with the list. An
 * account on Free already holding two lists is a 402 (the third is Plus); past
 * the plan's `lists` (ten) is a 422 naming `lists`, and a
 * blank or overlong name a 422 naming `name`. Under `/api/me`, so the write
 * pays `checkRevoked` in `hooks.server.ts`.
 */

import type { ApiList } from '$lib/data/api';
import { accountFailure, createList, privateJson, readBody } from '$lib/server/accounts';
import { recordServerEvent } from '$lib/server/metrics';
import type { RequestHandler } from './$types';

export const prerender = false;

export const POST: RequestHandler = async (event) => {
	try {
		const body = await readBody<{ name?: unknown; symbols?: unknown }>(event.request);
		const list = await createList(event.locals.session, body);
		recordServerEvent(event.locals, 'watchlist.list_create');
		return privateJson(list satisfies ApiList, 201);
	} catch (e) {
		return accountFailure(e);
	}
};
