/**
 * First-party daily product metrics accumulator and lifecycle.
 *
 * Buffers event counts, validated `view.terminal` symbols, and daily-salted
 * 12-hex-char visitor/user hashes per Pacific Time day (`America/Los_Angeles`),
 * flushing periodically (`METRICS_FLUSH_MS`, default 5 minutes) and on process
 * shutdown (`SIGTERM`, `SIGINT`, `sveltekit:shutdown`).
 *
 * ## Strict separation from `server/accounts/`
 *
 * This module never imports anything from `server/accounts/`. Callers pass
 * `App.Locals` (or a uid string) in; only truncated daily-salted HMAC hashes
 * are retained in memory or written to `metricsDaily/{YYYY-MM-DD}`. No raw IPs,
 * user agents, emails, UIDs, search queries, or note contents are ever stored
 * or logged.
 */

import { createHmac } from 'node:crypto';
import {
	MAX_DAILY_HASHES,
	METRICS_HASH_LENGTH,
	isExcludedMetricsCaller,
	isMetricEvent,
	metricsDayFor,
	normalizeMetricSymbol,
	type DailyMetricsDelta,
	type MetricEvent,
	type ServerMetricEvent
} from '$lib/domain/metrics';
import { metricsConfig, resetMetricsConfig, type MetricsConfig, type MetricsDriver } from './config';
import { metricsDriver, metricsStore, setMetricsStore } from './drivers';
import type { MetricsStore } from './ports';
import {
	METRICS_EVENT_RATE_LIMIT,
	checkMetricsRateLimit,
	resetMetricsRateLimit
} from './rateLimit';
import { firestoreMetricsStore } from './store-firestore';
import { memoryMetricsStore } from './store-memory';

export {
	METRICS_EVENT_RATE_LIMIT,
	checkMetricsRateLimit,
	firestoreMetricsStore,
	memoryMetricsStore,
	metricsConfig,
	metricsDriver,
	metricsStore,
	resetMetricsConfig,
	resetMetricsRateLimit,
	setMetricsStore
};
export type { MetricsConfig, MetricsDriver, MetricsStore };

interface PendingDay {
	counts: Partial<Record<MetricEvent, number>>;
	symbols: Record<string, number>;
	visitorHashes: Set<string>;
	userHashes: Set<string>;
}

/** Bound buffered days if a store outage lasts longer than two weeks. */
const MAX_PENDING_DAYS = 14;
/** Upper bound on distinct symbols buffered per day in memory. */
const MAX_PENDING_SYMBOLS = 10_000;

const pending = new Map<string, PendingDay>();
let timer: ReturnType<typeof setInterval> | undefined;
let inFlight: Promise<void> | null = null;

function bucketFor(date: string): PendingDay {
	let day = pending.get(date);
	if (!day) {
		day = {
			counts: {},
			symbols: {},
			visitorHashes: new Set(),
			userHashes: new Set()
		};
		pending.set(date, day);
		trimPendingDays();
	}
	return day;
}

function trimPendingDays(): void {
	if (pending.size <= MAX_PENDING_DAYS) return;
	const oldest = [...pending.keys()].sort();
	while (pending.size > MAX_PENDING_DAYS && oldest.length > 0) {
		const drop = oldest.shift();
		if (drop) pending.delete(drop);
	}
}

/**
 * Computes a deterministic, non-reversible 12-hex-char daily hash:
 * `HMAC-SHA256(HMAC-SHA256(secret, date), value).slice(0, 12)`.
 *
 * Survives process restarts within a PT day when `INGEST_TOKEN` is configured,
 * and rotates automatically at midnight PT so there is zero cross-day tracking.
 */
export function dailyHash(
	date: string,
	value: string,
	secret = metricsConfig().hashSecret
): string {
	const dailyKey = createHmac('sha256', secret).update(date).digest();
	return createHmac('sha256', dailyKey)
		.update(value)
		.digest('hex')
		.slice(0, METRICS_HASH_LENGTH);
}

/**
 * Records one allow-listed metric event into the current PT day's buffer.
 * Fail-safe: silently ignores unknown event names and invalid symbols.
 */
export function recordEvent(
	name: MetricEvent,
	opts?: { symbol?: string; now?: number }
): void {
	if (!isMetricEvent(name)) return;
	const date = metricsDayFor(opts?.now ?? Date.now());
	const day = bucketFor(date);

	day.counts[name] = (day.counts[name] ?? 0) + 1;

	if (name === 'view.terminal' && opts?.symbol) {
		const symbol = normalizeMetricSymbol(opts.symbol);
		if (symbol && (symbol in day.symbols || Object.keys(day.symbols).length < MAX_PENDING_SYMBOLS)) {
			day.symbols[symbol] = (day.symbols[symbol] ?? 0) + 1;
		}
	}
}

/**
 * Records a daily-salted visitor hash from IP + User-Agent (never storing
 * either raw value). Skips blank inputs and stops adding past `MAX_DAILY_HASHES`.
 */
export function recordVisitor(ip: string, userAgent: string, now = Date.now()): void {
	const cleanIp = ip.trim();
	const cleanUa = userAgent.trim();
	if (!cleanIp && !cleanUa) return;

	const date = metricsDayFor(now);
	const day = bucketFor(date);
	if (day.visitorHashes.size >= MAX_DAILY_HASHES) return;

	day.visitorHashes.add(dailyHash(date, `${cleanIp}|${cleanUa}`));
}

/**
 * Records a daily-salted signed-in active user hash from a UID (never storing
 * the raw UID). Stops adding past `MAX_DAILY_HASHES`.
 */
export function recordActiveUser(uid: string, now = Date.now()): void {
	const cleanUid = uid.trim();
	if (!cleanUid) return;

	const date = metricsDayFor(now);
	const day = bucketFor(date);
	if (day.userHashes.size >= MAX_DAILY_HASHES) return;

	day.userHashes.add(dailyHash(date, cleanUid));
}

/**
 * Convenience wrapper around `isExcludedMetricsCaller` using `App.Locals` and
 * the resolved `METRICS_EXCLUDE_EMAILS` / `PLUS_PREVIEW` list.
 *
 * Pass `extraEmail` on unauthenticated auth routes (e.g. sign-in / sign-up /
 * password reset) where `locals.session` is still null.
 */
export function isExcludedRequest(locals: App.Locals, extraEmail?: string): boolean {
	const { excludeEmails } = metricsConfig();
	if (
		isExcludedMetricsCaller({
			poster: locals.poster,
			preview: locals.preview,
			email: locals.session?.email,
			excludeEmails
		})
	) {
		return true;
	}
	if (extraEmail) {
		return isExcludedMetricsCaller({ email: extraEmail, excludeEmails });
	}
	return false;
}

/**
 * Fail-safe server-side event counter for routes.
 *
 * Skips excluded callers (`isExcludedRequest`) and swallows any metrics error
 * so a misconfiguration or internal fault can never break or delay an auth,
 * account, or billing request. Never logs PII.
 */
export function recordServerEvent(
	locals: App.Locals,
	name: ServerMetricEvent,
	extraEmail?: string
): void {
	try {
		if (isExcludedRequest(locals, extraEmail)) return;
		recordEvent(name);
	} catch (e) {
		console.warn(
			`[meridian] metrics event ${name} skipped: ${e instanceof Error ? e.message : String(e)}`
		);
	}
}

/**
 * Fail-safe signed-in DAU recorder for `hooks.server.ts`.
 *
 * Records a daily-salted hash of `locals.session.uid` when a non-excluded
 * signed-in session is present. Swallows any metrics error so a fault can
 * never break request handling. Never logs PII.
 */
export function recordActiveSession(locals: App.Locals): void {
	try {
		const uid = locals.session?.uid;
		if (!uid || isExcludedRequest(locals)) return;
		recordActiveUser(uid);
	} catch (e) {
		console.warn(
			`[meridian] metrics active user skipped: ${e instanceof Error ? e.message : String(e)}`
		);
	}
}

function drainPending(): Array<[string, DailyMetricsDelta]> {
	const entries: Array<[string, DailyMetricsDelta]> = [];
	for (const [date, day] of pending) {
		entries.push([
			date,
			{
				counts: { ...day.counts },
				symbols: { ...day.symbols },
				visitorHashes: [...day.visitorHashes],
				userHashes: [...day.userHashes]
			}
		]);
	}
	pending.clear();
	return entries;
}

function requeueDelta(date: string, delta: DailyMetricsDelta): void {
	const day = bucketFor(date);

	for (const [key, value] of Object.entries(delta.counts)) {
		if (!isMetricEvent(key) || typeof value !== 'number' || value <= 0) continue;
		day.counts[key] = (day.counts[key] ?? 0) + value;
	}

	for (const [sym, value] of Object.entries(delta.symbols)) {
		if (typeof value !== 'number' || value <= 0) continue;
		if (sym in day.symbols || Object.keys(day.symbols).length < MAX_PENDING_SYMBOLS) {
			day.symbols[sym] = (day.symbols[sym] ?? 0) + value;
		}
	}

	for (const hash of delta.visitorHashes) {
		if (day.visitorHashes.size >= MAX_DAILY_HASHES) break;
		day.visitorHashes.add(hash);
	}

	for (const hash of delta.userHashes) {
		if (day.userHashes.size >= MAX_DAILY_HASHES) break;
		day.userHashes.add(hash);
	}
}

/**
 * Drains all buffered daily deltas and merges them into the active store.
 *
 * Serializes concurrent flushes and re-queues any date whose write failed so a
 * transient Firestore hiccup neither throws nor silently drops counts.
 */
export async function flushMetrics(now = Date.now()): Promise<void> {
	if (inFlight) {
		await inFlight;
	}
	if (pending.size === 0) return;

	const batch = drainPending();
	const run = (async () => {
		const store = metricsStore();
		const updatedAt = new Date(now).toISOString();
		for (const [date, delta] of batch) {
			try {
				await store.mergeDelta(date, delta, updatedAt);
			} catch (e) {
				console.warn(
					`[meridian] metrics flush failed for ${date}: ${e instanceof Error ? e.message : String(e)}`
				);
				requeueDelta(date, delta);
			}
		}
	})();

	inFlight = run;
	try {
		await run;
	} finally {
		if (inFlight === run) inFlight = null;
	}
}

/**
 * Starts the periodic metrics flush timer (`.unref()` so it never blocks exit)
 * and registers one-time process shutdown flush hooks. Skipped under Vitest and
 * idempotent on repeated calls.
 */
export function startMetrics(): void {
	if (process.env.VITEST || process.env.NODE_ENV === 'test') return;
	if (timer) return;

	const { flushMs } = metricsConfig();
	timer = setInterval(() => {
		void flushMetrics();
	}, flushMs);
	timer.unref?.();

	// Guard against duplicate shutdown listeners on Vite dev HMR reloads.
	const key = Symbol.for('meridian.metrics.shutdown');
	const flags = globalThis as unknown as Record<symbol, true | undefined>;
	if (!flags[key]) {
		flags[key] = true;
		const onShutdown = () => {
			stopMetrics();
			void flushMetrics();
		};
		process.once('SIGTERM', onShutdown);
		process.once('SIGINT', onShutdown);
		process.once('sveltekit:shutdown' as NodeJS.Signals, onShutdown);
	}
}

/** Stops the periodic flush interval without clearing pending deltas. */
export function stopMetrics(): void {
	if (timer) {
		clearInterval(timer);
		timer = undefined;
	}
}

/** Test seam: stops the timer and clears all buffered deltas. */
export function resetMetrics(): void {
	stopMetrics();
	pending.clear();
}
