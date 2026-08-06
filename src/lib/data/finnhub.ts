import type {
	EarningsEvent,
	Fundamentals,
	Headline,
	MarketDataProvider,
	Profile,
	Ratings,
	Snapshot,
	StreamStatus,
	SymbolMatch,
	Trade
} from './provider';
import { restUrl, streamUrl } from './transport';

/**
 * Finnhub adapter.
 *
 * Nine endpoints. `/quote` is a REST snapshot carrying the previous close and
 * the websocket carries trade prints that are *price only* — a day move needs
 * both, since the stream can tell you AAPL just traded at 232.18 but not what
 * that means, so `prevClose` comes off the snapshot and is held for the life of
 * the session. `/search` and `/news` are what search reads: the first resolves
 * a typed fragment to real listings, the second is the live wire.
 *
 * The other five fill the drawer: `/stock/profile2`, `/stock/metric`,
 * `/stock/recommendation`, `/calendar/earnings` and `/company-news`. All five
 * are on the free tier. The ones that would finish the job are not — see the
 * tier note below, which is the reason the disclosure chip still exists.
 *
 * ## What this vendor will not sell on the free tier
 *
 * Checked against the tier flags Finnhub publishes with its own docs, not from
 * memory. These return 403 with a valid free key:
 *
 * - `/stock/price-target` — so the 12-month target scale stays simulated.
 * - `/stock/social-sentiment` — so the crowd column stays simulated.
 * - `/news-sentiment`, `/stock/upgrade-downgrade` — no per-article scoring.
 * - `/stock/candle` — no historical bars, which is why the chart is a
 *   TradingView embed fetching its own data rather than ours.
 * - `/indicator`, `/scan/*` — so the seven checks stay derived locally.
 *
 * There is no options endpoint on any tier here, so the chain is simulated for
 * a different reason again: the vendor simply doesn't carry it.
 */

/** Free tier allows 60 REST calls/minute. Snapshots go out in small waves. */
const BATCH = 6;
const BATCH_GAP_MS = 1100;

/**
 * Tickers worth returning: US common shares, plus the single dotted class
 * suffix that names like `BRK.B` carry.
 *
 * `/search` answers a US query with the cross-listings too — `AAPL.MX`,
 * `AAPL.SW`, structured notes, warrants — and `/quote` returns zeros for all of
 * them on this tier. A row that can't be priced is worse than no row, so they
 * are dropped here rather than surfaced and left blank.
 */
const US_TICKER = /^[A-Z]{1,5}(\.[A-Z])?$/;

/** Six rows is already more than the overlay shows without scrolling. */
const LOOKUP_LIMIT = 8;

/** The wire returns ~100 items; this is what search matches words against. */
const HEADLINE_LIMIT = 80;

interface FinnhubQuote {
	/** Current price. */
	c: number;
	/** Change. */
	d: number | null;
	/** Percent change. */
	dp: number | null;
	h: number;
	l: number;
	o: number;
	/** Previous close. */
	pc: number;
	/** Unix seconds. */
	t: number;
}

/**
 * Finnhub answers a rejected request with a status *and* a JSON body naming the
 * reason — "Invalid API key." and "You don't have access to this resource." are
 * 401 and 403 respectively, and they need completely different fixes. Throwing
 * the status alone discards the one part worth reading, which is what the
 * status chip's tooltip and search's footer end up showing.
 */
async function fail(res: Response, endpoint: string): Promise<never> {
	const detail: string = await res
		.json()
		.then((body) => (typeof body?.error === 'string' ? body.error : ''))
		.catch(() => '');

	throw new Error(`finnhub ${endpoint} ${res.status}${detail ? `: ${detail}` : ''}`);
}

async function fetchOne(symbol: string): Promise<Snapshot | null> {
	const res = await fetch(restUrl('/quote', { symbol }));
	if (!res.ok) await fail(res, `/quote ${symbol}`);

	const q: FinnhubQuote = await res.json();

	// An unknown symbol comes back as a well-formed body of zeros rather than a
	// 404, so a zero previous close is the only reliable "not covered" signal.
	if (!q || !q.pc) return null;

	return {
		symbol,
		px: q.c,
		open: q.o,
		high: q.h,
		low: q.l,
		prevClose: q.pc,
		at: (q.t || Math.floor(Date.now() / 1000)) * 1000
	};
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface FinnhubSearchHit {
	/** Company name. */
	description: string;
	displaySymbol: string;
	symbol: string;
	/** Security type, e.g. "Common Stock". */
	type: string;
}

interface FinnhubNews {
	id: number;
	datetime: number;
	headline: string;
	source: string;
	summary: string;
	url: string;
	/** Comma-separated tickers, often empty. */
	related: string;
	category?: string;
}

/**
 * How well a hit answers what was typed. The vendor sorts by its own relevance,
 * which puts `APLE` above `AAPL` for `aapl` often enough to be worth fixing:
 * an exact ticker leads, then a prefix, then everything else in vendor order.
 */
function rank(symbol: string, q: string): number {
	if (symbol === q) return 0;
	if (symbol.startsWith(q)) return 1;
	return 2;
}

/* ---- The company record ------------------------------------------------- */

/** How far back the News tab reads. Free tier allows a year; nobody scrolls it. */
const NEWS_WINDOW_DAYS = 21;

/** Articles kept per symbol. The list pane is the constraint, not the wire. */
const COMPANY_NEWS_LIMIT = 40;

/** How far ahead to look for the next scheduled report. */
const EARNINGS_WINDOW_DAYS = 120;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysFromNow = (n: number) => iso(new Date(Date.now() + n * 864e5));

interface FinnhubProfile2 {
	country?: string;
	currency?: string;
	exchange?: string;
	name?: string;
	ticker?: string;
	ipo?: string;
	marketCapitalization?: number;
	shareOutstanding?: number;
	logo?: string;
	weburl?: string;
	finnhubIndustry?: string;
}

/** The metric map is `Record<string, unknown>` in practice — sparse and untyped. */
interface FinnhubMetrics {
	metric?: Record<string, unknown>;
	series?: unknown;
	symbol?: string;
}

interface FinnhubRecommendation {
	symbol: string;
	period: string;
	strongBuy: number;
	buy: number;
	hold: number;
	sell: number;
	strongSell: number;
}

interface FinnhubEarningsCalendar {
	earningsCalendar?: {
		symbol: string;
		date: string;
		hour?: string;
		year: number;
		quarter: number;
		epsEstimate?: number | null;
		epsActual?: number | null;
	}[];
}

/**
 * Reads the first key that carries a usable number.
 *
 * The metric map is not a fixed schema. Finnhub keys the same concept several
 * ways depending on what it has for a symbol — trailing P/E arrives as `peTTM`
 * for one name and `peBasicExclExtraTTM` for the next, and a name it can't
 * compute one for omits the key entirely rather than sending null. Reading a
 * single spelling therefore produces a grid that is populated for some symbols
 * and blank for others, with no error anywhere to explain it.
 *
 * `null`, `NaN` and non-numeric values are all treated as absent. Zero is not:
 * a zero dividend yield is a real answer and means the company pays nothing.
 */
function metric(map: Record<string, unknown>, ...keys: string[]): number | undefined {
	for (const key of keys) {
		const v = map[key];
		if (typeof v === 'number' && Number.isFinite(v)) return v;
	}
	return undefined;
}

export const finnhub: MarketDataProvider = {
	name: 'finnhub',

	async snapshot(symbols) {
		const out: Snapshot[] = [];
		let firstError: unknown;

		for (let i = 0; i < symbols.length; i += BATCH) {
			const wave = symbols.slice(i, i + BATCH);
			const settled = await Promise.allSettled(wave.map(fetchOne));

			for (const r of settled) {
				// One bad symbol shouldn't sink the wave — the caller keeps the
				// simulated value for anything missing.
				if (r.status === 'fulfilled' && r.value) out.push(r.value);
				else if (r.status === 'rejected') firstError ??= r.reason;
			}

			if (i + BATCH < symbols.length) await sleep(BATCH_GAP_MS);
		}

		// Nothing came back and something threw: that isn't a bad symbol, it's a
		// bad key or a dead endpoint, and swallowing it leaves the caller to
		// guess. Anything short of *total* failure still resolves.
		if (!out.length && firstError) throw firstError;

		return out;
	},

	async lookup(query, signal) {
		// `exchange` narrows to US listings, which is where /quote has coverage.
		// The regex above still runs: the parameter is a hint, not a guarantee.
		const res = await fetch(restUrl('/search', { q: query, exchange: 'US' }), { signal });
		if (!res.ok) await fail(res, '/search');

		const body: { result?: FinnhubSearchHit[] } = await res.json();
		const hits = Array.isArray(body?.result) ? body.result : [];
		const q = query.trim().toUpperCase();

		// Keyed by symbol as it's built: one company arrives several times when
		// it has several listings, and the first spelling is the US one.
		const seen = new Map<string, SymbolMatch>();

		for (const hit of hits) {
			const symbol = (hit.displaySymbol || hit.symbol || '').toUpperCase();
			if (!US_TICKER.test(symbol) || seen.has(symbol)) continue;
			seen.set(symbol, { symbol, name: hit.description ?? '', type: hit.type ?? '' });
		}

		// Stable sort, so hits of equal rank keep the vendor's relevance order.
		return [...seen.values()]
			.toSorted((a, b) => rank(a.symbol, q) - rank(b.symbol, q))
			.slice(0, LOOKUP_LIMIT);
	},

	async headlines(signal) {
		const res = await fetch(restUrl('/news', { category: 'general' }), { signal });
		if (!res.ok) await fail(res, '/news');

		const body: FinnhubNews[] = await res.json();
		const items = Array.isArray(body) ? body : [];

		return items
			// An item with no headline can't be matched, and one with no link
			// can't be opened — either way there's nothing to show.
			.filter((n) => n?.headline && n?.url)
			.slice(0, HEADLINE_LIMIT)
			.map(
				(n): Headline => ({
					id: String(n.id ?? n.url),
					title: n.headline,
					source: n.source ?? '',
					at: (n.datetime || 0) * 1000,
					url: n.url,
					summary: n.summary ?? '',
					related: (n.related ?? '')
						.split(',')
						.map((s) => s.trim().toUpperCase())
						.filter(Boolean)
				})
			);
	},

	async profile(symbol, signal) {
		const res = await fetch(restUrl('/stock/profile2', { symbol }), { signal });
		if (!res.ok) await fail(res, '/stock/profile2');

		const p: FinnhubProfile2 = await res.json();

		// An unknown ticker comes back `{}` rather than a 404. No name is the
		// signal that there is no company here, same shape as `/quote`'s zeros.
		if (!p || !p.name) return null;

		return {
			symbol,
			name: p.name,
			industry: p.finnhubIndustry ?? '',
			exchange: p.exchange ?? '',
			currency: p.currency ?? 'USD',
			marketCap: p.marketCapitalization ?? 0,
			shareOutstanding: p.shareOutstanding ?? 0,
			logo: p.logo ?? '',
			ipo: p.ipo ?? '',
			weburl: p.weburl ?? ''
		} satisfies Profile;
	},

	async fundamentals(symbol, signal) {
		const res = await fetch(restUrl('/stock/metric', { symbol, metric: 'all' }), { signal });
		if (!res.ok) await fail(res, '/stock/metric');

		const body: FinnhubMetrics = await res.json();
		const m = body?.metric;
		if (!m || typeof m !== 'object') return null;

		const out: Fundamentals = {
			symbol,
			marketCap: metric(m, 'marketCapitalization'),
			peTTM: metric(m, 'peTTM', 'peBasicExclExtraTTM', 'peExclExtraTTM', 'peNormalizedAnnual'),
			// Forward P/E is an estimates product on this vendor and estimates are
			// premium. Asked for anyway: the keys cost nothing to try and the
			// caller already handles the field being absent.
			peForward: metric(m, 'forwardPE', 'peForwardAnnual', 'peForward'),
			epsTTM: metric(m, 'epsTTM', 'epsBasicExclExtraItemsTTM', 'epsExclExtraItemsTTM'),
			dividendYield: metric(m, 'dividendYieldIndicatedAnnual', 'currentDividendYieldTTM'),
			beta: metric(m, 'beta'),
			week52High: metric(m, '52WeekHigh'),
			week52Low: metric(m, '52WeekLow'),
			avgVolume: metric(m, '3MonthAverageTradingVolume', '10DayAverageTradingVolume'),
			return5D: metric(m, '5DayPriceReturnDaily'),
			return13W: metric(m, '13WeekPriceReturnDaily'),
			return26W: metric(m, '26WeekPriceReturnDaily'),
			return52W: metric(m, '52WeekPriceReturnDaily'),
			returnYTD: metric(m, 'yearToDatePriceReturnDaily')
		};

		// A map that parsed but yielded nothing is the same as no answer, and
		// saying so lets the caller keep its simulated record wholesale rather
		// than merging an object of undefineds over it.
		const any = Object.values(out).some((v) => typeof v === 'number');
		return any ? out : null;
	},

	async ratings(symbol, signal) {
		const res = await fetch(restUrl('/stock/recommendation', { symbol }), { signal });
		if (!res.ok) await fail(res, '/stock/recommendation');

		const body: FinnhubRecommendation[] = await res.json();
		if (!Array.isArray(body) || !body.length) return null;

		// The vendor returns newest first, but that is a habit rather than a
		// documented guarantee and the periods are directly comparable strings.
		const latest = body.toSorted((a, b) => (a.period < b.period ? 1 : -1))[0];

		return {
			symbol,
			period: latest.period ?? '',
			strongBuy: latest.strongBuy ?? 0,
			buy: latest.buy ?? 0,
			hold: latest.hold ?? 0,
			sell: latest.sell ?? 0,
			strongSell: latest.strongSell ?? 0
		} satisfies Ratings;
	},

	async companyNews(symbol, signal) {
		const res = await fetch(
			restUrl('/company-news', {
				symbol,
				from: daysFromNow(-NEWS_WINDOW_DAYS),
				to: daysFromNow(1)
			}),
			{ signal }
		);
		if (!res.ok) await fail(res, '/company-news');

		const body: FinnhubNews[] = await res.json();
		const items = Array.isArray(body) ? body : [];

		return items
			.filter((n) => n?.headline && n?.url)
			.toSorted((a, b) => (b.datetime ?? 0) - (a.datetime ?? 0))
			.slice(0, COMPANY_NEWS_LIMIT)
			.map(
				(n): Headline => ({
					id: String(n.id ?? n.url),
					title: n.headline,
					source: n.source ?? '',
					at: (n.datetime || 0) * 1000,
					url: n.url,
					summary: n.summary ?? '',
					related: (n.related ?? '')
						.split(',')
						.map((s) => s.trim().toUpperCase())
						.filter(Boolean),
					category: n.category ?? ''
				})
			);
	},

	async earnings(symbol, signal) {
		const res = await fetch(
			restUrl('/calendar/earnings', {
				symbol,
				from: iso(new Date()),
				to: daysFromNow(EARNINGS_WINDOW_DAYS)
			}),
			{ signal }
		);
		if (!res.ok) await fail(res, '/calendar/earnings');

		const body: FinnhubEarningsCalendar = await res.json();
		const rows = Array.isArray(body?.earningsCalendar) ? body.earningsCalendar : [];

		return rows
			.filter((r) => r?.date)
			.toSorted((a, b) => (a.date < b.date ? -1 : 1))
			.map(
				(r): EarningsEvent => ({
					symbol: r.symbol ?? symbol,
					date: r.date,
					hour: r.hour ?? '',
					year: r.year ?? 0,
					quarter: r.quarter ?? 0,
					epsEstimate: r.epsEstimate ?? undefined,
					epsActual: r.epsActual ?? undefined
				})
			);
	},

	stream(symbols, onTrade, onStatus) {
		const url = streamUrl();
		if (!url) {
			onStatus('closed');
			return () => {};
		}

		let socket: WebSocket | null = null;
		let retry: ReturnType<typeof setTimeout> | null = null;
		let attempt = 0;
		let stopped = false;

		function connect() {
			if (stopped) return;

			socket = new WebSocket(url!);

			socket.onopen = () => {
				attempt = 0;
				onStatus('open');
				for (const symbol of symbols) {
					socket?.send(JSON.stringify({ type: 'subscribe', symbol }));
				}
			};

			socket.onmessage = (event) => {
				const msg = JSON.parse(event.data);
				// The server pings on an idle connection; only trades carry data.
				if (msg.type !== 'trade' || !Array.isArray(msg.data)) return;

				const trades: Trade[] = msg.data.map(
					(t: { s: string; p: number; t: number }): Trade => ({
						symbol: t.s,
						px: t.p,
						at: t.t
					})
				);
				if (trades.length) onTrade(trades);
			};

			socket.onerror = () => onStatus('error');

			socket.onclose = () => {
				if (stopped) return;
				onStatus('closed');
				// Backing off to 30s rather than hammering: a closed socket here
				// usually means the key lacks streaming entitlement, and that
				// won't resolve by retrying faster.
				attempt += 1;
				const delay = Math.min(1000 * 2 ** attempt, 30_000);
				retry = setTimeout(connect, delay);
			};
		}

		connect();

		return () => {
			stopped = true;
			if (retry) clearTimeout(retry);
			// Unsubscribing before close is politeness toward the connection
			// cap on the free tier, which counts subscriptions, not sockets.
			if (socket?.readyState === WebSocket.OPEN) {
				for (const symbol of symbols) {
					socket.send(JSON.stringify({ type: 'unsubscribe', symbol }));
				}
			}
			socket?.close();
			socket = null;
		};
	}
};
