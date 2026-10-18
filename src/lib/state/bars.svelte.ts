import type { ApiBar, BarRange } from '$lib/data/api';
import { provider } from '$lib/data/provider';
import { Resource } from './resource.svelte';

/**
 * Historical bars, keyed by symbol and range.
 *
 * These feed three things: the price chart Meridian draws (`PriceChart.svelte`),
 * the toolbar's OHLC readout, and the indicator values three of the seven
 * checks turn into verdicts. With `PUBLIC_TRADINGVIEW_CHART` on, the chart is
 * TradingView's iframe instead, fetching its own history, and only the other
 * two read from here.
 *
 * ## Why `daily` exists alongside `get`
 *
 * The checks must read **daily** bars no matter what the toolbar is showing.
 * "RSI 14" means fourteen days; computing it over the `1D` range would produce
 * a fourteen-*bar* RSI on five-minute candles and label it the same, which is
 * a different statistic wearing the same name. The old code had exactly this
 * bug — `chart(symbol, range)` fed the checks, so switching the range silently
 * changed what "Momentum · RSI 14" meant.
 *
 * So the toolbar calls `get(symbol, range)` and the checks call `daily(symbol)`,
 * and they are allowed to be looking at different series.
 */

/** The window the indicators are computed over. A year seeds every one of them. */
const DAILY_RANGE: BarRange = '1Y';

/** Intraday is still filling in; a closed session's daily bars never change. */
const INTRADAY_TTL_MS = 60_000;
const DAILY_TTL_MS = 15 * 60_000;

const key = (symbol: string, range: BarRange) => `${symbol.toUpperCase()}|${range}`;

function fetcher(compound: string, signal: AbortSignal): Promise<ApiBar[] | null> {
	const [symbol, range] = compound.split('|');
	if (!provider.bars) return Promise.resolve(null);
	return provider.bars(symbol, range as BarRange, signal);
}

/*
 * Two resources rather than one, because the TTLs differ by fifteen times and a
 * single cache would have to take the shorter one for everything — re-fetching
 * a year of settled daily bars every minute to keep today's intraday current.
 */
const intraday = new Resource<ApiBar[]>(fetcher, { ttl: INTRADAY_TTL_MS });
const historical = new Resource<ApiBar[]>(fetcher, { ttl: DAILY_TTL_MS });

const resourceFor = (range: BarRange) => (range === '1D' ? intraday : historical);

class BarsState {
	/** Bars for a range. Pure read — call `load` from an effect. */
	get(symbol: string, range: BarRange): ApiBar[] | undefined {
		return resourceFor(range).get(key(symbol, range));
	}

	/** A year of daily bars, whatever the toolbar is showing. See above. */
	daily(symbol: string): ApiBar[] | undefined {
		return historical.get(key(symbol, DAILY_RANGE));
	}

	pending(symbol: string, range: BarRange): boolean {
		return resourceFor(range).pending(key(symbol, range));
	}

	/** Whether a request for this range has come back, whatever it answered. */
	settled(symbol: string, range: BarRange): boolean {
		return resourceFor(range).settled(key(symbol, range));
	}

	dailyPending(symbol: string): boolean {
		return historical.pending(key(symbol, DAILY_RANGE));
	}

	get error(): string | null {
		return historical.error ?? intraday.error;
	}

	/**
	 * Loads both series a terminal needs: the range on the toolbar, and the
	 * daily window the checks read. One call, because every caller wants both
	 * and forgetting the second is how the checks end up empty.
	 */
	load(symbol: string, range: BarRange): void {
		if (!symbol) return;
		resourceFor(range).load(key(symbol, range));
		historical.load(key(symbol, DAILY_RANGE));
	}
}

export const bars = new BarsState();
