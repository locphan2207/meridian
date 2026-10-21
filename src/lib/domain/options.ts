import type { ApiChain, ApiChainRow } from '$lib/data/api';
import { NONE, num, numOr, volPct } from './format';
import { putCallNote } from './sentiment';

/**
 * The option chain, as the grid reads it.
 *
 * ## What this file used to be
 *
 * Everything the grid drew was a simulation, and an elaborate one.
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
 * The chain is a reading surface, so nothing here prices a position: the ticket
 * that used to sit under the grid, and the payoff maths behind it, are gone.
 */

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
	/** At-the-money implied vol for this expiry. An em dash without one. */
	iv: string;
	/** Expected move: S × IV × √T. */
	em: string;
	emPct: string;
	emLo: string;
	emHi: string;
	/** Put/call on open interest, this expiry only. */
	pcr: string;
	/** The same word Signals prints under its ratio. Absent with no ratio. */
	pcrNote?: string;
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
		// At-the-money for this expiry, or a dash. It used to fall back to the
		// underlying's 30-day figure under the same "at the money" label — a
		// different quantity passed off as this one.
		iv: volPct(api.atmIv),
		em: em === undefined ? NONE : num(em),
		emPct: em === undefined || !api.spot ? NONE : `${((em / api.spot) * 100).toFixed(1)}%`,
		emLo: em === undefined ? NONE : num(api.spot - em),
		emHi: em === undefined ? NONE : num(api.spot + em),
		pcr: numOr(api.putCallOI),
		pcrNote: putCallNote(api.putCallOI),
		maxPain: api.maxPain === undefined ? NONE : num(api.maxPain, 0),
		spotIndex
	};
}
