import { describe, expect, it } from 'vitest';

import type { ApiSymbolSocial } from '$lib/data/api';
import { sentiment } from './sentiment';

/**
 * The Reddit half of the Sentiment tab's view model.
 *
 * The rest of `sentiment.ts` predates this file and is covered through the
 * checks and The read; what is new, and what these pin, is the chatter shaping
 * — specifically the three places it would be easy to render a claim the data
 * does not support:
 *
 * **A missing tone is not a balanced one.** `score` absent must stay absent all
 * the way to the panel, because 0 on a -1..1 scale is a reading.
 *
 * **An unmentioned name is not a zero.** The counts come back absent and the
 * panel says so in words.
 *
 * **An empty series has four different causes** and the note has to tell them
 * apart — no database, nothing collected, only just started, or real holes.
 */

const HOUR = 3_600_000;
const base = Date.UTC(2026, 7, 16, 14);

const chatter = (over: Partial<ApiSymbolSocial> = {}): ApiSymbolSocial => ({
	symbol: 'NVDA',
	at: base,
	series: [],
	gaps: 0,
	origin: 'stored',
	durable: true,
	...over
});

const shape = (social: ApiSymbolSocial | undefined) =>
	sentiment({ view: undefined, crowd: undefined, fearGreed: undefined, social }).reddit;

describe('reddit chatter — presence', () => {
	it('is empty and not durable when nothing was read at all', () => {
		const r = shape(undefined);

		expect(r.mentions).toBeUndefined();
		expect(r.bars).toEqual([]);
		expect(r.durable).toBe(false);
	});

	it('carries the count and rank for a mentioned name', () => {
		const r = shape(chatter({ mentions: 46, upvotes: 152, rank: 2 }));

		expect(r.mentions).toBe(46);
		expect(r.rank).toBe(2);
	});

	it('leaves the count absent — not zero — for an unmentioned name', () => {
		const r = shape(chatter());

		expect(r.mentions).toBeUndefined();
		expect(r.rank).toBeUndefined();
	});
});

describe('reddit chatter — tone', () => {
	it('labels a score', () => {
		expect(shape(chatter({ score: 0.5, comments: 21 })).scoreLabel).toBe('Bullish');
		expect(shape(chatter({ score: -0.5 })).scoreLabel).toBe('Bearish');
		expect(shape(chatter({ score: 0.2 })).scoreLabel).toBe('Leaning bullish');
	});

	it('labels a score of exactly zero, which is a real reading', () => {
		const r = shape(chatter({ score: 0, comments: 4 }));

		expect(r.score).toBe(0);
		expect(r.scoreLabel).toBe('Balanced');
	});

	it('leaves both absent when no source covered the name', () => {
		const r = shape(chatter({ mentions: 46 }));

		// The distinction the whole feature turns on: no tone is not a balanced
		// tone, and the panel has nothing to draw rather than a centred needle.
		expect(r.score).toBeUndefined();
		expect(r.scoreLabel).toBeUndefined();
	});
});

describe('reddit chatter — the series', () => {
	const series = (counts: number[]) =>
		counts.map((mentions, i) => ({ at: base + i * HOUR, mentions, upvotes: mentions * 2 }));

	it('normalises bars to the series peak', () => {
		const r = shape(chatter({ series: series([5, 10]) }));

		expect(r.bars.map((b) => b.height)).toEqual([50, 100]);
	});

	it('marks the two most recent bars', () => {
		const r = shape(chatter({ series: series([1, 2, 3, 4]) }));

		expect(r.bars.map((b) => b.recent)).toEqual([false, false, true, true]);
	});

	it('labels the window it actually got', () => {
		expect(shape(chatter({ series: series([1, 2, 3]) })).window).toBe('last 2h');
	});

	it('keeps only the trailing fourteen hours', () => {
		const r = shape(chatter({ series: series(Array.from({ length: 40 }, (_, i) => i + 1)) }));

		expect(r.bars).toHaveLength(14);
	});

	it('formats the delta with its sign, which is what carries direction', () => {
		// No tone travels with it: --up/--down are reserved for price moves, and
		// green on a rising mention count would read as bullish when it only
		// means louder.
		expect(shape(chatter({ delta: 42.4 })).delta).toBe('+42%');
		// A real minus sign (U+2212), not a hyphen — `format.ts` sets that, and
		// it is what keeps a negative aligned in a tabular-nums column.
		expect(shape(chatter({ delta: -13 })).delta).toBe('−13%');
	});

	it('has no delta when there is no trend to state', () => {
		expect(shape(chatter()).delta).toBeUndefined();
	});
});

describe('reddit chatter — the history note', () => {
	const series = (n: number) =>
		Array.from({ length: n }, (_, i) => ({ at: base + i * HOUR, mentions: 5, upvotes: 10 }));

	it('says so when the deployment keeps no history', () => {
		expect(shape(chatter({ durable: false })).note).toMatch(/keeps no chatter history/);
	});

	it('distinguishes "nothing collected" from "no database"', () => {
		expect(shape(chatter({ durable: true })).note).toMatch(/No history collected/);
	});

	it('says one hour is not yet a trend', () => {
		expect(shape(chatter({ series: series(1) })).note).toMatch(/History starts here/);
	});

	it('reports gaps rather than letting them draw as quiet hours', () => {
		expect(shape(chatter({ series: series(5), gaps: 2 })).note).toBe(
			'2 hours in this window were not collected.'
		);
	});

	it('says nothing when the series is complete', () => {
		expect(shape(chatter({ series: series(5), gaps: 0 })).note).toBeUndefined();
	});

	it('singularises one missing hour', () => {
		expect(shape(chatter({ series: series(5), gaps: 1 })).note).toMatch(/^1 hour in/);
	});

	it('says a withheld history is withheld, in the server\'s words, not that none was collected', () => {
		const sentence = 'Chatter history is part of Meridian Pro';
		const reddit = shape(chatter({ durable: true, mentions: 178, rank: 3, withheld: sentence }));
		expect(reddit.note).toBe(sentence);
		expect(reddit.mentions).toBe(178);
		expect(reddit.rank).toBe(3);
	});

	it('lets "keeps no history" win over a withheld one — there is nothing to sell', () => {
		expect(
			shape(chatter({ durable: false, withheld: 'Chatter history is part of Meridian Pro' })).note
		).toMatch(/keeps no chatter history/);
	});
});
