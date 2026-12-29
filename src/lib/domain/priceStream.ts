/**
 * Pure domain rules for the real-time price SSE stream (`GET /api/stream`) and
 * the bounded 4-second Nasdaq hot lane (`design/realtime-prices.md` §5),
 * covering both regular-session `event: tick` and extended-hours (`pre`,
 * `post`, `night`) `event: extended` streaming.
 *
 * Everything here is pure and free of Svelte or server imports so query
 * validation, oldest-checked hot-lane rotation, activity windows, extended
 * print extraction, change detection, SSE framing, and session-boundary
 * merging are shared by the route, `PriceStore`, and `LiveFeed` and tested
 * directly with Vitest.
 */

import type { ApiExtended, ApiPriceTick, ApiSnapshot } from '$lib/data/api';
import { extendedMove, type BasisClose } from './extendedBasis';
import { extendedSessionDate, inExtendedSession } from './extendedPrint';
import { isLive, WINDOW_OPEN_MINUTE, type Clock, type Quoted } from './priceStore';
import type { TapeSession } from './session';

/** Max distinct symbols swept per hot tick (at most two 20-symbol `quoteBatch` calls). */
export const HOT_MAX = 40;
/** Max subscribed symbols per SSE connection. */
export const STREAM_SYMBOLS_MAX = 80;
/** Max hot-lane symbols per SSE connection. */
export const STREAM_HOT_MAX = 8;
/** Per-connection tick flush coalesce window, ms. */
export const STREAM_COALESCE_MS = 500;
/** SSE keepalive comment interval, ms. */
export const STREAM_HEARTBEAT_MS = 20_000;
/** Client stream reopen debounce across multi-effect route transitions, ms. */
export const STREAM_REOPEN_DEBOUNCE_MS = 50;
/** Background-tab idle disconnect delay so abandoned tabs stop driving hot polls, ms. */
export const HIDDEN_DISCONNECT_MS = 60_000;
/**
 * Backoff interval when inside an extended clock window but Nasdaq answers
 * `session === 'closed'` (e.g. a market holiday or non-trading Sunday night), ms.
 */
export const EXTENDED_CLOSED_PROBE_MS = 5 * 60_000;

/**
 * Valid ticker token: 1–6 uppercase letters with at most one 1–2 letter share
 * class suffix in any of the three spellings (`BRK.B`, `BRK/B`, `BRK-B`).
 * Normalized to Meridian's uppercase dot form (`BRK.B`).
 */
const TICKER = /^[A-Z]{1,6}(?:[./-][A-Z]{1,2})?$/;

export interface StreamQuery {
	symbols: string[];
	hot: string[];
}

/**
 * Parses and validates a comma-separated ticker list strictly: rejects empty
 * tokens (leading, trailing, or doubled commas) and any malformed ticker,
 * normalizes share-class separators (`/`, `-`) to `.`, and deduplicates in
 * first-seen order without truncating.
 */
function parseSymbolList(raw: string): string[] | null {
	const out: string[] = [];
	const seen = new Set<string>();
	for (const part of raw.split(',')) {
		const token = part.trim().toUpperCase();
		if (!token || !TICKER.test(token)) return null;
		const normalized = token.replace(/[/-]/, '.');
		if (!seen.has(normalized)) {
			seen.add(normalized);
			out.push(normalized);
		}
	}
	return out;
}

/**
 * Parses `GET /api/stream?symbols=...&hot=...` query parameters.
 *
 * Tickers are trimmed, uppercased, normalized to Meridian's dot spelling
 * (`BRK/B`, `BRK-B`, `brk.b` -> `BRK.B`), and deduplicated preserving
 * first-seen order. Caps (`STREAM_SYMBOLS_MAX`, `STREAM_HOT_MAX`) are enforced
 * on the deduplicated sets and rejected rather than truncated.
 *
 * Returns `null` (so the route answers `404`) when:
 * - `symbols` is missing, empty, or whitespace-only
 * - any token in `symbols` or non-empty `hot` is empty or malformed
 * - deduplicated `symbols.length > STREAM_SYMBOLS_MAX`
 * - deduplicated `hot.length > STREAM_HOT_MAX`
 * - any `hot` ticker is not included in `symbols`
 *
 * Missing, `null`, empty, or whitespace-only `hotRaw` is valid and produces
 * `hot: []`.
 */
export function parseStreamQuery(
	symbolsRaw: string | null,
	hotRaw?: string | null
): StreamQuery | null {
	if (symbolsRaw === null || symbolsRaw.trim() === '') return null;
	const symbols = parseSymbolList(symbolsRaw);
	if (!symbols || symbols.length === 0 || symbols.length > STREAM_SYMBOLS_MAX) return null;

	if (hotRaw === undefined || hotRaw === null || hotRaw.trim() === '') {
		return { symbols, hot: [] };
	}

	const hot = parseSymbolList(hotRaw);
	if (!hot || hot.length > STREAM_HOT_MAX) return null;

	const allowed = new Set(symbols);
	for (const sym of hot) {
		if (!allowed.has(sym)) return null;
	}

	return { symbols, hot };
}

/**
 * Effective refresh cadence for symbols in the hot pool.
 *
 * When `poolSize <= max`, every hot symbol fits in one tick (`hotMs`). Above
 * `max`, the hot planner rotates oldest-checked first so upstream load stays
 * capped and each symbol refreshes every `ceil(poolSize / max) * hotMs`.
 */
export function effectiveHotCadenceMs(poolSize: number, hotMs: number, max = HOT_MAX): number {
	if (max < 1) throw new RangeError('max must be at least 1');
	if (poolSize <= max) return hotMs;
	return Math.ceil(poolSize / max) * hotMs;
}

export interface HotTickPlan {
	batch: string[];
	effectiveCadenceMs: number;
}

/**
 * Selects up to `max` symbols from `pool` for the next hot-lane tick, ordered
 * oldest-checked first (never-checked `0` first, alphabetical tie-break for
 * determinism), and computes the pool's effective refresh cadence.
 */
export function planHotTick(
	pool: readonly string[],
	lastCheckedAt: ReadonlyMap<string, number>,
	hotMs: number,
	max = HOT_MAX
): HotTickPlan {
	if (max < 1) throw new RangeError('max must be at least 1');
	const unique: string[] = [];
	const seen = new Set<string>();
	for (const sym of pool) {
		if (!sym || seen.has(sym)) continue;
		seen.add(sym);
		unique.push(sym);
	}

	const effectiveCadenceMs = effectiveHotCadenceMs(unique.length, hotMs, max);
	if (unique.length === 0) return { batch: [], effectiveCadenceMs };

	unique.sort((a, b) => {
		const ta = lastCheckedAt.get(a) ?? 0;
		const tb = lastCheckedAt.get(b) ?? 0;
		if (ta !== tb) return ta - tb;
		return a < b ? -1 : a > b ? 1 : 0;
	});

	return {
		batch: unique.slice(0, max),
		effectiveCadenceMs
	};
}

function sameValue<T>(a: T, b: T): boolean {
	return a === b || (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b));
}

/**
 * Whether `next` carries a visible change from `prev` and should be broadcast.
 *
 * Returns `true` when `prev` is absent or any of `px`, `pct`, `prevClose`,
 * `volume`, `basis`, `closeDate`, or `refreshMs` differs. A newer `at` stamp
 * alone returns `false` so unchanged sweeps do not emit redundant SSE frames.
 */
export function tickChanged(prev: ApiPriceTick | undefined, next: ApiPriceTick): boolean {
	if (!prev) return true;
	return !(
		sameValue(prev.px, next.px) &&
		sameValue(prev.pct, next.pct) &&
		sameValue(prev.prevClose, next.prevClose) &&
		sameValue(prev.volume, next.volume) &&
		prev.basis === next.basis &&
		prev.closeDate === next.closeDate &&
		sameValue(prev.refreshMs, next.refreshMs)
	);
}

/** Formats a batch of ticks as one SSE `event: tick` frame. */
export function formatSseTicks(ticks: readonly ApiPriceTick[]): string {
	return `event: tick\ndata: ${JSON.stringify(ticks)}\n\n`;
}

/** Formats an SSE keepalive comment frame. */
export function formatSsePing(): string {
	return ': ping\n\n';
}

function derivePct(px: number, prevClose: number | undefined): number | undefined {
	if (prevClose === undefined || prevClose <= 0) return undefined;
	return ((px - prevClose) / prevClose) * 100;
}

function buildSnapshot(fields: ApiSnapshot): ApiSnapshot {
	const out: ApiSnapshot = {
		symbol: fields.symbol,
		px: fields.px,
		source: fields.source,
		at: fields.at,
		basis: fields.basis
	};
	if (fields.pct !== undefined) out.pct = fields.pct;
	if (fields.open !== undefined) out.open = fields.open;
	if (fields.high !== undefined) out.high = fields.high;
	if (fields.low !== undefined) out.low = fields.low;
	if (fields.prevClose !== undefined) out.prevClose = fields.prevClose;
	if (fields.volume !== undefined) out.volume = fields.volume;
	if (fields.tier !== undefined) out.tier = fields.tier;
	if (fields.refreshMs !== undefined) out.refreshMs = fields.refreshMs;
	if (fields.closeDate !== undefined) out.closeDate = fields.closeDate;
	return out;
}

/**
 * Merges an authoritative `ApiPriceTick` onto a held `ApiSnapshot` (or builds a
 * minimal `ApiSnapshot` with `source: 'nasdaq'` when `prev` is absent).
 *
 * Handles session transitions cleanly:
 * - `close -> live` (09:30 ET open): replaces prior-session `prevClose` with
 *   `tick.prevClose` (never retaining two-days-ago `prevClose`), clears
 *   `closeDate` and prior-session `open`/`high`/`low`, and resets `volume`,
 *   `pct`, and `refreshMs` from the tick.
 * - `live -> live`: updates `px`, authoritative `pct` (falling back to
 *   deriving from `prevClose > 0` only when `tick.pct` is absent, else
 *   `prev.pct`), preserves `open`, and widens `high`/`low` when present.
 * - `live -> close` (16:00 ET close): switches to `basis: 'close'` with
 *   authoritative `closeDate`, `pct`, and `refreshMs` (clearing live
 *   `refreshMs` when absent) while preserving same-session `open`/`high`/`low`,
 *   `prevClose`, and `volume` when omitted by the close tick.
 * - `close -> close`: applies updated close fields and clears `open`/`high`/`low`
 *   (and prior-session `prevClose`/`volume`) whenever `closeDate` changes.
 *
 * Absent fields remain absent (`undefined`), never filled with `0`.
 */
export function applyPriceTick(prev: ApiSnapshot | undefined, tick: ApiPriceTick): ApiSnapshot {
	if (!prev) {
		const pct = tick.basis === 'live' ? (tick.pct ?? derivePct(tick.px, tick.prevClose)) : tick.pct;
		return buildSnapshot({
			symbol: tick.symbol,
			px: tick.px,
			pct,
			prevClose: tick.prevClose,
			volume: tick.volume,
			source: 'nasdaq',
			at: tick.at,
			refreshMs: tick.refreshMs,
			basis: tick.basis,
			closeDate: tick.basis === 'close' ? tick.closeDate : undefined
		});
	}

	if (prev.basis === 'close' && tick.basis === 'live') {
		return buildSnapshot({
			symbol: tick.symbol,
			px: tick.px,
			pct: tick.pct ?? derivePct(tick.px, tick.prevClose),
			prevClose: tick.prevClose,
			volume: tick.volume,
			source: prev.source,
			tier: prev.tier,
			at: tick.at,
			refreshMs: tick.refreshMs,
			basis: 'live'
		});
	}

	if (prev.basis === 'live' && tick.basis === 'live') {
		const effPrevClose = tick.prevClose ?? prev.prevClose;
		const pct = tick.pct ?? derivePct(tick.px, effPrevClose) ?? prev.pct;
		return buildSnapshot({
			symbol: tick.symbol,
			px: tick.px,
			pct,
			open: prev.open,
			high: prev.high === undefined ? undefined : Math.max(prev.high, tick.px),
			low: prev.low === undefined ? undefined : Math.min(prev.low, tick.px),
			prevClose: effPrevClose,
			volume: tick.volume ?? prev.volume,
			source: prev.source,
			tier: prev.tier,
			at: tick.at,
			refreshMs: tick.refreshMs ?? prev.refreshMs,
			basis: 'live'
		});
	}

	if (prev.basis === 'live' && tick.basis === 'close') {
		return buildSnapshot({
			symbol: tick.symbol,
			px: tick.px,
			pct: tick.pct,
			open: prev.open,
			high: prev.high === undefined ? undefined : Math.max(prev.high, tick.px),
			low: prev.low === undefined ? undefined : Math.min(prev.low, tick.px),
			prevClose: tick.prevClose ?? prev.prevClose,
			volume: tick.volume ?? prev.volume,
			source: prev.source,
			tier: prev.tier,
			at: tick.at,
			refreshMs: tick.refreshMs,
			basis: 'close',
			closeDate: tick.closeDate
		});
	}

	// close -> close
	const dateChanged = prev.closeDate !== tick.closeDate;
	return buildSnapshot({
		symbol: tick.symbol,
		px: tick.px,
		pct: tick.pct,
		open: dateChanged ? undefined : prev.open,
		high: dateChanged ? undefined : prev.high === undefined ? undefined : Math.max(prev.high, tick.px),
		low: dateChanged ? undefined : prev.low === undefined ? undefined : Math.min(prev.low, tick.px),
		prevClose: dateChanged ? tick.prevClose : (tick.prevClose ?? prev.prevClose),
		volume: dateChanged ? tick.volume : (tick.volume ?? prev.volume),
		source: prev.source,
		tier: prev.tier,
		at: tick.at,
		refreshMs: tick.refreshMs,
		basis: 'close',
		closeDate: tick.closeDate
	});
}

/* ---- Extended-hours streaming (`pre`, `post`, `night`) ------------------ */

const PRE_OPEN_MINUTE = 4 * 60; // 04:00 ET (240)
const EARLY_CLOSE_MINUTE = 13 * 60; // 13:00 ET (780)
const REGULAR_CLOSE_MINUTE = 16 * 60; // 16:00 ET (960)
const POST_CLOSE_MINUTE = 20 * 60; // 20:00 ET (1200)
const NIGHT_OPEN_MINUTE = 21 * 60; // 21:00 ET (1260)
const DAY_END_MINUTE = 24 * 60; // 24:00 ET (1440)

export type HotWindow = 'regular' | 'extended' | null;

/**
 * Which hot-lane streaming mode applies at `clock` given the feed's last
 * reported session, or `null` when the hot lane should sleep:
 *
 * - `'regular'` whenever `isLive(clock, feedSession)` is true (`Mon–Fri
 *   09:25–16:10 ET` regular session, respecting open grace and holidays).
 * - `'extended'` during US extended and Night Session clock windows:
 *   - `pre`: weekdays (`1..5`), `04:00–09:25 ET`
 *   - `post`: weekdays (`1..5`), `16:00–20:00 ET`, or `13:00–16:00 ET` when
 *     `feedSession === 'post'` (early-close half-days such as a 13:00 ET close)
 *   - `night`: Sun–Thu `21:00–24:00 ET` or Mon–Fri `00:00–04:00 ET`
 * - `null` at all other times (Mon–Fri `20:00–21:00 ET` pause, Fri `20:00 ET`
 *   through Sun `21:00 ET` weekend, and weekday holidays during `09:35–16:00 ET`
 *   when `feedSession === 'closed'`).
 */
export function hotWindow(clock: Clock, feedSession: TapeSession | undefined): HotWindow {
	if (isLive(clock, feedSession)) return 'regular';

	const { weekday, minutes } = clock;
	const isWeekday = weekday >= 1 && weekday <= 5;

	// Pre-market: Mon–Fri 04:00–09:25 ET
	if (isWeekday && minutes >= PRE_OPEN_MINUTE && minutes < WINDOW_OPEN_MINUTE) {
		return 'extended';
	}

	// Post-market: Mon–Fri 16:00–20:00 ET, or 13:00–16:00 ET on early-close half-days
	if (
		isWeekday &&
		((minutes >= REGULAR_CLOSE_MINUTE && minutes < POST_CLOSE_MINUTE) ||
			(minutes >= EARLY_CLOSE_MINUTE && minutes < REGULAR_CLOSE_MINUTE && feedSession === 'post'))
	) {
		return 'extended';
	}

	// Night Session: Sun–Thu 21:00–24:00 ET or Mon–Fri 00:00–04:00 ET
	const nightEvening =
		(weekday === 0 || (weekday >= 1 && weekday <= 4)) &&
		minutes >= NIGHT_OPEN_MINUTE &&
		minutes < DAY_END_MINUTE;
	const nightMorning = isWeekday && minutes >= 0 && minutes < PRE_OPEN_MINUTE;
	if (nightEvening || nightMorning) {
		return 'extended';
	}

	return null;
}

export interface ExtendedTickInput {
	symbol: string;
	quote: Quoted;
	close?: BasisClose;
	now: Date;
	refreshMs?: number;
}

/**
 * Extracts a validated, dot-spelled `ApiExtended` print from a batch quote row,
 * or `undefined` when the row is not a dated in-session extended print.
 *
 * Enforces every `ApiExtended` invariant:
 * - Only `pre`, `post`, and `night` sessions are accepted.
 * - `px` must be finite and `> 0`, and `tradedAt` must be finite (`api.ts`:
 *   no `px` without a `tradedAt`).
 * - `tradedAt` must fall inside `quote.session` on `extendedSessionDate(...)`
 *   and not in the future (`inExtendedSession`), rejecting regular-session
 *   carryover trades, prior-day prints, and future stamps.
 * - `change` and `pct` are computed strictly from the official regular close
 *   via `extendedMove` (never from Nasdaq's raw extended `percentageChange`),
 *   remaining absent when the close cannot be matched or fails `plausibleMove`.
 */
export function extractExtendedTick(input: ExtendedTickInput): ApiExtended | undefined {
	const { symbol, quote, close, now, refreshMs } = input;
	if (quote.session !== 'pre' && quote.session !== 'post' && quote.session !== 'night') {
		return undefined;
	}
	if (!Number.isFinite(quote.px) || quote.px <= 0) return undefined;
	if (quote.tradedAt === undefined || !Number.isFinite(quote.tradedAt)) return undefined;
	const at = now.getTime();
	if (!Number.isFinite(at)) return undefined;

	const sessionDate = extendedSessionDate(quote.session, close?.date, now);
	if (!inExtendedSession(quote.session, quote.tradedAt, sessionDate, undefined, now)) {
		return undefined;
	}

	const move = extendedMove(quote.session, quote.px, close, now);
	return {
		symbol: symbol.trim().toUpperCase().replace('/', '.'),
		session: quote.session,
		px: quote.px,
		...move,
		tradedAt: quote.tradedAt,
		at,
		...(refreshMs !== undefined ? { refreshMs } : {})
	};
}

/**
 * Whether `next` carries a visible extended-hours change from `prev` and should
 * be broadcast.
 *
 * Returns `true` when `prev` is absent or any of `session`, `px`, `change`,
 * `pct`, `volume`, `tradedAt`, or `refreshMs` differs. A newer `at` stamp
 * alone returns `false` so unchanged sweeps do not emit redundant SSE frames.
 */
export function extendedChanged(prev: ApiExtended | undefined, next: ApiExtended): boolean {
	if (!prev) return true;
	return !(
		prev.session === next.session &&
		sameValue(prev.px, next.px) &&
		sameValue(prev.change, next.change) &&
		sameValue(prev.pct, next.pct) &&
		sameValue(prev.volume, next.volume) &&
		sameValue(prev.tradedAt, next.tradedAt) &&
		sameValue(prev.refreshMs, next.refreshMs)
	);
}

/** Formats a batch of extended-hours prints as one SSE `event: extended` frame. */
export function formatSseExtended(ticks: readonly ApiExtended[]): string {
	return `event: extended\ndata: ${JSON.stringify(ticks)}\n\n`;
}

function withFallbackVolume(primary: ApiExtended, fallback: ApiExtended): ApiExtended {
	if (primary.volume === undefined && fallback.volume !== undefined) {
		return { ...primary, volume: fallback.volume };
	}
	return primary;
}

/**
 * Merges a newly arrived `ApiExtended` (from either SSE `event: extended` or
 * REST `/api/extended`) onto the currently held `prev` without regressing.
 *
 * Rules:
 * - `closed` clears the extended print (regular session opened); any update
 *   after `closed` replaces it.
 * - Across different active sessions (e.g. `post -> night`, `night -> pre`), a
 *   dated print transitions to the new session, while an empty/undated
 *   placeholder never blanks an existing dated print.
 * - Within the same active session, an older `tradedAt` never overwrites a
 *   newer trade, a newer `tradedAt` preserves prior session `volume` when the
 *   batch quote omits it, and within the same minute (`tradedAt` equal) a
 *   faster-cadence live SSE print is not clobbered by a slower-cached REST
 *   response while still absorbing its `volume` if missing.
 */
export function mergeExtendedPrint(prev: ApiExtended | undefined, next: ApiExtended): ApiExtended {
	if (!prev) return next;
	if (next.session === 'closed') return next;
	if (prev.session === 'closed') return next;

	const nextDated = next.px !== undefined && next.tradedAt !== undefined;
	const prevDated = prev.px !== undefined && prev.tradedAt !== undefined;

	if (prev.session !== next.session) {
		if (nextDated) return next;
		if (prevDated) return prev;
		return next;
	}

	// Same active session (`pre`, `post`, or `night`)
	if (!nextDated) {
		return prev.px !== undefined ? prev : next;
	}
	if (!prevDated) {
		return next;
	}

	const prevTradedAt = prev.tradedAt!;
	const nextTradedAt = next.tradedAt!;

	if (nextTradedAt < prevTradedAt) {
		return withFallbackVolume(prev, next);
	}
	if (nextTradedAt > prevTradedAt) {
		return withFallbackVolume(next, prev);
	}

	// Same minute (`next.tradedAt === prev.tradedAt`)
	if (
		prev.refreshMs !== undefined &&
		next.refreshMs !== undefined &&
		prev.refreshMs < next.refreshMs &&
		next.at <= prev.at + next.refreshMs
	) {
		return withFallbackVolume(prev, next);
	}
	if (next.at >= prev.at) {
		return withFallbackVolume(next, prev);
	}
	return prev;
}
