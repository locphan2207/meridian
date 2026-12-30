import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiExtended, ApiPriceTick } from './api';
import { meridian } from './meridian';
import type { StreamStatus, Trade } from './provider';

type Listener = (event: Event) => void;

class FakeEventSource {
	static instances: FakeEventSource[] = [];

	readonly url: string;
	closed = false;
	readonly listeners = new Map<string, Set<Listener>>();

	constructor(url: string) {
		this.url = url;
		FakeEventSource.instances.push(this);
	}

	addEventListener(type: string, listener: Listener): void {
		let set = this.listeners.get(type);
		if (!set) {
			set = new Set();
			this.listeners.set(type, set);
		}
		set.add(listener);
	}

	removeEventListener(type: string, listener: Listener): void {
		this.listeners.get(type)?.delete(listener);
	}

	close(): void {
		this.closed = true;
	}

	emit(type: string, data?: unknown): void {
		const event = (data === undefined ? { type } : { type, data }) as unknown as Event;
		for (const listener of [...(this.listeners.get(type) ?? [])]) {
			listener(event);
		}
	}
}

describe('meridian.stream', () => {
	const originalEventSource = globalThis.EventSource;

	beforeEach(() => {
		FakeEventSource.instances = [];
		globalThis.EventSource = FakeEventSource as unknown as typeof EventSource;
	});

	afterEach(() => {
		if (originalEventSource === undefined) {
			delete (globalThis as { EventSource?: typeof EventSource }).EventSource;
		} else {
			globalThis.EventSource = originalEventSource;
		}
	});

	it('returns a no-op unsubscribe without throwing when EventSource is unavailable', () => {
		delete (globalThis as { EventSource?: typeof EventSource }).EventSource;
		const onTrade = vi.fn();
		const onStatus = vi.fn();

		const stop = meridian.stream!(['NVDA'], onTrade, onStatus, { hot: ['NVDA'] });
		expect(() => stop()).not.toThrow();
		expect(onTrade).not.toHaveBeenCalled();
		expect(onStatus).not.toHaveBeenCalled();
	});

	it('returns a no-op without opening EventSource when symbols is empty', () => {
		const onTrade = vi.fn();
		const onStatus = vi.fn();

		const stop = meridian.stream!([], onTrade, onStatus);
		expect(FakeEventSource.instances).toHaveLength(0);
		expect(() => stop()).not.toThrow();
		expect(onTrade).not.toHaveBeenCalled();
		expect(onStatus).not.toHaveBeenCalled();
	});

	it('opens API.stream URL without hot query when options.hot is omitted or empty', () => {
		const stop1 = meridian.stream!(['nvda', 'spy'], vi.fn(), vi.fn());
		const stop2 = meridian.stream!(['aapl'], vi.fn(), vi.fn(), { hot: [] });

		expect(FakeEventSource.instances).toHaveLength(2);
		expect(FakeEventSource.instances[0].url).toBe('/api/stream?symbols=NVDA%2CSPY');
		expect(FakeEventSource.instances[1].url).toBe('/api/stream?symbols=AAPL');

		stop1();
		stop2();
	});

	it('includes hot query parameter when options.hot is non-empty', () => {
		const stop = meridian.stream!(['nvda', 'spy', 'msft'], vi.fn(), vi.fn(), { hot: ['nvda', 'spy'] });

		expect(FakeEventSource.instances).toHaveLength(1);
		expect(FakeEventSource.instances[0].url).toBe('/api/stream?symbols=NVDA%2CSPY%2CMSFT&hot=NVDA%2CSPY');

		stop();
	});

	it('reports open and error statuses', () => {
		const statuses: StreamStatus[] = [];
		const stop = meridian.stream!(['NVDA'], vi.fn(), (s) => statuses.push(s));
		const es = FakeEventSource.instances[0];

		es.emit('open');
		es.emit('error');
		es.emit('open');

		expect(statuses).toEqual(['open', 'error', 'open']);
		stop();
	});

	it('parses JSON tick batches and forwards authoritative ApiPriceTick fields', () => {
		const received: Trade[][] = [];
		const stop = meridian.stream!(['NVDA', 'SPY'], (t) => received.push(t), vi.fn());
		const es = FakeEventSource.instances[0];

		const batch: ApiPriceTick[] = [
			{
				symbol: 'NVDA',
				px: 141.25,
				pct: 2.35,
				prevClose: 138.01,
				volume: 42_100_000,
				basis: 'live',
				refreshMs: 4000,
				at: 1_767_000_000_000
			},
			{
				symbol: 'SPY',
				px: 601.1,
				pct: -0.15,
				prevClose: 602.0,
				basis: 'close',
				closeDate: '2026-12-29',
				at: 1_767_000_000_000
			}
		];

		es.emit('tick', JSON.stringify(batch));

		expect(received).toHaveLength(1);
		expect(received[0]).toEqual(batch);
		stop();
	});

	it('ignores empty arrays, non-array JSON, non-string payloads, and malformed JSON safely', () => {
		const onTrade = vi.fn();
		const stop = meridian.stream!(['NVDA'], onTrade, vi.fn());
		const es = FakeEventSource.instances[0];

		expect(() => es.emit('tick', '[]')).not.toThrow();
		expect(() => es.emit('tick', '{"symbol":"NVDA","px":100}')).not.toThrow();
		expect(() => es.emit('tick', '{broken json')).not.toThrow();
		expect(() => es.emit('tick', 12345)).not.toThrow();
		expect(() => es.emit('tick')).not.toThrow();

		expect(onTrade).not.toHaveBeenCalled();
		stop();
	});

	it('parses JSON extended batches and forwards ApiExtended ticks to options.onExtended', () => {
		const received: ApiExtended[][] = [];
		const stop = meridian.stream!(['NVDA'], vi.fn(), vi.fn(), {
			hot: ['NVDA'],
			onExtended: (ticks) => received.push(ticks)
		});
		const es = FakeEventSource.instances[0];

		const batch: ApiExtended[] = [
			{
				symbol: 'NVDA',
				session: 'post',
				px: 143.25,
				change: 3.25,
				pct: 2.32,
				tradedAt: 1_767_048_120_000,
				at: 1_767_048_124_000,
				refreshMs: 4000
			}
		];

		es.emit('extended', JSON.stringify(batch));

		expect(received).toHaveLength(1);
		expect(received[0]).toEqual(batch);
		stop();
	});

	it('ignores empty, non-array, non-string, malformed, and unhandled extended payloads safely', () => {
		const onExtended = vi.fn();
		const stop1 = meridian.stream!(['NVDA'], vi.fn(), vi.fn(), { onExtended });
		const es1 = FakeEventSource.instances[0];

		expect(() => es1.emit('extended', '[]')).not.toThrow();
		expect(() => es1.emit('extended', '{"symbol":"NVDA","session":"post","px":143}')).not.toThrow();
		expect(() => es1.emit('extended', '{broken json')).not.toThrow();
		expect(() => es1.emit('extended', 12345)).not.toThrow();
		expect(() => es1.emit('extended')).not.toThrow();
		expect(onExtended).not.toHaveBeenCalled();

		// Omitting options.onExtended must also handle extended frames cleanly.
		const stop2 = meridian.stream!(['NVDA'], vi.fn(), vi.fn());
		const es2 = FakeEventSource.instances[1];
		expect(() =>
			es2.emit('extended', JSON.stringify([{ symbol: 'NVDA', session: 'post', px: 143.25, at: 1 }]))
		).not.toThrow();

		stop1();
		stop2();
	});

	it('removes all listeners, closes EventSource, and is idempotent on teardown', () => {
		const onTrade = vi.fn();
		const onStatus = vi.fn();
		const onExtended = vi.fn();
		const stop = meridian.stream!(['NVDA'], onTrade, onStatus, { onExtended });
		const es = FakeEventSource.instances[0];
		const closeSpy = vi.spyOn(es, 'close');

		expect(es.listeners.get('open')?.size).toBe(1);
		expect(es.listeners.get('tick')?.size).toBe(1);
		expect(es.listeners.get('extended')?.size).toBe(1);
		expect(es.listeners.get('error')?.size).toBe(1);

		stop();
		stop();

		expect(es.closed).toBe(true);
		expect(closeSpy).toHaveBeenCalledTimes(1);
		expect(es.listeners.get('open')?.size).toBe(0);
		expect(es.listeners.get('tick')?.size).toBe(0);
		expect(es.listeners.get('extended')?.size).toBe(0);
		expect(es.listeners.get('error')?.size).toBe(0);

		es.emit('open');
		es.emit('tick', JSON.stringify([{ symbol: 'NVDA', px: 150, basis: 'live', at: 1 }]));
		es.emit('extended', JSON.stringify([{ symbol: 'NVDA', session: 'post', px: 151, at: 1 }]));
		es.emit('error');
		expect(onTrade).not.toHaveBeenCalled();
		expect(onStatus).not.toHaveBeenCalled();
		expect(onExtended).not.toHaveBeenCalled();
	});
});
