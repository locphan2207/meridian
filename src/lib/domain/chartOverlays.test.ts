import { describe, expect, it } from 'vitest';

import type { ApiBar, ApiEarningsHistory, ApiEarningsPrint } from '$lib/data/api';
import { checksFor, type CheckInput } from './checks';
import {
	MEAN_DAYS,
	drawsOverlays,
	earningsMarks,
	groupMarks,
	meanAt,
	meanChip,
	meanHistory,
	meanSeries,
	priceDomain,
	ticksClearOfTag
} from './chartOverlays';
import { chartWindow } from './chart';
import { NONE } from './format';
import { sma } from './stats';

/** Sessions on consecutive weekdays from `start`, so dates are real and ordered. */
function sessions(closes: number[], start = '2025-01-02'): ApiBar[] {
	const out: ApiBar[] = [];
	const day = new Date(`${start}T00:00:00Z`);
	for (const close of closes) {
		while (day.getUTCDay() === 0 || day.getUTCDay() === 6) day.setUTCDate(day.getUTCDate() + 1);
		out.push({ date: day.toISOString().slice(0, 10), open: close, high: close, low: close, close });
		day.setUTCDate(day.getUTCDate() + 1);
	}
	return out;
}

/** A wandering series with fractional closes, so float order would show. */
const wander = (n: number, from = 180) =>
	Array.from({ length: n }, (_, i) => +(from + i * 0.37 + Math.sin(i / 5) * 6.13).toFixed(2));

const NOTHING: CheckInput = {
	view: undefined,
	daily: undefined,
	positioning: undefined,
	volatility: undefined,
	targets: undefined,
	crowd: undefined,
	ownership: undefined,
	earnings: undefined
};

const boardValue = (daily: ApiBar[], name: string) =>
	checksFor({ ...NOTHING, daily }).find((c) => c.name === name)?.value;

describe('the means are the checks’ means', () => {
	const year = sessions(wander(275));

	it('a chip reads exactly what its board row reads', () => {
		expect(meanChip(year, MEAN_DAYS.mean20)).toBe(boardValue(year, 'Trend · MA20'));
		expect(meanChip(year, MEAN_DAYS.mean200)).toBe(boardValue(year, 'Long trend · MA200'));
	});

	it('the line ends on the chip, to the last bit', () => {
		const closes = year.map((b) => b.close);
		for (const days of [MEAN_DAYS.mean20, MEAN_DAYS.mean200]) {
			const series = meanSeries(meanHistory(year), days);
			expect(series.get(year[year.length - 1].date)).toBe(sma(closes, days));
		}
	});

	it('still ends on the chip when a longer read is spliced in before the checks’ bars', () => {
		const five = sessions(wander(1200, 120), '2021-01-04');
		// The longer read answered later and carries a session the checks' bars do not.
		const later = [...five.filter((b) => b.date < year[0].date), ...year, ...sessions([999], '2026-02-02')];
		const history = meanHistory(year, later);
		expect(history[history.length - 1].date).toBe(year[year.length - 1].date);
		const series = meanSeries(history, 200);
		expect(series.get(year[year.length - 1].date)).toBe(sma(year.map((b) => b.close), 200));
		// And reaches back far enough to draw across the whole year.
		expect(series.get(year[0].date)).toBeDefined();
	});

	it('under twenty (or two hundred) sessions there is no mean: a dash and no line', () => {
		const young = sessions(wander(150));
		expect(meanChip(young, 20)).not.toBe(NONE);
		expect(meanChip(young, 200)).toBe(NONE);
		expect(boardValue(young, 'Long trend · MA200')).toBe(NONE);
		expect(meanSeries(meanHistory(young), 200).size).toBe(0);
		expect(meanChip(undefined, 20)).toBe(NONE);
		expect(meanSeries(meanHistory(sessions(wander(19))), 20).size).toBe(0);
	});

	it('the series starts where it can be seeded, and each value is that session’s mean', () => {
		const bars = sessions([1, 2, 3, 4, 5, 6]);
		const series = meanSeries(meanHistory(bars), 3);
		expect([...series.values()]).toEqual([2, 3, 4, 5]);
		expect(series.has(bars[1].date)).toBe(false);
		expect(meanAt(bars, series)).toEqual([undefined, undefined, 2, 3, 4, 5]);
	});

	it('is drawn on the daily ranges only', () => {
		expect(['1M', '3M', '6M', '1Y', '5Y'].every((r) => drawsOverlays(r as never))).toBe(true);
		expect(drawsOverlays('1D')).toBe(false);
		expect(drawsOverlays('5D')).toBe(false);
	});
});

describe('priceDomain', () => {
	it('pads the closes by 8% of their span', () => {
		expect(priceDomain([100, 200])).toEqual({ lo: 92, hi: 208 });
	});

	it('widens to hold an overlay, and gives back the same span without it', () => {
		const closes = [300, 320, 340];
		const without = priceDomain(closes);
		const withMean = priceDomain(closes, [250, undefined, 260]);
		expect(withMean.lo).toBeLessThan(250);
		expect(withMean.hi).toBeGreaterThan(340);
		expect(priceDomain(closes, [undefined, undefined])).toEqual(without);
	});

	it('ignores a value that is not a number rather than drawing to it', () => {
		expect(priceDomain([10, 20], [NaN, Infinity])).toEqual(priceDomain([10, 20]));
	});

	it('a flat line still has a span, and nothing has a default one', () => {
		expect(priceDomain([50])).toEqual({ lo: 49.5, hi: 50.5 });
		expect(priceDomain([])).toEqual({ lo: 0, hi: 1 });
	});
});

describe('ticksClearOfTag', () => {
	const yOf = (v: number) => 200 - v;

	it('drops only the labels that would touch the tag', () => {
		// The tag at y=100 (price 100); a label within 18px of it touches.
		expect(ticksClearOfTag([60, 85, 100, 115, 140], yOf, 100, 18)).toEqual([60, 140]);
	});

	it('keeps a label exactly at the clearance', () => {
		expect(ticksClearOfTag([82, 118], yOf, 100, 18)).toEqual([82, 118]);
	});
});

describe('earningsMarks', () => {
	const bars = sessions(wander(260), '2025-11-03');
	const print = (reported: string, est = 1, act = 1.1, period = 'Sep 2026'): ApiEarningsPrint => ({
		period,
		reported,
		epsEstimate: est,
		epsActual: act
	});

	it('marks each print inside the window on its own session, oldest first', () => {
		const window = bars.slice(-63);
		const inside = window[30].date;
		const marks = earningsMarks([print(inside), print(bars[10].date)], window, bars, 'amc');
		expect(marks).toHaveLength(1);
		expect(window[marks[0].index].date).toBe(inside);
		expect(marks[0].reported).toBe(inside);
	});

	it('marks a print inside the session-counted window and not one before it', () => {
		const window = chartWindow(bars, '3M');
		const marks = earningsMarks([print(window[5].date), print(bars[bars.length - 66].date)], window, bars, 'amc');
		expect(marks.map((m) => m.reported)).toEqual([window[5].date]);
	});

	it('the four quarters across 3M, 6M and 1Y each sit on their report date', () => {
		const dates = [bars[255].date, bars[192].date, bars[129].date, bars[66].date];
		const prints = dates.map((d) => print(d));
		const spans = { '3M': 63, '6M': 126, '1Y': 252 };
		const expected = { '3M': 1, '6M': 2, '1Y': 4 };
		for (const [range, n] of Object.entries(spans)) {
			const window = bars.slice(-n);
			const marks = earningsMarks(prints, window, bars, undefined);
			expect(marks).toHaveLength(expected[range as keyof typeof expected]);
			for (const m of marks) expect(window[m.index].date).toBe(m.reported);
		}
	});

	it('a print dated to a day with no session sits on the next one', () => {
		const window = bars.slice(-20);
		const saturday = new Date(`${window[5].date}T00:00:00Z`);
		while (saturday.getUTCDay() !== 6) saturday.setUTCDate(saturday.getUTCDate() + 1);
		const iso = saturday.toISOString().slice(0, 10);
		const [m] = earningsMarks([print(iso)], window, bars, undefined);
		expect(window[m.index].date > iso).toBe(true);
		expect(window[m.index - 1].date < iso).toBe(true);
	});

	it('says what the Earnings check says of the newest print', () => {
		const reported = bars[250].date;
		const history: ApiEarningsHistory = {
			symbol: 'TEST',
			prints: [print(reported, 2, 2.07)],
			quarters: 1,
			origin: 'surprise',
			at: 0
		};
		const now = Date.parse(`${bars[bars.length - 1].date}T20:00:00Z`);
		const board = checksFor({ ...NOTHING, daily: bars, earnings: history, now }).find(
			(c) => c.name === 'Earnings'
		);
		const [mark] = earningsMarks(history.prints, bars.slice(-63), bars, undefined);
		expect(mark.finding).toBe(board?.detail);
		expect(mark.finding).toMatch(/^Beat Sep 2026 EPS by 3\.5% · [+−-][\d.]+% on the first session$/);
		expect(mark.label).toMatch(/^Reported [A-Z][a-z]{2} \d{2}$/);
	});

	it('nothing to mark with no prints or no bars', () => {
		expect(earningsMarks(undefined, bars, bars, undefined)).toEqual([]);
		expect(earningsMarks([print(bars[5].date)], [], bars, undefined)).toEqual([]);
	});
});

describe('groupMarks', () => {
	it('groups badges closer than the target, and leaves the rest alone', () => {
		const groups = groupMarks([{ x: 300 }, { x: 10 }, { x: 30 }, { x: 70 }], 24);
		expect(groups.map((g) => g.map((m) => m.x))).toEqual([[10, 30], [70], [300]]);
	});
});
