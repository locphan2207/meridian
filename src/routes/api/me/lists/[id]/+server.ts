/**
 * `PUT /api/me/lists/watchlist` — replace a list's symbols.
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
import { accountFailure, privateJson, putList, readBody } from '$lib/server/accounts';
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
