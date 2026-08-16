/**
 * The personal watchlist — the rail, persisted.
 *
 * Four routes that map one-to-one onto what `state/watchlist.svelte.ts` already
 * does, so wiring the rail to an account is a matter of calling these where it
 * currently mutates an array:
 *
 * | Rail | Route |
 * | --- | --- |
 * | `add(symbol)` | `POST /api/watchlist` |
 * | `remove(symbol)` | `DELETE /api/watchlist/:symbol` |
 * | reordering, `addTopEight()` | `PUT /api/watchlist` |
 * | first paint | `GET /api/watchlist`, or the `watchlist` in `GET /api/me` |
 *
 * Every one of them answers with the **whole list**. The rail is at most fifty
 * short strings, so returning it costs nothing next to a round trip, and it
 * removes the class of bug where a client's idea of the order drifts from the
 * server's after a write it applied optimistically.
 *
 * `toggle()` has no route on purpose. It is two operations the client already
 * knows how to choose between — it has the list in hand — and a server endpoint
 * whose effect depends on state it cannot see is one whose result a caller
 * cannot predict.
 */

import type { Ctx } from '../http/context.ts';
import { readJson } from '../http/request.ts';
import { json, notFound } from '../http/respond.ts';
import { normaliseSymbol, normaliseSymbolList } from '../domain/symbols.ts';
import { addSymbol, getWatchlist, removeSymbol, replaceWatchlist } from '../store/watchlist.ts';
import { requireUser } from './guard.ts';

export function list(ctx: Ctx): Response {
	const { user } = requireUser(ctx);
	return json(getWatchlist(ctx.db, user.id));
}

/**
 * Replaces the list wholesale — the reorder, and the clear.
 *
 * An empty array is a legitimate body: someone removing their last symbol
 * arrives at an empty rail, and the app draws an empty state for exactly that.
 * Refusing it would make "no symbols" unreachable from the API that owns them.
 */
export async function replace(ctx: Ctx): Promise<Response> {
	const { user } = requireUser(ctx);
	const body = await readJson<{ symbols?: unknown }>(ctx.request);
	const symbols = normaliseSymbolList(body.symbols);

	return json(replaceWatchlist(ctx.db, user.id, symbols, Date.now()));
}

export async function add(ctx: Ctx): Promise<Response> {
	const { user } = requireUser(ctx);
	const body = await readJson<{ symbol?: unknown }>(ctx.request);
	const symbol = normaliseSymbol(body.symbol);

	return json(addSymbol(ctx.db, user.id, symbol, Date.now()), { status: 201 });
}

/**
 * Removes one symbol.
 *
 * A symbol that was not on the list is a 404 rather than a cheerful 204: the
 * rail only offers a remove control for rows it is drawing, so being asked to
 * remove something absent means the client's list and the stored one have
 * diverged — worth surfacing rather than papering over.
 */
export function remove(ctx: Ctx): Response {
	const { user } = requireUser(ctx);
	const symbol = normaliseSymbol(ctx.params.symbol);

	if (!removeSymbol(ctx.db, user.id, symbol)) {
		throw notFound(`${symbol} is not on your watchlist`);
	}

	return json(getWatchlist(ctx.db, user.id));
}
