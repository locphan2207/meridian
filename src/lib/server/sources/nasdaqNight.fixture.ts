/**
 * Nasdaq's batch quote (`/quote/watchlist`) on the evening of Thursday 10
 * December 2026 and the night after, as it answered — the Night Session's
 * first week. Copied from `design/overnight-session.md`'s appendix (the 20:30,
 * 21:42 and 01:32 ET reads); the percentages and previous closes the appendix
 * trims were read live at 01:38 ET on 11 December and are each row's own
 * change over its price less that change, to two places.
 *
 * What the rows show:
 * - In the 20:00–21:00 pause the feed says "Market Closed" with a bare date,
 *   and the price is the last sale.
 * - In the Night Session it says "PRE_MID_GT" before midnight and
 *   "POST_MID_GT" after. A row whose last trade is a night trade states its
 *   change from Thursday's official close — AAPL's $341.43, NVDA's $125.57,
 *   the `rs` chart's `chartPrevClose` to the cent for all six liquid names. A
 *   row whose last trade is the evening's (KRUS and ALTO, 7:30 PM) states its
 *   change from Wednesday's close, its `previousClosePrice`.
 */

import type { WatchlistRow } from './nasdaq';

const row = (
	symbol: string,
	lastSalePrice: string,
	netChange: string,
	percentageChange: string,
	lastTradeTimestamp: string,
	marketStatus: string,
	previousClosePrice: string
): WatchlistRow => ({
	symbol,
	lastSalePrice,
	netChange,
	percentageChange,
	lastTradeTimestamp,
	marketStatus,
	previousClosePrice,
	volume: '1,000,000'
});

/** 20:30 ET, the pause: Thursday's last sales, bare-dated. */
export const PAUSE_2030: WatchlistRow[] = [
	row('AAPL', '$341.39', '-10.88', '-3.09%', 'Dec 10, 2026', 'Market Closed', '$352.27'),
	row('NVDA', '$125.51', '-7.31', '-5.50%', 'Dec 10, 2026', 'Market Closed', '$132.82'),
	row('TSLA', '$347.80', '-1.22', '-0.35%', 'Dec 10, 2026', 'Market Closed', '$349.02'),
	row('RIVN', '$11.015', '+0.205', '+1.90%', 'Dec 10, 2026', 'Market Closed', '$10.81'),
	row('KRUS', '$19.41', '-0.95', '-4.67%', 'Dec 10, 2026', 'Market Closed', '$20.36'),
	row('ALTO', '$2.935', '-0.165', '-5.32%', 'Dec 10, 2026', 'Market Closed', '$3.10'),
	row('SPY', '$703.43', '-21.32', '-2.94%', 'Dec 10, 2026', 'Market Closed', '$724.75'),
	row('QQQ', '$632.42', '-21.27', '-3.25%', 'Dec 10, 2026', 'Market Closed', '$653.69')
];

/** 21:42 ET, the Night Session before midnight. */
export const NIGHT_2142: WatchlistRow[] = [
	row('AAPL', '$340.55', '-0.88', '-0.26%', 'Dec 10, 2026 9:42 PM ET', 'PRE_MID_GT', '$352.27'),
	row('NVDA', '$124.17', '-1.40', '-1.11%', 'Dec 10, 2026 9:42 PM ET', 'PRE_MID_GT', '$132.82'),
	row('TSLA', '$342.60', '-5.27', '-1.51%', 'Dec 10, 2026 9:42 PM ET', 'PRE_MID_GT', '$349.02'),
	row('RIVN', '$10.91', '-0.10', '-0.91%', 'Dec 10, 2026 9:42 PM ET', 'PRE_MID_GT', '$10.81'),
	row('KRUS', '$19.38', '-0.98', '-4.81%', 'Dec 10, 2026 7:30 PM ET', 'PRE_MID_GT', '$20.36'),
	row('ALTO', '$2.94', '-0.16', '-5.16%', 'Dec 10, 2026 7:30 PM ET', 'PRE_MID_GT', '$3.10'),
	row('SPY', '$700.74', '-2.76', '-0.39%', 'Dec 10, 2026 9:42 PM ET', 'PRE_MID_GT', '$724.75'),
	row('QQQ', '$626.70', '-5.90', '-0.93%', 'Dec 10, 2026 9:42 PM ET', 'PRE_MID_GT', '$653.69')
];

/** 01:32 ET Friday, the Night Session after midnight. */
export const NIGHT_0132: WatchlistRow[] = [
	row('AAPL', '$341.93', '+0.50', '+0.15%', 'Dec 11, 2026 1:32 AM ET', 'POST_MID_GT', '$352.27'),
	row('NVDA', '$124.33', '-1.24', '-0.99%', 'Dec 11, 2026 1:32 AM ET', 'POST_MID_GT', '$132.82'),
	row('TSLA', '$344.18', '-3.69', '-1.06%', 'Dec 11, 2026 1:32 AM ET', 'POST_MID_GT', '$349.02'),
	row('RIVN', '$10.88', '-0.13', '-1.18%', 'Dec 11, 2026 1:29 AM ET', 'POST_MID_GT', '$10.81'),
	row('KRUS', '$19.38', '-0.98', '-4.81%', 'Dec 10, 2026 7:30 PM ET', 'POST_MID_GT', '$20.36'),
	row('ALTO', '$2.94', '-0.16', '-5.16%', 'Dec 10, 2026 7:30 PM ET', 'POST_MID_GT', '$3.10'),
	row('SPY', '$700.73', '-2.77', '-0.39%', 'Dec 11, 2026 1:32 AM ET', 'POST_MID_GT', '$724.75'),
	row('QQQ', '$627.80', '-4.80', '-0.76%', 'Dec 11, 2026 1:32 AM ET', 'POST_MID_GT', '$653.69')
];

/** Thursday's official closes, as the night rows and the `rs` chart both state them. */
export const THURSDAY_CLOSE: Record<string, number> = {
	AAPL: 341.43,
	NVDA: 125.57,
	TSLA: 347.87,
	RIVN: 11.01,
	SPY: 703.5,
	QQQ: 632.6
};

export const NIGHT_SYMBOLS = PAUSE_2030.map((r) => r.symbol!);
