import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { metricsDayFor } from '$lib/domain/metrics';
import {
	METRICS_EVENT_RATE_LIMIT,
	flushMetrics,
	memoryMetricsStore,
	resetMetrics,
	resetMetricsConfig,
	resetMetricsRateLimit,
	setMetricsStore,
	type MetricsStore
} from '$lib/server/metrics';
import { POST } from './+server';

const ENV_VARS = [
	'NODE_ENV',
	'SITE_URL',
	'METRICS_EXCLUDE_EMAILS',
	'PLUS_PREVIEW',
	'INGEST_TOKEN'
] as const;

let savedEnv: Record<string, string | undefined>;
let store: MetricsStore;

beforeEach(() => {
	savedEnv = Object.fromEntries(ENV_VARS.map((k) => [k, process.env[k]]));
	for (const k of ENV_VARS) delete process.env[k];
	process.env.INGEST_TOKEN = 'test-metrics-secret';
	resetMetrics();
	resetMetricsConfig();
	resetMetricsRateLimit();
	store = memoryMetricsStore();
	setMetricsStore(store);
});

afterEach(() => {
	for (const [k, v] of Object.entries(savedEnv)) {
		if (v === undefined) delete process.env[k];
		else process.env[k] = v;
	}
	resetMetrics();
	resetMetricsConfig();
	resetMetricsRateLimit();
	setMetricsStore(null);
});

interface RequestOpts {
	body?: string;
	headers?: Record<string, string>;
	url?: string;
	ip?: string | (() => string);
	locals?: Partial<App.Locals>;
}

async function callPost(opts: RequestOpts = {}): Promise<Response> {
	const url = new URL(opts.url ?? 'https://meridianstock.app/api/metrics/event');
	const request = new Request(url, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			'user-agent': 'MeridianTest/1.0',
			...(opts.headers ?? {})
		},
		body: opts.body ?? JSON.stringify({ events: [{ name: 'visit' }] })
	});

	const locals: App.Locals = {
		session: null,
		poster: false,
		preview: null,
		...(opts.locals ?? {})
	};

	const event = {
		request,
		url,
		locals,
		getClientAddress:
			typeof opts.ip === 'function' ? opts.ip : () => opts.ip ?? '203.0.113.50'
	} as unknown as Parameters<typeof POST>[0];

	return POST(event);
}

describe('POST /api/metrics/event', () => {
	it('accepts a valid client batch, records events, visitor, and signed-in user, and returns 204 private, no-store', async () => {
		const res = await callPost({
			body: JSON.stringify({
				events: [
					{ name: 'visit' },
					{ name: 'view.terminal', symbol: 'aapl' },
					{ name: 'tab.signals' }
				]
			}),
			locals: {
				session: { uid: 'user-42', email: 'reader@example.com', authAt: 1 }
			}
		});

		expect(res.status).toBe(204);
		expect(res.headers.get('cache-control')).toBe('private, no-store');

		await flushMetrics();
		const doc = await store.getDay(metricsDayFor(Date.now()));
		expect(doc?.counts).toEqual({
			visit: 1,
			'view.terminal': 1,
			'tab.signals': 1
		});
		expect(doc?.symbols).toEqual({ AAPL: 1 });
		expect(doc?.uniqueVisitors).toBe(1);
		expect(doc?.uniqueUsers).toBe(1);
	});

	it('accepts text/plain sendBeacon JSON bodies and tolerates getClientAddress errors', async () => {
		const res = await callPost({
			headers: { 'content-type': 'text/plain;charset=UTF-8' },
			body: JSON.stringify({ events: [{ name: 'theme.toggle' }] }),
			ip: () => {
				throw new Error('no socket address');
			}
		});

		expect(res.status).toBe(204);
		expect(res.headers.get('cache-control')).toBe('private, no-store');

		await flushMetrics();
		const doc = await store.getDay(metricsDayFor(Date.now()));
		expect(doc?.counts).toEqual({ 'theme.toggle': 1 });
		expect(doc?.uniqueVisitors).toBe(1);
	});

	it('rejects malformed JSON, oversized bodies, unknown events, and server-only events with 400', async () => {
		const malformed = await callPost({ body: '{not-json' });
		expect(malformed.status).toBe(400);
		expect(malformed.headers.get('cache-control')).toBe('private, no-store');

		const tooBig = await callPost({ body: 'x'.repeat(40_000) });
		expect(tooBig.status).toBe(400);

		const serverOnly = await callPost({
			body: JSON.stringify({ events: [{ name: 'auth.signup' }] })
		});
		expect(serverOnly.status).toBe(400);

		const unknown = await callPost({
			body: JSON.stringify({ events: [{ name: 'not.an.event' }] })
		});
		expect(unknown.status).toBe(400);

		await flushMetrics();
		expect(await store.getDay(metricsDayFor(Date.now()))).toBeNull();
	});

	it('silently skips recording for excluded owner/poster/preview requests with 204', async () => {
		process.env.METRICS_EXCLUDE_EMAILS = 'owner@meridian.app';
		resetMetricsConfig();

		const r1 = await callPost({ locals: { poster: true } });
		const r2 = await callPost({
			locals: {
				session: null,
				preview: { uid: 'owner-1', view: { as: 'visitor', offer: false } }
			}
		});
		const r3 = await callPost({
			locals: {
				session: { uid: 'owner-1', email: 'OWNER@meridian.app', authAt: 1 }
			}
		});

		expect(r1.status).toBe(204);
		expect(r2.status).toBe(204);
		expect(r3.status).toBe(204);
		expect(r1.headers.get('cache-control')).toBe('private, no-store');

		await flushMetrics();
		expect(await store.getDay(metricsDayFor(Date.now()))).toBeNull();
	});

	it('enforces same-origin Origin and Sec-Fetch-Site headers in production', async () => {
		process.env.NODE_ENV = 'production';
		process.env.SITE_URL = 'https://meridianstock.app';
		resetMetricsConfig();

		const crossOrigin = await callPost({
			headers: { origin: 'https://evil.example' }
		});
		expect(crossOrigin.status).toBe(403);
		expect(crossOrigin.headers.get('cache-control')).toBe('private, no-store');

		const crossSite = await callPost({
			headers: { 'sec-fetch-site': 'cross-site' }
		});
		expect(crossSite.status).toBe(403);

		const sameOrigin = await callPost({
			headers: {
				origin: 'https://meridianstock.app',
				'sec-fetch-site': 'same-origin'
			}
		});
		expect(sameOrigin.status).toBe(204);

		// Behind reverse proxy where url.origin is localhost but Origin matches SITE_URL
		const proxiedSameOrigin = await callPost({
			url: 'http://127.0.0.1:3000/api/metrics/event',
			headers: {
				origin: 'https://meridianstock.app',
				'sec-fetch-site': 'same-origin'
			}
		});
		expect(proxiedSameOrigin.status).toBe(204);
	});

	it('rate-limits bursts per IP with 429 and Retry-After', async () => {
		for (let i = 0; i < METRICS_EVENT_RATE_LIMIT.limit; i++) {
			const res = await callPost({ ip: '198.51.100.77' });
			expect(res.status).toBe(204);
		}

		const limited = await callPost({ ip: '198.51.100.77' });
		expect(limited.status).toBe(429);
		expect(limited.headers.get('cache-control')).toBe('private, no-store');
		expect(Number(limited.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);

		// A different IP is still allowed
		const otherIp = await callPost({ ip: '198.51.100.78' });
		expect(otherIp.status).toBe(204);
	});
});
