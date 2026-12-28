import { describe, expect, it } from 'vitest';
import type { ApiMacro, ApiMacroLocked } from '$lib/data/api';
import { NONE } from './format';
import {
	TAPE_MAX_DURATION_SEC,
	TAPE_MIN_DURATION_SEC,
	macroTapeItems,
	tapeLayout
} from './marketTape';

const lockedAnswer: ApiMacroLocked = {
	today: '2026-12-28',
	next: { start: '2027-01-26', end: '2027-01-27' },
	curve: {
		latest: {
			date: '2026-12-24',
			points: [
				{ tenor: '2Y', months: 24, yield: 4.18 },
				{ tenor: '10Y', months: 120, yield: 4.52 }
			]
		}
	},
	partial: [],
	locked: 'macro'
};

const wholeAnswer: ApiMacro = {
	today: '2026-12-28',
	sentence: '',
	next: {
		start: '2027-01-26',
		end: '2027-01-27',
		projections: false
	},
	meetings: [],
	releases: [],
	projections: [],
	curve: {
		latest: {
			date: '2026-12-24',
			points: [
				{ tenor: '3M', months: 3, yield: 4.35 },
				{ tenor: '2Y', months: 24, yield: 4.18 },
				{ tenor: '10Y', months: 120, yield: 4.52 },
				{ tenor: '30Y', months: 360, yield: 4.71 }
			]
		}
	},
	partial: [],
	at: 1_766_900_000_000
};

describe('macroTapeItems', () => {
	it('marks all three macro items pending with empty values before macro settles', () => {
		const items = macroTapeItems({ answer: undefined, settled: false, error: null });
		expect(items.map((i) => i.id)).toEqual(['10Y', '2Y', 'FOMC']);
		expect(items.every((i) => i.pending && !i.absent && !i.stale && i.value === '')).toBe(true);
		expect(items.every((i) => i.href === '/macro')).toBe(true);
	});

	it('formats 10Y, 2Y par yields and next FOMC date identically for whole and locked answers', () => {
		const whole = macroTapeItems({ answer: wholeAnswer, settled: true, error: null });
		const locked = macroTapeItems({ answer: lockedAnswer, settled: true, error: null });

		expect(whole).toEqual(locked);
		expect(whole.map((i) => [i.label, i.value])).toEqual([
			['10Y', '4.52%'],
			['2Y', '4.18%'],
			['FOMC', 'Jan 27']
		]);
		expect(whole.every((i) => !i.pending && !i.absent && !i.stale)).toBe(true);
		expect(whole[0].title).toContain('curve of');
		expect(whole[2].title).toContain('Jan 27 (in 30 days)');
	});

	it('renders em dashes and never zero when yields or next FOMC are absent', () => {
		const empty: ApiMacroLocked = {
			today: '2026-12-28',
			curve: { latest: { date: '2026-12-24', points: [{ tenor: '5Y', months: 60, yield: 4.3 }] } },
			partial: [],
			locked: 'macro'
		};
		const items = macroTapeItems({ answer: empty, settled: true, error: null });
		expect(items.map((i) => i.value)).toEqual([NONE, NONE, NONE]);
		expect(items.every((i) => i.absent && !i.pending && !i.stale)).toBe(true);
		expect(items.every((i) => !/0/.test(i.value))).toBe(true);
	});

	it('dims only the affected items on partial upstream failures', () => {
		const curveDown: ApiMacroLocked = {
			today: '2026-12-28',
			next: { start: '2027-01-26', end: '2027-01-27' },
			partial: ['treasury/yield-curve'],
			locked: 'macro'
		};
		const items = macroTapeItems({ answer: curveDown, settled: true, error: null });
		expect(items[0]).toMatchObject({ id: '10Y', value: NONE, absent: true, stale: true });
		expect(items[1]).toMatchObject({ id: '2Y', value: NONE, absent: true, stale: true });
		expect(items[2]).toMatchObject({ id: 'FOMC', value: 'Jan 27', absent: false, stale: false });

		const fomcDown: ApiMacroLocked = {
			...lockedAnswer,
			next: undefined,
			partial: ['fed/fomc-calendar']
		};
		const items2 = macroTapeItems({ answer: fomcDown, settled: true, error: null });
		expect(items2[0].stale).toBe(false);
		expect(items2[1].stale).toBe(false);
		expect(items2[2]).toMatchObject({ id: 'FOMC', value: NONE, absent: true, stale: true });
	});

	it('renders em dashes and marks every item stale when /api/macro fails outright', () => {
		const items = macroTapeItems({ answer: undefined, settled: true, error: '502 Bad Gateway' });
		expect(items.map((i) => i.value)).toEqual([NONE, NONE, NONE]);
		expect(items.every((i) => !i.pending && i.absent && i.stale)).toBe(true);
	});

	it('preserves last-known values dimmed as stale when a later refresh errors', () => {
		const items = macroTapeItems({ answer: lockedAnswer, settled: true, error: 'Network error' });
		expect(items.map((i) => i.value)).toEqual(['4.52%', '4.18%', 'Jan 27']);
		expect(items.every((i) => i.stale && !i.absent && !i.pending)).toBe(true);
	});
});

describe('tapeLayout', () => {
	it('stays stationary when the track fits inside the container', () => {
		expect(tapeLayout(560, 720).overflow).toBe(false);
		expect(tapeLayout(560, 560).overflow).toBe(false);
	});

	it('respects half-pixel subpixel slack before enabling marquee', () => {
		expect(tapeLayout(560.4, 560).overflow).toBe(false);
		expect(tapeLayout(560.5, 560).overflow).toBe(false);
		expect(tapeLayout(560.6, 560).overflow).toBe(true);
	});

	it('enables marquee when the track overflows and scales duration proportionally to cycle width', () => {
		const narrow = tapeLayout(600, 480);
		const wider = tapeLayout(900, 480);
		expect(narrow.overflow).toBe(true);
		expect(wider.overflow).toBe(true);
		expect(wider.durationSec).toBeGreaterThan(narrow.durationSec);
		// (600 + 33) / 36 = 17.58 -> 17.6s
		expect(narrow.durationSec).toBe(17.6);
	});

	it('clamps marquee duration within safe minimum and maximum bounds', () => {
		expect(tapeLayout(120, 80).durationSec).toBe(TAPE_MIN_DURATION_SEC);
		expect(tapeLayout(5000, 390).durationSec).toBe(TAPE_MAX_DURATION_SEC);
	});

	it('stays safely stationary on zero or non-finite measurements', () => {
		expect(tapeLayout(0, 400)).toEqual({ overflow: false, durationSec: TAPE_MIN_DURATION_SEC });
		expect(tapeLayout(500, 0)).toEqual({ overflow: false, durationSec: TAPE_MIN_DURATION_SEC });
		expect(tapeLayout(Number.NaN, 400)).toEqual({
			overflow: false,
			durationSec: TAPE_MIN_DURATION_SEC
		});
		expect(tapeLayout(500, Number.POSITIVE_INFINITY)).toEqual({
			overflow: false,
			durationSec: TAPE_MIN_DURATION_SEC
		});
	});
});
