import { describe, expect, it } from 'vitest';

import type { ApiChain, ApiCompany, ApiSymbolSocial, ApiTargets } from '$lib/data/api';
import type { SymbolView } from '$lib/data/view';
import { chainView } from './options';
import { clampedLabelLeft, fgToneOf, putCallBand, putCallNote, sentiment, shortNote } from './sentiment';

/**
 * The Reddit half of the Sentiment tab's view model.
 *
 * The rest of `sentiment.ts` predates this file and is covered through the
 * checks and Signal Read; what is new, and what these pin, is the chatter shaping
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
});

/* ---- One rule per figure ------------------------------------------------ */

const withCompany = (company: Partial<ApiCompany>) =>
	sentiment({
		view: { symbol: 'X', company } as SymbolView,
		crowd: undefined,
		fearGreed: undefined,
		social: undefined
	});

const covered = (targets: ApiTargets) => withCompany({ targets });

describe('coverage — the board and the panel read one rule', () => {
	it("counts the buckets when analystCount is 0, and keeps the published word (CRWV)", () => {
		const s = covered({ analystCount: 0, buy: 19, hold: 4, sell: 3, consensus: 'Buy' });
		expect(s.ratingCount).toBe(26);
		expect(s.consensus).toBe('Buy');
	});

	it('derives no word from the buckets (BOSC)', () => {
		const s = covered({ analystCount: 1, buy: 1, hold: 0, sell: 0 });
		expect(s.ratingCount).toBe(1);
		// Not "Strong buy": the upstream has no such bucket to report.
		expect(s.consensus).toBeUndefined();
		expect(s.score).toBe(5);
	});

	it('is uncovered with no counts at all', () => {
		const s = covered({ analystCount: 0, buy: 0, hold: 0, sell: 0, mean: 50 });
		expect(s.ratingCount).toBeUndefined();
		expect(s.consensus).toBeUndefined();
	});
});

describe('putCallNote', () => {
	it('bands on the check\'s thresholds', () => {
		expect(putCallNote(0.5)).toBe('Call-skewed');
		expect(putCallNote(0.75)).toBe('Balanced');
		expect(putCallNote(0.82)).toBe('Balanced');
		expect(putCallNote(1)).toBe('Balanced');
		expect(putCallNote(1.08)).toBe('Hedging heavy');
	});

	it('bands the ratio as printed, so the note agrees with the figure above it', () => {
		// LIN's 821-day expiry: 0.749 prints as "0.75" and must not read call-skewed.
		expect(putCallBand(0.749)).toBe('balanced');
		expect(putCallNote(0.749)).toBe('Balanced');
		expect(putCallNote(0.744)).toBe('Call-skewed');
		expect(putCallNote(1.004)).toBe('Balanced');
		expect(putCallNote(1.006)).toBe('Hedging heavy');
	});

	it('has no word for no ratio', () => {
		expect(putCallNote(undefined)).toBeUndefined();
		expect(putCallNote(Number.NaN)).toBeUndefined();
	});

	it('is the note Signals prints', () => {
		expect(withCompany({ positioning: { putCallOI: 0.82 } as ApiCompany['positioning'] }).pcrNote).toBe(
			'Balanced'
		);
	});
});

describe('the chain strip', () => {
	const chain = (over: Partial<ApiChain> = {}): ApiChain => ({
		symbol: 'AAPL',
		spot: 100,
		expiries: [{ date: '2026-11-20', dte: 30 }],
		expiry: '2026-11-20',
		dte: 30,
		rows: [],
		totalCallOI: 0,
		totalPutOI: 0,
		at: 0,
		...over
	});

	it('bands put/call as Signals does, and has no note under a dash', () => {
		expect(chainView(chain({ putCallOI: 0.82 }))?.pcrNote).toBe('Balanced');
		const none = chainView(chain());
		expect(none?.pcr).toBe('—');
		expect(none?.pcrNote).toBeUndefined();
	});
});

describe("short interest is finviz's: shares, percent of float, days to cover", () => {
	const of = (si: Partial<NonNullable<ApiCompany['shortInterest']>> | undefined) =>
		sentiment({
			view: {
				symbol: 'RIVN',
				pending: false,
				stale: false,
				company: {
					symbol: 'RIVN',
					name: 'Rivian',
					partial: [],
					at: 0,
					shortInterest: si && { shares: 164.1e6, source: 'finviz', asOf: '2026-11-06', ...si }
				}
			} as unknown as SymbolView,
			crowd: undefined,
			fearGreed: undefined,
			social: undefined
		});

	it('shows the shares, the percent of float, days to cover, the matched settlement and the source', () => {
		const s = of({ percentOfFloat: 17.26, floatShares: 950.54e6, daysToCover: 6.53, settlementDate: '2026-10-15' });
		expect(s.shortShares).toBe('164.1M');
		expect(s.shortFloat).toBe('17.26% of float');
		expect(shortNote(s)).toBe('6.5 days to cover · settled Oct 15 · Finviz, Nov 6');
	});

	it('leaves the settlement out when no Nasdaq report matched, and days to cover when finviz printed none', () => {
		expect(shortNote(of({ percentOfFloat: 17.26, daysToCover: 6.53 }))).toBe('6.5 days to cover · Finviz, Nov 6');
		expect(shortNote(of({}))).toBe('Finviz, Nov 6');
	});

	it('is a dash and no note with no finviz row', () => {
		const s = of(undefined);
		expect(shortNote(s)).toBeUndefined();
		expect(s.shortShares).toBeUndefined();
		expect(s.shortFloat).toBeUndefined();
	});
});

describe('clampedLabelLeft', () => {
	it('centres the label directly beneath its tick when inside the track', () => {
		expect(clampedLabelLeft(40, 300, 100)).toBe(70);
		expect(clampedLabelLeft(50, 300, 100)).toBe(100);
	});

	it('clamps to either edge so the label never overflows the track', () => {
		expect(clampedLabelLeft(5, 300, 100)).toBe(0);
		expect(clampedLabelLeft(95, 300, 100)).toBe(200);
	});

	it('returns 0 when the track is unmeasured or narrower than the label', () => {
		expect(clampedLabelLeft(50, 0, 100)).toBe(0);
		expect(clampedLabelLeft(50, 80, 100)).toBe(0);
	});
});

describe('a withheld target (a recent split) is a dash, not "no target"', () => {
	it('flags a withheld target, with nothing to draw', () => {
		const s = covered({ analystCount: 14, buy: 11, hold: 3, sell: 0, consensus: 'Buy', withheld: true });
		expect(s.ptWithheld).toBe(true);
		expect(s.ptAvg).toBeUndefined();
		expect(s.upside).toBeUndefined();
		expect(s.consensus).toBe('Buy');
	});
	it('a name with no target at all is not withheld', () => {
		expect(covered({ analystCount: 14, buy: 11, hold: 3, sell: 0 }).ptWithheld).toBe(false);
	});
	it('a target that is shown is never withheld', () => {
		expect(covered({ analystCount: 14, buy: 11, hold: 3, sell: 0, mean: 120, withheld: true }).ptWithheld).toBe(false);
	});
});

describe('the fear & greed dial speaks the verdict language', () => {
	const tone = (score: number) =>
		sentiment({
			view: undefined,
			crowd: undefined,
			fearGreed: { score, rating: 'x', at: '2026-12-19T00:00:00Z' } as never,
			social: undefined
		}).fgTone;

	it('names tones by stance, not by price', () => {
		expect([80, 70].map(fgToneOf)).toEqual(['bull', 'bull']);
		expect([69, 55].map(fgToneOf)).toEqual(['bullSoft', 'bullSoft']);
		expect([54, 40].map(fgToneOf)).toEqual(['neutral', 'neutral']);
		expect([39, 0].map(fgToneOf)).toEqual(['bear', 'bear']);
	});

	it('reads the same through sentiment(), and an absent score is neutral', () => {
		expect([20, 47, 62, 80].map(tone)).toEqual(['bear', 'neutral', 'bullSoft', 'bull']);
		expect(
			sentiment({ view: undefined, crowd: undefined, fearGreed: undefined, social: undefined }).fgTone
		).toBe('neutral');
	});
});
