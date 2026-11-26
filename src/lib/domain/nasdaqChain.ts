/**
 * Nasdaq's option chain, read: what an answer says, and the chain inside it.
 *
 * `GET /api/quote/{SYM}/option-chain?assetclass=…&fromdate=all&limit=10000`
 * answers every listed expiry of a name in one body (`design/chain-from-nasdaq.md`,
 * section 1, measured 25 November 2026). This module is the whole of how that
 * body is understood, and it is pure so the saved answers under
 * `fixtures/nasdaq/option-chain-*.json` can be read back in a test.
 *
 * ## The four kinds of answer
 *
 * | Answer | Verdict |
 * | --- | --- |
 * | `data` with rows | `chain` |
 * | `data` with `totalRecord: 0`, "Options are not available for this symbol" (SEB) | `none` |
 * | `data: null`, `1001 Symbol not exists.` (ZZZZQ; SPY asked as `stocks`) | `none` |
 * | `data: null`, `1000 Something went wrong` (BRK.B), `rCode 400` with `1011`/`1014`, anything else | `fault` |
 *
 * A fault is thrown by the caller as a 502 and never cached as "no listed
 * options": BRK.B answered `1000` five reads in five and BF.B two in four,
 * then answered, so reading it as absent would have hidden a real chain.
 *
 * ## The rows
 *
 * Each expiry opens with a header row — `expirygroup: "November 27, 2026"`,
 * `strike: null` — and the strike rows under it belong to it until the next
 * header. `expiryDate` ("Nov 27") has no year and is not read. The OCC symbol
 * at the end of `drillDownURL` (`f-----261127c00005000`) carries the date too;
 * it agreed with the header on every one of AAPL's 1,774 rows, and a row where
 * the two differ is dropped rather than filed under either.
 *
 * A figure is a plain decimal string, and `--` is **no figure** — never zero,
 * for volume and open interest as much as for a quote (975 of AAPL's call
 * changes were `--`, and a literal `0` never appeared). `lastTrade` is a
 * display string that once read `(AS OF DEC 31, 1969 19:00)` and is never
 * parsed; `c_colour`/`p_colour` is Nasdaq's in-the-money flag against its own
 * last trade and is not read either. Spot is the price store's.
 */

import type { EnvelopeStatus } from './nasdaqEnvelope';

/** One side of a strike, as published. Every figure may be absent. */
export interface ChainLeg {
	last?: number;
	change?: number;
	bid?: number;
	ask?: number;
	volume?: number;
	oi?: number;
}

export interface ChainStrike {
	strike: number;
	call: ChainLeg;
	put: ChainLeg;
}

export interface ChainExpiry {
	/** `YYYY-MM-DD`. */
	date: string;
	/** Ascending by strike. */
	strikes: ChainStrike[];
}

export interface NasdaqChain {
	/** Ascending by date, every expiry the answer listed. */
	expiries: ChainExpiry[];
}

export type ChainAnswer =
	| { kind: 'chain'; chain: NasdaqChain }
	| { kind: 'none' }
	| { kind: 'fault'; message: string };

interface RawRow {
	expirygroup?: string | null;
	strike?: string | null;
	drillDownURL?: string | null;
	[key: string]: unknown;
}

interface RawBody {
	data?: {
		totalRecord?: number | null;
		table?: { rows?: RawRow[] | null } | null;
	} | null;
	message?: string | null;
	status?: EnvelopeStatus | null;
}

const NO_SUCH_SYMBOL = 1001;

const MONTHS: Record<string, number> = {
	january: 1,
	february: 2,
	march: 3,
	april: 4,
	may: 5,
	june: 6,
	july: 7,
	august: 8,
	september: 9,
	october: 10,
	november: 11,
	december: 12
};

const pad = (n: number) => String(n).padStart(2, '0');

/** `"November 27, 2026"` → `2026-11-27`; anything else is `undefined`. */
export function expiryGroupDate(group: string | null | undefined): string | undefined {
	const m = /^\s*([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\s*$/.exec(group ?? '');
	if (!m) return undefined;
	const month = MONTHS[m[1].toLowerCase()];
	const day = Number(m[2]);
	const year = Number(m[3]);
	if (!month || day < 1 || day > 31) return undefined;
	// Rejects February 30th and its kind: the date must survive a round trip.
	const d = new Date(Date.UTC(year, month - 1, day));
	if (d.getUTCMonth() !== month - 1) return undefined;
	return `${year}-${pad(month)}-${pad(day)}`;
}

/**
 * The OCC symbol at the end of a row's link: `…/aapl--261218c00355000` is
 * expiry `2026-12-18`, a call, strike 355. Fixed width from the right, so the
 * root's padding (`f-----`) does not matter.
 */
export function occOf(url: string | null | undefined): { date: string; right: 'call' | 'put'; strike: number } | undefined {
	const m = /(\d{2})(\d{2})(\d{2})([cp])(\d{8})$/i.exec(url ?? '');
	if (!m) return undefined;
	return {
		date: `20${m[1]}-${m[2]}-${m[3]}`,
		right: m[4].toLowerCase() === 'c' ? 'call' : 'put',
		strike: Number(m[5]) / 1000
	};
}

/**
 * One published figure: a plain decimal, or nothing. `--`, an empty cell, a
 * `null` and anything that is not a number are all absent — never zero.
 */
export function figure(raw: unknown): number | undefined {
	if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
	if (typeof raw !== 'string') return undefined;
	const s = raw.trim().replace(/,/g, '');
	if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return undefined;
	const n = Number(s);
	return Number.isFinite(n) ? n : undefined;
}

function leg(row: RawRow, side: 'c' | 'p'): ChainLeg {
	const out: ChainLeg = {};
	const put = (key: keyof ChainLeg, field: string) => {
		const v = figure(row[`${side}_${field}`]);
		if (v !== undefined) out[key] = v;
	};
	put('last', 'Last');
	put('change', 'Change');
	put('bid', 'Bid');
	put('ask', 'Ask');
	put('volume', 'Volume');
	put('oi', 'Openinterest');
	return out;
}

/** The rows, grouped under their headers. A row that cannot be placed is dropped. */
export function chainRows(rows: RawRow[]): NasdaqChain {
	const byDate = new Map<string, ChainStrike[]>();
	let current: string | undefined;

	for (const row of rows) {
		if (row.strike === null || row.strike === undefined) {
			// A header — or, if its group does not read as a date, nothing the
			// rows after it can be filed under.
			current = expiryGroupDate(row.expirygroup);
			if (current && !byDate.has(current)) byDate.set(current, []);
			continue;
		}
		if (!current) continue;
		const strike = figure(row.strike);
		if (strike === undefined || !(strike > 0)) continue;
		const occ = occOf(row.drillDownURL);
		if (occ && occ.date !== current) continue;
		const list = byDate.get(current)!;
		// One row a strike is the grid's shape and its key. A second row at a
		// strike already listed (none in any fixture) is not merged into the
		// first or summed with it: it is dropped, as a row that cannot be placed.
		if (list.some((s) => s.strike === strike)) continue;
		list.push({ strike, call: leg(row, 'c'), put: leg(row, 'p') });
	}

	const expiries = [...byDate.entries()]
		.filter(([, strikes]) => strikes.length > 0)
		.map(([date, strikes]) => ({ date, strikes: strikes.sort((a, b) => a.strike - b.strike) }))
		.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

	return { expiries };
}

/** What an answer says — see the table at the top of this file. */
export function chainAnswer(body: unknown): ChainAnswer {
	const b = (body ?? {}) as RawBody;
	const messages = b.status?.bCodeMessage ?? [];

	if (b.data) {
		const rows = b.data.table?.rows;
		if (b.data.totalRecord === 0 && !rows?.length) return { kind: 'none' };
		if (!Array.isArray(rows) || !rows.length) {
			return { kind: 'fault', message: 'Nasdaq: an option chain with no rows and no "not available"' };
		}
		const chain = chainRows(rows);
		if (!chain.expiries.length) {
			return { kind: 'fault', message: `Nasdaq: ${rows.length} option-chain rows, none of them readable` };
		}
		return { kind: 'chain', chain };
	}

	if (messages.some((m) => m.code === NO_SUCH_SYMBOL || /symbol not exists/i.test(m.errorMessage ?? ''))) {
		return { kind: 'none' };
	}

	const said = messages.map((m) => [m.code, m.errorMessage].filter(Boolean).join(' ')).find(Boolean);
	return {
		kind: 'fault',
		message: said ? `Nasdaq: ${said}` : `Nasdaq answered rCode ${b.status?.rCode ?? '?'} with no option chain`
	};
}

/* ---- Reductions --------------------------------------------------------- */

/**
 * The strike at which option holders collectively receive the least.
 *
 * For a candidate settlement price K, calls struck below K pay K−strike per
 * contract and puts struck above K pay strike−K. Open interest that is not
 * published (`--`) adds nothing. Absent with no strikes or no open interest
 * at all, because every strike would then tie at zero.
 */
export function maxPainOf(strikes: ChainStrike[]): number | undefined {
	if (!strikes.some((s) => (s.call.oi ?? 0) > 0 || (s.put.oi ?? 0) > 0)) return undefined;

	let best: number | undefined;
	let least = Infinity;
	for (const candidate of strikes) {
		let payout = 0;
		for (const s of strikes) {
			payout += Math.max(candidate.strike - s.strike, 0) * (s.call.oi ?? 0);
			payout += Math.max(s.strike - candidate.strike, 0) * (s.put.oi ?? 0);
		}
		if (payout < least) {
			least = payout;
			best = candidate.strike;
		}
	}
	return best;
}

/** Sums of the figures given; a `--` adds nothing. */
export function totalsOf(strikes: ChainStrike[]): { callOI: number; putOI: number; callVol: number; putVol: number } {
	let callOI = 0;
	let putOI = 0;
	let callVol = 0;
	let putVol = 0;
	for (const s of strikes) {
		callOI += s.call.oi ?? 0;
		putOI += s.put.oi ?? 0;
		callVol += s.call.volume ?? 0;
		putVol += s.put.volume ?? 0;
	}
	return { callOI, putOI, callVol, putVol };
}

/** The listed strike nearest spot; the lower of two equally near. */
export function nearestStrike<T extends { strike: number }>(strikes: T[], spot: number): T | undefined {
	if (!Number.isFinite(spot)) return undefined;
	let best: T | undefined;
	for (const s of strikes) {
		if (!best || Math.abs(s.strike - spot) < Math.abs(best.strike - spot)) best = s;
	}
	return best;
}

const mid = (l: ChainLeg): number | undefined =>
	l.bid !== undefined && l.ask !== undefined && l.bid >= 0 && l.ask >= l.bid ? (l.bid + l.ask) / 2 : undefined;

/**
 * The at-the-money straddle: the call's and the put's bid/ask mids added, at
 * the listed strike nearest spot (decision 2).
 *
 * Arithmetic on two published quotes, with no model behind it. It is what the
 * market charges for a move either way by expiry, which is why the strike
 * column brackets spot ± it. Absent without spot, and absent when either leg
 * at that strike lacks a two-sided market — never filled from `last`, and
 * never moved to another strike that happens to have one.
 */
export function atmStraddle(strikes: ChainStrike[], spot: number | undefined): { strike: number; value: number } | undefined {
	if (spot === undefined) return undefined;
	const atm = nearestStrike(strikes, spot);
	if (!atm) return undefined;
	const c = mid(atm.call);
	const p = mid(atm.put);
	if (c === undefined || p === undefined) return undefined;
	return { strike: atm.strike, value: Math.round((c + p) * 1e4) / 1e4 };
}

/**
 * The strikes the grid draws: the `2 × window + 1` nearest spot, ascending.
 * Without spot, the same count around the middle of the listed strikes —
 * a window on the chain, not a claim about where the stock is.
 */
export function strikeWindow<T extends { strike: number }>(strikes: T[], spot: number | undefined, window: number): T[] {
	const size = window * 2 + 1;
	if (spot === undefined || !Number.isFinite(spot)) {
		const start = Math.max(0, Math.floor((strikes.length - size) / 2));
		return strikes.slice(start, start + size);
	}
	return [...strikes]
		.sort((a, b) => Math.abs(a.strike - spot) - Math.abs(b.strike - spot) || a.strike - b.strike)
		.slice(0, size)
		.sort((a, b) => a.strike - b.strike);
}
