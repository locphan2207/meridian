import { describe, expect, it } from 'vitest';
import { API, type ApiPriceTick, type ApiSnapshot } from '$lib/data/api';
import type { StreamOptions, Trade } from '$lib/data/provider';
import {
	HIDDEN_DISCONNECT_MS,
	HOT_MAX,
	STREAM_COALESCE_MS,
	STREAM_HEARTBEAT_MS,
	STREAM_HOT_MAX,
	STREAM_REOPEN_DEBOUNCE_MS,
	STREAM_SYMBOLS_MAX,
	applyPriceTick,
	effectiveHotCadenceMs,
	formatSsePing,
	formatSseTicks,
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
