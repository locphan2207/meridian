/**
 * Stock splits: which ones are known, whether a read already carries one, and
 * the arithmetic that puts prices from before it into shares after it.
 *
 * ## Where the fact comes from
 *
 * Nasdaq's split calendar (`api.nasdaq.com/api/calendar/splits`), the only
 * keyless publisher found. One row a split: `{ symbol, name, ratio,
 * executionDate }`, the ratio as printed — `"8:1"`, `"1 : 50"`, `"2 : 15"`,
 * `"5%"` — and the date as `MM/DD/YYYY`. It answers a **window, not a
 * history**: read 20 November 2026 it held 39 rows dated 19 November to
 * 9 December, the day before today onward, and no date parameter widened it
 * (`?date=`, `?fromdate=` were ignored). So a split is known here from the
 * day it is announced to the day after it takes effect, and no longer.
 *
 * `"a:b"` is `a` new shares for every `b` old (SNDK's `"8:1"`, effective
 * 2026-11-20, is eight for one; `"1 : 50"` is a one-for-fifty reverse split),
 * so `factor` is `a / b` and a price from before the split is divided by it.
 * `"N%"` is a stock dividend, `1 + N/100`. Anything else is not a ratio and the
 * row is dropped: absent, never a guess.
 *
 * ## Which reads already carry it — measured, 20 November 2026, ~07:00 ET
 *
 * SNDK, `8:1` effective that day, before the open:
 *
 * | read | answered | adjusted |
 * | --- | --- | --- |
 * | `/historical` daily bars | 11/19 close $755.16, Oct ~$1,580–1,790 | **no** |
 * | `/info` `secondaryData` (the last close) | $755.16 −21.06 (−2.71%) | no |
 * | `/info` `primaryData` (pre-market) | $88.08 −6.315 (−6.69%) | yes — from $94.395 |
 * | `/quote/watchlist` (the price store's batch) | $88.02 −6.375, `previousClosePrice` 776.22 | change yes, previous close no |
 * | `/chart?charttype=rs` | `chartPrevClose` 94.395, points from $90.10 | yes |
 * | `/extended-trading` | `Market Close: $94.395`, $88.62 −5.775 | yes |
 *
 * And names whose split took effect the day before (19 November): BITO (1:2),
 * RWM (1:2) and EET (3:1) all read continuous `/historical` closes across it
 * the next morning — adjusted. So Nasdaq restates its daily history some time
 * after the split takes effect, and before it does the history is in old
 * shares. That timing is an observation, not a contract, so it is never
 * assumed: **whether a series is already adjusted is decided per read, from
 * the read** (`splitAdjusted`), and a series is adjusted here only when the
 * evidence says it was not. Never twice.
 *
 * The evidence is a close from before the split set beside a price that is
 * certainly in new shares: Nasdaq's own restatement of that same close (the
 * `rs` chart's `chartPrevClose` once the chart's day is the split's or later —
 * 94.395 against the bar's 755.16 is exactly 8), or else the series' own first
 * bar on or after the split. The read is taken as adjusted when the two sit
 * within a quarter of the split's size of each other (in log terms), and as
 * unadjusted when the earlier one sits that close to the later times the
 * factor. Neither is "cannot tell", and the series is served as read: a 5%
 * stock dividend beside a next-day bar that moved 3% cannot be told apart, and
 * a ratio is never inferred from a jump.
 *
 * Pure: no clock, no fetch.
 */

export interface Split {
	symbol: string;
	/** The effective (ex-) date, `YYYY-MM-DD`: the first session in new shares. */
	date: string;
	/** New shares per old. 8 for `8:1`, 0.02 for `1 : 50`, 1.05 for `5%`. */
	factor: number;
	/** As the calendar printed it, for a disclosure. */
	ratio: string;
}

/** The calendar's row, as it arrives. */
export interface SplitRow {
	symbol?: string | null;
	ratio?: string | null;
	executionDate?: string | null;
}

/** `"8:1"` → 8, `"1 : 50"` → 0.02, `"5%"` → 1.05; anything else, nothing. */
export function parseRatio(text: string | null | undefined): number | undefined {
	if (typeof text !== 'string') return undefined;
	const pair = /^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/.exec(text);
	if (pair) {
		const a = Number(pair[1]);
		const b = Number(pair[2]);
		if (!(a > 0) || !(b > 0) || a === b) return undefined;
		return a / b;
	}
	const pct = /^\s*(\d+(?:\.\d+)?)\s*%\s*$/.exec(text);
	if (pct) {
		const p = Number(pct[1]);
		return p > 0 ? 1 + p / 100 : undefined;
	}
	return undefined;
}

/** `MM/DD/YYYY` → `YYYY-MM-DD`, or nothing. */
function isoOf(text: string | null | undefined): string | undefined {
	const m = typeof text === 'string' ? /^\s*(\d{2})\/(\d{2})\/(\d{4})\s*$/.exec(text) : null;
	return m ? `${m[3]}-${m[1]}-${m[2]}` : undefined;
}

/**
 * The calendar's rows as splits. A row without a symbol, a ratio that parses
 * or a date is dropped, not defaulted. Symbols are written the app's way
 * (`BRK/B` → `BRK.B`).
 */
export function splitRows(rows: readonly SplitRow[] | null | undefined): Split[] {
	const out: Split[] = [];
	for (const r of rows ?? []) {
		const symbol = typeof r.symbol === 'string' ? r.symbol.trim().toUpperCase().replace('/', '.') : '';
		const factor = parseRatio(r.ratio);
		const date = isoOf(r.executionDate);
		if (!symbol || factor === undefined || !date) continue;
		out.push({ symbol, date, factor, ratio: (r.ratio as string).trim() });
	}
	return out;
}

/** One name's splits that have taken effect by `today` (`YYYY-MM-DD`), oldest first. */
export function effectiveSplits(all: readonly Split[], symbol: string, today: string): Split[] {
	const sym = symbol.toUpperCase();
	return all.filter((s) => s.symbol === sym && s.date <= today).sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** The product of the factors of every split after `date` — what a price from `date` is divided by. */
export function factorAfter(date: string, splits: readonly Split[]): number {
	let f = 1;
	for (const s of splits) if (date < s.date) f *= s.factor;
	return f;
}

/* ---- Is a read already adjusted? ---------------------------------------- */

/**
 * A close from before the split beside a price in new shares: `true` when the
 * close is already in new shares, `false` when it is in old, `undefined` when
 * the two cannot be told apart. The tolerance is a quarter of the split's own
 * size in log terms — 68% either way for 8:1, 19% for 2:1, 1.2% for a 5% stock
 * dividend — so a real day's move can only make the answer `undefined`, never
 * the wrong one, for any split larger than about 3:2.
 */
export function closeAdjusted(before: number, after: number, factor: number): boolean | undefined {
	if (!(before > 0) || !(after > 0) || !(factor > 0) || factor === 1) return undefined;
	const tol = Math.abs(Math.log(factor)) / 4;
	const asIs = Math.abs(Math.log(before / after));
	const old = Math.abs(Math.log(before / (after * factor)));
	if (asIs <= tol && asIs < old) return true;
	if (old <= tol && old < asIs) return false;
	return undefined;
}

/** The fields a daily bar carries that a split changes. */
export interface PriceBar {
	date: string;
	open: number;
	high: number;
	low: number;
	close: number;
	volume?: number;
}

/**
 * Nasdaq's own restatement of a close in new shares: the `rs` chart's
 * `chartPrevClose` (`px`), which is the close of the last session before the
 * chart's `day`.
 */
export interface Restated {
	day: string;
	px: number;
}

/**
 * Whether a daily series (oldest first, `YYYY-MM-DD`) already carries `split`.
 *
 * `true` too when it holds nothing from before the split, since there is then
 * nothing to adjust. The restatement is used when it restates exactly the
 * series' last close before the split — the chart's day is the split's or
 * later and no bar sits between that close and it; otherwise the series' own
 * first bar on or after the split. Neither, or neither decisive: `undefined`.
 */
export function splitAdjusted(bars: readonly PriceBar[], split: Split, restated?: Restated): boolean | undefined {
	let before: PriceBar | undefined;
	let after: PriceBar | undefined;
	for (const b of bars) {
		if (b.date < split.date) before = b;
		else if (!after) after = b;
	}
	if (!before) return true;

	if (restated && restated.day >= split.date && !bars.some((b) => b.date > before.date && b.date < restated.day)) {
		const verdict = closeAdjusted(before.close, restated.px, split.factor);
		if (verdict !== undefined) return verdict;
	}
	return after ? closeAdjusted(before.close, after.close, split.factor) : undefined;
}

/** Prices divided, volume multiplied, for every bar before each split given. */
export function adjustBars<B extends PriceBar>(bars: readonly B[], splits: readonly Split[]): B[] {
	if (!splits.length) return bars.slice();
	return bars.map((b) => {
		const f = factorAfter(b.date, splits);
		if (f === 1) return b;
		const out: B = {
			...b,
			open: b.open / f,
			high: b.high / f,
			low: b.low / f,
			close: b.close / f
		};
		if (b.volume !== undefined) out.volume = Math.round(b.volume * f);
		return out;
	});
}

/**
 * A daily series in the shares of its newest bar's day and after: each of the
 * name's effective splits that the series does not already carry is applied,
 * once. `unresolved` names the splits whose state could not be told, which
 * are left as read.
 */
export function splitAdjust<B extends PriceBar>(
	bars: readonly B[],
	splits: readonly Split[],
	restated?: Restated
): { bars: B[]; applied: Split[]; unresolved: Split[] } {
	const applied: Split[] = [];
	const unresolved: Split[] = [];
	for (const s of splits) {
		const verdict = splitAdjusted(bars, s, restated);
		if (verdict === false) applied.push(s);
		else if (verdict === undefined) unresolved.push(s);
	}
	return { bars: adjustBars(bars, applied), applied, unresolved };
}

/* ---- A move no session makes -------------------------------------------- */

/**
 * The widest move an extended print is shown with: a third of the close, or
 * three times it. Past that, the print is shown without a move. A split the
 * calendar did not list (or a calendar that failed) is the likely cause — 3:1
 * or larger reads as −67% or worse, a 1:3 reverse split as +200% — and the
 * rule does not guess which: the price stands, the change is a dash. A real
 * session can move further (a failed trial, a buyout of a penny stock), and
 * then the dash costs a figure, never states a false one.
 */
export const MOVE_BOUND = 3;

/** Whether `px` against `close` is inside `MOVE_BOUND`. */
export function plausibleMove(px: number, close: number): boolean {
	if (!(px > 0) || !(close > 0)) return false;
	const r = px / close;
	return r <= MOVE_BOUND && r >= 1 / MOVE_BOUND;
}

/* ---- Kept beyond the calendar's window ---------------------------------- */

/**
 * How long a split is kept once it has taken effect, in calendar days. The
 * calendar forgets a split the day after it takes effect, but what was read
 * before it stays in old shares for longer: a stored intraday session lives
 * ten calendar days past its date (`domain/intraday.ts`), so `5D` can hold a
 * session from before a split for that long. Fourteen days covers it, and a
 * long weekend.
 */
export const SPLIT_KEEP_DAYS = 14;

/** `YYYY-MM-DD`, `days` calendar days before `date`. */
export function daysBefore(date: string, days: number): string {
	return new Date(Date.parse(`${date}T12:00:00Z`) - days * 864e5).toISOString().slice(0, 10);
}

const keyOf = (s: Split) => `${s.symbol}|${s.date}`;

/**
 * The splits to keep: the stored ones and the calendar's, effective by
 * `today` and no older than `SPLIT_KEEP_DAYS`, oldest first. The calendar's
 * row wins over a stored one for the same name and day. A split still to come
 * is not kept — the calendar lists it until it is due, and one withdrawn
 * before then must not be applied from a copy. `changed` says whether that
 * differs from what was stored, so a write is made only when it does.
 */
export function mergeSplits(
	stored: readonly Split[],
	listed: readonly Split[],
	today: string
): { splits: Split[]; changed: boolean } {
	const from = daysBefore(today, SPLIT_KEEP_DAYS);
	const keep = (s: Split) => s.date <= today && s.date >= from;
	const by = new Map<string, Split>();
	for (const s of stored) if (keep(s)) by.set(keyOf(s), s);
	for (const s of listed) if (keep(s)) by.set(keyOf(s), s);
	const splits = [...by.values()].sort((a, b) =>
		a.date === b.date ? a.symbol.localeCompare(b.symbol) : a.date < b.date ? -1 : 1
	);
	const was = [...stored].map((s) => `${keyOf(s)}|${s.factor}`).sort();
	const now = splits.map((s) => `${keyOf(s)}|${s.factor}`).sort();
	return { splits, changed: was.length !== now.length || was.some((k, i) => k !== now[i]) };
}

/* ---- Per-share figures around a split ----------------------------------- */

/**
 * What a company record's per-share figures may show while a split is recent.
 *
 * Nasdaq's quote, summary, valuation and targets pages were not restated with
 * its prices: on SNDK's split day (8:1, 20 November 2026) they answered EPS
 * 116.79 (P/E 0.75 against the post-split price), the analysts' mean target
 * 2,130.83 (+2157% "upside"), the 52-week range 183–2,354.39 (and, from
 * another CDN edge minutes later, 22.875–294.30) and a market cap of 12.5B —
 * the new price times the old share count. So for a name with a split in
 * effect and kept (`SPLIT_KEEP_DAYS`), each figure is shown only where it can
 * be **shown** to be in new shares, and is absent otherwise. Never divided:
 * a figure in old shares is as likely to be restated by the next read as not,
 * and that is the double adjustment this module exists to prevent.
 *
 * - **52-week range**: against the high and low of the year's daily bars,
 *   already in new shares (`splitAdjust`), by `closeAdjusted`. Both ends
 *   must pass.
 * - **Targets**: the mean against the last close in new shares, by
 *   `closeAdjusted`. A target far from the price cannot be told from a stale
 *   one, so it is absent until the split ages out — SNDK's real target sat at
 *   2.8 times its price. The consensus and the analyst counts are not
 *   per-share and stay.
 * - **EPS, P/E, dividend, yield, market cap**: nothing in hand restates them
 *   in new shares, so they are absent until the split ages out.
 */
export interface PerShare {
	week52: boolean;
	targets: boolean;
	/** EPS (trailing and forward), the P/E ratios, the dividend and yield, the market cap. */
	fundamentals: boolean;
}

export function perShareShown(
	splits: readonly Split[],
	evidence: {
		/** The last close, in new shares. */
		lastClose?: number;
		/** The year's high and low from the daily bars, in new shares. */
		yearHigh?: number;
		yearLow?: number;
		week52High?: number;
		week52Low?: number;
		targetMean?: number;
	}
): PerShare {
	if (!splits.length) return { week52: true, targets: true, fundamentals: true };
	const factor = splits.reduce((f, s) => f * s.factor, 1);
	const shown = (value: number | undefined, anchor: number | undefined) =>
		value !== undefined && anchor !== undefined && closeAdjusted(value, anchor, factor) === true;
	return {
		week52:
			shown(evidence.week52High, evidence.yearHigh) && shown(evidence.week52Low, evidence.yearLow),
		targets: shown(evidence.targetMean, evidence.lastClose),
		fundamentals: false
	};
}

/**
 * A stored close in old shares, or not: the price store's close for a session
 * before a split, set beside Nasdaq's restatement of the same close (the `rs`
 * chart's previous close, once its day is the split's or later). The store's
 * close is the last session's and the chart's day is the one after it, so the
 * two are one close; a chart day not after the close's date is not used.
 * Divided when the evidence says old shares, left when it says new, and
 * `undefined` — nothing to show — when it cannot tell.
 */
export function closeInNewShares(
	close: { px: number; date: string; change?: number },
	splits: readonly Split[],
	restated: Restated | undefined
): { px: number; change?: number } | undefined {
	const due = splits.filter((s) => close.date < s.date);
	if (!due.length) return { px: close.px, change: close.change };
	const factor = due.reduce((f, s) => f * s.factor, 1);
	if (!restated || restated.day < due[due.length - 1].date || restated.day <= close.date) return undefined;
	const verdict = closeAdjusted(close.px, restated.px, factor);
	if (verdict === true) return { px: close.px, change: close.change };
	if (verdict === false)
		return { px: close.px / factor, ...(close.change !== undefined ? { change: close.change / factor } : {}) };
	return undefined;
}

/* ---- The price store's close on a split's first day --------------------- */

/**
 * The move of a close on the first session in new shares, measured from the
 * session before it.
 *
 * Measured on SNDK's split evening (8:1, 20 November 2026, after 16:20 ET):
 * the price store's close read 79.24 −89.51%, its previous close 755.16 — the
 * day's close in new shares against the day before's in old. Every reader of
 * the store took it: the headline (whose daily bars did not yet hold the day),
 * the map's tile and its sector's average, the movers and the screener.
 *
 * Only a close dated on a split's own day is affected: its previous session is
 * the last in old shares. Whether the store's previous close is in old shares
 * is told as the daily bars are (`closeAdjusted`, the earlier close beside the
 * later): 755.16 against 79.24 is 8 within a fifth, so it is divided, and the
 * move is −16.05%. Already in new shares, the move stands. Neither, and the
 * move is absent — no colour, never a guess. `null` when no split bears on it.
 */
export function closeMoveOnSplitDay(
	close: { px: number; change?: number; closeDate?: string },
	splits: readonly Split[]
): { change?: number; pct?: number } | null {
	if (!close.closeDate || close.change === undefined) return null;
	const due = splits.filter((s) => s.date === close.closeDate);
	if (!due.length) return null;
	const factor = due.reduce((f, s) => f * s.factor, 1);
	const prev = close.px - close.change;
	const verdict = closeAdjusted(prev, close.px, factor);
	if (verdict === true) return null;
	if (verdict === undefined) return {};
	const restated = prev / factor;
	return { change: close.px - restated, pct: (close.px / restated - 1) * 100 };
}
