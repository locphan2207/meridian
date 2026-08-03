import { DB } from '$lib/data/mock/db';
import { clamp, num } from './format';
import { hash, rng } from './random';

export const EXPIRIES = [
	{ label: 'Aug 07', dte: 5 },
	{ label: 'Aug 14', dte: 12 },
	{ label: 'Aug 21', dte: 19 },
	{ label: 'Sep 18', dte: 47 },
	{ label: 'Oct 16', dte: 75 },
	{ label: "Jan 15 '27", dte: 166 }
] as const;

export type OptionType = 'C' | 'P';
export type Side = 'B' | 'S';

export interface Leg {
	t: OptionType;
	side: Side;
	K: number;
	price: number;
}

export interface ChainRow {
	K: number;
	iv: number;
	cbid: number;
	cask: number;
	pbid: number;
	pask: number;
	cdelta: number;
	pdelta: number;
	gamma: number;
	vega: number;
	theta: number;
	cvol: number;
	pvol: number;
	coi: number;
	poi: number;
}

export interface ChainData {
	rows: ChainRow[];
	maxOI: number;
	/** Spot. */
	S: number;
	step: number;
	dte: number;
	iv: string;
	ivRank: string;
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

/** Strike spacing widens with the underlying, as real chains do. */
function strikeStep(spot: number): number {
	return spot > 500 ? 10 : spot > 250 ? 5 : spot > 100 ? 2.5 : 1;
}

/** Strikes print with the precision their spacing implies. */
export function strikeLabel(K: number, step: number): string {
	return num(K, step < 1 ? 0 : step === 2.5 ? 1 : 0);
}

const cache = new Map<string, ChainData>();

export function chain(symbol: string, expiryLabel: string): ChainData {
	const key = `${symbol}|${expiryLabel}`;
	const hit = cache.get(key);
	if (hit) return hit;

	const d = DB[symbol];
	const S = d.px;
	const expiry = EXPIRIES.find((e) => e.label === expiryLabel) ?? EXPIRIES[2];
	const T = expiry.dte / 365;
	const r = rng(hash(symbol + expiryLabel));
	const step = strikeStep(S);
	const atm = Math.round(S / step) * step;

	const rows: ChainRow[] = [];
	for (let i = -5; i <= 5; i++) {
		const K = atm + i * step;
		// Moneyness, then a lognormal-ish sigma and a bell curve around it.
		// This is a caricature of Black-Scholes, not the real thing — enough to
		// make the surface behave (smile, decay, delta ramp) without a solver.
		const m = (S - K) / S;
		const iv = d.iv0 * (1 + Math.abs(m) * 2.2) + (m < 0 ? 0.012 : 0.024);
		const sigma = Math.max(0.02, iv * Math.sqrt(T));
		const bell = Math.exp(-Math.pow(m / sigma, 2) / 2);
		const timeValue = S * sigma * 0.4 * Math.max(0.04, bell);

		const callPrice = Math.max(S - K, 0) + timeValue;
		const putPrice = Math.max(K - S, 0) + timeValue;
		const spread = Math.max(0.02, callPrice * 0.012 + 0.03);
		// Liquidity thins as you move away from the money.
		const near = Math.max(0.12, 1 - Math.abs(i) / 6);

		rows.push({
			K,
			iv,
			cbid: Math.max(0.01, callPrice - spread),
			cask: callPrice + spread,
			pbid: Math.max(0.01, putPrice - spread),
			pask: putPrice + spread,
			cdelta: clamp(0.5 + (m / sigma) * 0.42, 0.015, 0.985),
			pdelta: clamp(0.5 + (m / sigma) * 0.42, 0.015, 0.985) - 1,
			gamma: ((0.4 * bell) / (S * sigma)) * 10,
			vega: S * 0.01 * bell * Math.sqrt(T) * 1.6,
			theta: -(timeValue / Math.max(3, expiry.dte)) * 1.15,
			cvol: Math.round((900 + r() * 5200) * near),
			pvol: Math.round((700 + r() * 4400) * near),
			coi: Math.round((3800 + r() * 26000) * near),
			poi: Math.round((3200 + r() * 23000) * near)
		});
	}

	const maxOI = Math.max(...rows.map((x) => Math.max(x.coi, x.poi)));

	// Max pain: the strike where total payout to option holders is smallest.
	const maxPain = rows
		.map((x) => ({
			K: x.K,
			pay: rows.reduce(
				(sum, y) => sum + Math.max(x.K - y.K, 0) * y.coi + Math.max(y.K - x.K, 0) * y.poi,
				0
			)
		}))
		.sort((a, b) => a.pay - b.pay)[0].K;

	const em = S * d.iv0 * Math.sqrt(T);
	const pcr = rows.reduce((s, x) => s + x.poi, 0) / rows.reduce((s, x) => s + x.coi, 0);

	let spotIndex = -1;
	rows.forEach((row, i) => {
		if (row.K <= S) spotIndex = i;
	});

	const data: ChainData = {
		rows,
		maxOI,
		S,
		step,
		dte: expiry.dte,
		spotIndex,
		iv: `${(d.iv0 * 100).toFixed(1)}%`,
		ivRank: `${d.ivr}%`,
		em: `±${num(em)}`,
		emPct: `±${((em / S) * 100).toFixed(1)}%`,
		emLo: num(S - em),
		emHi: num(S + em),
		pcr: pcr.toFixed(2),
		maxPain: strikeLabel(maxPain, step)
	};

	cache.set(key, data);
	return data;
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
