/**
 * `GET /api/politicians?window=14D|30D|90D` — the congressional trades
 * disclosed in a window, newest filing first, with the members they name and
 * each chamber's standing.
 *
 * The window is the only parameter, because it is the only choice that
 * changes which documents are read; the chamber, party, trade and member
 * filters are derived on the client from the window's rows. Anything else in
 * `window` — `1Y`, a typo, nothing — is a 404, never a default: six months
 * are kept, and a 1Y answered with 90 days would put a figure under a label
 * that disagrees with it.
 *
 * A chamber that could not be read is reported in `chambers`, not as an
 * error status: the other chamber's rows still stand (`server/congress.ts`).
 * Five minutes at the edge, under the composition's ten; a minute when a read
 * failed, so a recovered store is seen soon.
 */

import { isFeedWindow } from '$lib/domain/congressFeed';
import { politicians } from '$lib/server/congress';
import { failed, notFound, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ url }) => {
	const window = url.searchParams.get('window');
	if (!isFeedWindow(window)) return notFound(`window ${window ?? '(none)'}`);

	try {
		const { view, degraded } = await politicians(window);
		return ok(view, degraded ? { maxAge: 60, swr: 60 } : { maxAge: 300, swr: 300 });
	} catch (e) {
		return failed(e);
	}
};
