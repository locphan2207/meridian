import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiExtended, ApiPriceTick, ApiSnapshot } from '$lib/data/api';
import type { StreamOptions, StreamStatus, Trade } from '$lib/data/provider';
import {
	HIDDEN_DISCONNECT_MS,
	STREAM_HOT_MAX,
	STREAM_REOPEN_DEBOUNCE_MS,
	STREAM_SYMBOLS_MAX
} from '$lib/domain/priceStream';

interface MockStreamHandle {
	symbols: string[];
	options: StreamOptions | undefined;
	onTrade: (trades: Trade[]) => void;
	onStatus: (status: StreamStatus) => void;
	closed: boolean;
	close: ReturnType<typeof vi.fn<() => void>>;
}

const snapshotMock = vi.fn<(symbols: string[]) => Promise<ApiSnapshot[]>>();
const applyExtendedMock = vi.fn<(tick: ApiExtended) => void>();
const streamHandles: MockStreamHandle[] = [];
const streamMock = vi.fn<
	(
		symbols: string[],
		onTrade: (trades: Trade[]) => void,
		onStatus: (status: StreamStatus) => void,
		options?: StreamOptions
	) => () => void
>((symbols, onTrade, onStatus, options) => {
	const handle: MockStreamHandle = {
		symbols: [...symbols],
		options: options ? { ...options, hot: options.hot ? [...options.hot] : undefined } : undefined,
		onTrade,
		onStatus,
		closed: false,
		close: vi.fn()
	};
	handle.close.mockImplementation(() => {
		handle.closed = true;
	});
	streamHandles.push(handle);
	return handle.close;
});

vi.mock('$lib/data/provider', () => ({
	provider: {
		name: 'mock',
		snapshot: (symbols: string[]) => snapshotMock(symbols),
		stream: (
			symbols: string[],
			onTrade: (trades: Trade[]) => void,
			onStatus: (status: StreamStatus) => void,
			options?: StreamOptions
		) => streamMock(symbols, onTrade, onStatus, options)
	}
}));

vi.mock('./company.svelte', () => ({
	company: {
		get: () => ({}),
		applyExtended: (tick: ApiExtended) => applyExtendedMock(tick)
	}
}));

function makeFakeDocument() {
	let hidden = false;
	const listeners = new Map<string, Set<() => void>>();
	const doc = {
		get hidden() {
			return hidden;
		},
		setHidden(value: boolean) {
			hidden = value;
			for (const fn of [...(listeners.get('visibilitychange') ?? [])]) fn();
		},
		addEventListener(type: string, fn: () => void) {
			let set = listeners.get(type);
			if (!set) {
				set = new Set();
				listeners.set(type, set);
			}
			set.add(fn);
		},
		removeEventListener(type: string, fn: () => void) {
			listeners.get(type)?.delete(fn);
		},
		listenerCount(type: string) {
			return listeners.get(type)?.size ?? 0;
		}
	};
	return doc;
}

function snap(symbol: string, px: number, overrides: Partial<ApiSnapshot> = {}): ApiSnapshot {
	return {
		symbol,
		px,
		pct: 1.0,
		prevClose: px / 1.01,
		source: 'nasdaq',
		at: Date.now(),
		tier: 'fast',
		refreshMs: 25_000,
		basis: 'live',
		...overrides
	};
}

describe('LiveFeed', () => {
	const originalDocument = globalThis.document;
	let fakeDoc: ReturnType<typeof makeFakeDocument>;
	let live: typeof import('./live.svelte').live;
	let feed: typeof import('./feed.svelte').feed;

	beforeEach(async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-12-29T15:00:00Z'));
		vi.resetModules();
		vi.stubGlobal('$state', <T>(v: T) => v);

		streamHandles.length = 0;
		streamMock.mockClear();
		applyExtendedMock.mockClear();
		snapshotMock.mockReset();
		snapshotMock.mockImplementation(async (symbols) => symbols.map((s) => snap(s, 100)));

		fakeDoc = makeFakeDocument();
		Object.defineProperty(globalThis, 'document', {
			value: fakeDoc,
			configurable: true,
			writable: true
		});

		({ live } = await import('./live.svelte'));
		({ feed } = await import('./feed.svelte'));
	});

	afterEach(() => {
		live?.stop();
		vi.useRealTimers();
		vi.unstubAllGlobals();
		if (originalDocument === undefined) {
			delete (globalThis as { document?: Document }).document;
		} else {
			Object.defineProperty(globalThis, 'document', {
				value: originalDocument,
				configurable: true,
				writable: true
			});
		}
	});

	it('separates hot holds from non-hot watchlist and non-hot holds', async () => {
		live.hold('top-bar', ['SPY', 'QQQ', 'DIA', 'IWM'], { hot: true });
		live.hold('terminal', ['NVDA'], { hot: true });
		live.hold('sector', ['XLK']);

		await live.start(['AAPL', 'MSFT']);

		expect(streamHandles).toHaveLength(1);
		const first = streamHandles[0];
		expect(first.options?.hot).toEqual(['SPY', 'QQQ', 'DIA', 'IWM', 'NVDA']);
		expect(first.symbols).toEqual(expect.arrayContaining(['SPY', 'QQQ', 'DIA', 'IWM', 'NVDA', 'AAPL', 'MSFT', 'XLK']));
		expect(first.options?.hot).not.toContain('AAPL');
		expect(first.options?.hot).not.toContain('MSFT');
		expect(first.options?.hot).not.toContain('XLK');
	});

	it('prioritizes hot symbols ahead of tracked symbols when capping to stream limits', async () => {
		const watchlist = Array.from({ length: 90 }, (_, i) => `W${String(i).padStart(2, '0')}`);
		const manyHot = Array.from({ length: 12 }, (_, i) => `H${String(i).padStart(2, '0')}`);

		live.track(watchlist);
		live.hold('focus', manyHot, { hot: true });
		await live.start();

		expect(streamHandles).toHaveLength(1);
		const { symbols, options } = streamHandles[0];
		const hot = options?.hot ?? [];
		expect(hot).toHaveLength(STREAM_HOT_MAX);
		expect(symbols).toHaveLength(STREAM_SYMBOLS_MAX);
		for (const sym of hot) {
			expect(symbols).toContain(sym);
		}
	});

	it('reopens the stream when an already-tracked watchlist symbol becomes hot, without redundant REST snapshot', async () => {
		await live.start(['AAPL', 'MSFT']);
		expect(streamHandles).toHaveLength(1);
		expect(streamHandles[0].options?.hot).toEqual([]);
		expect(snapshotMock).toHaveBeenCalledTimes(1);

		live.hold('terminal', ['AAPL'], { hot: true });
		// Already tracked: no new REST refresh needed.
		expect(snapshotMock).toHaveBeenCalledTimes(1);
		// Debounced: not reopened synchronously.
		expect(streamHandles).toHaveLength(1);

		vi.advanceTimersByTime(STREAM_REOPEN_DEBOUNCE_MS);
		expect(streamHandles).toHaveLength(2);
		expect(streamHandles[0].closed).toBe(true);
		expect(streamHandles[1].symbols).toEqual(['AAPL', 'MSFT']);
		expect(streamHandles[1].options?.hot).toEqual(['AAPL']);

		// Releasing terminal keeps AAPL subscribed (still on watchlist) but drops it from hot.
		live.release('terminal');
		vi.advanceTimersByTime(STREAM_REOPEN_DEBOUNCE_MS);
		expect(streamHandles).toHaveLength(3);
		expect(streamHandles[2].symbols).toEqual(['AAPL', 'MSFT']);
		expect(streamHandles[2].options?.hot).toEqual([]);
	});

	it('coalesces same-frame release, hold, and track mutations across 50ms into one reopen', async () => {
		live.hold('top-bar', ['SPY', 'QQQ'], { hot: true });
		live.hold('terminal', ['AAPL'], { hot: true });
		await live.start(['AAPL', 'MSFT']);
		expect(streamHandles).toHaveLength(1);

		// Simulate navigating /terminal/AAPL -> /terminal/NVDA plus watchlist update in one frame.
		live.release('terminal');
		live.hold('terminal', ['NVDA'], { hot: true });
		live.track(['AMD']);

		vi.advanceTimersByTime(STREAM_REOPEN_DEBOUNCE_MS - 1);
		expect(streamHandles).toHaveLength(1);
		expect(streamHandles[0].closed).toBe(false);

		vi.advanceTimersByTime(1);
		expect(streamHandles).toHaveLength(2);
		expect(streamHandles[0].closed).toBe(true);
		expect(streamHandles[1].options?.hot).toEqual(['SPY', 'QQQ', 'NVDA']);
		expect(streamHandles[1].symbols).toEqual(expect.arrayContaining(['SPY', 'QQQ', 'NVDA', 'AAPL', 'MSFT', 'AMD']));
	});

	it('cancels a pending debounced reopen when stop() is called', async () => {
		await live.start(['AAPL']);
		expect(streamHandles).toHaveLength(1);

		live.hold('terminal', ['NVDA'], { hot: true });
		live.stop();

		vi.advanceTimersByTime(STREAM_REOPEN_DEBOUNCE_MS * 2);
		expect(streamHandles).toHaveLength(1);
		expect(streamHandles[0].closed).toBe(true);
		expect(live.status).toBe('idle');
		expect(fakeDoc.listenerCount('visibilitychange')).toBe(0);
	});

	it('applies authoritative ApiPriceTick updates via applyPriceTick across session transitions and clears stale state', async () => {
		snapshotMock.mockResolvedValueOnce([
			snap('NVDA', 135.0, {
				basis: 'close',
				closeDate: '2026-12-28',
				prevClose: 132.0,
				open: 133.0,
				high: 136.0,
				low: 132.5,
				pct: 2.27,
				refreshMs: undefined
			})
		]);

		await live.start(['NVDA']);
		const handle = streamHandles[0];
		handle.onStatus('open');
		expect(live.status).toBe('streaming');

		// Mark feed stale to confirm an incoming tick recovers it cleanly.
		feed.markStale();
		live.error = 'temporary drop';
		expect(feed.stale).toBe(true);

		// 1) Initial SSE tick seeds an un-snapshotted symbol directly (no tick flash on seed).
		const seedTick: ApiPriceTick = {
			symbol: 'SPY',
			px: 600.25,
			pct: 0.4,
			prevClose: 597.86,
			basis: 'live',
			refreshMs: 4000,
			at: Date.now() + 1000
		};
		expect(live.pending('SPY')).toBe(true);
		handle.onTrade([seedTick]);
		expect(live.get('SPY')).toMatchObject({
			symbol: 'SPY',
			px: 600.25,
			pct: 0.4,
			prevClose: 597.86,
			basis: 'live',
			refreshMs: 4000,
			source: 'nasdaq'
		});
		expect(live.pending('SPY')).toBe(false);
		expect(live.answered.SPY).toBe(true);
		expect(live.tick('SPY')).toBeUndefined();
		expect(live.error).toBeUndefined();
		expect(feed.stale).toBe(false);

		// 2) close -> live transition at 09:30 ET replaces prevClose and clears prior-session OHL + closeDate.
		handle.onTrade([
			{
				symbol: 'NVDA',
				px: 138.0,
				pct: 2.22,
				prevClose: 135.0,
				volume: 1_200_000,
				basis: 'live',
				refreshMs: 4000,
				at: Date.now() + 2000
			}
		]);
		const liveNvda = live.get('NVDA');
		expect(liveNvda).toMatchObject({
			symbol: 'NVDA',
			px: 138.0,
			pct: 2.22,
			prevClose: 135.0,
			volume: 1_200_000,
			basis: 'live',
			refreshMs: 4000
		});
		expect(liveNvda?.closeDate).toBeUndefined();
		expect(liveNvda?.open).toBeUndefined();
		expect(live.tick('NVDA')).toEqual({ dir: 'up', seq: 1 });

		// 3) live -> close transition at 16:00 ET switches basis and clears live refreshMs.
		handle.onTrade([
			{
				symbol: 'NVDA',
				px: 137.5,
				pct: 1.85,
				prevClose: 135.0,
				basis: 'close',
				closeDate: '2026-12-29',
				at: Date.now() + 3000
			}
		]);
		const closedNvda = live.get('NVDA');
		expect(closedNvda).toMatchObject({
			symbol: 'NVDA',
			px: 137.5,
			pct: 1.85,
			basis: 'close',
			closeDate: '2026-12-29'
		});
		expect(closedNvda?.refreshMs).toBeUndefined();
		expect(live.tick('NVDA')).toEqual({ dir: 'down', seq: 2 });
	});

	it('falls back to 20s polling when stream reports error and stops polling on reconnect', async () => {
		await live.start(['NVDA']);
		const handle = streamHandles[0];
		expect(snapshotMock).toHaveBeenCalledTimes(1);

		handle.onStatus('open');
		expect(live.status).toBe('streaming');

		// While streaming, 20s intervals do not poll /api/snapshots.
		await vi.advanceTimersByTimeAsync(60_000);
		expect(snapshotMock).toHaveBeenCalledTimes(1);

		// Stream errors -> immediate fallback to 20s REST polling.
		handle.onStatus('error');
		expect(live.status).toBe('polling');

		await vi.advanceTimersByTimeAsync(20_000);
		expect(snapshotMock).toHaveBeenCalledTimes(2);

		// Stream reconnects -> polling stops again.
		handle.onStatus('open');
		expect(live.status).toBe('streaming');

		await vi.advanceTimersByTimeAsync(60_000);
		expect(snapshotMock).toHaveBeenCalledTimes(2);
	});

	it('keeps stream connected when tab returns within 60s of hiding', async () => {
		live.hold('terminal', ['NVDA'], { hot: true });
		await live.start();
		const handle = streamHandles[0];
		handle.onStatus('open');
		expect(snapshotMock).toHaveBeenCalledTimes(1);

		fakeDoc.setHidden(true);
		await vi.advanceTimersByTimeAsync(HIDDEN_DISCONNECT_MS - 1);
		expect(handle.closed).toBe(false);
		expect(live.status).toBe('streaming');

		fakeDoc.setHidden(false);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(handle.closed).toBe(false);
		expect(streamHandles).toHaveLength(1);
		expect(snapshotMock).toHaveBeenCalledTimes(1);
	});

	it('disconnects stream after 60s hidden, suppresses reopens while hidden, and reopens + refreshes on return', async () => {
		live.hold('terminal', ['NVDA'], { hot: true });
		await live.start(['AAPL']);
		const first = streamHandles[0];
		first.onStatus('open');
		expect(snapshotMock).toHaveBeenCalledTimes(1);

		fakeDoc.setHidden(true);
		await vi.advanceTimersByTimeAsync(HIDDEN_DISCONNECT_MS);

		expect(first.closed).toBe(true);
		expect(live.status).toBe('idle');

		// Mutations while hidden past cutoff must not reopen the stream until visible again.
		live.hold('terminal', ['MSFT'], { hot: true });
		await vi.advanceTimersByTimeAsync(STREAM_REOPEN_DEBOUNCE_MS * 2);
		expect(streamHandles).toHaveLength(1);

		// Returning to visible reopens immediately with latest symbols/hot and refreshes since >= 20s passed.
		const callsBeforeReturn = snapshotMock.mock.calls.length;
		fakeDoc.setHidden(false);
		await vi.advanceTimersByTimeAsync(0);

		expect(streamHandles).toHaveLength(2);
		expect(streamHandles[1].options?.hot).toEqual(['MSFT']);
		expect(streamHandles[1].symbols).toEqual(expect.arrayContaining(['MSFT', 'AAPL']));
		expect(snapshotMock.mock.calls.length).toBeGreaterThan(callsBeforeReturn);
	});

	it('defaults omitted basis on bare Trade to previous snapshot basis or live', async () => {
		snapshotMock.mockResolvedValueOnce([
			snap('AAPL', 200, { basis: 'close', closeDate: '2026-12-28', prevClose: 198, refreshMs: undefined })
		]);
		await live.start(['AAPL']);
		const handle = streamHandles[0];

		handle.onTrade([
			{ symbol: 'AAPL', px: 201, at: Date.now() + 1000 },
			{ symbol: 'NEW', px: 50, at: Date.now() + 1000 }
		]);

		expect(live.get('AAPL')?.basis).toBe('close');
		expect(live.get('AAPL')?.px).toBe(201);
		expect(live.get('NEW')?.basis).toBe('live');
		expect(live.get('NEW')?.px).toBe(50);
	});

	it('preserves error status across hidden-tab disconnect and clears hot status when re-held non-hot', async () => {
		snapshotMock.mockRejectedValueOnce(new Error('upstream down'));
		live.hold('terminal', ['NVDA'], { hot: true });
		await live.start();

		expect(live.status).toBe('error');
		expect(streamHandles).toHaveLength(1);
		expect(streamHandles[0].options?.hot).toEqual(['NVDA']);

		// Re-holding the same owner without { hot: true } drops hot status.
		live.hold('terminal', ['NVDA']);
		vi.advanceTimersByTime(STREAM_REOPEN_DEBOUNCE_MS);
		expect(streamHandles).toHaveLength(2);
		expect(streamHandles[1].options?.hot).toEqual([]);

		// Hidden-tab disconnect leaves 'error' status intact.
		fakeDoc.setHidden(true);
		await vi.advanceTimersByTimeAsync(HIDDEN_DISCONNECT_MS);
		expect(streamHandles[1].closed).toBe(true);
		expect(live.status).toBe('error');
	});

	it('forwards streamed extended ticks to company.applyExtended and clears stale state', async () => {
		live.hold('terminal', ['NVDA'], { hot: true });
		await live.start(['NVDA']);
		const handle = streamHandles[0];
		handle.onStatus('open');

		feed.markStale();
		live.error = 'temporary drop';
		const beforeTickAt = live.lastTickAt;

		// Empty batches are ignored without altering feed/error state.
		handle.options?.onExtended?.([]);
		expect(applyExtendedMock).not.toHaveBeenCalled();
		expect(feed.stale).toBe(true);
		expect(live.lastTickAt).toBe(beforeTickAt);

		const extTicks: ApiExtended[] = [
			{
				symbol: 'NVDA',
				session: 'post',
				px: 143.25,
				change: 3.25,
				pct: 2.32,
				tradedAt: Date.now() - 1000,
				at: Date.now(),
				refreshMs: 4000
			}
		];
		handle.options?.onExtended?.(extTicks);

		expect(applyExtendedMock).toHaveBeenCalledTimes(1);
		expect(applyExtendedMock).toHaveBeenCalledWith(extTicks[0]);
		expect(live.lastTickAt).toBe(Date.now());
		expect(live.error).toBeUndefined();
		expect(feed.stale).toBe(false);
	});

	it('ignores late onExtended callbacks from superseded, stopped, or hidden-paused streams', async () => {
		live.hold('terminal', ['NVDA'], { hot: true });
		await live.start(['NVDA']);
		const first = streamHandles[0];
		first.onStatus('open');

		const sample: ApiExtended = {
			symbol: 'NVDA',
			session: 'post',
			px: 143.5,
			change: 3.5,
			pct: 2.5,
			tradedAt: Date.now() - 1000,
			at: Date.now(),
			refreshMs: 4000
		};

		// Reopen stream (bumps #streamGen): late callback on old handle is ignored.
		live.hold('terminal', ['AAPL'], { hot: true });
		vi.advanceTimersByTime(STREAM_REOPEN_DEBOUNCE_MS);
		expect(streamHandles).toHaveLength(2);
		const second = streamHandles[1];

		first.options?.onExtended?.([sample]);
		expect(applyExtendedMock).not.toHaveBeenCalled();

		// Disconnect after 60s hidden: late callback on hidden-paused stream is ignored.
		second.onStatus('open');
		fakeDoc.setHidden(true);
		await vi.advanceTimersByTimeAsync(HIDDEN_DISCONNECT_MS);
		second.options?.onExtended?.([sample]);
		expect(applyExtendedMock).not.toHaveBeenCalled();

		// Reopen on visible, then stop(): late callback after stop is ignored.
		fakeDoc.setHidden(false);
		await vi.advanceTimersByTimeAsync(0);
		const third = streamHandles[2];
		live.stop();
		third.options?.onExtended?.([sample]);
		expect(applyExtendedMock).not.toHaveBeenCalled();
	});
});
