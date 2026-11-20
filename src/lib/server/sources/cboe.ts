/**
 * Cboe — the option chain, and the quote that comes with it.
 *
 * `cdn.cboe.com/api/global/delayed_quotes/…` is the feed behind Cboe's own
 * public quote pages: delayed, free, no key, and it carries the two things no
 * free equity API does — a full chain with greeks and open interest, and a
 * 30-day implied volatility for the underlying.
 *
 * Two endpoints, and the chain one is a superset:
 *
 * - `quotes/{symbol}.json` — last, bid/ask, OHLC, previous close, volume, IV30.
 * - `options/{symbol}.json` — all of the above *plus* every listed contract.
 *
 * The chain payload is large (~1.6 MB for AAPL, 3,600 contracts) which is
 * exactly why it is fetched on the server and cached: a browser doing this per
 * symbol would be unusable, and it can't anyway — no CORS headers.
 *
 * ## Contract symbols
 *
 * OCC format, fixed width from the right: `AAPL260805C00205000` is root
 * `AAPL`, expiry `2026-08-05`, `C`all, strike `205.000`. The root is whatever
 * precedes those 15 characters, so it is taken by offset rather than by
 * matching letters — roots contain digits often enough to break a `[A-Z]+`.
 */

import { cboeRefusal, cboeShape } from '$lib/domain/cboeAnswer';
import { cached } from '../cache';
import { upstream, UpstreamError } from '../http';

const BASE = 'https://cdn.cboe.com/api/global/delayed_quotes';

/** Quotes tick; the chain does not tick nearly as fast and costs far more. */
const QUOTE_TTL_MS = 20_000;
const QUOTE_SWR_MS = 60_000;
const CHAIN_TTL_MS = 5 * 60_000;
const CHAIN_SWR_MS = 10 * 60_000;

interface CboeQuoteBody {
	timestamp?: string;
	data?: CboeUnderlying;
}

interface CboeUnderlying {
	symbol?: string;
	security_type?: string;
	current_price?: number;
	price_change?: number;
	price_change_percent?: number;
	bid?: number;
	ask?: number;
	open?: number;
	high?: number;
	low?: number;
	close?: number;
	prev_day_close?: number;
	volume?: number;
	/** 30-day implied volatility, in *percent* — 25.735 means 25.7%. */
	iv30?: number;
	iv30_change?: number;
	last_trade_time?: string;
}

interface CboeContract {
	option: string;
	bid: number;
	ask: number;
	iv: number;
	open_interest: number;
	volume: number;
	delta: number;
	gamma: number;
	vega: number;
	theta: number;
	rho: number;
	theo: number;
	last_trade_price: number;
	prev_day_close: number;
	change: number;
	percent_change: number;
}

interface CboeOptionsBody {
	timestamp?: string;
	data?: CboeUnderlying & { options?: CboeContract[] };
}

/**
 * One read of the feed, classified (`domain/cboeAnswer.ts`): the body when it
 * is the shape the feed sends, `null` when the root has no file, and a thrown
 * `UpstreamError` — never `null` — for a refusal or a shape nobody has seen,
 * so a failure is not cached as an absent root.
 */
async function read<T>(
	url: string,
	source: string,
	kind: 'quote' | 'chain',
	timeoutMs?: number
): Promise<T | null> {
	let body: unknown;
	try {
		body = await upstream<unknown>(url, { source, timeoutMs });
	} catch (e) {
		if (e instanceof UpstreamError && cboeRefusal(e.status, e.answer?.body) === 'none') return null;
		throw e;
	}
	if (cboeShape(body, kind) === 'unrecognised') {
		throw new UpstreamError(source, 502, `${source} sent a body of a shape it has not sent before`);
	}
	return body as T;
}

/**
 * Cboe writes class-share tickers without the separator — `BRK.B` is `BRKB`,
 * and index roots take a leading underscore. Everything else is passed through.
 */
export function cboeSymbol(symbol: string): string {
	const s = symbol.toUpperCase().trim();
	if (s.startsWith('^')) return `_${s.slice(1)}`;
	return s.replace(/[.\-/]/g, '');
}

export interface CboeQuote {
	symbol: string;
	px: number;
	open: number;
	high: number;
	low: number;
	prevClose: number;
	volume: number;
	bid?: number;
	ask?: number;
	/** 30-day implied volatility as a *fraction* — 0.257, not 25.7. */
	iv30?: number;
	at: number;
}

function toQuote(symbol: string, d: CboeUnderlying, stamp?: string): CboeQuote | null {
	const px = d.current_price ?? d.close;
	const prevClose = d.prev_day_close ?? d.close;

	// No price and no previous close means Cboe has no record of this root —
	// the same "well-formed body of nothing" an unknown ticker produces.
	if (!px || !prevClose) return null;

	// `timestamp` is when Cboe wrote the file, in UTC without an offset — not
	// Eastern, as this once assumed. On Saturday 31 October 2026 at 06:57 UTC
	// INTC's read "2026-10-31 06:13:17"; as Eastern that is 10:13 UTC, three
	// hours in the future, and every stamp observed was behind the UTC clock.
	// (`last_trade_time` *is* Eastern wall time — "2026-10-30T15:59:59".) Read
	// with an explicit `Z` so the server's own zone cannot move it, and only
	// when it parses cleanly; now otherwise.
	const at = stamp ? Date.parse(`${stamp.trim().replace(' ', 'T')}Z`) : NaN;

	return {
		symbol,
		px,
		open: d.open || px,
		high: d.high || px,
		low: d.low || px,
		prevClose,
		volume: d.volume ?? 0,
		bid: d.bid || undefined,
		ask: d.ask || undefined,
		// Reported in percent; every consumer here wants the fraction.
		iv30: d.iv30 ? d.iv30 / 100 : undefined,
		at: Number.isFinite(at) ? at : Date.now()
	};
}

/** A delayed quote, or null when Cboe carries no such root; a refusal throws. */
export async function quote(symbol: string): Promise<CboeQuote | null> {
	const root = cboeSymbol(symbol);

	return cached(
		`cboe:quote:${root}`,
		{ ttl: QUOTE_TTL_MS, staleWhileRevalidate: QUOTE_SWR_MS },
		async () => {
			const body = await read<CboeQuoteBody>(`${BASE}/quotes/${root}.json`, 'cboe/quotes', 'quote');
			return body?.data ? toQuote(symbol.toUpperCase(), body.data, body.timestamp) : null;
		}
	);
}

/**
 * A name's 30-day implied volatility, as a fraction, and nothing else from the
 * quote. Cboe is not a price source (CLAUDE.md, "The terminal's headline price
 * and day move"): the snapshot reads this for `iv30` alone, from the same
 * cached read, so no price, close, range or volume of Cboe's reaches it.
 */
export async function iv30(symbol: string): Promise<number | undefined> {
	return (await quote(symbol))?.iv30;
}

/* ---- The chain ---------------------------------------------------------- */

export interface ContractLeg {
	bid: number;
	ask: number;
	/** Implied volatility as a fraction. Cboe sends 0 when it can't solve one. */
	iv: number;
	delta: number;
	gamma: number;
	vega: number;
	theta: number;
	oi: number;
	volume: number;
	/** Cboe's own theoretical value — the fallback when there is no two-sided market. */
	theo: number;
	last: number;
}

export interface ChainStrike {
	strike: number;
	call?: ContractLeg;
	put?: ContractLeg;
}

export interface ChainExpiry {
	/** `YYYY-MM-DD`. */
	date: string;
	strikes: ChainStrike[];
}

export interface CboeChain {
	symbol: string;
	quote: CboeQuote;
	expiries: ChainExpiry[];
}

/** `AAPL260805C00205000` -> parts, or null when it isn't an OCC symbol. */
function parseContract(occ: string): { date: string; type: 'C' | 'P'; strike: number } | null {
	if (occ.length < 16) return null;

	const strikeRaw = occ.slice(-8);
	const type = occ.slice(-9, -8);
	const yymmdd = occ.slice(-15, -9);

	if (!/^\d{8}$/.test(strikeRaw) || (type !== 'C' && type !== 'P') || !/^\d{6}$/.test(yymmdd)) {
		return null;
	}

	return {
		date: `20${yymmdd.slice(0, 2)}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}`,
		type,
		// Strike is in thousandths: `00205000` is 205.000.
		strike: Number(strikeRaw) / 1000
	};
}

function toLeg(c: CboeContract): ContractLeg {
	return {
		bid: c.bid ?? 0,
		ask: c.ask ?? 0,
		iv: c.iv ?? 0,
		delta: c.delta ?? 0,
		gamma: c.gamma ?? 0,
		vega: c.vega ?? 0,
		theta: c.theta ?? 0,
		oi: c.open_interest ?? 0,
		volume: c.volume ?? 0,
		theo: c.theo ?? 0,
		last: c.last_trade_price ?? 0
	};
}

/**
 * The whole chain for a root, grouped by expiry and strike: `null` when the
 * root has no options file, a thrown `UpstreamError` when the feed refused us
 * or answered a shape this does not know.
 *
 * Contracts arrive as one flat list in no useful order, so this is where they
 * become a grid. Expiries and strikes both come out ascending, which is the
 * order every consumer wants and the order a chain is conventionally read in.
 */
export async function chain(symbol: string): Promise<CboeChain | null> {
	const root = cboeSymbol(symbol);

	return cached(
		`cboe:chain:${root}`,
		{ ttl: CHAIN_TTL_MS, staleWhileRevalidate: CHAIN_SWR_MS },
		async () => {
			const body = await read<CboeOptionsBody>(
				`${BASE}/options/${root}.json`,
				'cboe/options',
				'chain',
				// The payload runs to megabytes; the default is not always enough.
				25_000
			);

			const data = body?.data;
			if (!data) return null;

			const q = toQuote(symbol.toUpperCase(), data, body.timestamp);
			if (!q) return null;

			const byExpiry = new Map<string, Map<number, ChainStrike>>();

			for (const contract of data.options ?? []) {
				const parsed = parseContract(contract.option ?? '');
				if (!parsed) continue;

				let strikes = byExpiry.get(parsed.date);
				if (!strikes) {
					strikes = new Map();
					byExpiry.set(parsed.date, strikes);
				}

				let row = strikes.get(parsed.strike);
				if (!row) {
					row = { strike: parsed.strike };
					strikes.set(parsed.strike, row);
				}

				if (parsed.type === 'C') row.call = toLeg(contract);
				else row.put = toLeg(contract);
			}

			const expiries: ChainExpiry[] = [...byExpiry.entries()]
				.map(([date, strikes]) => ({
					date,
					strikes: [...strikes.values()].sort((a, b) => a.strike - b.strike)
				}))
				.sort((a, b) => (a.date < b.date ? -1 : 1));

			return { symbol: symbol.toUpperCase(), quote: q, expiries } satisfies CboeChain;
		}
	);
}
