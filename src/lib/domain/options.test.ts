import { describe, expect, it } from 'vitest';
import type { ApiChain, ApiChainRow } from '$lib/data/api';
import {
	barShare,
	chainFootnote,
	chainView,
	expiryRow,
	inMove,
	laterLabel,
	moveRange,
	moveTrack,
	oiSplit
} from './options';

const row = (strike: number, over: Partial<ApiChainRow> = {}): ApiChainRow => ({
	strike,
	...over
});

const chain = (over: Partial<ApiChain> = {}): ApiChain => ({
	symbol: 'AAPL',
	spot: 355.4,
	expiries: [
		{ date: '2026-11-16', dte: 0 },
		{ date: '2029-01-19', dte: 795 }
	],
	expiry: '2026-11-16',
	dte: 0,
	rows: [335, 345, 352.5, 355, 357.5, 365, 375].map((k) => row(k)),
	straddle: 2.89,
	straddleStrike: 355,
	maxPain: 355,
	totalCallOI: 18442,
	totalPutOI: 20099,
	at: 0,
	...over
});

describe('barShare', () => {
	it('scales against the largest', () => {
		expect(barShare(50, 200)).toBe(0.25);
		expect(barShare(200, 200)).toBe(1);
	});

	it('draws no bar, and no NaN, when the expiry has no open interest', () => {
		expect(barShare(0, 0)).toBe(0);
		expect(barShare(10, 0)).toBe(0);
		expect(Number.isNaN(barShare(0, 0))).toBe(false);
	});

	it('draws nothing for an absent, negative or non-finite count, and never past full', () => {
		expect(barShare(undefined, 100)).toBe(0);
		expect(barShare(-5, 100)).toBe(0);
		expect(barShare(Number.NaN, 100)).toBe(0);
		expect(barShare(300, 100)).toBe(1);
	});
});

describe('spot ± the straddle', () => {
	it('is spot either side', () => {
		const r = moveRange(355.4, 2.89)!;
		expect(r.lo).toBeCloseTo(352.51);
		expect(r.hi).toBeCloseTo(358.29);
	});

	it('is absent without a straddle or without spot', () => {
		expect(moveRange(355.4, undefined)).toBeUndefined();
		expect(moveRange(undefined, 2.89)).toBeUndefined();
		expect(moveRange(355.4, Number.NaN)).toBeUndefined();
		expect(moveRange(355.4, -1)).toBeUndefined();
	});

	it('brackets the strikes inside it, ends included', () => {
		const r = { lo: 352.5, hi: 357.5 };
		expect([350, 352.5, 355, 357.5, 360].map((k) => inMove(k, r))).toEqual([
			false,
			true,
			true,
			true,
			false
		]);
		expect(inMove(355, undefined)).toBe(false);
	});

	it('sits on a track spanning the listed strikes', () => {
		const t = moveTrack([335, 355, 375], 355.4, moveRange(355.4, 2.89))!;
		expect(t.from).toBe(335);
		expect(t.to).toBe(375);
		expect(t.left).toBeCloseTo(0.438, 3);
		expect(t.width).toBeCloseTo(0.1445, 3);
		expect(t.spot).toBeCloseTo(0.51, 3);
	});

	it('is clamped to the track when wider than the strikes', () => {
		const t = moveTrack([340, 370], 355, { lo: 250, hi: 460 })!;
		expect(t.left).toBe(0);
		expect(t.width).toBe(1);
	});

	it('has no track without a move or without two strikes', () => {
		expect(moveTrack([335, 375], 355, undefined)).toBeUndefined();
		expect(moveTrack([355], 355, { lo: 350, hi: 360 })).toBeUndefined();
		expect(moveTrack([355, 355], 355, { lo: 350, hi: 360 })).toBeUndefined();
	});
});

describe('oiSplit', () => {
	it('is each side’s share', () => {
		const s = oiSplit(18442, 20099)!;
		expect(s.call + s.put).toBeCloseTo(1);
		expect(s.call).toBeCloseTo(18442 / 38541);
	});

	it('is absent with no open interest, rather than dividing by zero', () => {
		expect(oiSplit(0, 0)).toBeUndefined();
	});
});

describe('expiryRow', () => {
	const dates = Array.from({ length: 10 }, (_, i) => ({ date: `2027-01-${String(i + 1).padStart(2, '0')}` }));
	const widths = dates.map(() => 60);

	it('draws every expiry, and no menu, when they all fit', () => {
		const r = expiryRow(dates, dates[0].date, widths, 10 * 60 + 9 * 4, 4, 120);
		expect(r.shown).toHaveLength(10);
		expect(r.later).toHaveLength(0);
	});

	it('draws the nearest that fit beside the menu, the rest behind it', () => {
		// 400 - 120 - 4 = 276 of budget: four chips at 64.
		const r = expiryRow(dates, dates[0].date, widths, 400, 4, 120);
		expect(r.shown.map((d) => d.date)).toEqual(dates.slice(0, 4).map((d) => d.date));
		expect(r.later).toHaveLength(6);
	});

	it('always draws the chosen expiry, in its place in the order', () => {
		const r = expiryRow(dates, dates[8].date, widths, 400, 4, 120);
		expect(r.shown.map((d) => d.date)).toEqual([dates[0], dates[1], dates[2], dates[8]].map((d) => d.date));
		expect(r.later.map((d) => d.date)).not.toContain(dates[8].date);
		expect(r.later).toHaveLength(6);
	});

	it('draws the chosen one even when nothing else fits', () => {
		const r = expiryRow(dates, dates[5].date, widths, 150, 4, 120);
		expect(r.shown.map((d) => d.date)).toEqual([dates[5].date]);
		expect(r.later).toHaveLength(9);
	});

	it('names how many are behind the menu and how far they run', () => {
		expect(laterLabel([{ date: '2027-02-19' }, { date: '2029-01-19' }])).toBe('2 later, to Jan 2029');
		expect(laterLabel([])).toBe('');
	});
});

describe('chainFootnote', () => {
	it('names every mark that is drawn', () => {
		expect(chainFootnote({ bars: true, bracket: true, diamond: true })).toBe(
			'Shaded cells are in the money. The bars behind volume and open interest are each drawn ' +
				'against the largest in this expiry. The bracket on the strike column is spot ± the ' +
				'at-the-money straddle, and the diamond marks max pain.'
		);
	});

	it('says nothing of shading when there is no spot to be in the money against', () => {
		expect(chainFootnote({ bars: false, bracket: false, diamond: true }, false)).toBe(
			'The diamond on the strike column marks max pain.'
		);
	});

	it('leaves out a mark that is not drawn', () => {
		expect(chainFootnote({ bars: false, bracket: false, diamond: true })).toBe(
			'Shaded cells are in the money. The diamond on the strike column marks max pain.'
		);
		expect(chainFootnote({ bars: false, bracket: false, diamond: false })).toBe(
			'Shaded cells are in the money.'
		);
	});
});

describe('chainView', () => {
	it('marks the bracket and the max-pain diamond per row', () => {
		const v = chainView(chain())!;
		// 352.51 – 358.29: 352.5 is a cent outside it, as on the board.
		expect(v.marks.map((m) => m.inMove)).toEqual([false, false, false, true, true, false, false]);
		expect(v.marks.map((m) => m.maxPain)).toEqual([false, false, false, true, false, false, false]);
		expect(v.trackLabel).toBe(
			'Spot plus or minus the straddle, 352.51 to 358.29, on the listed strikes from 335.0 to 375.0, ' +
				'with the spot at 355.40'
		);
		expect(v.straddle).toBe('2.89');
		expect(v.straddlePct).toBe('0.8% of spot');
		expect(v.straddleAt).toBe('355.0 strike');
		expect([v.straddleLo, v.straddleHi]).toEqual(['352.51', '358.29']);
	});

	it('scales volume and open interest separately, and zero when there is none', () => {
		const v = chainView(
			chain({
				rows: [row(350, { callVolume: 40, putOI: 900 }), row(355, { putVolume: 10, callOI: 300 })],
				totalCallOI: 0,
				totalPutOI: 0
			})
		)!;
		expect(v.maxVol).toBe(40);
		expect(v.maxOI).toBe(900);
		expect(v.split).toBeUndefined();

		const empty = chainView(chain({ rows: [row(350), row(355)] }))!;
		expect(empty.maxOI).toBe(0);
		expect(empty.maxVol).toBe(0);
		expect(empty.rows[0].coi).toBeUndefined();
		expect(barShare(empty.rows[0].coi, empty.maxOI)).toBe(0);
	});

	it('draws no bracket and no track without a straddle', () => {
		const v = chainView(chain({ straddle: undefined, straddleStrike: undefined, maxPain: undefined }))!;
		expect(v.marks.every((m) => !m.inMove && !m.maxPain)).toBe(true);
		expect(v.track).toBeUndefined();
		expect(v.trackLabel).toBeUndefined();
		expect([v.straddle, v.straddlePct, v.straddleLo, v.straddleHi]).toEqual(['—', '—', '—', '—']);
		expect(v.straddleAt).toBeUndefined();
	});

	it('draws no spot rule, no bracket and no straddle without spot', () => {
		const v = chainView(chain({ spot: undefined }))!;
		expect(v.S).toBeUndefined();
		expect(v.spotIndex).toBe(-1);
		expect(v.marks.some((m) => m.inMove)).toBe(false);
		expect(v.straddle).toBe('—');
		expect(v.track).toBeUndefined();
	});

	it('says when we read the chain, on the reader\'s clock', () => {
		const at = Date.parse('2026-11-26T01:23:00Z');
		const v = chainView(chain({ at }), { now: at + 60_000, timeZone: 'America/Los_Angeles', locale: 'en-US' })!;
		expect(v.provenance).toBe('Nasdaq · read 5:23 PM PST');
		const tokyo = chainView(chain({ at }), { now: at, timeZone: 'Asia/Tokyo', locale: 'en-US' })!;
		expect(tokyo.provenance).toBe('Nasdaq · read 10:23 AM GMT+9');
	});

	it('prints max pain as its strike is printed, never rounded off it (352.5, not 353)', () => {
		expect(chainView(chain({ maxPain: 352.5 }))!.maxPain).toBe('352.5');
	});

	it('gives the menu a year', () => {
		expect(chainView(chain())!.expiries[1].long).toBe('Jan 19, 2029');
	});
});
