import type { ApiBar, ApiIntradayHistory, BarRange } from '$lib/data/api';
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
 *
 * ## What `5D` loads
 *
 * `5D` is drawn from three reads (`domain/fiveDay.ts`): the stored intraday
 * sessions (`stored`), today's `1D` bars, and the `5D` daily bars, which are
 * still what the toolbar's readout shows on that range. So loading `5D` loads
 * all three; the `1D` read is the one the `1D` chart makes, which is what keeps
 * the two ranges agreeing on today.
 *
 * `1D` loads the stored sessions too, but only overnight, when its own read
 * came back with nothing the day has traded (`loadSessions`).
 */

/** The window the indicators are computed over. A year seeds every one of them. */
const DAILY_RANGE: BarRange = '1Y';

/** Intraday is still filling in; a closed session's daily bars never change. */
const INTRADAY_TTL_MS = 60_000;
const DAILY_TTL_MS = 15 * 60_000;
/** A stored session lands once a day; the route holds them for five minutes. */
const SESSIONS_TTL_MS = 5 * 60_000;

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
 * The `1D` day's pre-market and after-hours bars, the chart's grey line. A
 * resource of its own because `/api/bars/{symbol}/extended` is a route of its
 * own — see that route for why the session's series does not carry them. A
 * failure settles with no value, which the chart draws as the regular session
 * alone: the grey line is context, and its outage must not take the chart.
 */
const extended = new Resource<ApiBar[]>(
	(symbol, signal) => {
		if (!provider.extendedBars) return Promise.resolve(null);
		return provider.extendedBars(symbol, signal);
	},
	{ ttl: INTRADAY_TTL_MS }
);

const stored = new Resource<ApiIntradayHistory>(
	(symbol, signal) => (provider.sessions ? provider.sessions(symbol, signal) : Promise.resolve(null)),
	{ ttl: SESSIONS_TTL_MS }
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

	/** The `1D` day's extended-hours bars. Pure read. */
	extended(symbol: string): ApiBar[] | undefined {
		return extended.get(symbol.toUpperCase());
	}

	/** Whether the extended-hours read has come back, whatever it answered. */
	extendedSettled(symbol: string): boolean {
		return extended.settled(symbol.toUpperCase());
	}

	/** Starts the extended-hours read. Only the page calls it, and only on `1D`. */
	loadExtended(symbol: string): void {
		if (!symbol) return;
		extended.load(symbol.toUpperCase());
	}

	/**
	 * Re-reads the extended-hours bars past their TTL — the page's timer, while
	 * an extended session is trading, so the grey line keeps up with the
	 * header. Forced for the reason `company.load` forces its own tick: a timer
	 * on the TTL's own period, measured from a settle that landed after the
	 * request left, skips every other tick.
	 */
	refreshExtended(symbol: string): void {
		if (!symbol) return;
		extended.load(symbol.toUpperCase(), true);
	}

	pending(symbol: string, range: BarRange): boolean {
		return resourceFor(range).pending(key(symbol, range));
	}

	/** Whether a request for this range has come back, whatever it answered. */
	settled(symbol: string, range: BarRange): boolean {
		return resourceFor(range).settled(key(symbol, range));
	}

	/** The intraday sessions stored for `5D`. Pure read. */
	sessions(symbol: string): ApiIntradayHistory | undefined {
		return stored.get(symbol.toUpperCase());
	}

	/**
	 * Starts the stored-sessions read on `1D`, the read `5D` makes: the page
	 * calls it only once the `1D` day came back with no regular or pre-market
	 * bar, overnight, to draw the session that closed (`domain/overnightDay.ts`).
	 * The same resource and TTL, so a switch to `5D` asks nothing more.
	 */
	loadSessions(symbol: string): void {
		if (!symbol) return;
		stored.load(symbol.toUpperCase());
	}

	/** Whether the stored-sessions request has come back, whatever it answered. */
	sessionsSettled(symbol: string): boolean {
		return stored.settled(symbol.toUpperCase());
	}

	/** Whether the stored-sessions request settled with a failure rather than an answer. */
	sessionsFailed(symbol: string): boolean {
		const key = symbol.toUpperCase();
		return stored.settled(key) && stored.get(key) === undefined && stored.failure(key) !== undefined;
	}

	/** Whether a range's request settled with a failure and nothing in hand. */
	failed(symbol: string, range: BarRange): boolean {
		return this.settled(symbol, range) && this.get(symbol, range) === undefined && !!this.failure(symbol, range);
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
		if (range === '5D') {
			intraday.load(key(symbol, '1D'));
			stored.load(symbol.toUpperCase());
		}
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
		if (range === '5D') {
			if (intraday.failure(key(symbol, '1D'))) intraday.load(key(symbol, '1D'), true);
			if (stored.failure(symbol.toUpperCase())) stored.load(symbol.toUpperCase(), true);
		}
	}
}

export const bars = new BarsState();
