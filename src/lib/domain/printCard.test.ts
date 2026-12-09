import { describe, expect, it } from 'vitest';

import type { ApiBar, ApiEarningsHistory } from '$lib/data/api';
import { summarise } from './earnings';
import { printCard, slotWords } from './printCard';
import { earningsPreview } from './previews';

/** Sessions on consecutive weekdays from `start`. */
function sessions(n: number, start = '2026-06-01'): ApiBar[] {
	const out: ApiBar[] = [];
	const day = new Date(`${start}T00:00:00Z`);
	for (let i = 0; i < n; i++) {
		while (day.getUTCDay() === 0 || day.getUTCDay() === 6) day.setUTCDate(day.getUTCDate() + 1);
		const close = 100 + Math.sin(i / 3) * 5 + i * 0.2;
		out.push({ date: day.toISOString().slice(0, 10), open: close - 0.5, high: close + 1, low: close - 1, close, volume: 1e6 });
		day.setUTCDate(day.getUTCDate() + 1);
	}
	return out;
}

const bars = sessions(160);

const whole = {
	symbol: 'NVDA',
	quarters: 4,
	origin: 'surprise',
	at: 0,
	prints: [
		{ period: 'Oct 2026', reported: bars[140].date, epsEstimate: 1.2, epsActual: 1.3, revenueActual: 57e9 },
		{ period: 'Jul 2026', reported: bars[80].date, epsEstimate: 1, epsActual: 1.05 },
		{ period: 'Apr 2026', reported: bars[20].date, epsEstimate: 0.9, epsActual: 0.8 },
		{ period: 'Jan 2026', reported: '2026-02-25', epsEstimate: 0.8, epsActual: 0.89 }
	]
} as ApiEarningsHistory;

describe('printCard', () => {
	it('is the whole tab’s row for the newest print, figure for figure', () => {
		const card = printCard(earningsPreview(whole), bars, 'amc')!;
		const full = summarise('NVDA', whole.prints, bars, 'amc').rows[0];
		expect(card.row).toEqual(full);
		expect(card.row.reaction.gap).toBeDefined();
		expect(card.row.reaction.w1After).toBeDefined();
	});

	it('locks one tile per withheld print, then the flow', () => {
		expect(printCard(earningsPreview(whole), bars, 'amc')!.locked).toEqual([
			'Print 2',
			'Print 3',
			'Print 4',
			'Income flow'
		]);
		const two = { ...whole, prints: whole.prints.slice(0, 2), quarters: 2 };
		expect(printCard(earningsPreview(two), bars, 'amc')!.locked).toEqual(['Print 2', 'Income flow']);
	});

	it('a name with no print has no card: the empty state, never a lock', () => {
		expect(printCard(earningsPreview({ ...whole, prints: [], quarters: 0 }), bars, 'amc')).toBeUndefined();
	});

	it('says the date, and the slot where it was read', () => {
		const card = printCard(earningsPreview(whole), bars, 'amc')!;
		expect(card.when).toMatch(/^Reported \w{3} \d{2} 2026 · after the close$/);
		expect(card.aligned).toBe("this company's usual one.");
		const unscheduled = printCard(earningsPreview(whole), bars, undefined)!;
		expect(unscheduled.when).toMatch(/^Reported \w{3} \d{2} 2026$/);
	});

	it('the windows still draw before the bars arrive — as absences', () => {
		const card = printCard(earningsPreview(whole), undefined, 'bmo')!;
		expect(card.row.epsSurprise).toBeCloseTo(8.33, 1);
		expect(card.row.reaction.gap).toBeUndefined();
	});
});

describe('slotWords', () => {
	it('names a scheduled slot, and not an inference or a default', () => {
		expect(slotWords({ hour: 'amc', from: 'schedule' })).toBe('after the close');
		expect(slotWords({ hour: 'bmo', from: 'schedule' })).toBe('before the open');
		expect(slotWords({ hour: 'bmo', from: 'volume' })).toBeUndefined();
		expect(slotWords({ hour: 'bmo', from: 'unread' })).toBeUndefined();
	});
});
