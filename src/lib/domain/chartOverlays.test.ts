import { describe, expect, it } from 'vitest';

import type { ApiBar, ApiEarningsHistory, ApiEarningsPrint } from '$lib/data/api';
import { earningsPreview } from './previews';
import { checksFor, type CheckInput } from './checks';
import {
	MEAN_DAYS,
	chartPrints,
	drawsOverlays,
	earningsMarks,
	groupMarks,
	meanAt,
	meanChip,
	meanHistory,
	meanSeries,
	earlierLabel,
	notePins,
	pinClock,
	pinHangs,
	pinLabel,
	pointNote,
	priceDomain,
	stackLabel,
	stackPins,
	ticksClearOfTag,
	type PinNote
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

/* ---- Notes on the chart (#319) ----------------------------------------- */

let noteSeq = 0;
/** A note about `about`, written at `writtenAt` (default: that day, 12:00 UTC). */
function note(about: string, extra: Partial<PinNote> = {}): PinNote {
	return {
		id: `n${++noteSeq}`,
		text: 'A view.',
		about,
		writtenAt: Date.parse(`${about}T17:00:00Z`),
		...extra
	};
}

/** One session of minute bars, Eastern 09:30 to 16:00 every `step` minutes (November: UTC−5). */
function minutes(day: string, step = 30): ApiBar[] {
	const out: ApiBar[] = [];
	for (let m = 9 * 60 + 30; m <= 16 * 60; m += step) {
		const at = Date.parse(`${day}T00:00:00Z`) + (m + 5 * 60) * 60_000;
		const close = 350 + m / 100;
		out.push({ date: new Date(at).toISOString(), open: close, high: close, low: close, close });
	}
	return out;
}

describe('notePins: daily ranges', () => {
	// Nov 2 to Nov 27, 2026: weekdays, Thanksgiving (Nov 26) included as a plain session here.
	const month = sessions(wander(20), '2026-11-02');
	const dayAt = (i: number) => month[i].date;

	it('puts a note on its day, at its price', () => {
		const n = note(dayAt(5), { price: 201.5 });
		const { pins, earlier } = notePins([n], month, 'daily', '1M');
		expect(earlier).toBe(0);
		expect(pins).toEqual([{ index: 5, price: 201.5, line: month[5].close, about: dayAt(5), notes: [n] }]);
	});

	it('puts a note with no price on the line', () => {
		const { pins } = notePins([note(dayAt(3))], month, 'daily', '1M');
		expect(pins[0].price).toBe(month[3].close);
	});

	it('puts a note about a day with no session on the next session', () => {
		// Nov 7 2026 is a Saturday; the next session drawn is Monday Nov 9.
		const { pins } = notePins([note('2026-11-07')], month, 'daily', '1M');
		expect(month[pins[0].index].date).toBe('2026-11-09');
	});

	it('stacks two notes on one day into one pin, oldest first, on the line', () => {
		const later = note(dayAt(4), { price: 300, writtenAt: Date.parse(`${dayAt(4)}T20:00:00Z`) });
		const sooner = note(dayAt(4), { price: 290, writtenAt: Date.parse(`${dayAt(4)}T15:00:00Z`) });
		const { pins } = notePins([later, sooner], month, 'daily', '1M');
		expect(pins).toHaveLength(1);
		expect(pins[0].notes.map((n) => n.id)).toEqual([sooner.id, later.id]);
		expect(pins[0].price).toBe(month[4].close);
	});

	it('counts the notes before the window, and draws none after it', () => {
		const notes = [note('2026-10-01'), note('2026-10-30'), note(dayAt(0)), note('2026-12-20')];
		const { pins, earlier } = notePins(notes, month, 'daily', '1M');
		expect(earlier).toBe(2);
		expect(pins.map((p) => p.index)).toEqual([0]);
	});

	it('draws the same note on every range that includes its day', () => {
		const year = sessions(wander(260), '2025-12-01');
		const n = note('2026-11-12');
		for (const range of ['1M', '3M', '6M', '1Y'] as const) {
			const points = chartWindow(year, range);
			const { pins } = notePins([n], points, 'daily', range);
			expect(points[pins[0].index].date).toBe('2026-11-12');
		}
		// `5D`'s five daily closes end on the window's last session; Nov 12 is before them.
		const five = chartWindow(year, '5D');
		expect(notePins([n], five, 'daily', '5D')).toMatchObject({ pins: [], earlier: 1 });
	});

	it('draws nothing with no notes or no points', () => {
		expect(notePins(undefined, month, 'daily', '1M')).toEqual({ pins: [], earlier: 0 });
		expect(notePins([note(dayAt(1))], [], 'daily', '1M')).toEqual({ pins: [], earlier: 0 });
	});
});

describe('notePins: 1D and 5D', () => {
	const day = '2026-11-19';
	const bars = minutes(day);
	/** 11:02 ET on the 19th. */
	const at1102 = Date.parse(`${day}T16:02:00Z`);

	it('puts a note on 1D at the minute it was written', () => {
		const n = note(day, { writtenAt: at1102, price: 352.4 });
		const { pins } = notePins([n], bars, 'intraday', '1D');
		// 11:00 is the last bar at or before 11:02.
		expect(bars[pins[0].index].date).toBe(`${day}T16:00:00.000Z`);
		expect(pins[0].price).toBe(352.4);
	});

	it('leaves a note about the day off 1D when it was written outside the day drawn', () => {
		const evening = note(day, { writtenAt: Date.parse('2026-11-20T03:00:00Z') });
		expect(notePins([evening], bars, 'intraday', '1D')).toEqual({ pins: [], earlier: 0 });
	});

	it('leaves a note about another day off 1D, and counts the older ones as earlier', () => {
		// Written during the 19th's session, but about the 12th: a chart note about a past day.
		const past = note('2026-11-12', { writtenAt: at1102 });
		const before = note(day, { writtenAt: Date.parse(`${day}T13:00:00Z`) }); // 08:00 ET
		const { pins, earlier } = notePins([past, before], bars, 'intraday', '1D');
		expect(pins).toEqual([]);
		expect(earlier).toBe(2);
	});

	it('stacks notes written in one bar on 1D, and keeps others apart', () => {
		const a = note(day, { writtenAt: at1102 });
		const b = note(day, { writtenAt: at1102 + 60_000 });
		const c = note(day, { writtenAt: Date.parse(`${day}T19:45:00Z`) });
		const { pins } = notePins([c, a, b], bars, 'intraday', '1D');
		expect(pins.map((p) => p.notes.length)).toEqual([2, 1]);
	});

	it('puts a note on 5D at its minute, or else on its session’s close', () => {
		const prior = minutes('2026-11-18');
		const five = [...prior, ...bars];
		const written = note(day, { writtenAt: at1102 });
		const fromTab = note('2026-11-18', { writtenAt: Date.parse('2026-11-19T15:00:00Z') });
		const { pins } = notePins([written, fromTab], five, 'intraday', '5D');
		expect(pins.map((p) => five[p.index].date)).toEqual([
			prior[prior.length - 1].date,
			`${day}T16:00:00.000Z`
		]);
	});

	it('takes its clock from the range', () => {
		expect(pinClock('1D', false)).toBe('intraday');
		expect(pinClock('5D', true)).toBe('intraday');
		expect(pinClock('5D', false)).toBe('daily');
		expect(pinClock('1Y', false)).toBe('daily');
	});
});

describe('stackPins', () => {
	const pin = (x: number, about: string, line = 100) => ({
		x,
		index: x,
		price: 101,
		line,
		about,
		notes: [note(about)]
	});

	it('merges pins closer than a press into one stack at the newest, on the line', () => {
		const stacked = stackPins([pin(100, '2026-11-13', 99), pin(90, '2026-11-12'), pin(200, '2026-11-20')], 22);
		expect(stacked.map((p) => [p.x, p.notes.length, p.about, p.price])).toEqual([
			[100, 2, '2026-11-12', 99],
			[200, 1, '2026-11-20', 101]
		]);
		expect(stacked[0].notes.map((n) => n.about)).toEqual(['2026-11-12', '2026-11-13']);
	});
});

describe('pin words', () => {
	it('names a note by its tag and its day', () => {
		expect(pinLabel({ text: 'Holding. #bullish', about: '2026-11-12' })).toBe('Note · #bullish · Nov 12');
		expect(pinLabel({ text: 'No view yet.', about: '2026-11-12' })).toBe('Note · Nov 12');
		// The last tag counts, in any case.
		expect(pinLabel({ text: '#bullish then #BEARISH', about: '2026-11-05' })).toBe('Note · #bearish · Nov 05');
	});

	it('names a stack by its count and its days', () => {
		const a = { text: 'a #bullish', about: '2026-11-12' };
		expect(stackLabel([a])).toBe('Note · #bullish · Nov 12');
		expect(stackLabel([a, { text: 'b', about: '2026-11-12' }])).toBe('2 notes · Nov 12');
		expect(stackLabel([a, { text: 'b', about: '2026-11-14' }])).toBe('2 notes · Nov 12 – Nov 14');
	});

	it('counts the earlier notes', () => {
		expect(earlierLabel(3)).toBe('‹ 3 earlier notes');
		expect(earlierLabel(1)).toBe('‹ 1 earlier note');
	});

	it('hangs a pin below its point only when standing would reach the "E" row', () => {
		expect(pinHangs(80, 34, 26)).toBe(false);
		expect(pinHangs(40, 34, 26)).toBe(true);
	});
});

describe('pointNote', () => {
	it('saves a daily point as that day’s close', () => {
		const bar = { date: '2026-11-19', close: 352.4 };
		expect(pointNote(bar, 'daily', { last: false })).toEqual({ about: '2026-11-19', price: 352.4, basis: 'close' });
		// The last bar carries the live price while the market is open: the header's basis.
		expect(pointNote(bar, 'daily', { last: true, headerBasis: 'live' }).basis).toBe('live');
	});

	it('saves an intraday point as its minute’s price, on New York’s day', () => {
		// 20:30 ET on the 19th is 01:30 UTC on the 20th.
		const post = { date: '2026-11-20T01:30:00Z', close: 351, session: 'post' as const };
		expect(pointNote(post, 'intraday', { last: true, headerBasis: 'close' })).toEqual({
			about: '2026-11-19',
			price: 351,
			basis: 'post'
		});
		const minute = { date: '2026-11-19T16:00:00Z', close: 352 };
		expect(pointNote(minute, 'intraday', { last: false }).basis).toBe('live');
		expect(pointNote(minute, 'intraday', { last: true, headerBasis: 'close' }).basis).toBe('close');
		expect(pointNote(minute, 'intraday', { last: false, sessionEnd: true }).basis).toBe('close');
	});
});

describe('chartPrints: the badges are the same for every reader (#360)', () => {
	const bars = sessions(wander(260), '2025-11-03');
	const whole: ApiEarningsHistory = {
		symbol: 'TEST',
		quarters: 4,
		origin: 'surprise',
		at: 0,
		prints: [
			{ period: 'Sep 2026', reported: bars[255].date, epsEstimate: 2, epsActual: 2.07, revenueActual: 5e10 },
			{ period: 'Jun 2026', reported: bars[192].date, epsEstimate: 1.8, epsActual: 1.7, revenueActual: 4.6e10 },
			{ period: 'Mar 2026', reported: bars[129].date, epsEstimate: 1.5, epsActual: 1.62 },
			{ period: 'Dec 2025', reported: bars[66].date, epsActual: 1.3 }
		]
	} as ApiEarningsHistory;

	it('nothing answered is nothing to badge', () => {
		expect(chartPrints(undefined)).toBeUndefined();
	});

	it('a whole history is its own prints', () => {
		expect(chartPrints(whole)).toBe(whole.prints);
	});

	it('a slice badges the newest print and every earlier one, with the same words', () => {
		const slice = earningsPreview(whole);
		const prints = chartPrints(slice)!;
		expect(prints.map((p) => p.reported).sort()).toEqual(whole.prints.map((p) => p.reported).sort());
		const window = bars.slice(-252);
		const words = (ps: ApiEarningsPrint[]) =>
			earningsMarks(ps, window, bars, 'amc').map((m) => [m.reported, m.finding]);
		expect(words(prints)).toEqual(words(whole.prints));
		expect(words(prints)).toHaveLength(4);
	});

	it('a slice of a name that never reported badges nothing', () => {
		const slice = earningsPreview({ ...whole, prints: [], quarters: 0 });
		expect(chartPrints(slice)).toEqual([]);
	});
});
