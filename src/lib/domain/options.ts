import type { ApiChain, ApiChainRow } from '$lib/data/api';
import { clamp, NONE, num, numOr } from './format';
import { readingTime } from './priceStamp';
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
 * None of that survives. Nasdaq publishes the chain its own quote pages are
 * built from — every listed contract's last trade, change, bid, ask, volume
 * and open interest — free and without a key (`server/chain.ts`). So nothing
 * here is solved or modelled: this module only *reshapes* a real chain into
 * the mirrored layout the grid draws. Implied volatility and the greeks are
 * not shown at all, because no keyless source publishes them honestly
 * (`design/chain-from-nasdaq.md`, section 4), and the expected move that was
 * built on IV is now the at-the-money straddle — two published mids added.
 *
 * The chain is a reading surface, so nothing here prices a position: the ticket
 * that used to sit under the grid, and the payoff maths behind it, are gone.
 */

/**
 * One strike, both sides.
 *
 * Every figure is optional, and that is a property of real chains rather
 * than defensiveness: a strike far from the money has no two-sided market,
 * and Nasdaq prints `--` — never zero — where it has no figure, volume and
 * open interest included. A missing cell prints a dash and draws no bar.
 */
export interface ChainRow {
	K: number;
	clast?: number;
	cchg?: number;
	cbid?: number;
	cask?: number;
	plast?: number;
	pchg?: number;
	pbid?: number;
	pask?: number;
	cvol?: number;
	pvol?: number;
	coi?: number;
	poi?: number;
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
	/** Inside spot ± the at-the-money straddle: the accent bracket. */
	inMove: boolean;
	/** The max-pain strike: the diamond. */
	maxPain: boolean;
}

/** The straddle's range on a track under its figure, as fractions of the listed strikes' span. */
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
	/** Spot, the price store's. Absent: no spot rule, no shading, no straddle. */
	S?: number;
	step: number;
	dte: number;
	expiry: string;
	expiries: ExpiryChip[];
	/** The at-the-money straddle, `18.00`, or an em dash. */
	straddle: string;
	/** The straddle as a share of spot, `5.1% of spot`, or an em dash. */
	straddlePct: string;
	/** `355 strike`: where the straddle was read. Absent without one. */
	straddleAt?: string;
	/** Spot less and plus the straddle, or em dashes. */
	straddleLo: string;
	straddleHi: string;
	/** The straddle's range on the listed strikes. Absent without one or two strikes. */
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
	/** Index of the last strike at or below spot — the dashed rule goes after it. `-1` without spot. */
	spotIndex: number;
	/** `Nasdaq · read 5:23 PM PST`: when we read the chain, on the reader's clock. */
	provenance: string;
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
 * stock is gets the spot rule, and spot ± what the at-the-money straddle
 * costs gets the bracket on the strike column.
 */

/**
 * A bar's length as a share of the largest, 0–1.
 *
 * Zero when there is nothing to scale against — a whole expiry with no open
 * interest is real, and dividing by its zero would draw every bar full, or
 * `NaN` wide. A negative or non-finite count is drawn as no bar.
 */
export function barShare(value: number | undefined, max: number): number {
	if (value === undefined || !(max > 0) || !(value > 0) || !Number.isFinite(value) || !Number.isFinite(max)) return 0;
	return clamp(value / max, 0, 1);
}

/** Spot ± the straddle, or absent without either. */
export function moveRange(
	spot: number | undefined,
	straddle: number | undefined
): { lo: number; hi: number } | undefined {
	if (straddle === undefined || !Number.isFinite(straddle) || straddle < 0) return undefined;
	if (spot === undefined || !Number.isFinite(spot)) return undefined;
	return { lo: spot - straddle, hi: spot + straddle };
}

/** Whether a strike is inside spot ± the straddle, ends included. */
export function inMove(strike: number, range: { lo: number; hi: number } | undefined): boolean {
	return !!range && strike >= range.lo && strike <= range.hi;
}

/**
 * Spot ± the straddle, and the spot, on a track spanning the listed strikes.
 *
 * The span is the strikes this expiry lists on screen, so the band says how
 * much of the grid below it the range covers. Clamped to the track: a move wider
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
 * diamond mean — naming only the marks that are drawn. No spot, no shading.
 */
export function chainFootnote(
	drawn: { bars: boolean; bracket: boolean; diamond: boolean },
	shading = true
): string {
	const parts = shading ? ['Shaded cells are in the money.'] : [];
	if (drawn.bars) {
		parts.push(
			'The bars behind volume and open interest are each drawn against the largest in this expiry.'
		);
	}
	if (drawn.bracket && drawn.diamond) {
		parts.push(
			'The bracket on the strike column is spot ± the at-the-money straddle, and the diamond marks max pain.'
		);
	} else if (drawn.bracket) {
		parts.push('The bracket on the strike column is spot ± the at-the-money straddle.');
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
	clast: r.callLast,
	cchg: r.callChange,
	cbid: r.callBid,
	cask: r.callAsk,
	plast: r.putLast,
	pchg: r.putChange,
	pbid: r.putBid,
	pask: r.putAsk,
	cvol: r.callVolume,
	pvol: r.putVolume,
	coi: r.callOI,
	poi: r.putOI
});

/** The largest of the figures given; an absent cell is not a zero, it is skipped. */
const largest = (values: (number | undefined)[]): number =>
	values.reduce<number>((max, v) => (v !== undefined && Number.isFinite(v) && v > max ? v : max), 0);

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
export function chainView(
	api: ApiChain | undefined,
	clock: { now?: number; timeZone?: string; locale?: string } = {}
): ChainData | undefined {
	if (!api) return undefined;

	const rows = api.rows.map(toRow);
	const step = stepOf(rows);
	const maxOI = largest(rows.flatMap((r) => [r.coi, r.poi]));
	const maxVol = largest(rows.flatMap((r) => [r.cvol, r.pvol]));
	const S = api.spot;

	// The dashed rule sits after the last strike at or below spot. `-1` when spot
	// is below every listed strike, or there is no spot, and then no rule is drawn.
	let spotIndex = -1;
	if (S !== undefined) {
		for (let i = 0; i < rows.length; i++) {
			if (rows[i].K <= S) spotIndex = i;
		}
	}

	const st = S === undefined ? undefined : api.straddle;
	const range = moveRange(S, st);
	const marks = rows.map((r) => ({
		inMove: inMove(r.K, range),
		maxPain: api.maxPain !== undefined && Math.abs(r.K - api.maxPain) < 1e-9
	}));
	const track =
		S === undefined
			? undefined
			: moveTrack(
					rows.map((r) => r.K),
					S,
					range
				);

	return {
		rows,
		marks,
		maxOI,
		maxVol,
		S,
		step,
		dte: api.dte,
		expiry: api.expiry,
		expiries: expiryChips(api),
		straddle: st === undefined ? NONE : num(st),
		straddlePct: st === undefined || !S ? NONE : `${((st / S) * 100).toFixed(1)}% of spot`,
		straddleAt:
			st === undefined || api.straddleStrike === undefined
				? undefined
				: `${strikeLabel(api.straddleStrike, step)} strike`,
		straddleLo: range ? num(range.lo) : NONE,
		straddleHi: range ? num(range.hi) : NONE,
		track,
		trackLabel:
			track && range && S !== undefined
				? `Spot plus or minus the straddle, ${num(range.lo)} to ${num(range.hi)}, on the listed strikes from ` +
					`${strikeLabel(track.from, step)} to ${strikeLabel(track.to, step)}, with the spot at ${num(S)}`
				: undefined,
		pcr: numOr(api.putCallOI),
		pcrNote: putCallNote(api.putCallOI),
		split: oiSplit(api.totalCallOI, api.totalPutOI),
		callOI: api.totalCallOI.toLocaleString('en-US'),
		putOI: api.totalPutOI.toLocaleString('en-US'),
		maxPain: api.maxPain === undefined ? NONE : strikeLabel(api.maxPain, step),
		spotIndex,
		provenance: `Nasdaq · read ${readingTime(api.at, clock.now ?? Date.now(), {
			seconds: false,
			timeZone: clock.timeZone,
			locale: clock.locale
		})}`
	};
}
