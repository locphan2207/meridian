import type { ApiChain, ApiChainRow } from '$lib/data/api';
import { clamp, NONE, num, numOr, volPct } from './format';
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
	/** `Aug 21, 2027`, for the "later" menu, where a year can be two away. */
	long: string;
	dte: number;
}

/** What the strike column marks on one row. */
export interface StrikeMark {
	/** Inside spot ± the expected move: the accent bracket. */
	inMove: boolean;
	/** The max-pain strike: the diamond. */
	maxPain: boolean;
}

/** The expected move's track under its figure, as fractions of the listed strikes' span. */
export interface MoveTrack {
	/** The lowest and highest strike this expiry lists on screen. */
	from: number;
	to: number;
	/** Where the band starts and how wide it is, 0–1 of the span. */
	left: number;
	width: number;
	/** Where the spot sits, 0–1 of the span. */
	spot: number;
}

export interface ChainData {
	rows: ChainRow[];
	/** One per row: the bracket and the diamond. */
	marks: StrikeMark[];
	/** The largest open interest on screen, either side, for scaling the OI bars. */
	maxOI: number;
	/** The largest volume on screen, either side, for scaling the volume bars. */
	maxVol: number;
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
	/** The expected move on the listed strikes. Absent without a move or two strikes. */
	track?: MoveTrack;
	/** The track's accessible name. */
	trackLabel?: string;
	/** Put/call on open interest, this expiry only. */
	pcr: string;
	/** The same word Signals prints under its ratio. Absent with no ratio. */
	pcrNote?: string;
	/** This expiry's call and put open interest as shares of their sum. Absent when both are zero. */
	split?: { call: number; put: number };
	/** `18,442` and `20,099`, the counts under the split. */
	callOI: string;
	putOI: string;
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

/** `2027-12-17` -> `Dec 17, 2027`. */
function longLabel(date: string): string {
	const [y, m, d] = date.split('-').map(Number);
	if (!y || !m || !d) return date;
	return `${MONTHS[m - 1]} ${String(d).padStart(2, '0')}, ${y}`;
}

/*
 * ## The bars, the bracket and the diamond (#244)
 *
 * The owner's rule for this screen: no green or red on the option chain;
 * colour says how much and where the stock is, never which way. Every contract
 * has a buyer and a seller, so volume and open interest have no direction —
 * they get a bar in the accent, drawn against the largest on screen. Where the
 * stock is gets the spot rule, and where it is expected to be by expiry gets
 * the bracket on the strike column.
 */

/**
 * A bar's length as a share of the largest, 0–1.
 *
 * Zero when there is nothing to scale against — a whole expiry with no open
 * interest is real, and dividing by its zero would draw every bar full, or
 * `NaN` wide. A negative or non-finite count is drawn as no bar.
 */
export function barShare(value: number, max: number): number {
	if (!(max > 0) || !(value > 0) || !Number.isFinite(value) || !Number.isFinite(max)) return 0;
	return clamp(value / max, 0, 1);
}

/** Spot ± the expected move, or absent without one. */
export function moveRange(
	spot: number,
	expectedMove: number | undefined
): { lo: number; hi: number } | undefined {
	if (expectedMove === undefined || !Number.isFinite(expectedMove) || expectedMove < 0) return undefined;
	if (!Number.isFinite(spot)) return undefined;
	return { lo: spot - expectedMove, hi: spot + expectedMove };
}

/** Whether a strike is inside the expected move, ends included. */
export function inMove(strike: number, range: { lo: number; hi: number } | undefined): boolean {
	return !!range && strike >= range.lo && strike <= range.hi;
}

/**
 * The expected move and the spot on a track spanning the listed strikes.
 *
 * The span is the strikes this expiry lists on screen, so the band says how
 * much of the grid below it the move covers. Clamped to the track: a move wider
 * than the listed strikes fills it rather than running off its ends. Absent
 * without a move, or with fewer than two distinct strikes to span.
 */
export function moveTrack(
	strikes: number[],
	spot: number,
	range: { lo: number; hi: number } | undefined
): MoveTrack | undefined {
	if (!range || strikes.length < 2) return undefined;
	const from = Math.min(...strikes);
	const to = Math.max(...strikes);
	const span = to - from;
	if (!(span > 0)) return undefined;
	const at = (v: number) => clamp((v - from) / span, 0, 1);
	const left = at(range.lo);
	return { from, to, left, width: at(range.hi) - left, spot: at(spot) };
}

/** Calls' and puts' shares of this expiry's open interest; absent when there is none. */
export function oiSplit(calls: number, puts: number): { call: number; put: number } | undefined {
	const c = Number.isFinite(calls) && calls > 0 ? calls : 0;
	const p = Number.isFinite(puts) && puts > 0 ? puts : 0;
	const total = c + p;
	if (!total) return undefined;
	return { call: c / total, put: p / total };
}

/**
 * Which expiries the one-row control draws, and which go behind "N later".
 *
 * `widths` are each chip's drawn width, in the order of `expiries`; `available`
 * the row's width after its label; `menu` the menu button's widest width. All
 * of them fit, and there is no menu. Otherwise the nearest expiries are drawn
 * in order while they fit beside the menu — and the chosen one is always drawn,
 * in its place in the order, because a control that hides its own value says
 * nothing about what the grid below it is showing. The rest, in order, are the
 * menu's.
 *
 * Before anything is measured every width is 0 and everything "fits"; the
 * row's own `overflow: hidden` holds that one frame.
 */
export function expiryRow<T extends { date: string }>(
	expiries: T[],
	selected: string | undefined,
	widths: number[],
	available: number,
	gap: number,
	menu: number
): { shown: T[]; later: T[] } {
	const w = (i: number) => widths[i] ?? 0;
	const all = expiries.reduce((sum, _, i) => sum + w(i) + (i ? gap : 0), 0);
	if (all <= available) return { shown: expiries, later: [] };

	const s = expiries.findIndex((e) => e.date === selected);
	const budget = available - menu - gap;
	let used = s >= 0 ? w(s) + gap : 0;
	const keep = new Set<number>(s >= 0 ? [s] : []);
	for (let i = 0; i < expiries.length; i++) {
		if (i === s) continue;
		if (used + w(i) + gap > budget) break;
		used += w(i) + gap;
		keep.add(i);
	}

	return {
		shown: expiries.filter((_, i) => keep.has(i)),
		later: expiries.filter((_, i) => !keep.has(i))
	};
}

/** `2029-01-19` -> `Jan 2029`. */
export function monthYear(date: string): string {
	const [y, m] = date.split('-').map(Number);
	return y && m ? `${MONTHS[m - 1]} ${y}` : date;
}

/** `14 later, to Jan 2029` — the menu button's face. */
export function laterLabel(later: { date: string }[]): string {
	const last = later.at(-1);
	return last ? `${later.length} later, to ${monthYear(last.date)}` : '';
}

/**
 * The sentence under the grid: what the shading, the bars, the bracket and the
 * diamond mean — naming only the marks that are drawn.
 */
export function chainFootnote(drawn: { bars: boolean; bracket: boolean; diamond: boolean }): string {
	const parts = ['Shaded cells are in the money.'];
	if (drawn.bars) {
		parts.push(
			'The bars behind volume and open interest are each drawn against the largest in this expiry.'
		);
	}
	if (drawn.bracket && drawn.diamond) {
		parts.push('The bracket on the strike column is the expected move, and the diamond marks max pain.');
	} else if (drawn.bracket) {
		parts.push('The bracket on the strike column is the expected move.');
	} else if (drawn.diamond) {
		parts.push('The diamond on the strike column marks max pain.');
	}
	return parts.join(' ');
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

/** The expiry chips a chain lists, for the expiry row. */
export function expiryChips(api: Pick<ApiChain, 'expiries'>): ExpiryChip[] {
	return api.expiries.map((e) => ({
		date: e.date,
		label: chipLabel(e.date),
		long: longLabel(e.date),
		dte: e.dte
	}));
}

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
	const maxVol = rows.reduce((max, r) => Math.max(max, r.cvol, r.pvol), 0);

	// The dashed rule sits after the last strike at or below spot. `-1` when spot
	// is below every listed strike, which the grid reads as "before the first row".
	let spotIndex = -1;
	for (let i = 0; i < rows.length; i++) {
		if (rows[i].K <= api.spot) spotIndex = i;
	}

	const em = api.expectedMove;
	const range = moveRange(api.spot, em);
	const marks = rows.map((r) => ({
		inMove: inMove(r.K, range),
		maxPain: api.maxPain !== undefined && Math.abs(r.K - api.maxPain) < 1e-9
	}));
	const track = moveTrack(
		rows.map((r) => r.K),
		api.spot,
		range
	);

	return {
		rows,
		marks,
		maxOI,
		maxVol,
		S: api.spot,
		step,
		dte: api.dte,
		expiry: api.expiry,
		expiries: expiryChips(api),
		// At-the-money for this expiry, or a dash. It used to fall back to the
		// underlying's 30-day figure under the same "at the money" label — a
		// different quantity passed off as this one.
		iv: volPct(api.atmIv),
		em: em === undefined ? NONE : num(em),
		emPct: em === undefined || !api.spot ? NONE : `${((em / api.spot) * 100).toFixed(1)}%`,
		emLo: em === undefined ? NONE : num(api.spot - em),
		emHi: em === undefined ? NONE : num(api.spot + em),
		track,
		trackLabel:
			track && range
				? `The expected move, ${num(range.lo)} to ${num(range.hi)}, on the listed strikes from ` +
					`${strikeLabel(track.from, step)} to ${strikeLabel(track.to, step)}, with the spot at ${num(api.spot)}`
				: undefined,
		pcr: numOr(api.putCallOI),
		pcrNote: putCallNote(api.putCallOI),
		split: oiSplit(api.totalCallOI, api.totalPutOI),
		callOI: api.totalCallOI.toLocaleString('en-US'),
		putOI: api.totalPutOI.toLocaleString('en-US'),
		maxPain: api.maxPain === undefined ? NONE : num(api.maxPain, 0),
		spotIndex
	};
}
