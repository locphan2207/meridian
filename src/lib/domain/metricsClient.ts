/**
 * Client-side telemetry queue, batching, and route/control mappers — pure domain logic.
 *
 * Zero Svelte or DOM imports so every rule here (queue cap and oldest-drop,
 * 50-item batch chunking, route-to-event mapping, back-to-back deduplication,
 * and tab/range event mapping) is unit-tested under Vitest and shared cleanly
 * with `src/lib/state/metrics.svelte.ts`.
 *
 * ## Privacy by construction
 *
 * Every helper here outputs only closed `ClientMetricEvent` names and, solely
 * on `view.terminal`, a ticker validated through `normalizeMetricSymbol`. No
 * search queries, note text, emails, or arbitrary path segments can leave this
 * module.
 */

import type { ApiMetricEvent, BarRange, ClientMetricEvent, DrawerTab } from '$lib/data/api';
import { MAX_METRIC_BATCH, normalizeMetricSymbol } from './metrics';

/** Maximum number of events held in memory while offline; oldest entries drop first. */
export const METRICS_QUEUE_CAP = 100;

/** Queue size that triggers an immediate flush rather than waiting for the timer. */
export const METRICS_FLUSH_THRESHOLD = 20;

/** Periodic flush cadence while the queue is non-empty, in milliseconds. */
export const METRICS_FLUSH_INTERVAL_MS = 15_000;

/** `sessionStorage` flag ensuring `visit` fires once per browser tab session. */
export const METRICS_VISIT_STORAGE_KEY = 'meridian:visit-v1';

/**
 * Builds a wire-safe `ApiMetricEvent`.
 *
 * `symbol` is only attached on `view.terminal` and only when it passes
 * `normalizeMetricSymbol`; on every other event it is discarded.
 */
export function buildMetricEvent(name: ClientMetricEvent, symbol?: string): ApiMetricEvent {
	if (name === 'view.terminal') {
		const normalized = normalizeMetricSymbol(symbol);
		if (normalized) return { name, symbol: normalized };
	}
	return { name };
}

/**
 * Appends `event` to an immutable queue capped at `cap` items, dropping the
 * oldest entries first so an offline tab never grows memory unboundedly.
 */
export function pushMetricEvent(
	queue: readonly ApiMetricEvent[],
	event: ApiMetricEvent,
	cap = METRICS_QUEUE_CAP
): ApiMetricEvent[] {
	if (cap <= 0) return [];
	const next = [...queue, event];
	return next.length > cap ? next.slice(next.length - cap) : next;
}

/**
 * Splits queued events into chunks of at most `maxBatch` (default `MAX_METRIC_BATCH` = 50)
 * so every `POST /api/metrics/event` request stays within the server batch limit.
 */
export function chunkMetricEvents(
	events: readonly ApiMetricEvent[],
	maxBatch = MAX_METRIC_BATCH
): ApiMetricEvent[][] {
	if (events.length === 0) return [];
	const size = Math.max(1, Math.floor(maxBatch));
	const chunks: ApiMetricEvent[][] = [];
	for (let i = 0; i < events.length; i += size) {
		chunks.push(events.slice(i, i + size));
	}
	return chunks;
}

/* ---- Route-to-event mapping --------------------------------------------- */

function pathSegments(rawPathname: string): string[] {
	const pathOnly = rawPathname.split(/[?#]/, 1)[0] ?? '';
	return pathOnly
		.split('/')
		.filter((segment) => segment.length > 0)
		.map((segment) => {
			try {
				return decodeURIComponent(segment);
			} catch {
				return segment;
			}
		});
}

/**
 * True for bare `/terminal` (no symbol segment in the URL).
 *
 * On bare `/terminal`, the symbol is resolved once `/api/me` settles (either
 * the account's opening symbol or the default `NVDA`), so the terminal page
 * tracks `view.terminal` once that symbol is known rather than firing an
 * anonymous event prematurely.
 */
export function isBareTerminalPath(pathname: string): boolean {
	const segments = pathSegments(pathname);
	return segments.length === 1 && segments[0] === 'terminal';
}

/**
 * Maps an app pathname to its top-level `view.*` metric event, or `null` for
 * routes outside the 8 tracked views (e.g. `/signin`, `/signup`, `/dev/*`,
 * `/plus/welcome`).
 */
export function routeMetricFor(pathname: string, fallbackSymbol?: string): ApiMetricEvent | null {
	const segments = pathSegments(pathname);
	if (segments.length === 0) return null;

	const [first, second] = segments;
	switch (first) {
		case 'terminal':
			return buildMetricEvent('view.terminal', second ?? fallbackSymbol);
		case 'map':
			return segments.length === 1 ? { name: 'view.map' } : null;
		case 'screener':
			return segments.length === 1 ? { name: 'view.screener' } : null;
		case 'macro':
			return segments.length === 1 ? { name: 'view.macro' } : null;
		case 'politicians':
			if (segments.length === 1) return { name: 'view.congress' };
			if (segments.length === 2 && second) return { name: 'view.congress_member' };
			return null;
		case 'account':
			return segments.length === 1 ? { name: 'view.account' } : null;
		case 'plus':
			return segments.length === 1 ? { name: 'view.plus' } : null;
		default:
			return null;
	}
}

/** Stable deduplication key for consecutive page-view tracking. */
export function pageViewKey(event: ApiMetricEvent): string {
	return `${event.name}:${event.symbol ?? ''}`;
}

/** True when `next` is identical to the immediately preceding page view. */
export function isDuplicatePageView(lastKey: string | null, next: ApiMetricEvent): boolean {
	return lastKey !== null && lastKey === pageViewKey(next);
}

/* ---- Control-to-event mappers ------------------------------------------- */

const TAB_EVENTS: Record<DrawerTab, ClientMetricEvent> = {
	overview: 'tab.overview',
	signals: 'tab.signals',
	news: 'tab.news',
	earnings: 'tab.earnings',
	ownership: 'tab.ownership',
	chain: 'tab.chain',
	notes: 'tab.notes'
};

/** Maps a terminal drawer tab id to its `tab.*` metric event. */
export function tabMetricFor(tab: DrawerTab): ClientMetricEvent {
	return TAB_EVENTS[tab];
}

export type MetricBarRange = BarRange | 'YTD';

const RANGE_EVENTS: Record<MetricBarRange, ClientMetricEvent> = {
	'1D': 'chart.range_1D',
	'5D': 'chart.range_5D',
	'1M': 'chart.range_1M',
	'3M': 'chart.range_3M',
	'6M': 'chart.range_6M',
	YTD: 'chart.range_YTD',
	'1Y': 'chart.range_1Y',
	'5Y': 'chart.range_5Y'
};

/** Maps a chart range chip to its `chart.range_*` metric event. */
export function rangeMetricFor(range: MetricBarRange): ClientMetricEvent {
	return RANGE_EVENTS[range];
}
