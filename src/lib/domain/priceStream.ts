/**
 * Pure domain rules for the real-time price SSE stream (`GET /api/stream`) and
 * the bounded 4-second Nasdaq hot lane (`design/realtime-prices.md` §5).
 *
 * Everything here is pure and free of Svelte or server imports so query
 * validation, oldest-checked hot-lane rotation, change detection, SSE framing,
 * and session-boundary snapshot merging are shared by the route, `PriceStore`,
 * and `LiveFeed` and tested directly with Vitest.
 */

import type { ApiPriceTick, ApiSnapshot } from '$lib/data/api';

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
