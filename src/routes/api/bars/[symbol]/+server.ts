/**
 * `GET /api/bars/AAPL?range=3M` — historical bars, oldest first.
 *
 * These draw the price chart, and feed the toolbar's OHLC readout and the
 * closes five of the eleven checks turn into verdicts — one series
 * behind all three, so the line, the figures and the sentence agree. With
 * `PUBLIC_TRADINGVIEW_CHART` on, the chart is TradingView's iframe instead and
 * only the other two read from here.
 *
 * An unknown range is rejected rather than defaulted. Silently answering `3M`
 * for a mistyped range would put a number under a label that disagrees with it,
 * which is the failure mode this whole migration exists to remove.
 *
 * A real listing the read succeeded for is noted in the intraday store's
 * "recently requested" list (`noteRequested`) — the symbol and the day, no
 * one's identity — so the scheduled collection stores `5D` sessions for names
 * outside the index once readers open them. Whatever the read answered: from
 * 21:00 `1D` answers `[]` until the Night Session's first minute
 * (`design/overnight-session.md`, A3), and a name opened only then was never
 * noted. A read with no bars counts once the asset-class read says Nasdaq
 * lists the name, so a mistyped symbol is not noted. The same request promotes the
 * symbol into the price store's fast tier for ten minutes (`promote`): the
 * terminal draws its chart through this route, the watchlist rail does not.
 */

import { BAR_RANGES, type ApiBar, type BarRange } from '$lib/data/api';
import { noteRequested } from '$lib/server/intraday';
import { bars, isListing } from '$lib/server/market';
import { promote } from '$lib/server/prices';
import { failed, notFound, ok } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

const isRange = (value: string): value is BarRange =>
	(BAR_RANGES as readonly string[]).includes(value);

export const GET: RequestHandler = async ({ params, url }) => {
	const symbol = params.symbol?.toUpperCase() ?? '';
	if (!/^[A-Z]{1,6}([.\-][A-Z]{1,2})?$/.test(symbol)) return notFound(symbol || 'symbol');

	const range = url.searchParams.get('range') ?? '3M';
	if (!isRange(range)) return notFound(`range ${range}`);

	try {
		const rows = await bars(symbol, range);
		// Only a real listing: a name Nasdaq does not list is not worth a read a day.
		if (rows.length || (await isListing(symbol).catch(() => false))) {
			noteRequested(symbol);
			promote(symbol);
		}
		// Bars from a session that has closed do not change again, so the daily
		// ranges can be held far longer than the intraday one still filling in.
		const cache = range === '1D' ? { maxAge: 60, swr: 300 } : { maxAge: 900, swr: 3600 };
		return ok(rows satisfies ApiBar[], cache);
	} catch (e) {
		return failed(e);
	}
};
