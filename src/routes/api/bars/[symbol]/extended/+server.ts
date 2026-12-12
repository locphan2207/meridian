/**
 * `GET /api/bars/AAPL/extended` — the `1D` day's Night Session, pre-market and
 * after-hours bars, oldest first, each marked `session: 'night' | 'pre' | 'post'`.
 * The night's evening minutes (21:00–24:00) belong to the next trade date, as
 * Nasdaq's read dates them from its 21:00 roll.
 *
 * The chart draws them as its grey line beside the regular session that
 * `/api/bars/AAPL?range=1D` answers. They are a route of their own rather than
 * extra rows on that one because `1D` is read as *the session* — the toolbar's
 * OHLC readout takes its last bar, and the live price folds into it — and an
 * after-hours bar appended there would become the session's close to every
 * reader that does not know to filter it. Split, nothing can mistake one for
 * the other. Both halves come from one cached upstream read.
 *
 * An empty list is a 200: a name that did not trade outside hours today has no
 * extended bars, and that is an answer, not a failure.
 */

import type { ApiBar } from '$lib/data/api';
import { extendedBars } from '$lib/server/market';
import { failed, notFound, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = async ({ params }) => {
	const symbol = params.symbol?.toUpperCase() ?? '';
	if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol)) return notFound(symbol || 'symbol');

	try {
		const rows = await extendedBars(symbol);
		// Half the server's minute, with no long stale window: the terminal
		// re-reads the grey line every minute in an extended session
		// (`bars.refreshExtended`), and a browser serving its own stale copy
		// (the old `swr: 300`) would leave the line a read behind the header.
		return ok(rows satisfies ApiBar[], { maxAge: 30, swr: 30 });
	} catch (e) {
		return failed(e);
	}
};
