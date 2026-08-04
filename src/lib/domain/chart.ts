import { macd as computeMacd, rsi as computeRsi } from './indicators';
import { series, type Range } from './series';
import { num } from './format';

/**
 * Chart-derived readings.
 *
 * This module used to turn a bar series into SVG path strings for the four
 * hand-rolled panes. TradingView's widget draws the chart now, so the geometry
 * is gone and what survives is the two things the page still reads off the
 * bars: the toolbar's OHLC strip, and the indicator values three of the seven
 * checks turn into verdicts.
 *
 * The widget cannot supply those — it's an iframe, so nothing inside it is
 * readable. That's why this module outlives the chart it was named for.
 */
export interface ChartReadout {
	/** Last bar's OHLC, formatted for the toolbar readout. */
	o: string;
	h: string;
	l: string;
	c: string;
	/** Latest RSI 14. `undefined` when the series is too short to seed it. */
	rsiNow: number | undefined;
	/** Latest MACD 12/26/9. */
	macdNow: number;
}

/**
 * Memoised by (symbol, range) — the same key the design doc names, and the
 * same key a query library would use when this reads a real feed.
 */
const cache = new Map<string, ChartReadout>();

export function chart(symbol: string, range: Range): ChartReadout {
	const key = `${symbol}|${range}`;
	const hit = cache.get(key);
	if (hit) return hit;

	const bars = series(symbol, range);
	const closes = bars.map((b) => b.c);
	const last = bars[bars.length - 1];

	const readout: ChartReadout = {
		o: num(last.o),
		h: num(last.hi),
		l: num(last.lo),
		c: num(last.c),
		rsiNow: computeRsi(closes, 14).at(-1),
		macdNow: computeMacd(closes).macd[bars.length - 1]
	};

	cache.set(key, readout);
	return readout;
}
