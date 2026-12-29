/**
 * `PUT /api/me/lists/{id}` — replace a list's symbols, and its name when sent.
 * `DELETE /api/me/lists/{id}` — remove it (#317); the account's last list is
 * a 422 naming `id`, and an id the account does not have is a 404.
 *
 * Wholesale rather than per-symbol: the payload is a handful of short strings,
 * order is part of the value, and a whole-array write is **idempotent** — which
 * is what makes the client's 750ms debounce and any retry behind it safe by
 * construction. Two tabs racing is last-write-wins on `updatedAt`, which is the
 * right trade for a preference.
 *
 * An empty array is a legitimate body. Someone removing their last symbol
 * arrives at an empty rail, and the app draws an empty state for exactly that;
 * refusing it would make "no symbols" unreachable from the API that owns them.
 */

import type { ApiList } from '$lib/data/api';
import { accountFailure, deleteList, privateJson, putList, readBody } from '$lib/server/accounts';
import { recordServerEvent } from '$lib/server/metrics';
import type { RequestHandler } from './$types';

export const prerender = false;

export const PUT: RequestHandler = async (event) => {
	try {
		const body = await readBody<{ symbols?: unknown; name?: unknown }>(event.request);
		const list = await putList(event.locals.session, event.params.id ?? '', body);
		return privateJson(list satisfies ApiList);
	} catch (e) {
		return accountFailure(e);
	}
};

export const DELETE: RequestHandler = async (event) => {
	try {
		await deleteList(event.locals.session, event.params.id ?? '');
		recordServerEvent(event.locals, 'watchlist.list_delete');
		return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store, private' } });
	} catch (e) {
		return accountFailure(e);
	}
};
