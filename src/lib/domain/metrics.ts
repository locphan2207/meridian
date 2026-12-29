/**
 * First-party daily product metrics — pure domain schema, validation, and rollups.
 *
 * Zero Svelte or Node imports so every rule here is unit-tested under Vitest and
 * shared cleanly across the ingest route, the server accumulator, and the daily
 * digest formatter.
 *
 * ## Privacy by schema
 *
 * The catalog is closed: only allow-listed event names and validated ticker
 * symbols on `view.terminal` are accepted. Free-form text (search queries, note
 * contents, emails, raw UIDs, raw IPs) has no field on any type here and is
 * dropped or rejected at the boundary.
 *
 * ## Pacific Time days
 *
 * Every daily bucket covers `00:00–23:59` in `America/Los_Angeles` (`metricsDayFor`),
 * across both PST (UTC-8) and PDT (UTC-7) transitions. One compact Firestore
 * document per day (`metricsDaily/{YYYY-MM-DD}`) holds counters, symbol tallies,
 * and capped daily-salted 12-hex-char hashes (`MAX_DAILY_HASHES`) so unique
 * visitor and DAU counts survive process restarts without tracking anyone across
 * days or approaching Firestore's 1 MiB document ceiling.
 */

import {
	CLIENT_METRIC_EVENTS,
	METRICS_EVENT_URL,
	type ApiMetricBatch,
	type ApiMetricEvent,
	type ClientMetricEvent
} from '$lib/data/api';

export { CLIENT_METRIC_EVENTS, METRICS_EVENT_URL };
export type { ApiMetricBatch, ApiMetricEvent, ClientMetricEvent };

/**
 * Authoritative server-only metric events.
 *
 * Rejected if submitted by a browser to `POST /api/metrics/event`; incremented
 * only inside server routes after the corresponding operation succeeds.
 */
export const SERVER_METRIC_EVENTS = [
	// Auth
	'auth.signup',
	'auth.signin',
	'auth.signout',
	'auth.password_reset',
	'auth.account_deleted',
	// Notes CRUD
	'notes.create',
	'notes.edit',
	'notes.delete',
	// Watchlist lists CRUD
	'watchlist.list_create',
	'watchlist.list_delete',
	// Billing funnel
	'billing.checkout_started'
] as const;

export type ServerMetricEvent = (typeof SERVER_METRIC_EVENTS)[number];
export type MetricEvent = ClientMetricEvent | ServerMetricEvent;

const CLIENT_EVENT_SET: ReadonlySet<string> = new Set(CLIENT_METRIC_EVENTS);
const SERVER_EVENT_SET: ReadonlySet<string> = new Set(SERVER_METRIC_EVENTS);

export function isClientMetricEvent(value: unknown): value is ClientMetricEvent {
	return typeof value === 'string' && CLIENT_EVENT_SET.has(value);
}

export function isServerMetricEvent(value: unknown): value is ServerMetricEvent {
	return typeof value === 'string' && SERVER_EVENT_SET.has(value);
}

export function isMetricEvent(value: unknown): value is MetricEvent {
	return isClientMetricEvent(value) || isServerMetricEvent(value);
}

/* ---- Symbol validation -------------------------------------------------- */

/** Upper bound on ticker length accepted for `view.terminal` symbol tracking. */
export const MAX_METRIC_SYMBOL_LENGTH = 10;

/**
 * Matches Meridian's ticker format (`domain/account.ts`, `server/respond.ts`):
 * 1–6 uppercase letters with an optional dotted or hyphenated 1–2 letter class
 * suffix (`BRK.B`, `RDS-A`). Rejects spaces, punctuation, queries, and prose.
 */
const METRIC_SYMBOL = /^[A-Z]{1,6}([.-][A-Z]{1,2})?$/;

/**
 * Normalizes a ticker for `view.terminal` symbol tracking, or returns `undefined`
 * for anything that is not a valid Meridian ticker.
 */
export function normalizeMetricSymbol(raw: unknown): string | undefined {
	if (typeof raw !== 'string') return undefined;
	const trimmed = raw.trim().toUpperCase();
	if (!trimmed || trimmed.length > MAX_METRIC_SYMBOL_LENGTH) return undefined;
	return METRIC_SYMBOL.test(trimmed) ? trimmed : undefined;
}

/* ---- Pacific Time day bucketing ----------------------------------------- */

const METRICS_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const PT_DAY_FORMATTER = new Intl.DateTimeFormat('en-US', {
	timeZone: 'America/Los_Angeles',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit'
});

/**
 * Returns the Pacific Time (`America/Los_Angeles`) calendar date `YYYY-MM-DD`
 * for an epoch millisecond timestamp, handling PST/PDT transitions.
 */
export function metricsDayFor(nowMs: number): string {
	const parts = PT_DAY_FORMATTER.formatToParts(new Date(nowMs));
	let year = '';
	let month = '';
	let day = '';
	for (const part of parts) {
		if (part.type === 'year') year = part.value;
		else if (part.type === 'month') month = part.value;
		else if (part.type === 'day') day = part.value;
	}
	return `${year}-${month}-${day}`;
}

/** Whether `value` is a `YYYY-MM-DD` day key. */
export function isMetricsDay(value: unknown): value is string {
	return typeof value === 'string' && METRICS_DAY_PATTERN.test(value);
}

/* ---- Batch validation --------------------------------------------------- */

/** Maximum number of events accepted in a single `POST /api/metrics/event` body. */
export const MAX_METRIC_BATCH = 50;

export type ParseMetricBatchResult =
	| { ok: true; events: ApiMetricEvent[] }
	| { ok: false; error: string };

/**
 * Validates and normalizes an untrusted `POST /api/metrics/event` JSON body.
 *
 * - Rejects non-objects, missing/empty arrays, and batches over `MAX_METRIC_BATCH`.
 * - Rejects unknown event names and server-only event names (`SERVER_METRIC_EVENTS`).
 * - On `view.terminal`, rejects a non-string `symbol` as malformed, and drops
 *   invalid ticker strings (keeping the valid `view.terminal` event without a symbol).
 * - On all other events, ignores any `symbol` field so no extra strings leak through.
 */
export function parseMetricBatch(raw: unknown): ParseMetricBatchResult {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return { ok: false, error: 'Body must be a JSON object' };
	}

	const body = raw as Record<string, unknown>;
	if (!Array.isArray(body.events)) {
		return { ok: false, error: 'events must be an array' };
	}
	if (body.events.length === 0) {
		return { ok: false, error: 'events must not be empty' };
	}
	if (body.events.length > MAX_METRIC_BATCH) {
		return { ok: false, error: `events must contain at most ${MAX_METRIC_BATCH} items` };
	}

	const events: ApiMetricEvent[] = [];
	for (let i = 0; i < body.events.length; i++) {
		const item = body.events[i];
		if (!item || typeof item !== 'object' || Array.isArray(item)) {
			return { ok: false, error: `events[${i}] must be an object` };
		}

		const record = item as Record<string, unknown>;
		const name = record.name;
		if (isServerMetricEvent(name)) {
			return { ok: false, error: `events[${i}].name is server-only` };
		}
		if (!isClientMetricEvent(name)) {
			return { ok: false, error: `events[${i}].name is not an allowed metric event` };
		}

		if (name === 'view.terminal') {
			if (record.symbol !== undefined && typeof record.symbol !== 'string') {
				return { ok: false, error: `events[${i}].symbol must be a string` };
			}
			const symbol = normalizeMetricSymbol(record.symbol);
			events.push(symbol ? { name, symbol } : { name });
		} else {
			events.push({ name });
		}
	}

	return { ok: true, events };
}

/* ---- Daily document shape & rollups ------------------------------------- */

/**
 * Cap on distinct 12-hex-char hashes stored per day for visitors and signed-in
 * users. At 20,000 hashes (~300 KB JSON), a daily document stays comfortably
 * below Firestore's 1 MiB ceiling even with both arrays full.
 */
export const MAX_DAILY_HASHES = 20_000;

/** Truncated hex length of daily-salted HMAC hashes. */
export const METRICS_HASH_LENGTH = 12;

export interface DailyMetricsDoc {
	/** Pacific Time day key, `YYYY-MM-DD`. */
	date: string;
	/** Per-event totals for the day. */
	counts: Partial<Record<MetricEvent, number>>;
	/** Per-ticker `view.terminal` totals for the day. */
	symbols: Record<string, number>;
	/** Distinct visitor hashes observed on this day. */
	uniqueVisitors: number;
	/** Distinct signed-in user hashes observed on this day. */
	uniqueUsers: number;
	/** Truncated daily-salted visitor hashes kept for restart-safe deduplication. */
	visitorHashes?: string[];
	/** Truncated daily-salted user hashes kept for restart-safe deduplication. */
	userHashes?: string[];
	/** ISO-8601 timestamp of the last write. */
	updatedAt: string;
	/** ISO-8601 timestamp when the daily digest was emailed; absent until sent. */
	emailedAt?: string;
}

export interface DailyMetricsDelta {
	counts: Partial<Record<MetricEvent, number>>;
	symbols: Record<string, number>;
	visitorHashes: string[];
	userHashes: string[];
}

export interface SymbolCount {
	symbol: string;
	count: number;
}

/** An empty daily metrics document for `date`. */
export function emptyDailyMetrics(date: string, updatedAt = ''): DailyMetricsDoc {
	return {
		date,
		counts: {},
		symbols: {},
		uniqueVisitors: 0,
		uniqueUsers: 0,
		visitorHashes: [],
		userHashes: [],
		updatedAt
	};
}

function mergeHashes(
	existing: readonly string[] | undefined,
	incoming: readonly string[]
): string[] {
	const set = new Set<string>();
	if (existing) {
		for (const h of existing) {
			if (set.size >= MAX_DAILY_HASHES) break;
			if (typeof h === 'string' && h.length > 0) set.add(h);
		}
	}
	for (const h of incoming) {
		if (set.size >= MAX_DAILY_HASHES) break;
		if (typeof h === 'string' && h.length > 0) set.add(h);
	}
	return [...set];
}

/**
 * Pure merge of a buffered delta into an existing daily document (or `null` for
 * the first write of the day). Never mutates `existing` or `delta`, caps hashes
 * at `MAX_DAILY_HASHES`, keeps `uniqueVisitors` and `uniqueUsers` aligned with
 * the deduplicated hash sets, and preserves `emailedAt` when already set.
 */
export function mergeDailyDelta(
	existing: DailyMetricsDoc | null,
	date: string,
	delta: DailyMetricsDelta,
	updatedAt: string
): DailyMetricsDoc {
	const counts: Partial<Record<MetricEvent, number>> = { ...(existing?.counts ?? {}) };
	for (const [key, value] of Object.entries(delta.counts)) {
		if (!isMetricEvent(key)) continue;
		if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue;
		counts[key] = (counts[key] ?? 0) + Math.floor(value);
	}

	const symbols: Record<string, number> = { ...(existing?.symbols ?? {}) };
	for (const [rawSym, value] of Object.entries(delta.symbols)) {
		const sym = normalizeMetricSymbol(rawSym);
		if (!sym) continue;
		if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue;
		symbols[sym] = (symbols[sym] ?? 0) + Math.floor(value);
	}

	const visitorHashes = mergeHashes(existing?.visitorHashes, delta.visitorHashes);
	const userHashes = mergeHashes(existing?.userHashes, delta.userHashes);

	const merged: DailyMetricsDoc = {
		date: existing?.date || date,
		counts,
		symbols,
		uniqueVisitors: visitorHashes.length,
		uniqueUsers: userHashes.length,
		visitorHashes,
		userHashes,
		updatedAt
	};

	if (existing?.emailedAt) {
		merged.emailedAt = existing.emailedAt;
	}

	return merged;
}

/**
 * Defensive unpacker for raw stored documents (e.g. from Firestore).
 *
 * Returns `null` when the document is absent, and strips any unexpected or
 * malformed fields so older or partial documents (such as a day stamped by
 * `markEmailed` with no traffic) always read back cleanly.
 */
export function unpackDailyMetrics(
	raw: Record<string, unknown> | undefined,
	fallbackDate: string
): DailyMetricsDoc | null {
	if (!raw || typeof raw !== 'object') return null;

	const date = isMetricsDay(raw.date) ? raw.date : fallbackDate;

	const counts: Partial<Record<MetricEvent, number>> = {};
	if (raw.counts && typeof raw.counts === 'object' && !Array.isArray(raw.counts)) {
		for (const [key, value] of Object.entries(raw.counts as Record<string, unknown>)) {
			if (!isMetricEvent(key)) continue;
			if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue;
			counts[key] = Math.floor(value);
		}
	}

	const symbols: Record<string, number> = {};
	if (raw.symbols && typeof raw.symbols === 'object' && !Array.isArray(raw.symbols)) {
		for (const [key, value] of Object.entries(raw.symbols as Record<string, unknown>)) {
			const sym = normalizeMetricSymbol(key);
			if (!sym) continue;
			if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue;
			symbols[sym] = Math.floor(value);
		}
	}

	const visitorHashes = Array.isArray(raw.visitorHashes)
		? mergeHashes(undefined, raw.visitorHashes.filter((h): h is string => typeof h === 'string'))
		: undefined;
	const userHashes = Array.isArray(raw.userHashes)
		? mergeHashes(undefined, raw.userHashes.filter((h): h is string => typeof h === 'string'))
		: undefined;

	const uniqueVisitors =
		typeof raw.uniqueVisitors === 'number' && Number.isFinite(raw.uniqueVisitors) && raw.uniqueVisitors >= 0
			? Math.floor(raw.uniqueVisitors)
			: (visitorHashes?.length ?? 0);

	const uniqueUsers =
		typeof raw.uniqueUsers === 'number' && Number.isFinite(raw.uniqueUsers) && raw.uniqueUsers >= 0
			? Math.floor(raw.uniqueUsers)
			: (userHashes?.length ?? 0);

	const doc: DailyMetricsDoc = {
		date,
		counts,
		symbols,
		uniqueVisitors,
		uniqueUsers,
		updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : ''
	};

	if (visitorHashes !== undefined) doc.visitorHashes = visitorHashes;
	if (userHashes !== undefined) doc.userHashes = userHashes;
	if (typeof raw.emailedAt === 'string' && raw.emailedAt.length > 0) doc.emailedAt = raw.emailedAt;

	return doc;
}

/**
 * Top viewed tickers sorted by count descending, with symbol ascending as a
 * deterministic tie-break.
 */
export function topSymbols(symbols: Record<string, number>, limit = 10): SymbolCount[] {
	if (limit <= 0) return [];
	return Object.entries(symbols)
		.filter(([, count]) => typeof count === 'number' && Number.isFinite(count) && count > 0)
		.map(([symbol, count]) => ({ symbol, count: Math.floor(count) }))
		.sort((a, b) => b.count - a.count || (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0))
		.slice(0, limit);
}

/* ---- Owner / internal traffic exclusion --------------------------------- */

/** Matches `domain/plusPreview.ts`: one `local@domain.tld`, no spaces or commas. */
const SIMPLE_EMAIL = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;

/**
 * Parses `METRICS_EXCLUDE_EMAILS`, falling back to `PLUS_PREVIEW` when unset or
 * blank. Lowercases, trims, drops non-emails, and deduplicates preserving order.
 */
export function parseExcludeEmails(
	raw: string | undefined,
	fallbackPlusPreview?: string
): string[] {
	const source = raw?.trim() ? raw : (fallbackPlusPreview ?? '');
	const emails: string[] = [];
	for (const part of source.split(',')) {
		const entry = part.trim().toLowerCase();
		if (!entry || !SIMPLE_EMAIL.test(entry)) continue;
		if (!emails.includes(entry)) emails.push(entry);
	}
	return emails;
}

export interface MetricsCaller {
	/** True when the request carries `POSTER_TOKEN`. */
	poster?: boolean;
	/** Non-null/truthy when `PLUS_PREVIEW` matched (even in `visitor` preview mode). */
	preview?: unknown;
	/** Signed-in (or authenticating) email address, if any. */
	email?: string | null;
	/** Normalized lower-case exclusion list from `parseExcludeEmails`. */
	excludeEmails: readonly string[];
}

/**
 * Returns true when a request belongs to the owner, the X poster, or any
 * internal email configured for exclusion so self-traffic never skews metrics.
 */
export function isExcludedMetricsCaller(caller: MetricsCaller): boolean {
	if (caller.poster) return true;
	if (caller.preview) return true;
	if (caller.email) {
		const normalized = caller.email.trim().toLowerCase();
		if (normalized && caller.excludeEmails.includes(normalized)) return true;
	}
	return false;
}
