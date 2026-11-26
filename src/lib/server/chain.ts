/**
 * The option chain, as the grid reads it.
 *
 * Everything here is measured off real listed contracts, and nothing is
 * solved: Nasdaq publishes each contract's last, change, bid, ask, volume and
 * open interest, and no keyless source publishes an implied volatility or a
 * greek honestly (`design/chain-from-nasdaq.md`, section 4), so neither is
 * shown. What this module does is *reduce*: pick an expiry, window it around
 * the money, and derive the three figures the context strip states — the
 * at-the-money straddle, max pain and the put/call ratio.
 *
 * One read serves every expiry: `nasdaq.optionChain` holds the whole chain
 * for five minutes, so changing expiry is a reshape of what is already in
 * memory. Spot is the price store's, through the same composition the
 * terminal header reads (`market.ts` `snapshots`), so the chain's spot rule
 * and the header cannot disagree. Without it there is no spot rule, no
 * in-the-money shading and no straddle — never Nasdaq's `lastTrade` string.
 */

import { marketToday } from '$lib/domain/intraday';
import {
	atmStraddle,
	maxPainOf,
	strikeWindow,
	totalsOf,
	type ChainLeg,
	type NasdaqChain
} from '$lib/domain/nasdaqChain';
import { snapshots } from './market';
import * as nasdaq from './sources/nasdaq';

export interface ChainRow {
	strike: number;
	callLast?: number;
	callChange?: number;
	callBid?: number;
	callAsk?: number;
	putLast?: number;
	putChange?: number;
	putBid?: number;
	putAsk?: number;
	callVolume?: number;
	putVolume?: number;
	callOI?: number;
	putOI?: number;
}

export interface ChainView {
	symbol: string;
	spot?: number;
	/** Every listed expiry, ascending, with days to expiry. */
	expiries: { date: string; dte: number }[];
	expiry: string;
	dte: number;
	rows: ChainRow[];
	/** The call's and put's mids added, at the strike nearest spot. */
	straddle?: number;
	/** The strike the straddle was read at. */
	straddleStrike?: number;
	maxPain?: number;
	putCallOI?: number;
	putCallVolume?: number;
	totalCallOI: number;
	totalPutOI: number;
	at: number;
}

/** A well-formed expiry the chain does not list: a 404, never the nearest one instead. */
export class UnlistedExpiry extends Error {
	constructor(readonly expiry: string) {
		super(`expiry ${expiry} is not listed`);
		this.name = 'UnlistedExpiry';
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

const toRow = (strike: number, c: ChainLeg, p: ChainLeg): ChainRow => ({
	strike,
	callLast: c.last,
	callChange: c.change,
	callBid: c.bid,
	callAsk: c.ask,
	callVolume: c.volume,
	callOI: c.oi,
	putLast: p.last,
	putChange: p.change,
	putBid: p.bid,
	putAsk: p.ask,
	putVolume: p.volume,
	putOI: p.oi
});

/** The spot the header shows, or none when no snapshot answers. Never thrown. */
async function spotOf(symbol: string): Promise<number | undefined> {
	try {
		const [snap] = await snapshots([symbol]);
		return snap && Number.isFinite(snap.px) && snap.px > 0 ? snap.px : undefined;
	} catch {
		return undefined;
	}
}

export async function optionChain(symbol: string, expiry?: string): Promise<ChainView | null> {
	const sym = symbol.toUpperCase();
	// `null` for "no listed options" or "no such listing"; a vendor fault, a
	// refusal or a timeout throws, and the route answers it as a 502.
	const [data, spot] = await Promise.all([nasdaq.optionChain(sym), spotOf(sym)]);
	if (!data || !data.expiries.length) return null;

	// Contracts linger in the payload on the day they settle; an expiry already
	// past is not a market anyone is looking at.
	const today = marketToday(Date.now());
	const live = data.expiries.filter((e) => e.date >= today);
	const usable = live.length ? live : data.expiries;

	const chosen = expiry === undefined ? usable[0] : usable.find((e) => e.date === expiry);
	if (!chosen) throw new UnlistedExpiry(expiry!);

	const rows = strikeWindow(chosen.strikes, spot, STRIKE_WINDOW).map((s) => toRow(s.strike, s.call, s.put));

	// Max pain and the ratios are over the *whole* expiry rather than the
	// displayed window: open interest far from the money is exactly what moves
	// both, and windowing first would bias them toward spot.
	const t = totalsOf(chosen.strikes);
	const straddle = atmStraddle(chosen.strikes, spot);

	return {
		symbol: sym,
		...(spot !== undefined ? { spot } : {}),
		expiries: usable.map((e) => ({ date: e.date, dte: daysTo(e.date) })),
		expiry: chosen.date,
		dte: daysTo(chosen.date),
		rows,
		straddle: straddle?.value,
		straddleStrike: straddle?.strike,
		maxPain: maxPainOf(chosen.strikes),
		putCallOI: t.callOI ? t.putOI / t.callOI : undefined,
		putCallVolume: t.callVol ? t.putVol / t.callVol : undefined,
		totalCallOI: t.callOI,
		totalPutOI: t.putOI,
		at: data.at
	} satisfies ChainView;
}

/** Put/call and open-interest totals across every listed expiry. */
export interface Positioning {
	putCallOI?: number;
	putCallVolume?: number;
	totalCallOI?: number;
	totalPutOI?: number;
	expiryCount?: number;
}

export function positioningOf(data: NasdaqChain): Positioning {
	const t = totalsOf(data.expiries.flatMap((e) => e.strikes));
	return {
		putCallOI: t.callOI ? t.putOI / t.callOI : undefined,
		putCallVolume: t.callVol ? t.putVol / t.callVol : undefined,
		totalCallOI: t.callOI,
		totalPutOI: t.putOI,
		expiryCount: data.expiries.length
	};
}

export { maxPainOf };
