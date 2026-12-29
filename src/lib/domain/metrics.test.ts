import { describe, expect, it } from 'vitest';

import {
	CLIENT_METRIC_EVENTS,
	MAX_DAILY_HASHES,
	MAX_METRIC_BATCH,
	SERVER_METRIC_EVENTS,
	emptyDailyMetrics,
	isClientMetricEvent,
	isExcludedMetricsCaller,
	isMetricEvent,
	isMetricsDay,
	isServerMetricEvent,
	mergeDailyDelta,
	metricsDayFor,
	normalizeMetricSymbol,
	parseExcludeEmails,
	parseMetricBatch,
	topSymbols,
	unpackDailyMetrics,
	type DailyMetricsDelta,
	type DailyMetricsDoc
} from './metrics';

describe('metric event catalog', () => {
	it('keeps client and server event catalogs disjoint with no duplicates', () => {
		const clientSet = new Set<string>(CLIENT_METRIC_EVENTS);
		const serverSet = new Set<string>(SERVER_METRIC_EVENTS);

		expect(clientSet.size).toBe(CLIENT_METRIC_EVENTS.length);
		expect(serverSet.size).toBe(SERVER_METRIC_EVENTS.length);

		for (const ev of SERVER_METRIC_EVENTS) {
			expect(clientSet.has(ev)).toBe(false);
		}
	});

	it('classifies client, server, and unknown events with type guards', () => {
		expect(isClientMetricEvent('visit')).toBe(true);
		expect(isClientMetricEvent('view.terminal')).toBe(true);
		expect(isClientMetricEvent('plus.showcase_view')).toBe(true);
		expect(isClientMetricEvent('auth.signup')).toBe(false);
		expect(isClientMetricEvent('unknown.event')).toBe(false);
		expect(isClientMetricEvent(123)).toBe(false);

		expect(isServerMetricEvent('auth.signup')).toBe(true);
		expect(isServerMetricEvent('billing.checkout_started')).toBe(true);
		expect(isServerMetricEvent('visit')).toBe(false);

		expect(isMetricEvent('visit')).toBe(true);
		expect(isMetricEvent('auth.signin')).toBe(true);
		expect(isMetricEvent('nope')).toBe(false);
	});
});

describe('normalizeMetricSymbol', () => {
	it('uppercases, trims, and accepts valid tickers including class suffixes', () => {
		expect(normalizeMetricSymbol('aapl')).toBe('AAPL');
		expect(normalizeMetricSymbol('  nvda  ')).toBe('NVDA');
		expect(normalizeMetricSymbol('brk.b')).toBe('BRK.B');
		expect(normalizeMetricSymbol('rds-a')).toBe('RDS-A');
		expect(normalizeMetricSymbol('ABCDEF.XY')).toBe('ABCDEF.XY');
	});

	it('rejects non-tickers, free-form text, emails, and overly long strings', () => {
		expect(normalizeMetricSymbol('')).toBeUndefined();
		expect(normalizeMetricSymbol('   ')).toBeUndefined();
		expect(normalizeMetricSymbol('AAPL MSFT')).toBeUndefined();
		expect(normalizeMetricSymbol('user@example.com')).toBeUndefined();
		expect(normalizeMetricSymbol('search query text')).toBeUndefined();
		expect(normalizeMetricSymbol('TOOLONGNAME')).toBeUndefined();
		expect(normalizeMetricSymbol('AAPL1')).toBeUndefined();
		expect(normalizeMetricSymbol('$AAPL')).toBeUndefined();
		expect(normalizeMetricSymbol('BRK.BCD')).toBeUndefined();
		expect(normalizeMetricSymbol(null)).toBeUndefined();
		expect(normalizeMetricSymbol(42)).toBeUndefined();
	});
});

describe('metricsDayFor (America/Los_Angeles)', () => {
	it('buckets PST (UTC-8) winter timestamps across midnight PT', () => {
		// 2026-01-15 07:59:59.999 UTC = 2026-01-14 23:59:59.999 PST
		expect(metricsDayFor(Date.parse('2026-01-15T07:59:59.999Z'))).toBe('2026-01-14');
		// 2026-01-15 08:00:00.000 UTC = 2026-01-15 00:00:00.000 PST
		expect(metricsDayFor(Date.parse('2026-01-15T08:00:00.000Z'))).toBe('2026-01-15');
	});

	it('buckets PDT (UTC-7) summer timestamps across midnight PT', () => {
		// 2026-07-15 06:59:59.999 UTC = 2026-07-14 23:59:59.999 PDT
		expect(metricsDayFor(Date.parse('2026-07-15T06:59:59.999Z'))).toBe('2026-07-14');
		// 2026-07-15 07:00:00.000 UTC = 2026-07-15 00:00:00.000 PDT
		expect(metricsDayFor(Date.parse('2026-07-15T07:00:00.000Z'))).toBe('2026-07-15');
	});

	it('handles spring-forward DST transition (2026-03-08 02:00 PST -> 03:00 PDT)', () => {
		// Midnight PT on spring-forward day is still PST (UTC-8)
		expect(metricsDayFor(Date.parse('2026-03-08T07:59:59.999Z'))).toBe('2026-03-07');
		expect(metricsDayFor(Date.parse('2026-03-08T08:00:00.000Z'))).toBe('2026-03-08');
		// Just before and after the 02:00 -> 03:00 jump (10:00 UTC)
		expect(metricsDayFor(Date.parse('2026-03-08T09:59:59.999Z'))).toBe('2026-03-08');
		expect(metricsDayFor(Date.parse('2026-03-08T10:00:00.000Z'))).toBe('2026-03-08');
		// Next midnight PT is now PDT (UTC-7, so 07:00 UTC on 2026-03-09)
		expect(metricsDayFor(Date.parse('2026-03-09T06:59:59.999Z'))).toBe('2026-03-08');
		expect(metricsDayFor(Date.parse('2026-03-09T07:00:00.000Z'))).toBe('2026-03-09');
	});

	it('handles fall-back DST transition (2026-11-01 02:00 PDT -> 01:00 PST)', () => {
		// Midnight PT on fall-back day is still PDT (UTC-7)
		expect(metricsDayFor(Date.parse('2026-11-01T06:59:59.999Z'))).toBe('2026-10-31');
		expect(metricsDayFor(Date.parse('2026-11-01T07:00:00.000Z'))).toBe('2026-11-01');
		// Repeated 01:00 hour (08:00 UTC and 09:00 UTC) stays on 2026-11-01
		expect(metricsDayFor(Date.parse('2026-11-01T08:30:00.000Z'))).toBe('2026-11-01');
		expect(metricsDayFor(Date.parse('2026-11-01T09:30:00.000Z'))).toBe('2026-11-01');
		// Next midnight PT is now PST (UTC-8, so 08:00 UTC on 2026-11-02)
		expect(metricsDayFor(Date.parse('2026-11-02T07:59:59.999Z'))).toBe('2026-11-01');
		expect(metricsDayFor(Date.parse('2026-11-02T08:00:00.000Z'))).toBe('2026-11-02');
	});

	it('validates YYYY-MM-DD day keys', () => {
		expect(isMetricsDay('2026-12-29')).toBe(true);
		expect(isMetricsDay('2026-1-9')).toBe(false);
		expect(isMetricsDay('2026-12-29T00:00:00Z')).toBe(false);
		expect(isMetricsDay(null)).toBe(false);
	});
});

describe('parseMetricBatch', () => {
	it('accepts a valid batch, normalizes view.terminal symbols, and drops symbols on other events', () => {
		const res = parseMetricBatch({
			events: [
				{ name: 'visit', symbol: 'AAPL' },
				{ name: 'view.terminal', symbol: '  brk.b ' },
				{ name: 'view.terminal', symbol: 'not a valid ticker!' },
				{ name: 'view.terminal' },
				{ name: 'chart.range_1Y' }
			]
		});

		expect(res).toEqual({
			ok: true,
			events: [
				{ name: 'visit' },
				{ name: 'view.terminal', symbol: 'BRK.B' },
				{ name: 'view.terminal' },
				{ name: 'view.terminal' },
				{ name: 'chart.range_1Y' }
			]
		});
	});

	it('accepts exactly MAX_METRIC_BATCH events and rejects MAX_METRIC_BATCH + 1', () => {
		const atLimit = Array.from({ length: MAX_METRIC_BATCH }, () => ({ name: 'visit' }));
		const overLimit = Array.from({ length: MAX_METRIC_BATCH + 1 }, () => ({ name: 'visit' }));

		expect(parseMetricBatch({ events: atLimit }).ok).toBe(true);
		expect(parseMetricBatch({ events: overLimit }).ok).toBe(false);
	});

	it('rejects non-objects, missing arrays, empty arrays, and non-object items', () => {
		expect(parseMetricBatch(null).ok).toBe(false);
		expect(parseMetricBatch('visit').ok).toBe(false);
		expect(parseMetricBatch([]).ok).toBe(false);
		expect(parseMetricBatch({}).ok).toBe(false);
		expect(parseMetricBatch({ events: 'visit' }).ok).toBe(false);
		expect(parseMetricBatch({ events: [] }).ok).toBe(false);
		expect(parseMetricBatch({ events: [null] }).ok).toBe(false);
		expect(parseMetricBatch({ events: [['visit']] }).ok).toBe(false);
	});

	it('rejects server-only event names and unknown event names', () => {
		for (const serverEvent of SERVER_METRIC_EVENTS) {
			const res = parseMetricBatch({ events: [{ name: serverEvent }] });
			expect(res.ok).toBe(false);
			if (!res.ok) expect(res.error).toMatch(/server-only/);
		}

		const unknown = parseMetricBatch({ events: [{ name: 'made.up' }] });
		expect(unknown.ok).toBe(false);
	});

	it('rejects non-string symbol on view.terminal', () => {
		const res = parseMetricBatch({ events: [{ name: 'view.terminal', symbol: 42 }] });
		expect(res.ok).toBe(false);
	});
});

describe('mergeDailyDelta and unpackDailyMetrics', () => {
	it('creates a new daily doc from null and merges incremental deltas without mutating inputs', () => {
		const delta1: DailyMetricsDelta = {
			counts: { visit: 3, 'view.terminal': 2, 'auth.signin': 1 },
			symbols: { aapl: 2, NVDA: 1 },
			visitorHashes: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'aaaaaaaaaaaa'],
			userHashes: ['111111111111']
		};

		const first = mergeDailyDelta(null, '2026-12-29', delta1, '2026-12-29T18:00:00.000Z');
		expect(first).toEqual({
			date: '2026-12-29',
			counts: { visit: 3, 'view.terminal': 2, 'auth.signin': 1 },
			symbols: { AAPL: 2, NVDA: 1 },
			uniqueVisitors: 2,
			uniqueUsers: 1,
			visitorHashes: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'],
			userHashes: ['111111111111'],
			updatedAt: '2026-12-29T18:00:00.000Z'
		});
		expect('emailedAt' in first).toBe(false);

		const withEmail: DailyMetricsDoc = { ...first, emailedAt: '2026-12-30T16:00:00.000Z' };
		const delta2: DailyMetricsDelta = {
			counts: { visit: 2, 'search.open': 4 },
			symbols: { AAPL: 3, MSFT: 1 },
			visitorHashes: ['bbbbbbbbbbbb', 'cccccccccccc'],
			userHashes: ['111111111111', '222222222222']
		};

		const second = mergeDailyDelta(withEmail, '2026-12-29', delta2, '2026-12-29T18:05:00.000Z');
		expect(second).toEqual({
			date: '2026-12-29',
			counts: { visit: 5, 'view.terminal': 2, 'auth.signin': 1, 'search.open': 4 },
			symbols: { AAPL: 5, NVDA: 1, MSFT: 1 },
			uniqueVisitors: 3,
			uniqueUsers: 2,
			visitorHashes: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'cccccccccccc'],
			userHashes: ['111111111111', '222222222222'],
			updatedAt: '2026-12-29T18:05:00.000Z',
			emailedAt: '2026-12-30T16:00:00.000Z'
		});
		// Original doc was not mutated
		expect(first.counts.visit).toBe(3);
		expect(first.symbols.AAPL).toBe(2);
		expect(first.visitorHashes).toHaveLength(2);
	});

	it('caps visitorHashes and userHashes at MAX_DAILY_HASHES', () => {
		const existing = emptyDailyMetrics('2026-12-29', '2026-12-29T18:00:00.000Z');
		existing.visitorHashes = Array.from({ length: MAX_DAILY_HASHES - 2 }, (_, i) =>
			i.toString(16).padStart(12, '0')
		);
		existing.uniqueVisitors = existing.visitorHashes.length;

		const merged = mergeDailyDelta(
			existing,
			'2026-12-29',
			{
				counts: { visit: 5 },
				symbols: {},
				visitorHashes: ['fffffffffff1', 'fffffffffff2', 'fffffffffff3', 'fffffffffff4'],
				userHashes: []
			},
			'2026-12-29T18:05:00.000Z'
		);

		expect(merged.visitorHashes).toHaveLength(MAX_DAILY_HASHES);
		expect(merged.uniqueVisitors).toBe(MAX_DAILY_HASHES);
	});

	it('unpacks partial or legacy documents defensively', () => {
		expect(unpackDailyMetrics(undefined, '2026-12-29')).toBeNull();

		const minimal = unpackDailyMetrics(
			{
				date: '2026-12-29',
				emailedAt: '2026-12-30T16:00:00.000Z',
				updatedAt: '2026-12-30T16:00:00.000Z'
			},
			'2026-12-29'
		);
		expect(minimal).toEqual({
			date: '2026-12-29',
			counts: {},
			symbols: {},
			uniqueVisitors: 0,
			uniqueUsers: 0,
			updatedAt: '2026-12-30T16:00:00.000Z',
			emailedAt: '2026-12-30T16:00:00.000Z'
		});

		const dirty = unpackDailyMetrics(
			{
				counts: { visit: 4, bogus: 99, 'view.map': -2 },
				symbols: { aapl: 3, 'bad sym': 10 },
				visitorHashes: ['abc', '', 123, 'abc'],
				updatedAt: '2026-12-29T18:00:00.000Z'
			},
			'2026-12-29'
		);
		expect(dirty).toEqual({
			date: '2026-12-29',
			counts: { visit: 4 },
			symbols: { AAPL: 3 },
			uniqueVisitors: 1,
			uniqueUsers: 0,
			visitorHashes: ['abc'],
			updatedAt: '2026-12-29T18:00:00.000Z'
		});
	});
});

describe('topSymbols', () => {
	it('sorts by count descending and symbol ascending on ties, respecting limit', () => {
		const symbols = {
			TSLA: 5,
			AAPL: 10,
			NVDA: 10,
			MSFT: 5,
			META: 5,
			AMZN: 2,
			GOOG: 0,
			BAD: -1
		};

		expect(topSymbols(symbols, 4)).toEqual([
			{ symbol: 'AAPL', count: 10 },
			{ symbol: 'NVDA', count: 10 },
			{ symbol: 'META', count: 5 },
			{ symbol: 'MSFT', count: 5 }
		]);
		expect(topSymbols(symbols, 0)).toEqual([]);
	});
});

describe('owner/internal exclusion helpers', () => {
	it('parses METRICS_EXCLUDE_EMAILS and falls back to PLUS_PREVIEW when unset or blank', () => {
		expect(parseExcludeEmails('Owner@Example.com,  team@example.com , bad, owner@example.com')).toEqual([
			'owner@example.com',
			'team@example.com'
		]);
		expect(parseExcludeEmails(undefined, 'Owner@Example.com')).toEqual(['owner@example.com']);
		expect(parseExcludeEmails('   ', 'Owner@Example.com')).toEqual(['owner@example.com']);
		// Explicit METRICS_EXCLUDE_EMAILS overrides PLUS_PREVIEW
		expect(parseExcludeEmails('ops@example.com', 'owner@example.com')).toEqual(['ops@example.com']);
		expect(parseExcludeEmails(undefined, undefined)).toEqual([]);
	});

	it('excludes poster, preview (including visitor mode), and listed emails case-insensitively', () => {
		const excludeEmails = parseExcludeEmails('owner@example.com');

		expect(isExcludedMetricsCaller({ poster: true, excludeEmails })).toBe(true);
		// Owner previewing as signed-out visitor has preview truthy and email null
		expect(
			isExcludedMetricsCaller({
				poster: false,
				preview: { uid: 'owner-1', view: { as: 'visitor', offer: false } },
				email: null,
				excludeEmails
			})
		).toBe(true);
		expect(
			isExcludedMetricsCaller({
				poster: false,
				preview: null,
				email: '  OWNER@EXAMPLE.COM ',
				excludeEmails
			})
		).toBe(true);
		expect(
			isExcludedMetricsCaller({
				poster: false,
				preview: null,
				email: 'reader@example.com',
				excludeEmails
			})
		).toBe(false);
		expect(
			isExcludedMetricsCaller({
				poster: false,
				preview: null,
				email: null,
				excludeEmails
			})
		).toBe(false);
	});
});
