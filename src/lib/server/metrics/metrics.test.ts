import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DailyMetricsDelta } from '$lib/domain/metrics';
import {
	dailyHash,
	flushMetrics,
	isExcludedRequest,
	memoryMetricsStore,
	metricsConfig,
	metricsDriver,
	metricsStore,
	recordActiveSession,
	recordActiveUser,
	recordEvent,
	recordServerEvent,
	recordVisitor,
	resetMetrics,
	resetMetricsConfig,
	resetMetricsRateLimit,
	setMetricsStore,
	startMetrics,
	type MetricsStore
} from './index';

const ENV_VARS = [
	'METRICS_DRIVER',
	'METRICS_FLUSH_MS',
	'METRICS_EXCLUDE_EMAILS',
	'PLUS_PREVIEW',
	'GOOGLE_CLOUD_PROJECT',
	'GCLOUD_PROJECT',
	'INGEST_TOKEN',
	'NODE_ENV'
] as const;

let savedEnv: Record<string, string | undefined>;

beforeEach(() => {
	savedEnv = Object.fromEntries(ENV_VARS.map((k) => [k, process.env[k]]));
	for (const k of ENV_VARS) delete process.env[k];
	resetMetrics();
	resetMetricsConfig();
	resetMetricsRateLimit();
	setMetricsStore(null);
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

describe('metricsConfig & drivers', () => {
	it('defaults to memory driver with 300_000ms flush when no GCP project is set', () => {
		const cfg = metricsConfig();
		expect(cfg.driver).toBe('memory');
		expect(cfg.flushMs).toBe(300_000);
		expect(cfg.hashSecret).toMatch(/^[0-9a-f]{64}$/);
		expect(metricsDriver()).toBe('memory');
	});

	it('selects firestore when GOOGLE_CLOUD_PROJECT or GCLOUD_PROJECT is set, unless overridden to memory', () => {
		process.env.GOOGLE_CLOUD_PROJECT = 'meridian-prod';
		resetMetricsConfig();
		expect(metricsConfig().driver).toBe('firestore');
		expect(metricsDriver()).toBe('firestore');

		process.env.METRICS_DRIVER = 'memory';
		resetMetricsConfig();
		expect(metricsConfig().driver).toBe('memory');

		delete process.env.GOOGLE_CLOUD_PROJECT;
		process.env.GCLOUD_PROJECT = 'meridian-alt';
		delete process.env.METRICS_DRIVER;
		resetMetricsConfig();
		expect(metricsConfig().driver).toBe('firestore');
		expect(metricsConfig().projectId).toBe('meridian-alt');
	});

	it('throws when METRICS_DRIVER=firestore without a project id', () => {
		process.env.METRICS_DRIVER = 'firestore';
		resetMetricsConfig();
		expect(() => metricsConfig()).toThrow(/GOOGLE_CLOUD_PROJECT/);
	});

	it('parses METRICS_FLUSH_MS, INGEST_TOKEN, and METRICS_EXCLUDE_EMAILS with PLUS_PREVIEW fallback', () => {
		process.env.METRICS_FLUSH_MS = '60000';
		process.env.INGEST_TOKEN = 'secret-token-xyz';
		process.env.PLUS_PREVIEW = 'Owner@Meridian.app';
		resetMetricsConfig();

		const cfg = metricsConfig();
		expect(cfg.flushMs).toBe(60_000);
		expect(cfg.hashSecret).toBe('secret-token-xyz');
		expect(cfg.excludeEmails).toEqual(['owner@meridian.app']);

		process.env.METRICS_EXCLUDE_EMAILS = 'ops@meridian.app,qa@meridian.app';
		resetMetricsConfig();
		expect(metricsConfig().excludeEmails).toEqual(['ops@meridian.app', 'qa@meridian.app']);
	});
});

describe('memoryMetricsStore', () => {
	it('merges deltas, reads single/multiple days, stamps emailedAt, and clones reads', async () => {
		const store = memoryMetricsStore();
		expect(store.name).toBe('memory');
		expect(store.durable).toBe(false);
		expect(await store.getDay('2026-12-29')).toBeNull();

		await store.mergeDelta(
			'2026-12-29',
			{
				counts: { visit: 2, 'view.terminal': 1 },
				symbols: { AAPL: 1 },
				visitorHashes: ['aaaaaaaaaaaa'],
				userHashes: ['111111111111']
			},
			'2026-12-29T18:00:00.000Z'
		);

		const read1 = await store.getDay('2026-12-29');
		expect(read1?.counts).toEqual({ visit: 2, 'view.terminal': 1 });
		// Mutating returned doc must not affect store internals
		if (read1) {
			read1.counts.visit = 999;
			read1.symbols.AAPL = 999;
			read1.visitorHashes?.push('mutated');
		}

		const read2 = await store.getDay('2026-12-29');
		expect(read2?.counts.visit).toBe(2);
		expect(read2?.symbols.AAPL).toBe(1);
		expect(read2?.visitorHashes).toEqual(['aaaaaaaaaaaa']);

		await store.markEmailed('2026-12-29', '2026-12-30T16:00:00.000Z');
		await store.markEmailed('2026-12-28', '2026-12-29T16:00:00.000Z');

		const batch = await store.getDays(['2026-12-28', '2026-12-29', '2026-12-27']);
		expect([...batch.keys()].sort()).toEqual(['2026-12-28', '2026-12-29']);
		expect(batch.get('2026-12-29')?.emailedAt).toBe('2026-12-30T16:00:00.000Z');
		expect(batch.get('2026-12-29')?.counts.visit).toBe(2);
		expect(batch.get('2026-12-28')?.counts).toEqual({});
		expect(batch.get('2026-12-28')?.emailedAt).toBe('2026-12-29T16:00:00.000Z');
	});
});

describe('accumulator, daily-salted hashing, and flush', () => {
	it('produces deterministic 12-hex-char hashes within a day and rotates across PT midnight', () => {
		process.env.INGEST_TOKEN = 'stable-secret';
		resetMetricsConfig();

		const h1 = dailyHash('2026-12-29', '1.2.3.4|Mozilla/5.0');
		const h2 = dailyHash('2026-12-29', '1.2.3.4|Mozilla/5.0');
		const nextDay = dailyHash('2026-12-30', '1.2.3.4|Mozilla/5.0');
		const otherVisitor = dailyHash('2026-12-29', '5.6.7.8|Mozilla/5.0');

		expect(h1).toMatch(/^[0-9a-f]{12}$/);
		expect(h1).toBe(h2);
		expect(h1).not.toBe(nextDay);
		expect(h1).not.toBe(otherVisitor);
	});

	it('buffers events, symbols, visitors, and active users per PT day and persists zero PII on flush', async () => {
		process.env.INGEST_TOKEN = 'stable-secret';
		resetMetricsConfig();

		const store = memoryMetricsStore();
		setMetricsStore(store);

		// 2026-12-29 10:00 PST (18:00 UTC)
		const day1 = Date.parse('2026-12-29T18:00:00.000Z');
		// 2026-12-30 00:05 PST (08:05 UTC)
		const day2 = Date.parse('2026-12-30T08:05:00.000Z');

		recordEvent('visit', { now: day1 });
		recordEvent('view.terminal', { symbol: 'aapl', now: day1 });
		recordEvent('view.terminal', { symbol: 'not valid', now: day1 });
		recordEvent('auth.signin', { now: day1 });
		recordVisitor('203.0.113.10', 'TestBrowser/1.0', day1);
		recordVisitor('203.0.113.10', 'TestBrowser/1.0', day1); // duplicate same day
		recordVisitor('203.0.113.11', 'TestBrowser/2.0', day1);
		recordActiveUser('uid-secret-123', day1);
		recordActiveUser('uid-secret-123', day1);

		recordEvent('visit', { now: day2 });
		recordVisitor('203.0.113.10', 'TestBrowser/1.0', day2);

		await flushMetrics(day2);

		const d1 = await store.getDay('2026-12-29');
		const d2 = await store.getDay('2026-12-30');

		expect(d1).not.toBeNull();
		expect(d1?.counts).toEqual({
			visit: 1,
			'view.terminal': 2,
			'auth.signin': 1
		});
		expect(d1?.symbols).toEqual({ AAPL: 1 });
		expect(d1?.uniqueVisitors).toBe(2);
		expect(d1?.uniqueUsers).toBe(1);

		expect(d2?.counts).toEqual({ visit: 1 });
		expect(d2?.uniqueVisitors).toBe(1);
		// Same visitor on day2 gets a rotated hash
		expect(d2?.visitorHashes?.[0]).not.toBe(d1?.visitorHashes?.[0]);

		// Ensure no raw PII leaked into stored documents
		const serialized = JSON.stringify({ d1, d2 });
		expect(serialized).not.toContain('203.0.113.10');
		expect(serialized).not.toContain('TestBrowser');
		expect(serialized).not.toContain('uid-secret-123');
	});

	it('re-queues failed deltas without throwing or losing events on subsequent flush', async () => {
		const backing = memoryMetricsStore();
		let failNext = true;
		const flakyStore: MetricsStore = {
			name: 'memory',
			durable: false,
			async mergeDelta(date: string, delta: DailyMetricsDelta, updatedAt: string) {
				if (failNext) {
					failNext = false;
					throw new Error('transient firestore error');
				}
				return backing.mergeDelta(date, delta, updatedAt);
			},
			getDay: (d) => backing.getDay(d),
			getDays: (ds) => backing.getDays(ds),
			markEmailed: (d, at) => backing.markEmailed(d, at)
		};
		setMetricsStore(flakyStore);

		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			const ts = Date.parse('2026-12-29T18:00:00.000Z');
			recordEvent('visit', { now: ts });
			recordEvent('view.terminal', { symbol: 'NVDA', now: ts });
			recordVisitor('198.51.100.1', 'UA', ts);

			// First flush fails -> re-queued silently
			await expect(flushMetrics(ts)).resolves.toBeUndefined();
			expect(await backing.getDay('2026-12-29')).toBeNull();
			expect(warn).toHaveBeenCalledTimes(1);

			// Another event arrives before retry
			recordEvent('visit', { now: ts });

			// Second flush succeeds with both batches merged
			await flushMetrics(ts + 1000);
			const doc = await backing.getDay('2026-12-29');
			expect(doc?.counts).toEqual({ visit: 2, 'view.terminal': 1 });
			expect(doc?.symbols).toEqual({ NVDA: 1 });
			expect(doc?.uniqueVisitors).toBe(1);
		} finally {
			warn.mockRestore();
		}
	});

	it('skips starting timers under Vitest', () => {
		const spy = vi.spyOn(globalThis, 'setInterval');
		try {
			startMetrics();
			expect(spy).not.toHaveBeenCalled();
		} finally {
			spy.mockRestore();
		}
	});
});

describe('isExcludedRequest', () => {
	it('excludes poster, preview (even in visitor mode), session email, and extraEmail', () => {
		process.env.METRICS_EXCLUDE_EMAILS = 'owner@meridian.app';
		resetMetricsConfig();

		const base: App.Locals = { session: null, poster: false, preview: null };
		expect(isExcludedRequest(base)).toBe(false);
		expect(isExcludedRequest({ ...base, poster: true })).toBe(true);
		expect(
			isExcludedRequest({
				session: null,
				poster: false,
				preview: { uid: 'owner-1', view: { as: 'visitor', offer: false } }
			})
		).toBe(true);
		expect(
			isExcludedRequest({
				session: { uid: 'u1', email: 'OWNER@meridian.app', authAt: 1 },
				poster: false,
				preview: null
			})
		).toBe(true);
		expect(isExcludedRequest(base, 'owner@meridian.app')).toBe(true);
		expect(
			isExcludedRequest(
				{
					session: { uid: 'u2', email: 'reader@meridian.app', authAt: 1 },
					poster: false,
					preview: null
				},
				'reader@meridian.app'
			)
		).toBe(false);
	});

	it('exposes metricsStore() lazily', () => {
		expect(metricsStore().name).toBe('memory');
	});

	it('recordServerEvent and recordActiveSession skip excluded callers and swallow config errors', async () => {
		const store = memoryMetricsStore();
		setMetricsStore(store);
		process.env.METRICS_EXCLUDE_EMAILS = 'owner@meridian.app';
		resetMetricsConfig();

		const normalLocals: App.Locals = {
			session: { uid: 'u-normal', email: 'reader@meridian.app', authAt: 1 },
			poster: false,
			preview: null
		};
		const ownerLocals: App.Locals = {
			session: { uid: 'u-owner', email: 'owner@meridian.app', authAt: 1 },
			poster: false,
			preview: null
		};

		recordServerEvent(normalLocals, 'notes.create');
		recordServerEvent(ownerLocals, 'notes.create');
		recordServerEvent({ session: null, poster: false, preview: null }, 'auth.signup', 'owner@meridian.app');
		recordActiveSession(normalLocals);
		recordActiveSession(ownerLocals);
		recordActiveSession({ session: null, poster: false, preview: null });

		await flushMetrics();
		const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(
			new Date()
		);
		const doc = await store.getDay(today);
		expect(doc?.counts).toEqual({ 'notes.create': 1 });
		expect(doc?.uniqueUsers).toBe(1);

		// Misconfigured driver throws in metricsConfig(); both helpers must swallow it.
		process.env.METRICS_DRIVER = 'firestore';
		delete process.env.GOOGLE_CLOUD_PROJECT;
		delete process.env.GCLOUD_PROJECT;
		resetMetricsConfig();
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			expect(() => recordServerEvent(normalLocals, 'notes.edit')).not.toThrow();
			expect(() => recordActiveSession(normalLocals)).not.toThrow();
			expect(warn).toHaveBeenCalledTimes(2);
		} finally {
			warn.mockRestore();
		}
	});
});
