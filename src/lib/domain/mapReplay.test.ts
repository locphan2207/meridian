import { describe, expect, it } from 'vitest';

import {
	earlyClose,
	formatAt,
	frameIndex,
	frameMinutes,
	frameStamps,
	frameTime,
	isSessionDate,
	memberMoves,
	movesAt,
	parseAt,
	playingSentence,
	previousWeekday,
	replayBasis,
	replayOf,
	replayable,
	sessionChip,
	sessionEntries,
	type ReplaySource
} from './mapReplay';

const full = (fill: (i: number) => number | null) => Array.from({ length: 26 }, (_, i) => fill(i));

const SOURCE: ReplaySource = {
	date: '2026-11-05',
	closeMinute: 960,
	rows: {
		AAPL: full((i) => 100 + i / 10),
		// Nothing until the third bucket, then a quiet bucket mid-session.
		THIN: full((i) => (i < 2 ? null : i === 10 ? null : 50)),
		NOBASE: full(() => 10),
		SHORT: [1, 2, 3]
	},
	bases: {
		AAPL: { previous: 100, close: 103.5 },
		THIN: { previous: 40, close: 52 },
		SHORT: { previous: 1, close: 3 },
		GONE: { previous: 9, close: 9 }
	},
	collectedAt: 1
};

describe('isSessionDate — a malformed date is a 404, never a guess', () => {
	it('takes a real calendar date', () => {
		expect(isSessionDate('2026-11-05')).toBe(true);
		expect(isSessionDate('2028-02-29')).toBe(true);
	});

	it('refuses anything else', () => {
		for (const bad of ['2026-11-5', '2026-13-01', '2026-02-30', '2027-02-29', '20261105', 'today', '2026-11-05x', ''])
			expect(isSessionDate(bad)).toBe(false);
	});
});

describe('frames', () => {
	it('stamps 26 frames from 09:45 to the close, each at its bucket’s end', () => {
		const m = frameMinutes(960);
		expect(m).toHaveLength(26);
		expect(m[0]).toBe(9 * 60 + 45);
		expect(m[25]).toBe(16 * 60);
	});

	it('gives an early close its own 14 frames, 09:45 … 13:00', () => {
		const m = frameMinutes(780);
		expect(m).toHaveLength(14);
		expect(m.at(-1)).toBe(13 * 60);
		expect(earlyClose(frameStamps('2026-11-27', 780))).toBe(true);
		expect(earlyClose(frameStamps('2026-11-05', 960))).toBe(false);
	});

	it('writes each instant with the exchange’s offset, across the clock change', () => {
		expect(frameStamps('2026-11-05', 960)[0]).toBe('2026-11-05T09:45:00-05:00');
		expect(frameStamps('2026-10-30', 960).at(-1)).toBe('2026-10-30T16:00:00-04:00');
	});
});

describe('memberMoves', () => {
	it('measures every frame from the previous close, and the last from the official close', () => {
		const m = memberMoves(SOURCE.rows.AAPL, SOURCE.bases.AAPL, 960)!;
		expect(m[0]).toBe(0);
		expect(m[10]).toBe(1);
		// Not the last bucket's 102.5: the closing auction's 103.5.
		expect(m[25]).toBe(3.5);
	});

	it('is null before the first print, then carries the last print within the session', () => {
		const m = memberMoves(SOURCE.rows.THIN, SOURCE.bases.THIN, 960)!;
		expect(m.slice(0, 3)).toEqual([null, null, 25]);
		expect(m[10]).toBe(25);
		expect(m[25]).toBe(30);
	});

	it('has no moves without a base, or for a row of another width', () => {
		expect(memberMoves(SOURCE.rows.NOBASE, undefined, 960)).toBeUndefined();
		expect(memberMoves(SOURCE.rows.SHORT, SOURCE.bases.SHORT, 960)).toBeUndefined();
		expect(memberMoves(undefined, SOURCE.bases.GONE, 960)).toBeUndefined();
		expect(memberMoves(SOURCE.rows.AAPL, { previous: 0, close: 1 }, 960)).toBeUndefined();
	});

	it('rounds to two places', () => {
		const m = memberMoves(full(() => 100.123), { previous: 99.7, close: 100 }, 960)!;
		expect(m[0]).toBe(0.42);
	});

	it('ends an early close on its own close', () => {
		const m = memberMoves(Array(14).fill(10), { previous: 10, close: 11 }, 780)!;
		expect(m).toHaveLength(14);
		expect(m[13]).toBe(10);
	});
});

describe('replayOf', () => {
	it('counts missing against today’s membership, not the stored rows or gaps', () => {
		const r = replayOf(SOURCE, ['AAPL', 'THIN', 'NOBASE', 'SHORT', 'NEW'], true);
		expect(Object.keys(r.moves)).toEqual(['AAPL', 'THIN']);
		expect(r.missing).toEqual(['NOBASE', 'SHORT', 'NEW']);
		expect(r).toMatchObject({ date: '2026-11-05', durable: true, origin: 'stored', interval: 15, collectedAt: 1 });
		expect(r.frames).toHaveLength(26);
	});

	it('leaves out a name dropped from the index since, whatever was stored for it', () => {
		expect(replayOf(SOURCE, ['AAPL'], false).moves).not.toHaveProperty('THIN');
	});
});

describe('sessionEntries', () => {
	const s = (date: string, bases = SOURCE.bases, closeMinute = 960) => ({ date, closeMinute, bases });

	it('lists replayable sessions newest first and drops those stored without bases', () => {
		const list = sessionEntries([s('2026-11-03'), s('2026-11-05'), s('2026-11-04', {})]);
		expect(list.map((e) => e.date)).toEqual(['2026-11-05', '2026-11-03']);
		expect(replayable({ bases: {} })).toBe(false);
	});

	it('names the previous session only where the list proves it', () => {
		const list = sessionEntries([s('2026-11-02'), s('2026-10-30'), s('2026-10-28')]);
		expect(list[0]).toMatchObject({ date: '2026-11-02', previous: '2026-10-30' });
		// Oct 29 was not collected: the 30th's previous close is not the 28th's.
		expect(list[1].previous).toBeUndefined();
		expect(list[2].previous).toBeUndefined();
	});

	it('states an early close’s frames and close', () => {
		const [e] = sessionEntries([s('2026-11-27', SOURCE.bases, 780)]);
		expect(e).toMatchObject({ frames: 14, closeAt: '2026-11-27T13:00:00-05:00' });
	});

	it('steps back over a weekend', () => {
		expect(previousWeekday('2026-11-02')).toBe('2026-10-30');
		expect(previousWeekday('2026-11-05')).toBe('2026-11-04');
	});
});

describe('the page’s reading', () => {
	const frames = frameStamps('2026-11-05', 960);

	it('carries a frame in the URL as the exchange’s HHMM', () => {
		expect(parseAt('1045')).toBe(645);
		expect(formatAt(645)).toBe('1045');
		expect(formatAt(585)).toBe('0945');
		for (const bad of ['945', '10:45', '2460', 'x', null]) expect(parseAt(bad)).toBeUndefined();
	});

	it('lands on the last frame unless a frame is named', () => {
		expect(frameIndex(frames, undefined)).toBe(25);
		expect(frameIndex(frames, 645)).toBe(4);
		expect(frameIndex(frames, 650)).toBe(25);
		expect(frameIndex([], 645)).toBe(0);
	});

	it('reads a frame’s moves, a missing name as no move', () => {
		const r = replayOf(SOURCE, ['AAPL', 'THIN', 'NEW'], true);
		const at0 = movesAt(r, 0);
		expect(at0('AAPL')).toBe(0);
		expect(at0('THIN')).toBeUndefined();
		expect(at0('NEW')).toBeUndefined();
	});

	it('says the time on the reader’s clock, with the zone, and the close as the close', () => {
		expect(frameTime(frames[4], '2026-11-05', { timeZone: 'America/Los_Angeles' })).toBe('7:45 AM PST');
		expect(frameTime(frames[25], '2026-11-05', { last: true, timeZone: 'America/Los_Angeles' })).toBe(
			'Close · 1:00 PM PST'
		);
		expect(frameTime(frames[25], '2026-11-05', { last: true, early: true, timeZone: 'America/New_York' })).toBe(
			'Early close · 4:00 PM EST'
		);
	});

	it('gives the time the reader’s date when it is another day there, and keeps the session’s', () => {
		expect(frameTime(frames[23], '2026-11-05', { timeZone: 'Asia/Tokyo' })).toBe('5:30 AM GMT+9, Fri, Nov 6');
		expect(sessionChip('2026-11-05')).toBe('Thu, Nov 5');
	});

	it('holds one line while playing, and names the previous close only when it is known', () => {
		expect(playingSentence('2026-11-05')).toBe('Replaying Thu, Nov 5, open to close.');
		expect(replayBasis('2026-11-04')).toBe('the move from the Nov 4 close at each frame');
		expect(replayBasis(undefined)).toBe('the move from the previous close at each frame');
	});
});
