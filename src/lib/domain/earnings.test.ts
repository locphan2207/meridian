import { describe, expect, it } from 'vitest';

import type { ApiBar, ApiEarningsPrint } from '$lib/data/api';
import {
	alignmentText,
	daysUntil,
	earningsCaveats,
	epsAgainst,
	median,
	reactionFor,
	slotFor,
	summarise,
	surpriseOf,
	verdictFor,
	verdictLean,
	verdictWord,
	type EarningsVerdict
} from './earnings';

/**
 * The earnings layer's pure half.
 *
 * Three themes, and they are the ones the module was written around:
 *
 * **Every window is cumulative from one anchor.** The numbers below are chosen
 * so each window is a round percentage off the *same* close, which is what
 * makes `+1d` a story about the gap rather than a separate return. A regression
 * to independent single-session moves would fail every case in the first block.
 *
 * **The anchor moves with the reporting slot.** A print at the open and a print
 * after the close are the same event a session apart, and measuring both from
 * the reported date would be wrong for one of them. The pair of tests around
 * `2026-01-07` pins that: read as `amc` it anchors where the `bmo` print on the
 * *next* day anchors, and read as `bmo` it anchors a session earlier.
 *
 * **A window that runs off the end is absent, not zero.** Bars are finite, and
 * a print near either edge genuinely has no three-session run-up or no week
 * after it yet.
 */

/*
 * Twelve sessions, priced so the windows land on round numbers.
 *
 * With a print anchored at index 6 (close 121): the run-up is +21% from index
 * 3, the last session in is +10% from index 5, the gap opens +10%, the first
 * session closes −10%, and a week on is +20%.
 */
const CLOSES = [50, 50, 50, 100, 105, 110, 121, 108.9, 100, 100, 100, 145.2];

const bars: ApiBar[] = CLOSES.map((close, i) => ({
	date: `2026-01-${String(i + 1).padStart(2, '0')}`,
	// Only the reaction session's open is ever read, so the rest sit on the
	// close where they cannot quietly satisfy an assertion by accident.
	open: i === 7 ? 133.1 : close,
	high: close,
	low: close,
	close
}));

describe('reactionFor', () => {
	it('measures every window from the anchor close, cumulatively', () => {
		const r = reactionFor(bars, '2026-01-08', 'bmo');

		expect(r.d3Before).toBeCloseTo(21, 10);
		expect(r.d1Before).toBeCloseTo(10, 10);
		expect(r.gap).toBeCloseTo(10, 10);
		expect(r.d1After).toBeCloseTo(-10, 10);
		expect(r.w1After).toBeCloseTo(20, 10);
	});

	it('includes the gap in the first session, rather than measuring past it', () => {
		const r = reactionFor(bars, '2026-01-08', 'bmo');

		// The session opened +10% and closed −10% *from the anchor*. Measured as
		// its own session it would be −18.18%, which is the number this window
		// deliberately does not report.
		expect(r.d1After).toBeCloseTo(-10, 10);
		expect(r.d1After).not.toBeCloseTo(-18.18, 2);
	});

	it('anchors an after-close print on the reported session itself', () => {
		const amc = reactionFor(bars, '2026-01-07', 'amc');
		const bmo = reactionFor(bars, '2026-01-08', 'bmo');

		// The same event, worded two ways: reported after Wednesday's close, or
		// before Thursday's open. Both react on Thursday.
		expect(amc).toEqual(bmo);
	});

	it('anchors a before-open print a session earlier than the same date after close', () => {
		const bmo = reactionFor(bars, '2026-01-07', 'bmo');

		expect(bmo.d3Before).toBeCloseTo(120, 10);
		expect(bmo.d1Before).toBeCloseTo((5 / 105) * 100, 10);
		expect(bmo.gap).toBeCloseTo(10, 10);
		expect(bmo.d1After).toBeCloseTo(10, 10);
		expect(bmo.w1After).toBeCloseTo((-10 / 110) * 100, 10);
	});

	it('reads an empty hour as before the open when the bars carry no volume to tell', () => {
		expect(reactionFor(bars, '2026-01-08', '')).toEqual(reactionFor(bars, '2026-01-08', 'bmo'));
		expect(reactionFor(bars, '2026-01-08')).toEqual(reactionFor(bars, '2026-01-08', 'bmo'));
		expect(slotFor(bars, '2026-01-08')).toEqual({ hour: 'bmo', from: 'unread' });
	});

	it('drops the windows that run off the end of the bars', () => {
		// Anchored at index 8, so there is a run-up but no week after it.
		const r = reactionFor(bars, '2026-01-10', 'bmo');

		expect(r.d3Before).toBeDefined();
		expect(r.gap).toBeDefined();
		expect(r.w1After).toBeUndefined();
	});

	it('drops the run-up when the print is near the start of the window', () => {
		const r = reactionFor(bars, '2026-01-02', 'bmo');

		expect(r.d3Before).toBeUndefined();
		expect(r.d1Before).toBeUndefined();
		expect(r.gap).toBeDefined();
	});

	it('has no reaction at all when the print is newer than the newest bar', () => {
		expect(reactionFor(bars, '2026-02-01', 'bmo')).toEqual({});
	});

	it('has no reaction when the print is the first bar, leaving no anchor', () => {
		expect(reactionFor(bars, '2026-01-01', 'bmo')).toEqual({});
	});

	it('answers empty rather than throwing on no bars', () => {
		expect(reactionFor([], '2026-01-08', 'bmo')).toEqual({});
	});
});

/*
 * Intel's October 2026 print, as `/api/bars/INTC?range=1Y` answered it.
 *
 * Reported after the close on the 29th, with no next report scheduled yet. Read
 * as `bmo` it was the 29th's −2.7% gap and −3.6% session; the tape's answer was
 * the 30th, on three times the volume.
 */
const INTC: ApiBar[] = [
	{ date: '2026-10-26', open: 87.935, high: 92.0872, low: 86.46, close: 90.47, volume: 98744160 },
	{ date: '2026-10-27', open: 92.465, high: 94.98, low: 91.86, close: 93.74, volume: 90523290 },
	{ date: '2026-10-28', open: 95.085, high: 95.68, low: 93, close: 95.53, volume: 82592440 },
	{ date: '2026-10-29', open: 92.965, high: 93.5, low: 90.838, close: 92.07, volume: 134168700 },
	{ date: '2026-10-30', open: 68.36, high: 68.77, low: 63.2001, close: 65.76, volume: 455599400 }
];

/** The same sessions with the two volumes swapped: the shape of a report before the open. */
const BEFORE_OPEN: ApiBar[] = INTC.map((b) =>
	b.date === '2026-10-29'
		? { ...b, volume: 455599400 }
		: b.date === '2026-10-30'
			? { ...b, volume: 134168700 }
			: b
);

describe('slotFor', () => {
	it('reads an after-close print off the busier next session when none is scheduled', () => {
		expect(slotFor(INTC, '2026-10-29')).toEqual({ hour: 'amc', from: 'volume' });
		expect(slotFor(INTC, '2026-10-29', '')).toEqual({ hour: 'amc', from: 'volume' });

		const r = reactionFor(INTC, '2026-10-29');
		expect(r.gap).toBeCloseTo(-25.75, 2);
		expect(r.d1After).toBeCloseTo(-28.58, 2);
		expect(r.d1Before).toBeCloseTo(((92.07 - 95.53) / 95.53) * 100, 10);
	});

	it('reads a before-open print off the busier report day', () => {
		expect(slotFor(BEFORE_OPEN, '2026-10-29')).toEqual({ hour: 'bmo', from: 'volume' });

		const r = reactionFor(BEFORE_OPEN, '2026-10-29');
		expect(r.gap).toBeCloseTo(((92.965 - 95.53) / 95.53) * 100, 10);
		expect(r.d1After).toBeCloseTo(((92.07 - 95.53) / 95.53) * 100, 10);
	});

	it('reads as before the open, rather than blanking the row, while the next session has not traded', () => {
		const thursday = INTC.slice(0, 4);

		expect(slotFor(thursday, '2026-10-29')).toEqual({ hour: 'bmo', from: 'unread' });
		expect(reactionFor(thursday, '2026-10-29').gap).toBeCloseTo(
			((92.965 - 95.53) / 95.53) * 100,
			10
		);
	});

	it('lets a scheduled hour win over the volume', () => {
		expect(slotFor(INTC, '2026-10-29', 'bmo')).toEqual({ hour: 'bmo', from: 'schedule' });
		expect(slotFor(BEFORE_OPEN, '2026-10-29', 'amc')).toEqual({ hour: 'amc', from: 'schedule' });
		expect(reactionFor(INTC, '2026-10-29', 'bmo').gap).toBeCloseTo(-2.685, 3);
	});
});

describe('surpriseOf', () => {
	it('reports the percentage difference from consensus', () => {
		expect(surpriseOf(0.73, 0.81)).toBeCloseTo(10.9589, 3);
	});

	it('reads a smaller loss than feared as a beat', () => {
		// Dividing by the signed estimate would call this −60%: a company that
		// lost half of what analysts expected would be reported as a miss.
		expect(surpriseOf(-0.5, -0.2)).toBeCloseTo(60, 10);
	});

	it('has no percentage to report against a zero consensus', () => {
		expect(surpriseOf(0, 0.05)).toBeUndefined();
	});

	it('is absent when either side is', () => {
		expect(surpriseOf(undefined, 0.81)).toBeUndefined();
		expect(surpriseOf(0.73, undefined)).toBeUndefined();
	});

	it('keeps an exact in-line print as zero rather than absent', () => {
		expect(surpriseOf(0.73, 0.73)).toBe(0);
	});
});

describe('verdictFor', () => {
	const cases: [number | undefined, number | undefined, EarningsVerdict][] = [
		[5, undefined, 'BEAT'],
		[-5, undefined, 'MISS'],
		[0, undefined, 'IN LINE'],
		[5, 3, 'DOUBLE BEAT'],
		[-5, -3, 'DOUBLE MISS'],
		[5, -3, 'MIXED'],
		[-5, 3, 'MIXED'],
		[undefined, 5, 'ABSENT'],
		[undefined, undefined, 'ABSENT']
	];

	it.each(cases)('reads eps %s and revenue %s as %s', (eps, revenue, expected) => {
		expect(verdictFor(eps, revenue)).toBe(expected);
	});
});

describe('median', () => {
	it('takes the middle of an odd count', () => {
		expect(median([3, 1, 2])).toBe(2);
	});

	it('averages the two middle values of an even count', () => {
		expect(median([4, 1, 3, 2])).toBe(2.5);
	});

	it('drops absent values rather than counting them as zero', () => {
		// Three real values; a zero-filled median would answer 1.
		expect(median([undefined, 3, undefined, 1, 2])).toBe(2);
	});

	it('is absent when nothing answered', () => {
		expect(median([])).toBeUndefined();
		expect(median([undefined, undefined])).toBeUndefined();
	});
});

/* ---- Composition -------------------------------------------------------- */

const print = (
	period: string,
	reported: string,
	epsEstimate?: number,
	epsActual?: number
): ApiEarningsPrint => ({ period, reported, epsEstimate, epsActual });

describe('summarise', () => {
	it('carries each row\'s slot, read from volume when none is scheduled', () => {
		const s = summarise('INTC', [print('Sep 2026', '2026-10-29')], INTC);

		expect(s.rows[0].slot).toEqual({ hour: 'amc', from: 'volume' });
		expect(s.rows[0].reaction.gap).toBeCloseTo(-25.75, 2);
	});

	const prints = [
		print('Q4', '2026-01-10', 1, 1.1),
		print('Q3', '2026-01-08', 1, 1.2),
		print('Q2', '2026-01-05', 1, 0.9)
	];

	it('carries one row per print, newest first as it received them', () => {
		const s = summarise('WMT', prints, bars, 'bmo');

		expect(s.quarters).toBe(3);
		expect(s.rows.map((r) => r.period)).toEqual(['Q4', 'Q3', 'Q2']);
	});

	it('tallies beats over the prints that could be judged', () => {
		const s = summarise('WMT', prints, bars, 'bmo');

		expect(s.epsBeats).toEqual({ count: 2, of: 3 });
	});

	it('leaves the double-beat tally absent while no revenue consensus exists', () => {
		const s = summarise('WMT', prints, bars, 'bmo');

		// Every print today has a revenue actual at most, so there is nothing to
		// beat. `0 / 3` would assert that no quarter managed it.
		expect(s.doubleBeats).toBeUndefined();
	});

	it('counts a double beat once a revenue consensus is present', () => {
		const withRevenue: ApiEarningsPrint[] = [
			{ ...print('Q4', '2026-01-10', 1, 1.1), revenueEstimate: 100, revenueActual: 110 }
		];
		const s = summarise('WMT', withRevenue, bars, 'bmo');

		expect(s.doubleBeats).toEqual({ count: 1, of: 1 });
		expect(s.rows[0].verdict).toBe('DOUBLE BEAT');
	});

	it('tallies gaps only over the prints that have one', () => {
		const s = summarise('WMT', prints, bars, 'bmo');

		expect(s.gapUps?.of).toBe(3);
	});

	it('leaves every tally absent when there are no prints', () => {
		const s = summarise('WMT', [], bars, 'bmo');

		expect(s.quarters).toBe(0);
		expect(s.epsBeats).toBeUndefined();
		expect(s.gapUps).toBeUndefined();
		expect(s.median.epsSurprise).toBeUndefined();
		expect(s.sentence).toBe('WMT has no reported quarters on file.');
	});

	it('still reads the accounting when the bars have not landed', () => {
		const s = summarise('WMT', prints, [], 'bmo');

		expect(s.epsBeats).toEqual({ count: 2, of: 3 });
		expect(s.gapUps).toBeUndefined();
		expect(s.rows[0].reaction).toEqual({});
		expect(s.sentence).toContain('beaten on EPS in two of its last three prints');
	});

	it('takes the median over the prints that answered', () => {
		const s = summarise('WMT', prints, bars, 'bmo');

		// Surprises of +10%, +20% and −10%.
		expect(s.median.epsSurprise).toBeCloseTo(10, 10);
	});

	it('names the disagreement when the beats and the tape point apart', () => {
		// Two of three beat, and every gap in this series is downward.
		const down: ApiBar[] = bars.map((b) => ({ ...b, open: b.close * 0.9 }));
		const s = summarise('WMT', prints, down, 'bmo');

		expect(s.sentence).toContain('the tape has still gapped it down');
		expect(s.sentence).toContain('the follow-through, not the beat');
	});

	it('says so plainly when there is no consensus to measure against', () => {
		const s = summarise('WMT', [print('Q4', '2026-01-10')], bars, 'bmo');

		expect(s.sentence).toContain('no consensus to measure them against');
		expect(s.rows[0].verdict).toBe('ABSENT');
	});
});

describe('daysUntil', () => {
	const noon = Date.UTC(2026, 0, 8, 12);

	it('counts whole calendar days ahead', () => {
		expect(daysUntil('2026-01-22', noon)).toBe(14);
		expect(daysUntil('2026-01-09', noon)).toBe(1);
		expect(daysUntil('2026-01-08', noon)).toBe(0);
	});

	it('does not flicker with the time of day', () => {
		// The same answer whether asked first thing or last thing, which a raw
		// instant subtraction would not give.
		expect(daysUntil('2026-01-09', Date.UTC(2026, 0, 8, 1))).toBe(1);
		expect(daysUntil('2026-01-09', Date.UTC(2026, 0, 8, 23))).toBe(1);
	});

	it('goes negative once the date is past', () => {
		expect(daysUntil('2026-01-01', noon)).toBe(-7);
	});

	it('rejects a malformed date rather than guessing', () => {
		expect(daysUntil('', noon)).toBeUndefined();
		expect(daysUntil('2026-13-01', noon)).toBeUndefined();
	});
});

describe('the bar cards’ words', () => {
	it('points a beat up, a miss down, a split level, and draws nothing without a verdict', () => {
		expect(verdictLean('BEAT')).toBe('up');
		expect(verdictLean('DOUBLE BEAT')).toBe('up');
		expect(verdictLean('MISS')).toBe('down');
		expect(verdictLean('DOUBLE MISS')).toBe('down');
		expect(verdictLean('MIXED')).toBe('level');
		expect(verdictLean('IN LINE')).toBe('level');
		expect(verdictLean('ABSENT')).toBeUndefined();
	});

	it('words the verdict in sentence case', () => {
		expect(verdictWord('BEAT')).toBe('Beat');
		expect(verdictWord('DOUBLE MISS')).toBe('Double miss');
		expect(verdictWord('IN LINE')).toBe('In line');
		expect(verdictWord('ABSENT')).toBe('No verdict');
	});

	it('sets the print against its estimate, a dash for a missing side', () => {
		expect(epsAgainst(2.05, 1.98)).toBe('EPS 2.05 vs 1.98 est');
		expect(epsAgainst(-0.12, -0.2)).toBe('EPS −0.12 vs −0.20 est');
		expect(epsAgainst(1.1, undefined)).toBe('EPS 1.10 vs — est');
		expect(epsAgainst(0, 0.05)).toBe('EPS 0.00 vs 0.05 est');
		expect(epsAgainst(undefined, undefined)).toBeUndefined();
	});
});

describe('earningsCaveats', () => {
	it('keeps the four points, one each, the chain pointing at the straddle', () => {
		const list = earningsCaveats(alignmentText(true, false), false);
		expect(list).toEqual([
			'Moves are closing prices around the print, measured from the last close before it. A gap is that close to the next open.',
			'Past reports carry no published session, so the windows are aligned to the busier of the report day and the next session, by volume, since none is scheduled.',
			'No keyless source publishes a revenue consensus, so the next print shows its EPS estimate only.',
			'What the options market charges for a move, the at-the-money straddle, is on the Option chain tab.'
		]);
	});

	it('adds where the report days came from while the surprise table is silent', () => {
		const list = earningsCaveats(alignmentText(false, false), true);
		expect(list).toHaveLength(5);
		expect(list[1]).toBe(
			"Past reports carry no published session, so the windows are aligned to this company's usual one."
		);
		expect(list[2]).toMatch(/^Report days are read off Nasdaq's earnings calendar/);
	});

	it('words the alignment for each way the slot was found', () => {
		expect(alignmentText(true, true)).toMatch(/by volume, since none is scheduled\. A print whose next session/);
		expect(alignmentText(false, true)).toBe(
			'the report day, as for a report before the open, since none is scheduled.'
		);
	});
});
