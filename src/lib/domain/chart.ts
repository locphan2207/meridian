import type { ApiBar } from '$lib/data/api';
import { NONE, numOr } from './format';

/**
 * The toolbar's OHLC readout.
 *
 * This module used to do much more: it turned a generated bar series into SVG
 * paths for four hand-rolled panes, and it also computed the RSI and MACD that
 * three of the seven checks read. TradingView's widget draws the chart now, and
 * the indicators moved to `checks.ts`. What is left is the one thing the widget
 * cannot hand back — it is an iframe, so nothing inside it is readable — which is
 * the last bar's open, high, low and close.
 *
 * ## Why the indicators left
 *
 * They were computed here from `series(symbol, range)`, so they followed the
 * range chip: selecting `1D` produced a fourteen-*bar* RSI over five-minute
 * candles and still labelled it "RSI 14". The checks now read daily bars
 * directly and independently of what the toolbar is showing, because "RSI 14"
 * names a fourteen-day statistic and nothing else.
 *
 * ## Why there is no cache here any more
 *
 * The old version memoised by `(symbol, range)` in an unbounded `Map` with no
 * invalidation, which was harmless when the underlying series was a
 * deterministic function of a seed and fatal once it is real: the readout would
 * freeze at whatever the first render saw and never tick again. Caching belongs
 * to the store that owns the fetch, and `state/bars.svelte.ts` has it with a TTL.
 */
export interface ChartReadout {
	o: string;
	h: string;
	l: string;
	c: string;
}

/**
 * The last bar, formatted.
 *
 * `undefined` in, `undefined` out — bars still loading is not the same as a
 * symbol with no history, and the toolbar renders the two differently.
 */
export function chartReadout(bars: ApiBar[] | undefined): ChartReadout | undefined {
	if (!bars) return undefined;

	const last = bars[bars.length - 1];
	if (!last) return { o: NONE, h: NONE, l: NONE, c: NONE };

	return {
		o: numOr(last.open),
		h: numOr(last.high),
		l: numOr(last.low),
		c: numOr(last.close)
	};
}
