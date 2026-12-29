/**
 * Client-side first-party product metrics batcher (`#537`).
 *
 * Queues allow-listed `ClientMetricEvent` items in memory (capped at 100,
 * dropping oldest while offline), flushes in chunks of at most 50 to
 * `POST /api/metrics/event` every 15 seconds while non-empty, immediately at
 * 20 queued events, and via `navigator.sendBeacon` (with `fetch(..., { keepalive: true })`
 * fallback) on `visibilitychange` (hidden) and `pagehide`.
 *
 * ## Failure stance
 *
 * Completely silent: every network, storage, or HTTP failure is swallowed.
 * Metrics must never throw, log console error spam, show a toast, or touch
 * `StaleBanner` / `feed.stale`.
 */

import {
	METRICS_EVENT_URL,
	type ApiMetricBatch,
	type ApiMetricEvent,
	type ClientMetricEvent
} from '$lib/data/api';
import {
	METRICS_FLUSH_INTERVAL_MS,
	METRICS_FLUSH_THRESHOLD,
	METRICS_QUEUE_CAP,
	METRICS_VISIT_STORAGE_KEY,
	buildMetricEvent,
	chunkMetricEvents,
	isDuplicatePageView,
	pageViewKey,
	pushMetricEvent,
	routeMetricFor
} from '$lib/domain/metricsClient';

type FlushTransport = 'fetch' | 'beacon';

function isBrowser(): boolean {
	return typeof window !== 'undefined' && typeof document !== 'undefined';
}

class MetricsState {
	#queue: ApiMetricEvent[] = [];
	#timer: ReturnType<typeof setInterval> | null = null;
	#listenersAttached = false;
	#visited = false;
	#lastViewKey: string | null = null;

	/**
	 * Enqueues an allow-listed client metric event.
	 *
	 * `opts.symbol` is only honoured for `view.terminal` and validated through
	 * `normalizeMetricSymbol`; all other events drop any symbol automatically.
	 */
	track(name: ClientMetricEvent, opts?: { symbol?: string }): void {
		if (!isBrowser()) return;
		this.#ensureListeners();

		const event = buildMetricEvent(name, opts?.symbol);
		this.#queue = pushMetricEvent(this.#queue, event, METRICS_QUEUE_CAP);

		if (this.#queue.length >= METRICS_FLUSH_THRESHOLD) {
			this.flush('fetch');
			return;
		}
		this.#ensureTimer();
	}

	/**
	 * Emits `visit` at most once per browser tab session (`sessionStorage`).
	 *
	 * Reloading the same tab does not re-fire `visit`; restricted storage falls
	 * back to an in-memory per-load guard so storage errors never escape.
	 */
	trackVisitOnce(): void {
		if (!isBrowser() || this.#visited) return;
		try {
			if (typeof sessionStorage !== 'undefined') {
				if (sessionStorage.getItem(METRICS_VISIT_STORAGE_KEY) === '1') {
					this.#visited = true;
					return;
				}
				sessionStorage.setItem(METRICS_VISIT_STORAGE_KEY, '1');
			}
		} catch {
			// Restricted storage (blocked cookies/storage); keep in-memory once-per-load guard.
		}
		this.#visited = true;
		this.track('visit');
	}

	/**
	 * Maps an app pathname (and optional settled symbol for bare `/terminal`)
	 * to its `view.*` event, deduplicating back-to-back identical views.
	 */
	trackPageView(pathname: string, fallbackSymbol?: string): void {
		if (!isBrowser()) return;
		const event = routeMetricFor(pathname, fallbackSymbol);
		if (!event) return;
		if (isDuplicatePageView(this.#lastViewKey, event)) return;
		this.#lastViewKey = pageViewKey(event);
		this.track(event.name, event.symbol ? { symbol: event.symbol } : undefined);
	}

	/** Clears consecutive-view deduplication (e.g. when leaving the app shell for auth). */
	resetLastPageView(): void {
		this.#lastViewKey = null;
	}

	/**
	 * Drains the queue immediately and sends chunks of at most 50 events.
	 *
	 * Draining up front ensures back-to-back `visibilitychange` + `pagehide`
	 * events never submit duplicate batches.
	 */
	flush(transport: FlushTransport = 'fetch'): void {
		if (!isBrowser()) return;
		if (this.#queue.length === 0) {
			this.#stopTimer();
			return;
		}

		const drained = this.#queue;
		this.#queue = [];
		this.#stopTimer();

		for (const events of chunkMetricEvents(drained)) {
			this.#send({ events }, transport);
		}
	}

	#send(batch: ApiMetricBatch, transport: FlushTransport): void {
		let body: string;
		try {
			body = JSON.stringify(batch);
		} catch {
			return;
		}

		if (transport === 'beacon') {
			try {
				if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
					const ok = navigator.sendBeacon(
						METRICS_EVENT_URL,
						new Blob([body], { type: 'application/json' })
					);
					if (ok) return;
				}
			} catch {
				// Fall through to keepalive fetch below.
			}
		}

		try {
			if (typeof fetch !== 'function') return;
			void fetch(METRICS_EVENT_URL, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body,
				credentials: 'same-origin',
				keepalive: transport === 'beacon'
			}).catch(() => {});
		} catch {
			// Swallow synchronous fetch failures silently.
		}
	}

	#ensureTimer(): void {
		if (this.#timer !== null) return;
		this.#timer = setInterval(() => this.flush('fetch'), METRICS_FLUSH_INTERVAL_MS);
	}

	#stopTimer(): void {
		if (this.#timer === null) return;
		clearInterval(this.#timer);
		this.#timer = null;
	}

	#ensureListeners(): void {
		if (this.#listenersAttached || !isBrowser()) return;
		this.#listenersAttached = true;

		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'hidden') this.flush('beacon');
		});
		window.addEventListener('pagehide', () => {
			this.flush('beacon');
		});
	}
}

export const metrics = new MetricsState();
