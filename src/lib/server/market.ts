
/**
 * Per-symbol composition — where the upstreams become one company record.
 *
 * The sources under `sources/` each speak their vendor's dialect. This module
 * knows all of them, and exists to do the three things none can do alone:
 *
 * 1. **Prefer.** One upstream is authoritative per fact. The price is Nasdaq's,
 *    read from the price store (`prices.ts`) that every feature shares; the
 *    option chain is Nasdaq's too. Nothing here is
 *    implied volatility: no keyless source publishes it. Callers shouldn't
 *    have to know which read answered which field.
 *
 * 2. **Derive.** Beta, relative strength, trailing returns — none of these is
 *    an endpoint anywhere. They are computed from real closes against a real
 *    benchmark, which is the whole difference between this and the hashed dataset it replaced.
 *
 * 3. **Degrade honestly.** Every field is optional and every upstream is
 *    settled rather than awaited in series. A name with no analyst coverage, no
 *    listed options or no short-interest report is a normal state and must not
 *    take the rest of the record with it. What is absent reads as absent, and
 *    nothing is ever filled in with a plausible substitute.
 */

import {
	alignClosings,
	beta,
	returns,
	trailingReturn
} from '$lib/domain/stats';
import { clockSession, dayMove } from '$lib/domain/dayMove';
import { easternOf } from '$lib/domain/intraday';
import { extendedMove } from '$lib/domain/extendedBasis';
import { extendedSessionDate, pickExtendedPrint, pickNightPrint } from '$lib/domain/extendedPrint';
import { confirmClose, lastSessionDate, type ClosedHeadline } from '$lib/domain/lastSession';
import type { Tier } from '$lib/domain/priceStore';
import { sessionAt, sessionOf, type TapeSession } from '$lib/domain/session';
import { sessionRange, type SessionRange } from '$lib/domain/sessionRange';
import { sameReport } from '$lib/domain/finvizShort';
import { capAt, sharesOf } from '$lib/domain/marketCap';
import { perShareShown } from '$lib/domain/splits';
import { cached } from './cache';
import { positioningOf, type Positioning } from './chain';
import * as prices from './prices';
import * as nasdaq from './sources/nasdaq';
import { dailyBars, splitsOf } from './splits';
import { shortOf } from './shortFloat';
import { BENCHMARK, nasdaqSpelling } from './tape';

/* ---- Snapshots ---------------------------------------------------------- */

export interface Snapshot {
	symbol: string;
	/** The regular session's price: live during it, its last close outside it. */
	px: number;
	/** The regular session's move. Absent when that session cannot be established. */
	pct?: number;
	/** The session's open, high and low, from the `1D` read. Absent where it is not that session's. */
	open?: number;
	high?: number;
	low?: number;
	prevClose?: number;
	volume?: number;
	/** Which upstream priced it: Nasdaq, always. */
	source: 'nasdaq';
	/** When Nasdaq answered for the price, epoch ms. */
	at: number;
	/** The store tier that keeps it current. Absent for a name the store does not hold yet. */
	tier?: Tier;
	/** The tier's sweep interval in ms, from the store's own configuration. Absent with `tier`. */
	refreshMs?: number;
	/** `live` during the regular session; `close` is the last regular close. */
	basis: 'live' | 'close';
	/** For `close`, the session date the close belongs to, where it is known. */
	closeDate?: string;
}

/**
 * Which session it is, by Nasdaq's own market status — the benchmark's quote,
 * the same read the top bar's status chip shows, so one cached request answers
 * for every symbol in a batch. Falls back to the clock only when that read
 * fails, and the clock only ever says `regular` (see `clockSession`). Read only
 * for a name the store does not hold; the store knows its own session.
 */
async function marketSession(): Promise<TapeSession | undefined> {
	const status = await nasdaq
		.quote(BENCHMARK)
		.then((q) => q?.marketStatus)
		.catch(() => undefined);
	if (sessionOf(status)) return sessionOf(status);
	// The quote page's word can be one `sessionOf` does not know; the calendar
	// may still say it in the batch quote's words.
	const indicator = await nasdaq
		.marketCalendar()
		.then((c) => c?.indicator)
		.catch(() => undefined);
	return sessionOf(indicator) ?? clockSession(new Date());
}

const round4 = (n: number) => Math.round(n * 10_000) / 10_000 + 0;

/** The session's open, high and low from the cached `1D` read, or nothing. */
async function rangeOf(sym: string, px: number, day: string | undefined): Promise<SessionRange | undefined> {
	if (!day) return undefined;
	const bars = await nasdaq.intraday(sym).catch(() => undefined);
	return sessionRange(bars, px, day);
}

/**
 * One name's price, from the price store (`server/prices.ts`), locked to the
 * regular session at every hour: the store's `live` basis in the session, its
 * `close` basis — the last regular close and its move, by the map's dated join
 * — outside it. Nasdaq is the only price source.
 *
 * Around the price, each read is settled apart and each costs only its own
 * field: the volume (the batch quote's in the session, else the quote page's),
 * and the open, high and low (`domain/sessionRange.ts`, from the cached `1D` read).
 *
 * A name the store does not hold — just promoted, or a fund outside the
 * roster — waits for the store's first sweep, is promoted so the next sweeps
 * carry it, and meanwhile is priced by one Nasdaq quote read
 * (`domain/dayMove.ts`). No other price source. Nothing answering is `null`: absent, a
 * dash on screen, never a zero.
 */
async function snapshot(
	symbol: string,
	session: () => Promise<TapeSession | undefined>
): Promise<Snapshot | null> {
	const sym = symbol.toUpperCase();
	await prices.ready();
	const stored = prices.price(sym);
	if (stored) {
		// A close the store holds without a move — a store started after the
		// close, before the screener rolls — is measured by the name's own quote
		// page, the read the volume below makes anyway (`confirmClose`).
		const stated =
			stored.basis === 'close' && stored.pct === undefined
				? nasdaq
						.quote(sym)
						.then((q) => q?.lastClose)
						.catch(() => undefined)
				: undefined;
		const closed =
			stored.basis === 'close' ? await officialClose(sym, storedClose(stored), await stated) : undefined;
		const px = closed?.px ?? stored.px;
		const day = stored.basis === 'live' ? easternOf(stored.at).date : closed?.date;
		const [range, volume] = await Promise.all([
			rangeOf(sym, px, day),
			stored.volume ??
				closed?.volume ??
				nasdaq
					.quote(sym)
					.then((q) => q?.volume)
					.catch(() => undefined)
		]);
		return {
			symbol: sym,
			px,
			pct: closed ? closed.pct : stored.pct,
			...range,
			prevClose: closed
				? closed.prevClose
				: stored.change === undefined
					? undefined
					: round4(stored.px - stored.change),
			volume,
			source: 'nasdaq',
			at: stored.at,
			tier: stored.tier,
			refreshMs: stored.cadenceMs,
			basis: stored.basis,
			...(closed?.date ? { closeDate: closed.date } : {})
		};
	}

	prices.promote(sym);
	const [q, now] = await Promise.all([nasdaq.quote(sym).catch(() => null), session()]);
	if (!q) return null;
	// The name's own status over the benchmark's: either side of 16:00 the two
	// caches can disagree by a few seconds, and this is the one the close came with.
	const own = sessionOf(q.marketStatus) ?? now;
	const move = dayMove(own, { px: q.px, prevClose: q.prevClose }, q.lastClose);
	// Outside the session the close is confirmed as the stored one is; inside
	// it, or not knowing which, the quote stands as `dayMove` read it.
	const closed =
		own !== undefined && own !== 'regular'
			? await officialClose(sym, move.closed ? quoteClose(q) : undefined)
			: undefined;
	const px = closed?.px ?? move.px;
	const day = closed ? closed.date : own === 'regular' ? easternOf(Date.now()).date : undefined;
	const range = await rangeOf(sym, px, day);
	return {
		symbol: sym,
		px,
		pct: closed ? closed.pct : move.pct,
		...range,
		prevClose: closed ? closed.prevClose : move.prevClose,
		volume: closed?.volume ?? q.volume,
		source: 'nasdaq',
		at: Date.now(),
		basis: closed ? 'close' : 'live',
		...(closed?.date ? { closeDate: closed.date } : {})
	};
}

/** How many calendar days of daily bars confirm a close: the `1M` read's, so its cache entry. */
const CONFIRM_DAYS = 45;

/**
 * The headline outside the session, confirmed against the official record:
 * the daily bars' close of the calendar's last session and its move from the
 * close before, when the bars hold it; otherwise `held` if it is dated to
 * that session — its move, where it has none, from the quote page's
 * `stated` close of the same session — and its price and date with no move
 * if it is another's (`domain/lastSession.ts` `confirmClose`).
 *
 * The cost is one daily-bars read a name, the `1M` chart's own cache entry
 * (thirty minutes), and the market calendar, one request every five minutes
 * for everyone — both settled apart, so a failure of either leaves `held`.
 * It is what lets the headline be the official close when Nasdaq's quotes
 * have rolled back a session, as they did after 20:00 ET on 5 November 2026.
 */
async function officialClose(
	sym: string,
	held: ClosedHeadline | undefined,
	stated?: nasdaq.SessionClose
): Promise<ClosedHeadline | undefined> {
	const [calendar, daily] = await Promise.all([
		nasdaq.marketCalendar().catch(() => null),
		dailyBars(sym, CONFIRM_DAYS).catch(() => undefined)
	]);
	const last = lastSessionDate(calendar ?? undefined, easternOf(Date.now()));
	const c = confirmClose(last, daily, held, stated);
	return (
		c && {
			...c,
			change: c.change === undefined ? undefined : round4(c.change),
			prevClose: c.prevClose === undefined ? undefined : round4(c.prevClose)
		}
	);
}

function storedClose(stored: prices.StoredPrice): ClosedHeadline {
	return {
		px: stored.px,
		date: stored.closeDate,
		pct: stored.pct,
		change: stored.change,
		prevClose: stored.change === undefined ? undefined : stored.px - stored.change
	};
}

function quoteClose(q: nasdaq.NasdaqQuote): ClosedHeadline | undefined {
	const c = q.lastClose;
	return c && { px: c.px, date: c.date, pct: c.pct, change: c.change, prevClose: c.px - c.change };
}

/**
 * The pre- or post-market print, measured from the headline's own close —
 * the same confirmed close `snapshot` shows — so the two lines of the header
 * cannot disagree about where the session ended.
 *
 * Two of Nasdaq's reads are weighed, settled apart (owner, 9 November 2026;
 * `domain/extendedPrint`): the extended-trading table's print, about fifteen
 * minutes behind, and the chart read's newest extended point — the grey
 * line's own end, about a minute behind. The newer one inside its session is
 * the print; one timed outside it, or not timed at all, is none. Both reads
 * and the close basis settle independently: a failure on `/extended-trading`
 * (which Nasdaq's CDN has blocked with 403 while `/chart` and `/info` stay
 * 200) leaves the chart's point and the official close intact, and a failure
 * on `/chart` leaves the table's print. Only when both extended sources fail
 * (and no night print answered) does the read throw, preserving honest 502s
 * when Nasdaq is genuinely down.
 *
 * **The Night Session** (21:00–04:00 ET; owner, 11 December 2026,
 * `design/overnight-session.md` Part B) has no table. Its print is the quote
 * page's `primaryData`, under its own stamp and checked against the chart's
 * night minutes, else the chart's newest night minute (`pickNightPrint`) —
 * and only on a night the market calendar states (`sessionAt`, from its
 * `pmOpenRaw`), so Sunday 21:00 needs no rule and a wrong inference reads as
 * no night. It is measured from the same official close as after hours, the
 * headline's. Before the first night trade, on a night the calendar does not
 * state, or with any of those reads failed, the evening's after-hours print
 * stays, answered as `post`.
 */
export async function extendedHours(symbol: string): Promise<nasdaq.Extended | null> {
	const sym = symbol.toUpperCase();
	const session = nasdaq.currentSession();
	if (session === 'closed') return nasdaq.extendedHours(sym);

	const night = session === 'night';
	const quotePromise = night ? nasdaq.quote(sym) : undefined;
	const closePromise = (async () => {
		await prices.ready();
		const stored = prices.price(sym);
		let held: ClosedHeadline | undefined;
		if (stored?.basis === 'close') held = storedClose(stored);
		else if (!stored) {
			const q = await (quotePromise ?? nasdaq.quote(sym));
			held = q ? quoteClose(q) : undefined;
		}
		const c = await officialClose(sym, held);
		return c?.date ? { date: c.date, px: c.px } : undefined;
	})();

	const [table, chart, page, calendar, basis] = await Promise.allSettled([
		nasdaq.extendedHours(sym, () => closePromise),
		nasdaq.extendedLast(sym),
		// The night print's reads: the quote page (held 30 s) and the calendar
		// (five minutes, shared), only in the Night Session's hours.
		quotePromise ?? Promise.resolve(undefined),
		night ? nasdaq.marketCalendar() : Promise.resolve(undefined),
		closePromise
	]);

	// Unknown symbol (`assetClass` returned `null` before `/extended-trading`),
	// or regular session.
	if (table.status === 'fulfilled' && (!table.value || table.value.session === 'closed')) {
		return table.value;
	}

	const read = table.status === 'fulfilled' ? table.value ?? undefined : undefined;
	const day = chart.status === 'fulfilled' ? chart.value : undefined;
	const close = (basis.status === 'fulfilled' ? basis.value : undefined) ?? read?.close;
	const now = new Date();
	const at = read?.at ?? now.getTime();

	if (session === 'night' || read?.session === 'night') {
		const stated = calendar.status === 'fulfilled' ? calendar.value : undefined;
		const q = page.status === 'fulfilled' ? page.value : undefined;
		const print =
			sessionAt(stated, easternOf(now.getTime())) === 'night'
				? pickNightPrint({ quote: q ? { status: q.marketStatus, px: q.px, stamp: q.stamp } : undefined, chart: day?.night, now })
				: undefined;
		if (print) {
			return {
				symbol: read?.symbol ?? sym,
				session: 'night',
				at,
				px: print.px,
				...extendedMove('night', print.px, close, now),
				tradedAt: print.tradedAt,
				// The read it came from: the quote page's 30 s hold, or the chart's minute.
				refreshMs: print.from === 'chart' && day ? day.refreshMs : nasdaq.QUOTE_HOLD_MS
			};
		}
	}

	if (table.status === 'rejected' && chart.status === 'rejected') {
		throw chart.reason;
	}

	// The Night Session before its first trade keeps the evening's after-hours
	// print, weighed and answered as one (`nasdaq.currentSession`).
	const rawSession = read && read.session !== 'closed' ? read.session : session;
	const measured: 'pre' | 'post' = rawSession === 'night' ? 'post' : rawSession;
	const basisFailed = basis.status === 'rejected' && !close;
	const baseRefresh = basisFailed ? 5_000 : (read?.refreshMs ?? day?.refreshMs);
	const rest: nasdaq.Extended = { symbol: read?.symbol ?? sym, session: measured, at, refreshMs: baseRefresh };
	const picked = pickExtendedPrint({
		session: measured,
		table: read ? { px: read.px, tradedAt: read.tradedAt } : undefined,
		chart: day?.last && { px: day.last.px, tradedAt: day.last.at, session: day.last.session },
		sessionDate: extendedSessionDate(measured, close?.date, now),
		closeMinute: day?.closeMinute,
		now
	});
	if (!picked) return rest;

	return {
		...rest,
		px: picked.px,
		...extendedMove(measured, picked.px, close, now),
		volume: read?.volume,
		tradedAt: picked.tradedAt,
		refreshMs: basisFailed
			? 5_000
			: picked.from === 'chart' && day
				? Math.max(day.refreshMs, read?.refreshMs ?? 0)
				: baseRefresh
	};
}

/**
 * Snapshots for many symbols, dropping the ones nothing answered for. The
 * market session is read at most once for the batch, and only if a name falls
 * outside the store.
 */
export async function snapshots(symbols: string[]): Promise<Snapshot[]> {
	let read: Promise<TapeSession | undefined> | undefined;
	const session = () => (read ??= marketSession());
	const settled = await Promise.allSettled(symbols.map((s) => snapshot(s, session)));
	return settled
		.map((r) => (r.status === 'fulfilled' ? r.value : null))
		.filter((s): s is Snapshot => s !== null);
}

/* ---- Bars --------------------------------------------------------------- */

export type Bar = nasdaq.Bar;

/**
 * Calendar days to request for each range the toolbar offers.
 *
 * Days rather than bars, because the endpoint takes a date window: weekends and
 * holidays are simply absent from it, so a year of bars means asking for 400
 * days and receiving about 252. These are deliberately more than a range
 * draws. A daily range means the sessions its Performance row counts — 21, 63,
 * 126, 252 — plus the close before them (`RANGE_SESSIONS` in
 * `domain/chart.ts`), and `chartWindow` trims to that on the client, so the
 * surplus here only guarantees the baseline exists (1M asks for ~31 bars to
 * draw 22).
 */
const RANGE_DAYS: Record<string, number> = {
	'5D': 12,
	'1M': 45,
	'3M': 120,
	'6M': 220,
	'1Y': 400,
	'5Y': 1900
};

/**
 * Bars for a range, oldest first.
 *
 * `1D` is served by a different upstream than everything else — the daily
 * historical endpoint has no notion of today-so-far — so it forks here rather
 * than at the route. See `nasdaq.intraday` for what that costs: aggregated
 * OHLC, and no volume.
 *
 * The daily ranges are in today's shares: a split Nasdaq's calendar lists, that
 * the history does not yet carry, is applied here (`server/splits.ts`), so the
 * chart, its means and the checks never read a split as a crash. The same
 * adjusted bars confirm the headline's close outside the session
 * (`officialClose`), which is how SNDK's last close before its 8:1 reads
 * 94.395 −2.71% rather than 755.16, and how the extended print is measured
 * from it.
 */
export async function bars(symbol: string, range: string): Promise<Bar[]> {
	const sym = symbol.toUpperCase();
	if (range === '1D') return nasdaq.intraday(sym);
	return dailyBars(sym, RANGE_DAYS[range] ?? RANGE_DAYS['3M']);
}

/**
 * Whether Nasdaq lists `symbol` at all — its asset-class read, cached and
 * already made by any chart read of it. For `/api/bars`, which notes a name
 * that answered no bars (`1D` from 21:00, before its first night minute) only
 * when it is a real listing.
 */
export async function isListing(symbol: string): Promise<boolean> {
	return (await nasdaq.assetClass(symbol.toUpperCase())) !== null;
}

/**
 * The `1D` day's pre-market and after-hours bars, marked by session — the
 * chart's grey line. The same upstream read as `bars(symbol, '1D')`, so the two
 * halves are always one day's.
 */
export async function extendedBars(symbol: string): Promise<Bar[]> {
	return nasdaq.intradayExtended(symbol.toUpperCase());
}

/** The next scheduled report. Read per symbol — see `nasdaq.earningsDate`. */
export type EarningsDate = nasdaq.NextEarnings;

/* ---- The company record ------------------------------------------------- */

/** finviz's short interest, with Nasdaq's date and change for the same report (`ApiShortInterest`). */
export interface ShortInterest {
	shares: number;
	percentOfFloat?: number;
	floatShares?: number;
	daysToCover?: number;
	source: 'finviz';
	asOf: string;
	settlementDate?: string;
	changePct?: number;
}

export interface Targets {
	low?: number;
	mean?: number;
	high?: number;
	consensus?: string;
	analystCount: number;
	buy: number;
	hold: number;
	sell: number;
}

export interface TrailingReturns {
	d5?: number;
	m1?: number;
	m3?: number;
	m6?: number;
	y1?: number;
	/** The 5-session return minus the benchmark's over the same sessions. */
	relative5d?: number;
}

export interface CompanyRecord {
	symbol: string;
	name: string;
	sector?: string;
	industry?: string;
	exchange?: string;
	assetClass?: string;

	/** Nasdaq's share count, from the screener feed's row (`domain/marketCap.ts`). */
	sharesOutstanding?: number;
	/** `sharesOutstanding` at the price store's price, joined when answered. */
	marketCap?: number;
	peTTM?: number;
	peForward?: number;
	epsTTM?: number;
	epsForward?: number;
	dividendYield?: number;
	annualDividend?: number;
	beta?: number;
	week52Low?: number;
	week52High?: number;
	avgVolume?: number;

	targets?: Targets;
	shortInterest?: ShortInterest;
	positioning?: Positioning;
	returns?: TrailingReturns;
	earnings?: EarningsDate;

	/** Upstreams that failed, by name. Empty when everything answered. */
	partial: string[];
	at: number;
}

/**
 * Everything the drawer shows for one symbol.
 *
 * Eight upstream reads, settled together. Held for an hour, because none of it
 * is a ticking quantity: a P/E, a price target and a short-interest report do
 * not change between two glances, and the price that *does* tick comes from
 * `snapshot` on its own far shorter cadence.
 */
export async function company(symbol: string): Promise<CompanyRecord | null> {
	const sym = symbol.toUpperCase();

	/*
	 * The next earnings date is read beside the record rather than inside it.
	 * Composed in, a read that failed or had not landed was held for the
	 * record's hour as though the company had no date — which is how AAPL and
	 * WMT came to read "No date announced". Out here it keeps its own cache, a
	 * failure is retried on the next request, and `partial` says it failed.
	 *
	 * Short interest is finviz's, a lookup in memory (`server/shortFloat.ts`),
	 * joined here rather than inside the hour's cache so the morning's run
	 * shows as soon as it is loaded and a week-old run stops showing on the day
	 * it turns a week old. Nasdaq's report is read only beside a finviz row,
	 * and only for the two facts finviz does not print — the settlement date
	 * and the change — kept only when it is the same report (`sameReport`).
	 */
	const finviz = shortOf(sym);

	const [record, next, report] = await Promise.allSettled([
		cached(
			`company:${sym}`,
			// A record missing a read that failed is held for minutes, not the
			// hour: the read is asked again soon, and `partial` stops saying so.
			{
				ttl: (r) => (r?.partial.length ? PARTIAL_TTL_MS : 60 * 60_000),
				staleWhileRevalidate: 60 * 60_000
			},
			() => buildCompany(sym)
		),
		nasdaq.earningsDate(sym),
		finviz ? nasdaq.shortInterest(sym) : Promise.resolve(null)
	]);

	if (record.status === 'rejected') throw record.reason;
	if (!record.value) return null;

	const failed = [
		...(next.status === 'rejected' ? ['earnings-date'] : []),
		...(report.status === 'rejected' ? ['short-interest'] : [])
	];
	const joined: CompanyRecord = {
		...record.value,
		// The share count at the store's price now, outside the hour's cache, so
		// it is the screener row's figure at the same moment (#405).
		marketCap: capAt(record.value.sharesOutstanding, prices.price(sym)?.px),
		shortInterest: finviz && {
			...finviz,
			...sameReport(finviz.shares, report.status === 'fulfilled' ? report.value : undefined)
		},
		earnings: next.status === 'fulfilled' ? (next.value ?? undefined) : undefined,
		partial: [...record.value.partial, ...failed]
	};
	return joined;
}

/** How long a record with a failed read stands before that read is asked again. */
const PARTIAL_TTL_MS = 2 * 60_000;

const SOURCE_NAMES = [
	'quote',
	'summary',
	'valuation',
	'targets',
	'history',
	'benchmark',
	'chain'
];

async function buildCompany(sym: string): Promise<CompanyRecord | null> {
	/*
	 * The classification the map draws, read from the map's own feed so the
	 * header's tag and the tile cannot word one industry two ways (see
	 * `nasdaq.screenerRow`). Settled apart and outside `SOURCE_NAMES`: it is
	 * one shared, long-cached read, and when it fails or lacks the name the
	 * summary's sector and industry stand in. It is also the share count's only
	 * source (#405), so a read that *failed* is reported as `screener` in
	 * `partial`; a feed with no row for the name (a fund) is not a failure.
	 */
	const classifying = nasdaq.screenerRow(nasdaqSpelling(sym)).then(
		(row) => ({ row, failed: false }),
		() => ({ row: undefined, failed: true })
	);
	// Never throws: no split known is an empty list.
	const splitting = splitsOf(sym);

	const settled = await Promise.allSettled([
		nasdaq.quote(sym),
		nasdaq.summary(sym),
		nasdaq.valuation(sym),
		nasdaq.targets(sym),
		dailyBars(sym, 400),
		dailyBars(BENCHMARK, 400),
		nasdaq.optionChain(sym)
	]);

	const { row: classified, failed: screenerFailed } = await classifying;

	const ok = <T>(r: PromiseSettledResult<T>): T | undefined =>
		r.status === 'fulfilled' ? (r.value ?? undefined) : undefined;

	const quote = ok(settled[0] as PromiseSettledResult<nasdaq.NasdaqQuote | null>);
	const summary = ok(settled[1] as PromiseSettledResult<nasdaq.NasdaqSummary | null>);
	const valuation = ok(settled[2] as PromiseSettledResult<nasdaq.NasdaqValuation | null>);
	const targetData = ok(settled[3] as PromiseSettledResult<nasdaq.NasdaqTargets | null>);
	const history = ok(settled[4] as PromiseSettledResult<nasdaq.Bar[]>) ?? [];
	const bench = ok(settled[5] as PromiseSettledResult<nasdaq.Bar[]>) ?? [];
	const chainData = ok(settled[6] as PromiseSettledResult<nasdaq.OptionChainRead | null>);

	// Every identity read *failed*: that is the feed down or refusing us, not
	// a symbol nobody has heard of, and it keeps its status rather than being
	// held for an hour as a 404.
	const identity = [settled[0], settled[1], settled[4]];
	if (identity.every((r) => r.status === 'rejected')) {
		throw (identity[0] as PromiseRejectedResult).reason;
	}

	// Nothing answered for identity: no upstream has heard of this symbol, which
	// is a 404 rather than an empty record.
	if (!quote && !summary && !history.length) return null;

	const partial = settled
		.map((r, i) => (r.status === 'rejected' ? SOURCE_NAMES[i] : null))
		.filter((n): n is string => n !== null);
	// The feed is the share count's only source (#405): a read that failed is
	// `partial`, so the record is held minutes and the cap draws as failed — not
	// an hour of "no cap". No row for the symbol (a fund) is absent, not failed.
	if (screenerFailed) partial.push('screener');

	const closes = history.map((b) => b.close);
	const px = quote?.px ?? closes.at(-1);

	/*
	 * Per-share figures around a split. The bars are in new shares
	 * (`dailyBars`); Nasdaq's quote, summary, valuation and targets pages are
	 * not restated with them, so each is shown only where it can be shown to
	 * be in new shares, and is absent otherwise (`domain/splits.ts`
	 * `perShareShown`). A name with no recent split shows everything.
	 */
	const year = history.slice(-252);
	const week52High = summary?.week52High ?? quote?.week52High;
	const week52Low = summary?.week52Low ?? quote?.week52Low;
	const shown = perShareShown(await splitting, {
		lastClose: closes.at(-1),
		yearHigh: year.length ? Math.max(...year.map((b) => b.high)) : undefined,
		yearLow: year.length ? Math.min(...year.map((b) => b.low)) : undefined,
		week52High,
		week52Low,
		targetMean: targetData?.mean
	});
	const perShare = shown.fundamentals;

	/* Beta and relative strength, against the benchmark ------------------ */

	const aligned = alignClosings(history, bench);
	const own5 = trailingReturn(aligned.a, 5);
	const bench5 = trailingReturn(aligned.b, 5);

	const trailing: TrailingReturns = {
		d5: trailingReturn(closes, 5),
		m1: trailingReturn(closes, 21),
		m3: trailingReturn(closes, 63),
		m6: trailingReturn(closes, 126),
		y1: trailingReturn(closes, 252),
		relative5d: own5 !== undefined && bench5 !== undefined ? own5 - bench5 : undefined
	};

	// Nasdaq's share count: the screener row's cap over the close it was stated
	// at. Not the summary's cap, which is priced at Nasdaq's latest trade —
	// extended and overnight included — and held six hours (#405). The cap is
	// priced outside the cache, in `company`, and by the page at its headline.
	const sharesOutstanding = perShare ? sharesOf(classified?.marketCap, classified?.close) : undefined;

	return {
		symbol: sym,
		// The screener row is Nasdaq's too, and names the listing the same way;
		// it stands in when the quote page failed, as it does for the tag.
		name: quote?.name || classified?.name || sym,
		sector: classified?.sector ?? summary?.sector,
		industry: classified?.industry ?? summary?.industry,
		exchange: quote?.exchange,
		assetClass: quote?.assetClass,

		sharesOutstanding,
		// Nasdaq's own P/E where it has one, otherwise price over the trailing
		// EPS already summed here — same definition, and it covers the names the
		// dividends page carries no ratio for.
		...(perShare
			? {
					peTTM: valuation?.peTTM ?? (px && valuation?.epsTTM ? px / valuation.epsTTM : undefined),
					peForward: px && valuation?.epsForward ? px / valuation.epsForward : undefined,
					epsTTM: valuation?.epsTTM,
					epsForward: valuation?.epsForward,
					dividendYield: summary?.dividendYield,
					annualDividend: summary?.annualDividend
				}
			: {}),
		beta: beta(returns(aligned.a), returns(aligned.b)),
		...(shown.week52 ? { week52Low, week52High } : {}),
		avgVolume: summary?.avgVolume,

		targets: targetData
			? {
					...(shown.targets
						? { low: targetData.low, mean: targetData.mean, high: targetData.high }
						: targetData.mean !== undefined || targetData.low !== undefined || targetData.high !== undefined
							? { withheld: true as const }
							: {}),
					consensus: targetData.consensus,
					analystCount: targetData.analystCount,
					buy: targetData.buy,
					hold: targetData.hold,
					sell: targetData.sell
				}
			: undefined,
		positioning: chainData ? positioningOf(chainData) : undefined,
		returns: trailing,

		partial,
		at: Date.now()
	} satisfies CompanyRecord;
}

/* ---- Reported earnings -------------------------------------------------- */

/** One reported quarter, in the shape the wire carries. */
export interface EarningsPrint {
	period: string;
	reported: string;
	hour?: string;
	epsEstimate?: number;
	epsActual?: number;
	revenueEstimate?: number;
	revenueActual?: number;
	guidance?: string;
}

export interface EarningsHistory {
	symbol: string;
	prints: EarningsPrint[];
	quarters: number;
	origin: nasdaq.HistoryOrigin;
	missing?: string[];
	at: number;
}

/**
 * The quarters a symbol has already reported, newest first.
 *
 * Thin, and deliberately so: the join that makes this interesting — the EPS
 * surprise table against the income statement, on the fiscal quarter — is one
 * vendor's business and lives in `nasdaq.earningsHistory`. What happens here is
 * what happens for every per-symbol read: the vendor's shape becomes the wire's.
 *
 * `revenueEstimate`, `guidance` and `hour` are not set, and not by oversight —
 * `ApiEarningsPrint` records which upstream would have to exist for each. They
 * are left off the object entirely rather than written as `undefined`, because
 * absent is the answer and a key holding `undefined` is the same answer said
 * twice.
 *
 * No `partial` here, unlike `company()`. That record composes eight reads and a
 * caller needs to know which fell over; this one has the quarters, has none —
 * an empty list says so — or failed, and a failure is thrown with its status.
 * The one in-between state is a history rebuilt from the calendar that could
 * not place every quarter, and `missing` names those quarters so a short
 * history is never passed off as a whole one. `nasdaq.historyPlan` is where a
 * silent surprise table is told apart from a company that has never reported.
 */
export async function earningsHistory(symbol: string): Promise<EarningsHistory> {
	const sym = symbol.toUpperCase();
	const { quarters, origin, missing } = await nasdaq.earningsHistory(sym);

	return {
		symbol: sym,
		prints: quarters.map(
			(q): EarningsPrint => ({
				period: q.fiscalQuarterEnd,
				reported: q.reported,
				epsEstimate: q.epsEstimate,
				epsActual: q.epsActual,
				revenueActual: q.revenueActual
			})
		),
		quarters: quarters.length,
		origin,
		...(missing.length ? { missing } : {}),
		at: Date.now()
	};
}
