import type { ApiBar, BarRange } from '$lib/data/api';
import { provider } from '$lib/data/provider';
import type { Failure } from '$lib/domain/failure';
import { Resource } from './resource.svelte';

/**
 * Historical bars, keyed by symbol and range.
 *
 * These feed three things: the price chart Meridian draws (`PriceChart.svelte`),
 * the toolbar's OHLC readout, and the closes five of the eleven checks turn
 * into verdicts. With `PUBLIC_TRADINGVIEW_CHART` on, the chart is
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

/*
 * The `1D` day's pre-market and after-hours bars, the chart's grey line.
 * Meridian Pro, so a third resource rather than more rows on `intraday`: the
 * public `1D` is the same answer for everyone, and this one is not.
 *
 * Keyed by who is asking as well as the symbol, so a sign-out or a switch of
 * account cannot keep drawing what the previous one was entitled to. A `402`
 * settles as a failure with no value, which the chart draws as nothing — the
 * regular session alone, as a free account gets.
 */
const extendedKey = (viewer: string, symbol: string) => `${viewer}|${symbol.toUpperCase()}`;
const extended = new Resource<ApiBar[]>(
	(compound, signal) => {
		const symbol = compound.split('|')[1];
		if (!provider.extendedBars) return Promise.resolve(null);
		return provider.extendedBars(symbol, signal);
	},
	{ ttl: INTRADAY_TTL_MS }
);

class BarsState {
	/** Bars for a range. Pure read — call `load` from an effect. */
	get(symbol: string, range: BarRange): ApiBar[] | undefined {
		return resourceFor(range).get(key(symbol, range));
	}

	/** A year of daily bars, whatever the toolbar is showing. See above. */
	daily(symbol: string): ApiBar[] | undefined {
		return historical.get(key(symbol, DAILY_RANGE));
	}

	/**
	 * The `1D` day's extended-hours bars, for one viewer. `viewer` is whatever
	 * identifies the account asking (its uid, or `''` signed out). Pure read.
	 */
	extended(viewer: string, symbol: string): ApiBar[] | undefined {
		return extended.get(extendedKey(viewer, symbol));
	}

	/** Starts the extended-hours read. Only the page calls it, and only on `1D`. */
	loadExtended(viewer: string, symbol: string): void {
		if (!symbol) return;
		extended.load(extendedKey(viewer, symbol));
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

	/**
	 * Why the last request for this range failed, if it did. Per key, so one
	 * symbol's outage is not drawn on the next symbol's chart.
	 */
	failure(symbol: string, range: BarRange): Failure | undefined {
		return resourceFor(range).failure(key(symbol, range));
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

	/**
	 * The chart's "Try again": the range asked for again past its TTL, and the
	 * daily window too if that failed as well. A daily window that answered is
	 * left alone — a year of settled bars is not refetched to retry a 1D.
	 */
	retry(symbol: string, range: BarRange): void {
		if (!symbol) return;
		resourceFor(range).load(key(symbol, range), true);
		if (historical.failure(key(symbol, DAILY_RANGE))) historical.load(key(symbol, DAILY_RANGE), true);
	}
}

export const bars = new BarsState();
