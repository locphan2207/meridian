import type { ApiChain, ApiChainRow } from '$lib/data/api';
import { NONE, num, numOr, volPct } from './format';

/**
 * The option chain, as the grid and the ticket read it.
 *
 * ## What this file used to be
 *
 * Everything below the ticket section was a simulation, and an elaborate one.
 * `EXPIRIES` was six hard-coded date labels that never advanced. Strikes were
 * spaced by a rule of thumb around a fixture price. Implied volatility was a
 * fake smile, `iv0 * (1 + |moneyness| * 2.2)`. Prices came from what the code
 * itself called "a caricature of Black–Scholes". Delta was a linear ramp, the
 * other greeks were closed-form approximations of nothing in particular, and
 * volume and open interest were a seeded RNG with a liquidity taper. The whole
 * surface was then cached per `(symbol, expiry)` in an unbounded map, so it
 * never moved again.
 *
 * None of that survives. Cboe publishes the chain its own quote pages are built
 * from — every listed contract, with the bid, ask, implied volatility, greeks
 * and open interest it marks them at — free and without a key. So nothing here
 * is solved or modelled: this module only *reshapes* a real chain into the
 * mirrored layout the grid draws.
 *
 * ## What survives, and why
 *
 * The ticket section below. That was always real mathematics — a vertical's max
 * gain genuinely is the width minus the debit — it was simply being applied to
 * invented leg prices. Given real ones it is correct as written, which is why it
 * is untouched.
 */

export type OptionType = 'C' | 'P';
export type Side = 'B' | 'S';

export interface Leg {
	t: OptionType;
	side: Side;
	K: number;
	price: number;
}

/**
 * One strike, both sides.
 *
 * Every price and greek is optional, and that is a property of real chains
 * rather than defensiveness: a strike far from the money has no two-sided
 * market, and Cboe reports an implied volatility of zero where it could not
 * solve one — which is not a volatility, so it arrives as absent.
 */
export interface ChainRow {
	K: number;
	cbid?: number;
	cask?: number;
	pbid?: number;
	pask?: number;
	/** Per leg. The put side is never derived from the call side — see `api.ts`. */
	civ?: number;
	piv?: number;
	cdelta?: number;
	pdelta?: number;
	cgamma?: number;
	pgamma?: number;
	cvega?: number;
	pvega?: number;
	ctheta?: number;
	ptheta?: number;
	cvol: number;
	pvol: number;
	coi: number;
	poi: number;
}

export interface ExpiryChip {
	/** `YYYY-MM-DD` — what selecting this chip stores and re-requests. */
	date: string;
	/** `Aug 21`, for the chip face. */
	label: string;
	dte: number;
}

export interface ChainData {
	rows: ChainRow[];
	/** The largest open interest on screen, for scaling the OI bars. */
	maxOI: number;
	/** Spot. */
	S: number;
	step: number;
	dte: number;
	expiry: string;
	expiries: ExpiryChip[];
	iv: string;
	/** Expected move: S × IV × √T. */
	em: string;
	emPct: string;
	emLo: string;
	emHi: string;
	pcr: string;
	maxPain: string;
	/** Index of the last strike at or below spot — the dashed rule goes after it. */
	spotIndex: number;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `2026-08-21` -> `Aug 21`. Split rather than parsed, to avoid a UTC day shift. */
function chipLabel(date: string): string {
	const [, m, d] = date.split('-').map(Number);
	if (!m || !d) return date;
	return `${MONTHS[m - 1]} ${String(d).padStart(2, '0')}`;
}

/**
 * The gap between adjacent listed strikes.
 *
 * Measured from the chain rather than guessed from the spot price, which is what
 * the old `strikeStep` did. Real chains list at intervals the exchange chose,
 * and they are not a function of price alone — weeklies on a liquid name are
 * often finer than the rule of thumb predicted. The minimum observed gap is the
 * honest answer, and it is only used to decide decimal places.
 */
function stepOf(rows: ChainRow[]): number {
	if (rows.length < 2) return 1;
	let min = Infinity;
	for (let i = 1; i < rows.length; i++) {
		const gap = rows[i].K - rows[i - 1].K;
		if (gap > 0) min = Math.min(min, gap);
	}
	return Number.isFinite(min) ? min : 1;
}

/** Strikes print with the precision their spacing implies. */
export function strikeLabel(K: number, step: number): string {
	return num(K, step < 1 ? 2 : step < 2.5 ? 1 : step === 2.5 ? 1 : 0);
}

const toRow = (r: ApiChainRow): ChainRow => ({
	K: r.strike,
	cbid: r.callBid,
	cask: r.callAsk,
	pbid: r.putBid,
	pask: r.putAsk,
	civ: r.callIv,
	piv: r.putIv,
	cdelta: r.callDelta,
	pdelta: r.putDelta,
	cgamma: r.callGamma,
	pgamma: r.putGamma,
	cvega: r.callVega,
	pvega: r.putVega,
	ctheta: r.callTheta,
	ptheta: r.putTheta,
	cvol: r.callVolume,
	pvol: r.putVolume,
	coi: r.callOI,
	poi: r.putOI
});

/**
 * Reshape a fetched chain for the grid.
 *
 * `undefined` in, `undefined` out. The caller distinguishes three states that
 * used to be one: still loading, no listed options for this name, and a chain in
 * hand. The simulated version could only ever be the third.
 */
export function chainView(api: ApiChain | undefined): ChainData | undefined {
	if (!api) return undefined;

	const rows = api.rows.map(toRow);
	const step = stepOf(rows);
	const maxOI = rows.reduce((max, r) => Math.max(max, r.coi, r.poi), 0);

	// The dashed rule sits after the last strike at or below spot. `-1` when spot
	// is below every listed strike, which the grid reads as "before the first row".
	let spotIndex = -1;
	for (let i = 0; i < rows.length; i++) {
		if (rows[i].K <= api.spot) spotIndex = i;
	}

	const em = api.expectedMove;

	return {
		rows,
		maxOI,
		S: api.spot,
		step,
		dte: api.dte,
		expiry: api.expiry,
		expiries: api.expiries.map((e) => ({
			date: e.date,
			label: chipLabel(e.date),
			dte: e.dte
		})),
		// At-the-money for this expiry where there is one, else the underlying's
		// 30-day figure — a different quantity, so it is only a fallback.
		iv: volPct(api.atmIv ?? api.iv30),
		em: em === undefined ? NONE : num(em),
		emPct: em === undefined || !api.spot ? NONE : `${((em / api.spot) * 100).toFixed(1)}%`,
		emLo: em === undefined ? NONE : num(api.spot - em),
		emHi: em === undefined ? NONE : num(api.spot + em),
		pcr: numOr(api.putCallOI),
		maxPain: api.maxPain === undefined ? NONE : num(api.maxPain, 0),
		spotIndex
	};
}

/* -------------------------------------------------------------------------
 * Ticket pricing
 *
 * Single legs and verticals are computed exactly. Anything else shows "—":
 * the design is explicit that guessing at a number is worse than declining
 * to state one.
 * ---------------------------------------------------------------------- */

export interface TicketPricing {
	hasLegs: boolean;
	netLabel: 'Net debit' | 'Net credit';
	/** Per contract — options are 100 shares. */
	net: string;
	maxGain: string;
	maxLoss: string;
	breakeven: string;
}

const dollars = (v: number) => `$${num(v * 100, 0)}`;

export function priceTicket(legs: Leg[]): TicketPricing {
	const net = legs.reduce((sum, l) => sum + (l.side === 'B' ? l.price : -l.price), 0);
	const debit = net >= 0;
	const calls = legs.filter((l) => l.t === 'C');
	const puts = legs.filter((l) => l.t === 'P');

	// A vertical is two same-type legs on opposite sides.
	const isVertical =
		legs.length === 2 &&
		(calls.length === 2 || puts.length === 2) &&
		legs[0].side !== legs[1].side;
	const width = isVertical ? Math.abs(legs[0].K - legs[1].K) : 0;
	const cost = Math.abs(net);

	const single = legs.length === 1;

	return {
		hasLegs: legs.length > 0,
		netLabel: debit ? 'Net debit' : 'Net credit',
		net: dollars(cost),
		maxGain: single
			? debit
				? 'Unlimited'
				: dollars(cost)
			: isVertical
				? dollars(debit ? width - cost : cost)
				: '—',
		maxLoss: single
			? debit
				? dollars(cost)
				: 'Undefined'
			: isVertical
				? dollars(debit ? cost : width - cost)
				: '—',
		breakeven: single
			? num(legs[0].t === 'C' ? legs[0].K + cost : legs[0].K - cost)
			: isVertical
				? num(
						calls.length === 2
							? Math.min(legs[0].K, legs[1].K) + cost
							: Math.max(legs[0].K, legs[1].K) - cost
					)
				: '—'
	};
}

export function legLabel(leg: Leg, step: number): string {
	return `${leg.side === 'B' ? 'Buy' : 'Sell'} ${strikeLabel(leg.K, step)} ${leg.t === 'C' ? 'call' : 'put'}`;
}
