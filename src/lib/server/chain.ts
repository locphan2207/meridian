/**
 * The option chain, as the grid reads it.
 *
 * Everything here is measured off real listed contracts. The version this
 * replaced computed a caricature of Black–Scholes to invent a surface; nothing
 * is solved here at all, because Cboe publishes the greeks and the implied
 * volatility it marks each contract at. What this module does instead is
 * *reduce*: pick an expiry, window it around the money, and derive the four
 * figures the context strip states — expected move, max pain, the put/call
 * ratio, and at-the-money implied vol.
 */

import { marketToday } from '$lib/domain/intraday';
import { UpstreamError } from './http';
import * as cboe from './sources/cboe';

export interface ChainRow {
	strike: number;
	callBid?: number;
	callAsk?: number;
	putBid?: number;
	putAsk?: number;
	/** Per leg, not per strike — see the note in `api.ts` on why skew matters. */
	callIv?: number;
	putIv?: number;
	callDelta?: number;
	putDelta?: number;
	callGamma?: number;
	putGamma?: number;
	callVega?: number;
	putVega?: number;
	callTheta?: number;
	putTheta?: number;
	callVolume: number;
	putVolume: number;
	callOI: number;
	putOI: number;
}

export interface ChainView {
	symbol: string;
	spot: number;
	/** Every listed expiry, ascending, with days to expiry. */
	expiries: { date: string; dte: number }[];
	expiry: string;
	dte: number;
	rows: ChainRow[];
	/** At-the-money implied volatility for this expiry, as a fraction. */
	atmIv?: number;
	/** The underlying's 30-day implied volatility, as a fraction. */
	iv30?: number;
	/** S × IV × √T for this expiry. */
	expectedMove?: number;
	maxPain?: number;
	putCallOI?: number;
	putCallVolume?: number;
	totalCallOI: number;
	totalPutOI: number;
	at: number;
}

/**
 * "This name has no listed options", told apart from "the feed is down".
 *
 * `sources/cboe.ts` answers `null` only for a root with no options file, and
 * throws for anything else — a refusal (Cloudflare's block page is a `403`,
 * the status a missing file has too: `domain/cboeAnswer.ts`), a timeout, a
 * body of a shape nobody has seen. A thrown read is rethrown as a `502`,
 * keeping the upstream's own words and status in its message, because a
 * failure of Cboe's is not a 4xx of ours. The tab then draws its error panel
 * in those words, where a `404` would tell it there are no options. (The
 * stale banner is the price feed's alone; a chain failure does not raise it.)
 */
async function chainOrNone(symbol: string): Promise<cboe.CboeChain | null> {
	try {
		return await cboe.chain(symbol);
	} catch (e) {
		if (e instanceof UpstreamError && e.status > 0 && e.status < 500) {
			throw new UpstreamError(e.source, 502, e.message, e.answer);
		}
		throw e;
	}
}

/** Whole days between now and an expiry's close. A same-day expiry is 0. */
function daysTo(date: string): number {
	const target = Date.parse(`${date}T20:00:00Z`);
	return Math.max(0, Math.round((target - Date.now()) / 864e5));
}

/**
 * A real chain runs past sixty strikes per expiry and the grid shows a
 * handful, so the window is applied on the server rather than shipping the
 * whole surface to the browser.
 */
const STRIKE_WINDOW = 8;

export async function optionChain(symbol: string, expiry?: string): Promise<ChainView | null> {
	const sym = symbol.toUpperCase();
	const data = await chainOrNone(sym);
	if (!data || !data.expiries.length) return null;

	const spot = data.quote.px;

	// Contracts linger in the payload on the day they settle; an expiry already
	// past is not a market anyone is looking at.
	const today = marketToday(Date.now());
	const live = data.expiries.filter((e) => e.date >= today);
	const usable = live.length ? live : data.expiries;

	const chosen = usable.find((e) => e.date === expiry) ?? usable[0];

	// Nearest the money, then back into ascending order for display.
	const windowed = [...chosen.strikes]
		.sort((a, b) => Math.abs(a.strike - spot) - Math.abs(b.strike - spot))
		.slice(0, STRIKE_WINDOW * 2 + 1)
		.sort((a, b) => a.strike - b.strike);

	const rows: ChainRow[] = windowed.map((s) => ({
		strike: s.strike,
		callBid: s.call?.bid,
		callAsk: s.call?.ask,
		putBid: s.put?.bid,
		putAsk: s.put?.ask,
		// Cboe sends 0 for an IV it could not solve — a strike with no two-sided
		// market. Zero is not a volatility, so it reads as absent.
		callIv: s.call?.iv || undefined,
		putIv: s.put?.iv || undefined,
		callDelta: s.call?.delta,
		putDelta: s.put?.delta,
		callGamma: s.call?.gamma,
		putGamma: s.put?.gamma,
		callVega: s.call?.vega,
		putVega: s.put?.vega,
		callTheta: s.call?.theta,
		putTheta: s.put?.theta,
		callVolume: s.call?.volume ?? 0,
		putVolume: s.put?.volume ?? 0,
		callOI: s.call?.oi ?? 0,
		putOI: s.put?.oi ?? 0
	}));

	// At-the-money IV: the strike closest to spot that actually carries one. Either
	// leg will do — at the money the two are within a fraction of each other, and
	// requiring the call side would drop a strike that only quotes puts.
	const atmIv = [...rows]
		.sort((a, b) => Math.abs(a.strike - spot) - Math.abs(b.strike - spot))
		.map((r) => r.callIv ?? r.putIv)
		.find((iv) => iv !== undefined);

	const dte = daysTo(chosen.date);
	// √T in years. A same-day expiry still has hours of life in it, so T is
	// floored rather than collapsing the expected move to zero.
	const t = Math.max(dte, 0.5) / 365;

	let callOI = 0;
	let putOI = 0;
	let callVol = 0;
	let putVol = 0;
	for (const s of chosen.strikes) {
		callOI += s.call?.oi ?? 0;
		putOI += s.put?.oi ?? 0;
		callVol += s.call?.volume ?? 0;
		putVol += s.put?.volume ?? 0;
	}

	return {
		symbol: sym,
		spot,
		expiries: usable.map((e) => ({ date: e.date, dte: daysTo(e.date) })),
		expiry: chosen.date,
		dte,
		rows,
		atmIv,
		iv30: data.quote.iv30,
		expectedMove: atmIv ? spot * atmIv * Math.sqrt(t) : undefined,
		// Max pain and the ratios are computed over the *whole* expiry rather
		// than the displayed window: open interest far from the money is exactly
		// what moves both, and windowing first would bias them toward spot.
		maxPain: maxPainOf(chosen.strikes),
		putCallOI: callOI ? putOI / callOI : undefined,
		putCallVolume: callVol ? putVol / callVol : undefined,
		totalCallOI: callOI,
		totalPutOI: putOI,
		at: data.quote.at
	} satisfies ChainView;
}

/**
 * The strike at which option holders collectively receive the least.
 *
 * Evaluated at every listed strike: for a candidate settlement price K, calls
 * struck below K pay K−strike per contract and puts struck above K pay
 * strike−K. The minimum of that total is max pain.
 */
function maxPainOf(strikes: cboe.ChainStrike[]): number | undefined {
	if (!strikes.length) return undefined;

	let best: number | undefined;
	let least = Infinity;

	for (const candidate of strikes) {
		let payout = 0;
		for (const s of strikes) {
			payout += Math.max(candidate.strike - s.strike, 0) * (s.call?.oi ?? 0);
			payout += Math.max(s.strike - candidate.strike, 0) * (s.put?.oi ?? 0);
		}
		if (payout < least) {
			least = payout;
			best = candidate.strike;
		}
	}

	return best;
}

/** Put/call and open-interest totals across every listed expiry. */
export interface Positioning {
	putCallOI?: number;
	putCallVolume?: number;
	totalCallOI?: number;
	totalPutOI?: number;
	expiryCount?: number;
}

export function positioningOf(data: cboe.CboeChain): Positioning {
	let callOI = 0;
	let putOI = 0;
	let callVol = 0;
	let putVol = 0;

	for (const expiry of data.expiries) {
		for (const strike of expiry.strikes) {
			callOI += strike.call?.oi ?? 0;
			putOI += strike.put?.oi ?? 0;
			callVol += strike.call?.volume ?? 0;
			putVol += strike.put?.volume ?? 0;
		}
	}

	return {
		putCallOI: callOI ? putOI / callOI : undefined,
		putCallVolume: callVol ? putVol / callVol : undefined,
		totalCallOI: callOI,
		totalPutOI: putOI,
		expiryCount: data.expiries.length
	};
}
