import { describe, expect, it } from 'vitest';
import { feedSentence } from '$lib/domain/congressFeed';
import { memberStats } from '$lib/domain/congressMember';
import { summarise } from '$lib/domain/earnings';
import { buildGraph } from '$lib/domain/incomeFlow';
import {
	SAMPLE_EARNINGS,
	SAMPLE_INCOME,
	SAMPLE_MACRO,
	SAMPLE_NEXT_EARNINGS,
	SAMPLE_NOTES,
	SAMPLE_OWNERSHIP,
	SAMPLE_POLITICIAN,
	SAMPLE_POLITICIANS,
	SAMPLE_SYMBOL,
	sampleBars
} from './samples';

/** Every `YYYY-MM-DD` anywhere in a value. */
function datesIn(value: unknown): string[] {
	return JSON.stringify(value).match(/\d{4}-\d{2}-\d{2}/g) ?? [];
}

describe('the Plus sample', () => {
	it('is the same on every call — no randomness, no clock', () => {
		expect(sampleBars()).toEqual(sampleBars());
		expect(sampleBars().length).toBeGreaterThan(200);
	});

	it('keeps every date in the sample years, never this calendar', () => {
		const all = [
			SAMPLE_EARNINGS,
			SAMPLE_NEXT_EARNINGS,
			SAMPLE_INCOME,
			SAMPLE_OWNERSHIP,
			SAMPLE_NOTES,
			SAMPLE_MACRO,
			SAMPLE_POLITICIANS,
			SAMPLE_POLITICIAN,
			sampleBars()
		].flatMap(datesIn);
		expect(all.length).toBeGreaterThan(50);
		for (const d of all) expect(d.slice(0, 4), d).toMatch(/^(2029|2030|2031)$/);
		for (const n of SAMPLE_NOTES) expect(new Date(n.writtenAt).getUTCFullYear()).toBe(2030);
	});

	it('names one fictional ticker, and no other', () => {
		const symbols = [
			SAMPLE_EARNINGS.symbol,
			SAMPLE_INCOME.symbol,
			SAMPLE_OWNERSHIP.symbol,
			...SAMPLE_POLITICIANS.trades.map((t) => t.symbol),
			...SAMPLE_POLITICIAN.trades.map((t) => t.symbol),
			...(SAMPLE_POLITICIAN.holdings?.assets ?? []).map((a) => a.symbol)
		].filter(Boolean);
		expect(new Set(symbols)).toEqual(new Set([SAMPLE_SYMBOL]));
	});

	it('gives members IDs no bioguide ID has', () => {
		for (const id of Object.keys(SAMPLE_POLITICIANS.members)) expect(id).toMatch(/^X\d{6}$/);
		expect(SAMPLE_POLITICIAN.member.id).toMatch(/^X\d{6}$/);
	});

	it('draws four measured prints on the Earnings tab', () => {
		const s = summarise(SAMPLE_SYMBOL, SAMPLE_EARNINGS.prints, sampleBars(), SAMPLE_NEXT_EARNINGS.hour);
		expect(s.quarters).toBe(4);
		for (const row of s.rows) {
			expect(row.slot.from).toBe('schedule');
			for (const v of Object.values(row.reaction)) expect(v).toBeTypeOf('number');
		}
		// The newest print gapped up, the March quarter down: the cards tell two stories.
		expect(s.rows[0].reaction.gap).toBeGreaterThan(0);
		expect(s.rows[2].reaction.gap).toBeLessThan(0);
	});

	it('draws a flow that balances, with its segments', () => {
		const flow = buildGraph(SAMPLE_INCOME.statement!, SAMPLE_INCOME.segments);
		expect(flow.refused).toBeUndefined();
		expect(flow.graph?.nodes.some((n) => n.id === 'net')).toBe(true);
		expect(flow.graph?.nodes.filter((n) => n.derived)).toEqual([]);
	});

	it('reads as a feed and a member page', () => {
		const sentence = feedSentence(SAMPLE_POLITICIANS);
		expect(sentence).toMatch(/Avery Example|trades/);
		const stats = memberStats(SAMPLE_POLITICIAN.trades, SAMPLE_POLITICIAN.filings);
		expect(stats.trades).toBe(SAMPLE_POLITICIAN.trades.length);
		expect(stats.lastTraded).toMatch(/^2030-/);
	});
});
