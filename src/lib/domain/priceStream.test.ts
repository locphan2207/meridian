import { describe, expect, it } from 'vitest';
import { API, type ApiExtended, type ApiPriceTick, type ApiSnapshot } from '$lib/data/api';
import type { StreamOptions, Trade } from '$lib/data/provider';
import { stampInstant } from './extendedPrint';
import type { Quoted } from './priceStore';
import {
	EXTENDED_CLOSED_PROBE_MS,
	HIDDEN_DISCONNECT_MS,
	HOT_MAX,
	STREAM_COALESCE_MS,
	STREAM_HEARTBEAT_MS,
	STREAM_HOT_MAX,
	STREAM_REOPEN_DEBOUNCE_MS,
	STREAM_SYMBOLS_MAX,
	applyPriceTick,
	effectiveHotCadenceMs,
	extendedChanged,
	extractExtendedTick,
	formatSseExtended,
	formatSsePing,
	formatSseTicks,
	hotWindow,
	mergeExtendedPrint,
	parseStreamQuery,
	planHotTick,
	tickChanged
} from './priceStream';

describe('constants', () => {
	it('matches the design budget and lifecycle timings', () => {
		expect(HOT_MAX).toBe(40);
		expect(STREAM_SYMBOLS_MAX).toBe(80);
		expect(STREAM_HOT_MAX).toBe(8);
		expect(STREAM_COALESCE_MS).toBe(500);
		expect(STREAM_HEARTBEAT_MS).toBe(20_000);
		expect(STREAM_REOPEN_DEBOUNCE_MS).toBe(50);
		expect(HIDDEN_DISCONNECT_MS).toBe(60_000);
		expect(EXTENDED_CLOSED_PROBE_MS).toBe(5 * 60_000);
	});
});

describe('API.stream and provider wire types', () => {
	it('builds /api/stream URLs with uppercase symbols and omits empty hot', () => {
		expect(API.stream(['aapl', 'nvda'])).toBe('/api/stream?symbols=AAPL%2CNVDA');
		expect(API.stream(['aapl', 'nvda'], [])).toBe('/api/stream?symbols=AAPL%2CNVDA');
		expect(API.stream(['aapl', 'nvda', 'spy'], ['nvda', 'spy'])).toBe(
			'/api/stream?symbols=AAPL%2CNVDA%2CSPY&hot=NVDA%2CSPY'
		);
	});

	it('round-trips API.stream URLs through URLSearchParams into parseStreamQuery', () => {
		const url = new URL(API.stream(['brk.b', 'nvda', 'spy'], ['brk.b', 'spy']), 'https://meridianstock.app');
		expect(parseStreamQuery(url.searchParams.get('symbols'), url.searchParams.get('hot'))).toEqual({
			symbols: ['BRK.B', 'NVDA', 'SPY'],
			hot: ['BRK.B', 'SPY']
		});
	});

	it('accepts both bare prints and full ApiPriceTick values as Trade', () => {
		const bare: Trade = { symbol: 'AAPL', px: 200, at: 1_000 };
		const full: ApiPriceTick = {
			symbol: 'NVDA',
			px: 140.5,
			pct: 2.1,
			prevClose: 137.61,
			volume: 12_000_000,
			basis: 'live',
			refreshMs: 4_000,
			at: 2_000
		};
		const widened: Trade = full;
		const options: StreamOptions = { hot: ['NVDA'] };
		expect(bare.px).toBe(200);
		expect(widened.basis).toBe('live');
		expect(options.hot).toEqual(['NVDA']);
	});
});

describe('parseStreamQuery', () => {
	it('normalizes case and share-class separators to dot form and deduplicates in first-seen order', () => {
		expect(parseStreamQuery(' nvda , brk/b , aapl , BRK-B , brk.b , NVDA ', ' brk-b , nvda , BRK/B ')).toEqual({
			symbols: ['NVDA', 'BRK.B', 'AAPL'],
			hot: ['BRK.B', 'NVDA']
		});
	});

	it('accepts missing, null, empty, or whitespace-only hotRaw as hot: []', () => {
		expect(parseStreamQuery('AAPL,SPY')).toEqual({ symbols: ['AAPL', 'SPY'], hot: [] });
		expect(parseStreamQuery('AAPL,SPY', undefined)).toEqual({ symbols: ['AAPL', 'SPY'], hot: [] });
		expect(parseStreamQuery('AAPL,SPY', null)).toEqual({ symbols: ['AAPL', 'SPY'], hot: [] });
		expect(parseStreamQuery('AAPL,SPY', '')).toEqual({ symbols: ['AAPL', 'SPY'], hot: [] });
		expect(parseStreamQuery('AAPL,SPY', '   ')).toEqual({ symbols: ['AAPL', 'SPY'], hot: [] });
	});

	it('accepts 1-to-6 letter bases and 1-to-2 letter class suffixes', () => {
		expect(parseStreamQuery('F,ABCDEF,BF/A,BF-AB,BRK.B')).toEqual({
			symbols: ['F', 'ABCDEF', 'BF.A', 'BF.AB', 'BRK.B'],
			hot: []
		});
	});

	it('rejects null, empty, or whitespace-only symbols', () => {
		expect(parseStreamQuery(null)).toBeNull();
		expect(parseStreamQuery('')).toBeNull();
		expect(parseStreamQuery('   ')).toBeNull();
	});

	it('rejects empty tokens in symbols or non-empty hot', () => {
		expect(parseStreamQuery(',')).toBeNull();
		expect(parseStreamQuery('AAPL,')).toBeNull();
		expect(parseStreamQuery(',AAPL')).toBeNull();
		expect(parseStreamQuery('AAPL,,NVDA')).toBeNull();
		expect(parseStreamQuery('AAPL, ,NVDA')).toBeNull();
		expect(parseStreamQuery('AAPL,NVDA', ',')).toBeNull();
		expect(parseStreamQuery('AAPL,NVDA', 'AAPL,')).toBeNull();
		expect(parseStreamQuery('AAPL,NVDA', ',AAPL')).toBeNull();
		expect(parseStreamQuery('AAPL,NVDA', 'AAPL,,NVDA')).toBeNull();
	});

	it('rejects malformed ticker tokens', () => {
		for (const bad of [
			'123',
			'AAPL1',
			'ABCDEFG',
			'BRK.BCD',
			'BRK.B.C',
			'BRK--B',
			'.AAPL',
			'AAPL.',
			'$AAPL',
			'AA PL',
			'AAPL;DROP'
		]) {
			expect(parseStreamQuery(bad), `symbols=${bad}`).toBeNull();
			expect(parseStreamQuery(`AAPL,${bad}`), `symbols=AAPL,${bad}`).toBeNull();
			expect(parseStreamQuery('AAPL', bad), `hot=${bad}`).toBeNull();
		}
	});

	it('enforces STREAM_SYMBOLS_MAX on deduplicated symbols without truncating', () => {
		const eighty = Array.from({ length: STREAM_SYMBOLS_MAX }, (_, i) => {
			const a = String.fromCharCode(65 + Math.floor(i / 26));
			const b = String.fromCharCode(65 + (i % 26));
			return `${a}${b}`;
		});
		// Exactly 80 unique passes.
		const exact = parseStreamQuery(eighty.join(','));
		expect(exact?.symbols).toHaveLength(STREAM_SYMBOLS_MAX);
		// Duplicates collapsing to 80 unique pass (dedup before cap).
		const withDupes = parseStreamQuery([...eighty, eighty[0], eighty[1]].join(','));
		expect(withDupes?.symbols).toHaveLength(STREAM_SYMBOLS_MAX);
		// 81 unique is strictly rejected, never truncated.
		expect(parseStreamQuery([...eighty, 'ZZZZ'].join(','))).toBeNull();
	});

	it('enforces STREAM_HOT_MAX on deduplicated hot symbols without truncating', () => {
		const ten = ['AA', 'BB', 'CC', 'DD', 'EE', 'FF', 'GG', 'HH', 'II', 'JJ'];
		const eightHot = ten.slice(0, STREAM_HOT_MAX);
		// Exactly 8 unique hot passes.
		expect(parseStreamQuery(ten.join(','), eightHot.join(','))?.hot).toEqual(eightHot);
		// Duplicates collapsing to 8 unique hot pass.
		expect(parseStreamQuery(ten.join(','), [...eightHot, 'AA', 'BB'].join(','))?.hot).toEqual(eightHot);
		// 9 unique hot is strictly rejected.
		expect(parseStreamQuery(ten.join(','), ten.slice(0, STREAM_HOT_MAX + 1).join(','))).toBeNull();
	});

	it('rejects any hot symbol not included in symbols', () => {
		expect(parseStreamQuery('AAPL,NVDA', 'SPY')).toBeNull();
		expect(parseStreamQuery('AAPL,NVDA', 'AAPL,SPY')).toBeNull();
	});
});

describe('effectiveHotCadenceMs', () => {
	it('returns hotMs when poolSize <= max and scales by ceil(poolSize / max) above max', () => {
		expect(effectiveHotCadenceMs(0, 4_000)).toBe(4_000);
		expect(effectiveHotCadenceMs(1, 4_000)).toBe(4_000);
		expect(effectiveHotCadenceMs(40, 4_000)).toBe(4_000);
		expect(effectiveHotCadenceMs(41, 4_000)).toBe(8_000);
		expect(effectiveHotCadenceMs(80, 4_000)).toBe(8_000);
		expect(effectiveHotCadenceMs(81, 4_000)).toBe(12_000);
		expect(effectiveHotCadenceMs(5, 4_000, 2)).toBe(12_000);
	});

	it('throws when max < 1', () => {
		expect(() => effectiveHotCadenceMs(10, 4_000, 0)).toThrow(RangeError);
	});
});

describe('planHotTick', () => {
	it('handles an empty pool', () => {
		expect(planHotTick([], new Map(), 4_000)).toEqual({
			batch: [],
			effectiveCadenceMs: 4_000
		});
	});

	it('deduplicates, prioritizes never-checked first, and tie-breaks alphabetically without mutating input', () => {
		const pool = ['NVDA', 'AAPL', 'SPY', 'AAPL', 'MSFT'];
		const lastChecked = new Map([
			['NVDA', 1_000],
			['MSFT', 500]
		]);
		const plan = planHotTick(pool, lastChecked, 4_000, 40);
		expect(plan).toEqual({
			batch: ['AAPL', 'SPY', 'MSFT', 'NVDA'],
			effectiveCadenceMs: 4_000
		});
		expect(pool).toEqual(['NVDA', 'AAPL', 'SPY', 'AAPL', 'MSFT']);
	});

	it('rotates oldest-checked first across ticks when pool exceeds max and brings newly joined symbols first', () => {
		const pool = ['E', 'D', 'C', 'B', 'A'];
		const lastChecked = new Map<string, number>();

		const t1 = planHotTick(pool, lastChecked, 4_000, 2);
		expect(t1).toEqual({ batch: ['A', 'B'], effectiveCadenceMs: 12_000 });
		for (const s of t1.batch) lastChecked.set(s, 1_000);

		const t2 = planHotTick(pool, lastChecked, 4_000, 2);
		expect(t2).toEqual({ batch: ['C', 'D'], effectiveCadenceMs: 12_000 });
		for (const s of t2.batch) lastChecked.set(s, 5_000);

		const t3 = planHotTick(pool, lastChecked, 4_000, 2);
		expect(t3).toEqual({ batch: ['E', 'A'], effectiveCadenceMs: 12_000 });
		for (const s of t3.batch) lastChecked.set(s, 9_000);

		// A newly opened symbol joins with timestamp 0 and gets picked ahead of checked names.
		const t4 = planHotTick([...pool, 'Z'], lastChecked, 4_000, 2);
		expect(t4).toEqual({ batch: ['Z', 'B'], effectiveCadenceMs: 12_000 });
	});

	it('caps default batches at HOT_MAX (40)', () => {
		const pool = Array.from({ length: 55 }, (_, i) => `S${String(i).padStart(2, '0')}`);
		const plan = planHotTick(pool, new Map(), 4_000);
		expect(plan.batch).toHaveLength(HOT_MAX);
		expect(plan.batch[0]).toBe('S00');
		expect(plan.batch[39]).toBe('S39');
		expect(plan.effectiveCadenceMs).toBe(8_000);
	});

	it('throws when max < 1', () => {
		expect(() => planHotTick(['AAPL'], new Map(), 4_000, 0)).toThrow(RangeError);
	});
});

describe('tickChanged', () => {
	const base: ApiPriceTick = {
		symbol: 'NVDA',
		px: 140.5,
		pct: 2.15,
		prevClose: 137.54,
		volume: 30_000_000,
		basis: 'live',
		refreshMs: 4_000,
		at: 1_000
	};

	it('returns true when prev is undefined', () => {
		expect(tickChanged(undefined, base)).toBe(true);
	});

	it('returns false when only at changes', () => {
		expect(tickChanged(base, { ...base, at: 5_000 })).toBe(false);
	});

	it('treats -0 and 0 as unchanged', () => {
		expect(tickChanged({ ...base, pct: -0 }, { ...base, pct: 0, at: 5_000 })).toBe(false);
	});

	it('returns true when any observable field changes, including undefined transitions', () => {
		expect(tickChanged(base, { ...base, px: 140.51, at: 5_000 })).toBe(true);
		expect(tickChanged(base, { ...base, pct: 2.16, at: 5_000 })).toBe(true);
		expect(tickChanged(base, { ...base, pct: undefined, at: 5_000 })).toBe(true);
		expect(tickChanged({ ...base, pct: undefined }, { ...base, pct: 0, at: 5_000 })).toBe(true);
		expect(tickChanged(base, { ...base, prevClose: 137.55, at: 5_000 })).toBe(true);
		expect(tickChanged(base, { ...base, volume: 30_000_100, at: 5_000 })).toBe(true);
		expect(tickChanged(base, { ...base, volume: undefined, at: 5_000 })).toBe(true);
		expect(tickChanged(base, { ...base, basis: 'close', at: 5_000 })).toBe(true);
		expect(tickChanged(base, { ...base, closeDate: '2026-12-29', at: 5_000 })).toBe(true);
		expect(tickChanged(base, { ...base, refreshMs: 8_000, at: 5_000 })).toBe(true);
		expect(tickChanged(base, { ...base, refreshMs: undefined, at: 5_000 })).toBe(true);
	});
});

describe('SSE framing', () => {
	it('formats tick arrays as event: tick frames', () => {
		const ticks: ApiPriceTick[] = [
			{ symbol: 'NVDA', px: 140.5, pct: 2.1, basis: 'live', refreshMs: 4_000, at: 1_000 },
			{ symbol: 'SPY', px: 600.2, basis: 'close', closeDate: '2026-12-29', at: 1_000 }
		];
		const frame = formatSseTicks(ticks);
		expect(frame).toBe(`event: tick\ndata: ${JSON.stringify(ticks)}\n\n`);
		expect(JSON.parse(frame.split('\n')[1].slice('data: '.length))).toEqual(ticks);
	});

	it('formats keepalive pings', () => {
		expect(formatSsePing()).toBe(': ping\n\n');
	});
});

describe('applyPriceTick', () => {
	it('builds a minimal nasdaq snapshot when prev is undefined (live)', () => {
		const snap = applyPriceTick(undefined, {
			symbol: 'NVDA',
			px: 110,
			prevClose: 100,
			volume: 1_000_000,
			basis: 'live',
			refreshMs: 4_000,
			at: 2_000
		});
		expect(snap).toEqual({
			symbol: 'NVDA',
			px: 110,
			pct: 10,
			prevClose: 100,
			volume: 1_000_000,
			source: 'nasdaq',
			at: 2_000,
			refreshMs: 4_000,
			basis: 'live'
		});
		expect('open' in snap).toBe(false);
		expect('high' in snap).toBe(false);
		expect('low' in snap).toBe(false);
		expect('closeDate' in snap).toBe(false);
	});

	it('keeps pct absent on undefined -> close when tick.pct is absent', () => {
		const snap = applyPriceTick(undefined, {
			symbol: 'NVDA',
			px: 110,
			prevClose: 100,
			basis: 'close',
			closeDate: '2026-12-28',
			at: 2_000
		});
		expect(snap).toEqual({
			symbol: 'NVDA',
			px: 110,
			prevClose: 100,
			source: 'nasdaq',
			at: 2_000,
			basis: 'close',
			closeDate: '2026-12-28'
		});
		expect('pct' in snap).toBe(false);
		expect('volume' in snap).toBe(false);
	});

	it('handles close -> live (09:30 ET open) by replacing prevClose and clearing prior session fields', () => {
		const prev: ApiSnapshot = {
			symbol: 'NVDA',
			px: 140,
			pct: 2.5,
			open: 138,
			high: 142,
			low: 137,
			prevClose: 136.59, // Thursday's close
			volume: 50_000_000,
			source: 'nasdaq',
			tier: 'fast',
			refreshMs: 25_000,
			at: 1_000,
			basis: 'close',
			closeDate: '2026-12-28'
		};

		// With authoritative prevClose and pct from the first regular tick
		const opened = applyPriceTick(prev, {
			symbol: 'NVDA',
			px: 141.4,
			pct: 1.0,
			prevClose: 140, // Friday's close
			volume: 250_000,
			basis: 'live',
			refreshMs: 4_000,
			at: 5_000
		});
		expect(opened).toEqual({
			symbol: 'NVDA',
			px: 141.4,
			pct: 1.0,
			prevClose: 140,
			volume: 250_000,
			source: 'nasdaq',
			tier: 'fast',
			refreshMs: 4_000,
			at: 5_000,
			basis: 'live'
		});
		expect('closeDate' in opened).toBe(false);
		expect('open' in opened).toBe(false);
		expect('high' in opened).toBe(false);
		expect('low' in opened).toBe(false);

		// Never retains Thursday's prevClose or Friday's volume/pct if absent on the open tick
		const openedSparse = applyPriceTick(prev, {
			symbol: 'NVDA',
			px: 141.4,
			basis: 'live',
			at: 5_000
		});
		expect(openedSparse).toEqual({
			symbol: 'NVDA',
			px: 141.4,
			source: 'nasdaq',
			tier: 'fast',
			at: 5_000,
			basis: 'live'
		});
		expect('prevClose' in openedSparse).toBe(false);
		expect('pct' in openedSparse).toBe(false);
		expect('volume' in openedSparse).toBe(false);
		expect('refreshMs' in openedSparse).toBe(false);

		// Derives pct from tick.prevClose > 0 when tick.pct is absent
		const openedDerived = applyPriceTick(prev, {
			symbol: 'NVDA',
			px: 147,
			prevClose: 140,
			basis: 'live',
			at: 5_000
		});
		expect(openedDerived.pct).toBeCloseTo(5, 10);
	});

	it('handles live -> live by widening high/low, preserving open, and preferring authoritative pct', () => {
		const prev: ApiSnapshot = {
			symbol: 'NVDA',
			px: 142,
			pct: 1.43,
			open: 141,
			high: 143,
			low: 140.5,
			prevClose: 140,
			volume: 5_000_000,
			source: 'nasdaq',
			tier: 'fast',
			refreshMs: 25_000,
			at: 1_000,
			basis: 'live'
		};

		// New high with authoritative pct (including explicit 0)
		const higher = applyPriceTick(prev, {
			symbol: 'NVDA',
			px: 145,
			pct: 3.57,
			volume: 6_000_000,
			basis: 'live',
			refreshMs: 4_000,
			at: 5_000
		});
		expect(higher).toEqual({
			symbol: 'NVDA',
			px: 145,
			pct: 3.57,
			open: 141,
			high: 145,
			low: 140.5,
			prevClose: 140,
			volume: 6_000_000,
			source: 'nasdaq',
			tier: 'fast',
			refreshMs: 4_000,
			at: 5_000,
			basis: 'live'
		});

		// New low with absent tick.pct derives from prevClose > 0
		const lower = applyPriceTick(higher, {
			symbol: 'NVDA',
			px: 133,
			basis: 'live',
			at: 9_000
		});
		expect(lower.low).toBe(133);
		expect(lower.high).toBe(145);
		expect(lower.open).toBe(141);
		expect(lower.pct).toBeCloseTo(-5, 10);
		expect(lower.volume).toBe(6_000_000);
		expect(lower.refreshMs).toBe(4_000);

		// Explicit pct: 0 is preserved, never treated as missing
		const flat = applyPriceTick(higher, {
			symbol: 'NVDA',
			px: 140,
			pct: 0,
			basis: 'live',
			at: 10_000
		});
		expect(flat.pct).toBe(0);

		// Falls back to prev.pct when tick.pct is absent and prevClose is absent or <= 0
		const noPrevClose: ApiSnapshot = {
			symbol: 'NVDA',
			px: 142,
			pct: 1.5,
			source: 'nasdaq',
			at: 1_000,
			basis: 'live'
		};
		const keptPct = applyPriceTick(noPrevClose, {
			symbol: 'NVDA',
			px: 143,
			basis: 'live',
			at: 2_000
		});
		expect(keptPct.pct).toBe(1.5);
		expect('high' in keptPct).toBe(false);
		expect('low' in keptPct).toBe(false);
	});

	it('handles live -> close (16:00 ET close) and clears live refreshMs when absent', () => {
		const prev: ApiSnapshot = {
			symbol: 'NVDA',
			px: 144.8,
			pct: 3.43,
			open: 141,
			high: 145,
			low: 140.5,
			prevClose: 140,
			volume: 40_000_000,
			source: 'nasdaq',
			tier: 'fast',
			refreshMs: 4_000,
			at: 10_000,
			basis: 'live'
		};

		const closed = applyPriceTick(prev, {
			symbol: 'NVDA',
			px: 145.2,
			pct: 3.71,
			basis: 'close',
			closeDate: '2026-12-29',
			at: 14_000
		});
		expect(closed).toEqual({
			symbol: 'NVDA',
			px: 145.2,
			pct: 3.71,
			open: 141,
			high: 145.2,
			low: 140.5,
			prevClose: 140,
			volume: 40_000_000,
			source: 'nasdaq',
			tier: 'fast',
			at: 14_000,
			basis: 'close',
			closeDate: '2026-12-29'
		});
		expect('refreshMs' in closed).toBe(false);

		// Unconfirmed close move clears live pct rather than keeping stale intraday pct
		const unconfirmed = applyPriceTick(prev, {
			symbol: 'NVDA',
			px: 145.2,
			basis: 'close',
			closeDate: '2026-12-29',
			at: 14_000
		});
		expect('pct' in unconfirmed).toBe(false);
	});

	it('handles close -> close preserving range on same date and clearing range on date change', () => {
		const prev: ApiSnapshot = {
			symbol: 'NVDA',
			px: 145.2,
			open: 141,
			high: 145.2,
			low: 140.5,
			prevClose: 140,
			volume: 40_000_000,
			source: 'nasdaq',
			tier: 'fast',
			at: 14_000,
			basis: 'close',
			closeDate: '2026-12-29'
		};

		// Same closeDate: settled pct arrives, keeps session open/high/low and volume
		const settled = applyPriceTick(prev, {
			symbol: 'NVDA',
			px: 145.2,
			pct: 3.71,
			basis: 'close',
			closeDate: '2026-12-29',
			at: 18_000
		});
		expect(settled).toEqual({
			symbol: 'NVDA',
			px: 145.2,
			pct: 3.71,
			open: 141,
			high: 145.2,
			low: 140.5,
			prevClose: 140,
			volume: 40_000_000,
			source: 'nasdaq',
			tier: 'fast',
			at: 18_000,
			basis: 'close',
			closeDate: '2026-12-29'
		});

		// Different closeDate: clears prior session's open/high/low, prevClose, and volume
		const nextDay = applyPriceTick(settled, {
			symbol: 'NVDA',
			px: 148,
			pct: 1.93,
			prevClose: 145.2,
			basis: 'close',
			closeDate: '2026-12-30',
			at: 99_000
		});
		expect(nextDay).toEqual({
			symbol: 'NVDA',
			px: 148,
			pct: 1.93,
			prevClose: 145.2,
			source: 'nasdaq',
			tier: 'fast',
			at: 99_000,
			basis: 'close',
			closeDate: '2026-12-30'
		});
		expect('open' in nextDay).toBe(false);
		expect('high' in nextDay).toBe(false);
		expect('low' in nextDay).toBe(false);
		expect('volume' in nextDay).toBe(false);
	});
});

describe('extended stream provider and store seams', () => {
	it('accepts optional onExtended callback on StreamOptions and tradedAt on Quoted', () => {
		const received: ApiExtended[][] = [];
		const opts: StreamOptions = {
			hot: ['NVDA'],
			onExtended: (ticks) => received.push(ticks)
		};
		const tick: ApiExtended = {
			symbol: 'NVDA',
			session: 'post',
			px: 141.2,
			change: 1.2,
			pct: 0.86,
			tradedAt: 1_798_587_720_000,
			at: 1_798_587_724_000,
			refreshMs: 4_000
		};
		opts.onExtended?.([tick]);
		expect(received).toEqual([[tick]]);

		const quoted: Quoted = {
			px: 141.2,
			pct: 0.86,
			session: 'post',
			tradedAt: tick.tradedAt
		};
		expect(quoted.tradedAt).toBe(tick.tradedAt);
	});
});

const et = (h: number, m: number) => h * 60 + m;

describe('hotWindow', () => {
	it('returns regular during Mon–Fri 09:25–16:10 ET when live (including open grace)', () => {
		for (const weekday of [1, 2, 3, 4, 5]) {
			// 09:25–09:34 open grace is always regular even if feed still says pre or closed
			expect(hotWindow({ weekday, minutes: et(9, 25) }, 'pre')).toBe('regular');
			expect(hotWindow({ weekday, minutes: et(9, 34) }, 'closed')).toBe('regular');
			// 09:35–16:09 is regular when feed says regular or is not yet known
			expect(hotWindow({ weekday, minutes: et(9, 35) }, 'regular')).toBe('regular');
			expect(hotWindow({ weekday, minutes: et(12, 0) }, undefined)).toBe('regular');
			expect(hotWindow({ weekday, minutes: et(16, 0) }, 'regular')).toBe('regular');
			expect(hotWindow({ weekday, minutes: et(16, 9) }, 'regular')).toBe('regular');
		}
	});

	it('returns null on weekday holidays during 09:35–15:59 ET when feed reports closed', () => {
		expect(hotWindow({ weekday: 1, minutes: et(9, 35) }, 'closed')).toBeNull();
		expect(hotWindow({ weekday: 3, minutes: et(12, 0) }, 'closed')).toBeNull();
		expect(hotWindow({ weekday: 5, minutes: et(13, 0) }, 'closed')).toBeNull();
		expect(hotWindow({ weekday: 5, minutes: et(15, 59) }, 'closed')).toBeNull();
	});

	it('returns extended during early-close post-market (13:00–15:59 ET) when feedSession is post', () => {
		expect(hotWindow({ weekday: 5, minutes: et(12, 59) }, 'post')).toBeNull();
		expect(hotWindow({ weekday: 5, minutes: et(13, 0) }, 'post')).toBe('extended');
		expect(hotWindow({ weekday: 5, minutes: et(14, 30) }, 'post')).toBe('extended');
		expect(hotWindow({ weekday: 5, minutes: et(15, 59) }, 'post')).toBe('extended');
		// Regular feed still stays regular until it switches to post
		expect(hotWindow({ weekday: 5, minutes: et(13, 0) }, 'regular')).toBe('regular');
	});

	it('returns extended during weekday pre-market (04:00–09:24 ET)', () => {
		for (const weekday of [1, 2, 3, 4, 5]) {
			expect(hotWindow({ weekday, minutes: et(4, 0) }, 'pre')).toBe('extended');
			expect(hotWindow({ weekday, minutes: et(4, 0) }, 'closed')).toBe('extended');
			expect(hotWindow({ weekday, minutes: et(7, 30) }, undefined)).toBe('extended');
			expect(hotWindow({ weekday, minutes: et(9, 24) }, 'pre')).toBe('extended');
		}
	});

	it('returns extended during weekday post-market (16:00–19:59 ET) once no longer regular', () => {
		for (const weekday of [1, 2, 3, 4, 5]) {
			expect(hotWindow({ weekday, minutes: et(16, 0) }, 'post')).toBe('extended');
			expect(hotWindow({ weekday, minutes: et(16, 0) }, 'closed')).toBe('extended');
			expect(hotWindow({ weekday, minutes: et(16, 10) }, 'regular')).toBe('extended');
			expect(hotWindow({ weekday, minutes: et(18, 30) }, 'post')).toBe('extended');
			expect(hotWindow({ weekday, minutes: et(19, 59) }, 'post')).toBe('extended');
		}
	});

	it('returns null during the 20:00–20:59 ET pause on every weekday', () => {
		for (const weekday of [1, 2, 3, 4, 5]) {
			expect(hotWindow({ weekday, minutes: et(20, 0) }, 'post')).toBeNull();
			expect(hotWindow({ weekday, minutes: et(20, 30) }, 'closed')).toBeNull();
			expect(hotWindow({ weekday, minutes: et(20, 59) }, 'night')).toBeNull();
		}
	});

	it('returns extended during Night Session (Sun–Thu 21:00–23:59 ET and Mon–Fri 00:00–03:59 ET)', () => {
		for (const weekday of [0, 1, 2, 3, 4]) {
			expect(hotWindow({ weekday, minutes: et(21, 0) }, 'night')).toBe('extended');
			expect(hotWindow({ weekday, minutes: et(21, 0) }, 'closed')).toBe('extended');
			expect(hotWindow({ weekday, minutes: et(23, 59) }, undefined)).toBe('extended');
		}
		for (const weekday of [1, 2, 3, 4, 5]) {
			expect(hotWindow({ weekday, minutes: et(0, 0) }, 'night')).toBe('extended');
			expect(hotWindow({ weekday, minutes: et(2, 15) }, 'closed')).toBe('extended');
			expect(hotWindow({ weekday, minutes: et(3, 59) }, 'night')).toBe('extended');
		}
	});

	it('returns null across the entire weekend (Fri 20:00 ET through Sun 20:59 ET)', () => {
		// Friday evening after 20:00 (no Friday night session)
		expect(hotWindow({ weekday: 5, minutes: et(20, 0) }, 'closed')).toBeNull();
		expect(hotWindow({ weekday: 5, minutes: et(21, 0) }, 'night')).toBeNull();
		expect(hotWindow({ weekday: 5, minutes: et(23, 59) }, 'night')).toBeNull();

		// All of Saturday
		for (const minutes of [et(0, 0), et(3, 59), et(4, 0), et(10, 0), et(16, 0), et(21, 0), et(23, 59)]) {
			expect(hotWindow({ weekday: 6, minutes }, 'closed')).toBeNull();
			expect(hotWindow({ weekday: 6, minutes }, 'night')).toBeNull();
		}

		// Sunday until 20:59 ET
		for (const minutes of [et(0, 0), et(3, 59), et(4, 0), et(10, 0), et(16, 0), et(20, 59)]) {
			expect(hotWindow({ weekday: 0, minutes }, 'closed')).toBeNull();
			expect(hotWindow({ weekday: 0, minutes }, 'night')).toBeNull();
		}
		// Sunday 21:00 ET opens Monday's night
		expect(hotWindow({ weekday: 0, minutes: et(21, 0) }, 'closed')).toBe('extended');
	});
});

describe('extractExtendedTick', () => {
	const mustStamp = (s: string) => {
		const t = stampInstant(s);
		if (t === undefined) throw new Error(`bad stamp: ${s}`);
		return t;
	};

	it('extracts a post-market print with dot-spelled symbol and move from official regular close', () => {
		// Tue Dec 29, 2026 18:45 ET = 23:45 UTC (EST = UTC-5)
		const now = new Date('2026-12-29T23:45:00Z');
		const tradedAt = mustStamp('Dec 29, 2026 6:42 PM ET');
		const tick = extractExtendedTick({
			symbol: ' brk/b ',
			quote: {
				px: 455.5,
				// Deliberately wrong Nasdaq extended pct/change — must be ignored!
				pct: 9.99,
				change: 40,
				session: 'post',
				volume: 999_999,
				tradedAt
			},
			close: { date: '2026-12-29', px: 450 },
			now,
			refreshMs: 4_000
		});

		expect(tick).toEqual({
			symbol: 'BRK.B',
			session: 'post',
			px: 455.5,
			change: 5.5,
			pct: 1.22,
			tradedAt,
			at: now.getTime(),
			refreshMs: 4_000
		});
		expect('volume' in tick!).toBe(false);
	});

	it('extracts a pre-market print measured against the prior regular close and omits refreshMs when absent', () => {
		// Tue Dec 29, 2026 07:30 ET = 12:30 UTC
		const now = new Date('2026-12-29T12:30:00Z');
		const tradedAt = mustStamp('Dec 29, 2026 7:29 AM ET');
		const tick = extractExtendedTick({
			symbol: 'nvda',
			quote: { px: 142.8, pct: 0, session: 'pre', tradedAt },
			close: { date: '2026-12-28', px: 140 },
			now
		});

		expect(tick).toEqual({
			symbol: 'NVDA',
			session: 'pre',
			px: 142.8,
			change: 2.8,
			pct: 2,
			tradedAt,
			at: now.getTime()
		});
		expect('refreshMs' in tick!).toBe(false);
	});

	it('extracts Night Session prints before and after midnight, including Sunday night', () => {
		// Tue Dec 29, 2026 21:40 ET = Dec 30 02:40 UTC (follows Dec 29 close)
		const eveNow = new Date('2026-12-30T02:40:00Z');
		const eveTrade = mustStamp('Dec 29, 2026 9:38 PM ET');
		expect(
			extractExtendedTick({
				symbol: 'AAPL',
				quote: { px: 252.5, pct: 0, session: 'night', tradedAt: eveTrade },
				close: { date: '2026-12-29', px: 250 },
				now: eveNow,
				refreshMs: 4_000
			})
		).toEqual({
			symbol: 'AAPL',
			session: 'night',
			px: 252.5,
			change: 2.5,
			pct: 1,
			tradedAt: eveTrade,
			at: eveNow.getTime(),
			refreshMs: 4_000
		});

		// Wed Dec 30, 2026 01:30 ET = Dec 30 06:30 UTC (still follows Dec 29 close)
		const earlyNow = new Date('2026-12-30T06:30:00Z');
		const earlyTrade = mustStamp('Dec 30, 2026 1:29 AM ET');
		expect(
			extractExtendedTick({
				symbol: 'AAPL',
				quote: { px: 247.5, pct: 0, session: 'night', tradedAt: earlyTrade },
				close: { date: '2026-12-29', px: 250 },
				now: earlyNow
			})
		).toEqual({
			symbol: 'AAPL',
			session: 'night',
			px: 247.5,
			change: -2.5,
			pct: -1,
			tradedAt: earlyTrade,
			at: earlyNow.getTime()
		});

		// Sun Dec 27, 2026 21:30 ET = Dec 28 02:30 UTC (Monday's night, follows Fri Dec 25 / Thu Dec 24 close)
		const sunNow = new Date('2026-12-28T02:30:00Z');
		const sunTrade = mustStamp('Dec 27, 2026 9:25 PM ET');
		expect(
			extractExtendedTick({
				symbol: 'MSFT',
				quote: { px: 420, pct: 0, session: 'night', tradedAt: sunTrade },
				close: { date: '2026-12-24', px: 400 },
				now: sunNow
			})
		).toEqual({
			symbol: 'MSFT',
			session: 'night',
			px: 420,
			change: 20,
			pct: 5,
			tradedAt: sunTrade,
			at: sunNow.getTime()
		});
	});

	it('rejects non-extended sessions, invalid prices, and missing or non-finite tradedAt', () => {
		const now = new Date('2026-12-29T23:45:00Z');
		const tradedAt = mustStamp('Dec 29, 2026 6:42 PM ET');
		const close = { date: '2026-12-29', px: 100 };

		expect(extractExtendedTick({ symbol: 'AAPL', quote: { px: 101, pct: 1, session: 'regular', tradedAt }, close, now })).toBeUndefined();
		expect(extractExtendedTick({ symbol: 'AAPL', quote: { px: 101, pct: 1, session: 'closed', tradedAt }, close, now })).toBeUndefined();
		expect(extractExtendedTick({ symbol: 'AAPL', quote: { px: 101, pct: 1, tradedAt }, close, now })).toBeUndefined();

		expect(extractExtendedTick({ symbol: 'AAPL', quote: { px: 0, pct: 0, session: 'post', tradedAt }, close, now })).toBeUndefined();
		expect(extractExtendedTick({ symbol: 'AAPL', quote: { px: -10, pct: 0, session: 'post', tradedAt }, close, now })).toBeUndefined();
		expect(extractExtendedTick({ symbol: 'AAPL', quote: { px: Number.NaN, pct: 0, session: 'post', tradedAt }, close, now })).toBeUndefined();
		expect(extractExtendedTick({ symbol: 'AAPL', quote: { px: Number.POSITIVE_INFINITY, pct: 0, session: 'post', tradedAt }, close, now })).toBeUndefined();

		// No undated extended print is ever emitted
		expect(extractExtendedTick({ symbol: 'AAPL', quote: { px: 101, pct: 1, session: 'post' }, close, now })).toBeUndefined();
		expect(extractExtendedTick({ symbol: 'AAPL', quote: { px: 101, pct: 1, session: 'post', tradedAt: Number.NaN }, close, now })).toBeUndefined();
	});

	it('rejects trades outside their session window, from prior days, or in the future', () => {
		const postNow = new Date('2026-12-29T23:45:00Z'); // Tue 18:45 ET
		const close = { date: '2026-12-29', px: 100 };

		// Regular-session carryover trade at 15:59 ET
		expect(
			extractExtendedTick({
				symbol: 'RIVN',
				quote: { px: 101, pct: 1, session: 'post', tradedAt: mustStamp('Dec 29, 2026 3:59 PM ET') },
				close,
				now: postNow
			})
		).toBeUndefined();

		// Prior day's after-hours trade
		expect(
			extractExtendedTick({
				symbol: 'RIVN',
				quote: { px: 101, pct: 1, session: 'post', tradedAt: mustStamp('Dec 28, 2026 6:30 PM ET') },
				close,
				now: postNow
			})
		).toBeUndefined();

		// Future trade (> 60s ahead of now)
		expect(
			extractExtendedTick({
				symbol: 'RIVN',
				quote: { px: 101, pct: 1, session: 'post', tradedAt: mustStamp('Dec 29, 2026 6:50 PM ET') },
				close,
				now: postNow
			})
		).toBeUndefined();

		// Post-market without a close date cannot establish sessionDate
		expect(
			extractExtendedTick({
				symbol: 'RIVN',
				quote: { px: 101, pct: 1, session: 'post', tradedAt: mustStamp('Dec 29, 2026 6:30 PM ET') },
				now: postNow
			})
		).toBeUndefined();

		// Thin name keeping its 7:30 PM after-hours trade during Night Session at 21:40 ET
		const nightNow = new Date('2026-12-30T02:40:00Z'); // Tue 21:40 ET
		expect(
			extractExtendedTick({
				symbol: 'KRUS',
				quote: { px: 101, pct: 1, session: 'night', tradedAt: mustStamp('Dec 29, 2026 7:30 PM ET') },
				close,
				now: nightNow
			})
		).toBeUndefined();

		// Pre-market trade outside 04:00–09:30 ET
		const preNow = new Date('2026-12-29T14:35:00Z'); // Tue 09:35 ET
		expect(
			extractExtendedTick({
				symbol: 'AAPL',
				quote: { px: 101, pct: 1, session: 'pre', tradedAt: mustStamp('Dec 29, 2026 9:30 AM ET') },
				close: { date: '2026-12-28', px: 100 },
				now: preNow
			})
		).toBeUndefined();
	});

	it('keeps px and omits change/pct when close is absent, mismatched, or split-implausible', () => {
		// Pre-market without close
		const preNow = new Date('2026-12-29T12:30:00Z'); // Tue 07:30 ET
		const preTrade = mustStamp('Dec 29, 2026 7:29 AM ET');
		const noClose = extractExtendedTick({
			symbol: 'SNDK',
			quote: { px: 88.08, pct: -88.3, session: 'pre', tradedAt: preTrade },
			now: preNow
		});
		expect(noClose).toEqual({
			symbol: 'SNDK',
			session: 'pre',
			px: 88.08,
			tradedAt: preTrade,
			at: preNow.getTime()
		});
		expect('change' in noClose!).toBe(false);
		expect('pct' in noClose!).toBe(false);

		// 8:1 unadjusted split close ($755.16 vs $88.08): fails plausibleMove -> change/pct omitted
		const splitMove = extractExtendedTick({
			symbol: 'SNDK',
			quote: { px: 88.08, pct: -88.3, session: 'pre', tradedAt: preTrade },
			close: { date: '2026-12-28', px: 755.16 },
			now: preNow
		});
		expect(splitMove).toEqual({
			symbol: 'SNDK',
			session: 'pre',
			px: 88.08,
			tradedAt: preTrade,
			at: preNow.getTime()
		});
		expect('change' in splitMove!).toBe(false);
		expect('pct' in splitMove!).toBe(false);

		// Reverse split (> 3x close): fails plausibleMove -> change/pct omitted
		const revSplit = extractExtendedTick({
			symbol: 'REV',
			quote: { px: 301, pct: 201, session: 'pre', tradedAt: preTrade },
			close: { date: '2026-12-28', px: 100 },
			now: preNow
		});
		expect('change' in revSplit!).toBe(false);
		expect('pct' in revSplit!).toBe(false);
	});
});

describe('extendedChanged', () => {
	const base: ApiExtended = {
		symbol: 'NVDA',
		session: 'post',
		px: 141.5,
		change: 1.5,
		pct: 1.07,
		volume: 2_500_000,
		tradedAt: 1_798_587_720_000,
		refreshMs: 4_000,
		at: 1_798_587_724_000
	};

	it('returns true when prev is undefined', () => {
		expect(extendedChanged(undefined, base)).toBe(true);
	});

	it('returns false when only at changes and treats -0 and 0 as equal', () => {
		expect(extendedChanged(base, { ...base, at: base.at + 4_000 })).toBe(false);
		expect(extendedChanged({ ...base, change: -0, pct: -0 }, { ...base, change: 0, pct: 0, at: base.at + 4_000 })).toBe(
			false
		);
	});

	it('returns true when any observable field changes, including undefined transitions', () => {
		expect(extendedChanged(base, { ...base, session: 'night', at: base.at + 4_000 })).toBe(true);
		expect(extendedChanged(base, { ...base, session: 'closed', at: base.at + 4_000 })).toBe(true);
		expect(extendedChanged(base, { ...base, px: 141.51, at: base.at + 4_000 })).toBe(true);
		expect(extendedChanged(base, { ...base, px: undefined, at: base.at + 4_000 })).toBe(true);
		expect(extendedChanged(base, { ...base, change: 1.51, at: base.at + 4_000 })).toBe(true);
		expect(extendedChanged({ ...base, change: undefined }, { ...base, change: 0, at: base.at + 4_000 })).toBe(true);
		expect(extendedChanged(base, { ...base, pct: 1.08, at: base.at + 4_000 })).toBe(true);
		expect(extendedChanged(base, { ...base, pct: undefined, at: base.at + 4_000 })).toBe(true);
		expect(extendedChanged(base, { ...base, volume: 2_600_000, at: base.at + 4_000 })).toBe(true);
		expect(extendedChanged(base, { ...base, volume: undefined, at: base.at + 4_000 })).toBe(true);
		expect(extendedChanged(base, { ...base, tradedAt: base.tradedAt! + 60_000, at: base.at + 4_000 })).toBe(true);
		expect(extendedChanged(base, { ...base, refreshMs: 8_000, at: base.at + 4_000 })).toBe(true);
		expect(extendedChanged(base, { ...base, refreshMs: undefined, at: base.at + 4_000 })).toBe(true);
	});
});

describe('formatSseExtended', () => {
	it('formats extended print batches as event: extended frames', () => {
		const ticks: ApiExtended[] = [
			{
				symbol: 'NVDA',
				session: 'post',
				px: 141.5,
				change: 1.5,
				pct: 1.07,
				tradedAt: 1_798_587_720_000,
				refreshMs: 4_000,
				at: 1_798_587_724_000
			},
			{ symbol: 'SPY', session: 'closed', at: 1_798_587_724_000 }
		];
		const frame = formatSseExtended(ticks);
		expect(frame).toBe(`event: extended\ndata: ${JSON.stringify(ticks)}\n\n`);
		expect(JSON.parse(frame.split('\n')[1].slice('data: '.length))).toEqual(ticks);
	});
});

describe('mergeExtendedPrint', () => {
	const T0 = 1_798_587_720_000; // 6:42:00 PM ET
	const T1 = T0 + 60_000; // 6:43:00 PM ET

	const postPrint: ApiExtended = {
		symbol: 'NVDA',
		session: 'post',
		px: 141.5,
		change: 1.5,
		pct: 1.07,
		volume: 1_200_000,
		tradedAt: T0,
		refreshMs: 60_000,
		at: T0 + 10_000
	};

	it('returns next when prev is undefined', () => {
		expect(mergeExtendedPrint(undefined, postPrint)).toEqual(postPrint);
	});

	it('clears the extended print when next.session is closed, and replaces closed with any next update', () => {
		const closed: ApiExtended = { symbol: 'NVDA', session: 'closed', at: T1 };
		expect(mergeExtendedPrint(postPrint, closed)).toEqual(closed);

		const prePrint: ApiExtended = {
			symbol: 'NVDA',
			session: 'pre',
			px: 142,
			change: 2,
			pct: 1.43,
			tradedAt: T1,
			refreshMs: 4_000,
			at: T1 + 2_000
		};
		expect(mergeExtendedPrint(closed, prePrint)).toEqual(prePrint);
	});

	it('transitions across active sessions only when next has a dated print, never blanking prev', () => {
		const emptyNight: ApiExtended = { symbol: 'NVDA', session: 'night', at: T1 + 5_000 };
		expect(mergeExtendedPrint(postPrint, emptyNight)).toBe(postPrint);

		const datedNight: ApiExtended = {
			symbol: 'NVDA',
			session: 'night',
			px: 142.2,
			change: 2.2,
			pct: 1.57,
			tradedAt: T1 + 60_000,
			refreshMs: 4_000,
			at: T1 + 62_000
		};
		// New session does NOT carry over post-market volume
		const transitioned = mergeExtendedPrint(postPrint, datedNight);
		expect(transitioned).toEqual(datedNight);
		expect('volume' in transitioned).toBe(false);

		// Empty prev transitions cleanly to empty next session
		const emptyPost: ApiExtended = { symbol: 'NVDA', session: 'post', at: T0 };
		expect(mergeExtendedPrint(emptyPost, emptyNight)).toEqual(emptyNight);
	});

	it('keeps dated prev when same-session next is undated, and upgrades undated prev to dated next', () => {
		const undated: ApiExtended = { symbol: 'NVDA', session: 'post', at: T1 };
		expect(mergeExtendedPrint(postPrint, undated)).toBe(postPrint);
		expect(mergeExtendedPrint(undated, postPrint)).toBe(postPrint);

		const undatedLater: ApiExtended = { symbol: 'NVDA', session: 'post', at: T1 + 5_000 };
		expect(mergeExtendedPrint(undated, undatedLater)).toBe(undatedLater);
	});

	it('never regresses to an older tradedAt, attaching volume only when prev lacks it', () => {
		const sseNewer: ApiExtended = {
			symbol: 'NVDA',
			session: 'post',
			px: 142.1,
			change: 2.1,
			pct: 1.5,
			tradedAt: T1,
			refreshMs: 4_000,
			at: T1 + 4_000
		};
		const olderRestWithVol: ApiExtended = {
			...postPrint,
			tradedAt: T0,
			volume: 2_000_000,
			at: T1 + 8_000
		};
		expect(mergeExtendedPrint(sseNewer, olderRestWithVol)).toEqual({
			...sseNewer,
			volume: 2_000_000
		});

		// Does not overwrite prev's existing volume when regressing
		const withExistingVol: ApiExtended = { ...sseNewer, volume: 2_500_000 };
		expect(mergeExtendedPrint(withExistingVol, olderRestWithVol)).toBe(withExistingVol);
	});

	it('advances on newer tradedAt while preserving session volume when batch quote omits it', () => {
		const sseNextMinute: ApiExtended = {
			symbol: 'NVDA',
			session: 'post',
			px: 142.25,
			change: 2.25,
			pct: 1.61,
			tradedAt: T1,
			refreshMs: 4_000,
			at: T1 + 2_000
		};
		expect(mergeExtendedPrint(postPrint, sseNextMinute)).toEqual({
			...sseNextMinute,
			volume: postPrint.volume
		});

		// Uses next.volume when next provides one
		const restNextMinute: ApiExtended = { ...sseNextMinute, volume: 1_800_000, refreshMs: 60_000 };
		expect(mergeExtendedPrint(postPrint, restNextMinute)).toEqual(restNextMinute);

		// Leaves volume absent when neither carries one
		const prevNoVol: ApiExtended = { ...postPrint, volume: undefined };
		delete prevNoVol.volume;
		const merged = mergeExtendedPrint(prevNoVol, sseNextMinute);
		expect(merged).toEqual(sseNextMinute);
		expect('volume' in merged).toBe(false);
	});

	it('handles same-minute SSE-vs-REST precedence without clobbering live 4s SSE prints', () => {
		const liveSse: ApiExtended = {
			symbol: 'NVDA',
			session: 'post',
			px: 141.9,
			change: 1.9,
			pct: 1.36,
			tradedAt: T0,
			refreshMs: 4_000,
			at: T0 + 20_000
		};
		const cachedRest: ApiExtended = {
			symbol: 'NVDA',
			session: 'post',
			px: 141.4,
			change: 1.4,
			pct: 1.0,
			volume: 1_500_000,
			tradedAt: T0,
			refreshMs: 60_000,
			at: T0 + 25_000 // within liveSse.at + 60_000
		};

		// Slower cached REST must NOT clobber live 4s SSE in the same minute, but attaches volume
		const kept = mergeExtendedPrint(liveSse, cachedRest);
		expect(kept).toEqual({
			...liveSse,
			volume: 1_500_000
		});

		// If liveSse already had volume, keeps liveSse untouched
		const liveSseWithVol: ApiExtended = { ...liveSse, volume: 1_600_000 };
		expect(mergeExtendedPrint(liveSseWithVol, cachedRest)).toBe(liveSseWithVol);

		// Once next.at > prev.at + next.refreshMs (SSE went stale), fresh REST wins
		const freshRestAfterStale: ApiExtended = {
			...cachedRest,
			at: liveSse.at + cachedRest.refreshMs! + 1
		};
		expect(mergeExtendedPrint(liveSse, freshRestAfterStale)).toEqual(freshRestAfterStale);

		// Reverse direction: faster 4s SSE arriving after slower 60s REST in the same minute wins and keeps REST volume
		const sseAfterRest: ApiExtended = {
			...liveSse,
			at: cachedRest.at + 4_000
		};
		expect(mergeExtendedPrint(cachedRest, sseAfterRest)).toEqual({
			...sseAfterRest,
			volume: cachedRest.volume
		});

		// Multiple 4s SSE ticks inside the same minute advance monotonically and preserve volume
		const nextSseTick: ApiExtended = {
			...liveSse,
			px: 142.05,
			change: 2.05,
			pct: 1.46,
			at: liveSse.at + 4_000
		};
		expect(mergeExtendedPrint(kept, nextSseTick)).toEqual({
			...nextSseTick,
			volume: 1_500_000
		});

		// Out-of-order older `at` in the same minute does not overwrite prev
		const olderAtSameMinute: ApiExtended = {
			...liveSse,
			px: 141.1,
			at: liveSse.at - 4_000
		};
		expect(mergeExtendedPrint(liveSse, olderAtSameMinute)).toBe(liveSse);
	});
});
