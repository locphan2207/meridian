/**
 * `GET /api/stream?symbols=NVDA,SPY,QQQ&hot=NVDA,SPY,QQQ` — HTTP/2 Server-Sent
 * Events push stream over the server's shared `PriceStore` (`design/realtime-prices.md` §5).
 *
 * - Rejects empty/malformed/oversized queries or `hot` symbols not in `symbols`
 *   with `404` (`parseStreamQuery`).
 * - Caps concurrent open streams per client IP at `MAX_STREAMS_PER_IP` (`429`).
 * - Waits for `prices.ready()` (abort-aware so early disconnects release their
 *   IP slot immediately), subscribes before reading the initial seed frames so
 *   `hot` symbols already carry their 4-second `refreshMs`, coalesces `tick`
 *   and `extended` bursts in a shared 500 ms window, sends `: ping` heartbeats
 *   every 20 s, and cleans up idempotently on abort or stream cancel.
 */

import { json } from '@sveltejs/kit';
import type { ApiExtended, ApiPriceTick } from '$lib/data/api';
import {
	STREAM_COALESCE_MS,
	STREAM_HEARTBEAT_MS,
	formatSseExtended,
	formatSsePing,
	formatSseTicks,
	parseStreamQuery
} from '$lib/domain/priceStream';
import * as prices from '$lib/server/prices';
import { notFound } from '$lib/server/respond';
import type { RequestHandler } from './$types';

export const prerender = false;

const MAX_STREAMS_PER_IP = 12;
const openByIp = new Map<string, number>();
const encoder = new TextEncoder();

/** Exposed with `_` prefix for route unit tests (SvelteKit permits `_`-prefixed exports). */
export const _MAX_STREAMS_PER_IP = MAX_STREAMS_PER_IP;

/** Test seam: clears the in-memory per-IP open stream counter. */
export function _resetStreamCountsForTest(): void {
	openByIp.clear();
}

function clientIp(event: Parameters<RequestHandler>[0]): string {
	try {
		return event.getClientAddress() || 'unknown';
	} catch {
		return 'unknown';
	}
}

function acquireIp(ip: string): boolean {
	const current = openByIp.get(ip) ?? 0;
	if (current >= MAX_STREAMS_PER_IP) return false;
	openByIp.set(ip, current + 1);
	return true;
}

function releaseIp(ip: string): void {
	const next = (openByIp.get(ip) ?? 0) - 1;
	if (next <= 0) openByIp.delete(ip);
	else openByIp.set(ip, next);
}

function waitReady(signal: AbortSignal): Promise<boolean> {
	if (signal.aborted) return Promise.resolve(false);
	return new Promise<boolean>((resolve) => {
		let settled = false;
		const finish = (ok: boolean) => {
			if (settled) return;
			settled = true;
			signal.removeEventListener('abort', onAbort);
			resolve(ok);
		};
		const onAbort = () => finish(false);
		signal.addEventListener('abort', onAbort, { once: true });
		prices.ready().then(
			() => finish(!signal.aborted),
			() => finish(false)
		);
	});
}

export const GET: RequestHandler = async (event) => {
	const query = parseStreamQuery(
		event.url.searchParams.get('symbols'),
		event.url.searchParams.get('hot')
	);
	if (!query) return notFound('stream');

	const ip = clientIp(event);
	if (!acquireIp(ip)) {
		return json(
			{ error: 'too many open streams', code: 'rate_limited' },
			{ status: 429, headers: { 'Cache-Control': 'no-store' } }
		);
	}

	const signal = event.request.signal;
	let ready = false;
	try {
		ready = await waitReady(signal);
	} catch {
		releaseIp(ip);
		throw new Error('price store failed to ready');
	}

	if (!ready) {
		releaseIp(ip);
		return new Response(null, { status: 499, headers: { 'Cache-Control': 'no-store' } });
	}

	let closed = false;
	let unsubscribe: (() => void) | undefined;
	let flushTimer: ReturnType<typeof setTimeout> | undefined;
	let pingTimer: ReturnType<typeof setInterval> | undefined;
	let ctrl: ReadableStreamDefaultController<Uint8Array> | undefined;
	const pending = new Map<string, ApiPriceTick>();
	const pendingExtended = new Map<string, ApiExtended>();

	const cleanup = () => {
		if (closed) return;
		closed = true;
		if (flushTimer) {
			clearTimeout(flushTimer);
			flushTimer = undefined;
		}
		if (pingTimer) {
			clearInterval(pingTimer);
			pingTimer = undefined;
		}
		pending.clear();
		pendingExtended.clear();
		signal.removeEventListener('abort', cleanup);
		try {
			unsubscribe?.();
		} finally {
			unsubscribe = undefined;
			releaseIp(ip);
		}
		try {
			ctrl?.close();
		} catch {
			// Already closed or errored by the runtime.
		}
	};

	const enqueue = (frame: string) => {
		if (closed || !ctrl) return;
		try {
			ctrl.enqueue(encoder.encode(frame));
		} catch {
			cleanup();
		}
	};

	const flush = () => {
		flushTimer = undefined;
		if (closed) return;
		if (pending.size > 0) {
			const batch = [...pending.values()];
			pending.clear();
			enqueue(formatSseTicks(batch));
		}
		if (!closed && pendingExtended.size > 0) {
			const batch = [...pendingExtended.values()];
			pendingExtended.clear();
			enqueue(formatSseExtended(batch));
		}
	};

	const armFlush = () => {
		if (!flushTimer) {
			flushTimer = setTimeout(flush, STREAM_COALESCE_MS);
			flushTimer.unref?.();
		}
	};

	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			ctrl = controller;
			if (signal.aborted) {
				cleanup();
				return;
			}

			// Subscribe BEFORE reading the initial seed frames so hot symbols are
			// already in the hot pool and report their effective hot refreshMs.
			unsubscribe = prices.subscribe({
				symbols: query.symbols,
				hot: query.hot,
				onTick(ticks) {
					if (closed || ticks.length === 0) return;
					for (const tick of ticks) pending.set(tick.symbol, tick);
					armFlush();
				},
				onExtended(ticks) {
					if (closed || ticks.length === 0) return;
					for (const tick of ticks) pendingExtended.set(tick.symbol, tick);
					armFlush();
				}
			});

			const initial = prices.ticksFor(query.symbols);
			const initialExtended = prices.extendedTicksFor(query.symbols);
			if (initial.length > 0) enqueue(formatSseTicks(initial));
			if (initialExtended.length > 0) enqueue(formatSseExtended(initialExtended));
			// Flush response headers immediately even when no requested symbol is held yet
			// so Caddy and EventSource do not stall in CONNECTING for 20 s until the first ping.
			if (initial.length === 0 && initialExtended.length === 0) enqueue(formatSsePing());

			if (!closed) {
				pingTimer = setInterval(() => {
					enqueue(formatSsePing());
				}, STREAM_HEARTBEAT_MS);
				pingTimer.unref?.();
				signal.addEventListener('abort', cleanup, { once: true });
			}
		},
		cancel() {
			cleanup();
		}
	});

	return new Response(stream, {
		status: 200,
		headers: {
			'Content-Type': 'text/event-stream; charset=utf-8',
			'Cache-Control': 'private, no-cache, no-store, no-transform',
			'X-Accel-Buffering': 'no'
		}
	});
};
