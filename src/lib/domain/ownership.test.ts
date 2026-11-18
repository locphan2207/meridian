import { describe, expect, it } from 'vitest';
import {
	changeDirection,
	insiderSentence,
	institutionalSentence,
	isDiscretionary,
	kindOf,
	modalFilingDate,
	netChange,
	staleAgainst,
	titleCase,
	tradeDirection,
	tradeMark,
	type TradeKind,
	type Holder,
	type InsiderTrade
} from './ownership';

const trade = (over: Partial<InsiderTrade> = {}): InsiderTrade => ({
	insider: 'STEVENS MARK A',
	relation: 'Director',
	date: '2026-06-18',
	type: 'Sell',
	kind: 'market-sell',
	shares: 885_000,
	price: 209.7,
	direct: true,
	...over
});

describe('kindOf', () => {
	it('reads the four words the feed actually uses', () => {
		expect(kindOf('Sell')).toBe('market-sell');
		expect(kindOf('Automatic Sell')).toBe('scheduled-sell');
		expect(kindOf('Acquisition (Non Open Market)')).toBe('grant');
		expect(kindOf('Disposition (Non Open Market)')).toBe('disposal');
	});

	it('tests non-open-market before the bare verbs', () => {
		// The trap: "Acquisition (Non Open Market)" contains "acquisition", so a
		// naive buy-check reports a restricted-stock grant as an insider buying.
		expect(kindOf('Acquisition (Non Open Market)')).not.toBe('market-buy');
		expect(kindOf('Disposition (Non Open Market)')).not.toBe('market-sell');
	});

	it('admits it does not recognise a word rather than guessing', () => {
		expect(kindOf('Bona Fide Gift')).toBe('other');
		expect(kindOf('')).toBe('other');
	});

	it('separates the decisions from the timetable', () => {
		expect(isDiscretionary('market-sell')).toBe(true);
		expect(isDiscretionary('market-buy')).toBe(true);
		expect(isDiscretionary('scheduled-sell')).toBe(false);
		expect(isDiscretionary('grant')).toBe(false);
	});
});

describe('insiderSentence', () => {
	it('names the discretionary seller, the prints and the range', () => {
		const trades = [
			trade({ shares: 885_000, price: 209.7 }),
			trade({ shares: 500_000, price: 217.66, date: '2026-06-04' }),
			trade({ shares: 500_000, price: 222.38, date: '2026-06-02' }),
			trade({ insider: 'COXE TENCH', kind: 'scheduled-sell', type: 'Automatic Sell', shares: 500_000, price: undefined })
		];
		expect(insiderSentence('NVDA', trades)).toBe(
			'The selling is discretionary, not just scheduled — Stevens Mark A sold 1.9M shares across 3 open-market prints, between 209.70 and 222.38.'
		);
	});

	it('says so when nothing on file was a decision', () => {
		const trades = [
			trade({ kind: 'grant', type: 'Acquisition (Non Open Market)', shares: 2410, price: undefined }),
			trade({ kind: 'scheduled-sell', type: 'Automatic Sell', shares: 500_000, price: undefined })
		];
		expect(insiderSentence('NVDA', trades)).toBe(
			'Nothing here was a decision — every transaction on file is a grant or a scheduled-plan sale.'
		);
	});

	it('reports both sides when both are present', () => {
		const trades = [
			trade({ insider: 'A PERSON', kind: 'market-buy', shares: 40_000 }),
			trade({ insider: 'B PERSON', kind: 'market-sell', shares: 90_000 })
		];
		expect(insiderSentence('NVDA', trades)).toBe(
			'Open-market trades run both ways — A Person bought 40.0K shares, B Person sold 90.0K.'
		);
	});

	it('has a shape for an empty register', () => {
		expect(insiderSentence('NVDA', [])).toBe('No insider transactions are on file for NVDA.');
	});

	it('drops the price clause when no print carried one', () => {
		const trades = [trade({ price: undefined, shares: 1000 })];
		expect(insiderSentence('NVDA', trades)).toBe(
			'The selling is discretionary, not just scheduled — Stevens Mark A sold 1.0K shares in one open-market print.'
		);
	});
});

describe('titleCase', () => {
	it('unshouts the feed', () => {
		expect(titleCase('COXE TENCH')).toBe('Coxe Tench');
		expect(titleCase('NORA JOHNSON SUZANNE M')).toBe('Nora Johnson Suzanne M');
	});
});

const holder = (over: Partial<Holder> = {}): Holder => ({
	name: 'Blackrock, Inc.',
	filed: '2026-06-30',
	sharesHeld: 1_941_918_386,
	sharesChange: 16_385_212,
	changePct: 0.851,
	...over
});

describe('13F staleness', () => {
	const holders = [
		holder({ name: 'Vanguard Group Inc', filed: '2025-12-31', sharesHeld: 2_266_683_275 }),
		holder(),
		holder({ name: 'Fmr Llc', sharesHeld: 1_026_051_548 }),
		holder({ name: 'State Street Corp', sharesHeld: 1_009_783_437 })
	];

	it('takes the round most of the register filed to, not the newest row', () => {
		expect(modalFilingDate(holders)).toBe('2026-06-30');
	});

	it('marks only the rows reporting an earlier quarter', () => {
		expect(staleAgainst(holders[0], '2026-06-30')).toBe(true);
		expect(staleAgainst(holders[1], '2026-06-30')).toBe(false);
	});

	it('marks nothing when there is no modal date to compare against', () => {
		expect(staleAgainst(holders[0], undefined)).toBe(false);
	});
});

describe('institutionalSentence', () => {
	const summary = {
		institutionalPct: 79.57,
		increasedShares: 679_505_787,
		decreasedShares: 417_707_775
	};

	it('nets the round', () => {
		expect(netChange(summary)).toBe(261_798_012);
	});

	it('names the caveat when the largest holder is behind', () => {
		const holders = [
			holder({ name: 'Vanguard Group Inc', filed: '2025-12-31', sharesHeld: 2_266_683_275 }),
			holder(),
			holder({ name: 'Fmr Llc', sharesHeld: 1_026_051_548 })
		];
		expect(institutionalSentence('NVDA', summary, holders)).toBe(
			'Institutions hold 79.6% of NVDA and added 261.8M shares on net — though the largest holder on the register has not filed for the current quarter.'
		);
	});

	it('counts them instead when the laggard is not the largest', () => {
		const holders = [
			holder({ name: 'Blackrock, Inc.', sharesHeld: 2_000_000_000 }),
			holder({ name: 'Small Fund', filed: '2025-12-31', sharesHeld: 10_000 })
		];
		expect(institutionalSentence('NVDA', summary, holders)).toBe(
			'Institutions hold 79.6% of NVDA and added 261.8M shares on net — though 1 of these holders are still reporting an earlier quarter.'
		);
	});

	it('drops the caveat when the whole register filed to one quarter', () => {
		expect(institutionalSentence('NVDA', summary, [holder(), holder()])).toBe(
			'Institutions hold 79.6% of NVDA and added 261.8M shares on net.'
		);
	});

	it('reports a trimmed round as a trim', () => {
		const trimmed = { institutionalPct: 40, increasedShares: 1000, decreasedShares: 5000 };
		expect(institutionalSentence('X', trimmed, [])).toBe(
			'Institutions hold 40.0% of X and trimmed 4.0K shares on net.'
		);
	});

	it('has a shape for a name nothing has filed on', () => {
		expect(institutionalSentence('X', {}, [])).toBe('No institutional holdings are on file for X.');
	});
});

describe('tradeDirection', () => {
	it('reads a purchase as up and both kinds of sale as down', () => {
		expect(tradeDirection('market-buy')).toBe('up');
		expect(tradeDirection('market-sell')).toBe('down');
		expect(tradeDirection('scheduled-sell')).toBe('down');
	});

	it('gives grants, transfers and unknown words no direction', () => {
		expect(tradeDirection('grant')).toBeUndefined();
		expect(tradeDirection('disposal')).toBeUndefined();
		expect(tradeDirection('other')).toBeUndefined();
	});

	it('follows the classification of an automatic purchase', () => {
		expect(tradeDirection(kindOf('Automatic Buy'))).toBe('up');
		expect(tradeDirection(kindOf('Automatic Sell'))).toBe('down');
		expect(tradeDirection(kindOf('Acquisition (Non Open Market)'))).toBeUndefined();
	});
});

describe('changeDirection', () => {
	it('tones by sign', () => {
		expect(changeDirection(1200)).toBe('up');
		expect(changeDirection(-0.4)).toBe('down');
	});

	it('leaves flat and absent untoned', () => {
		expect(changeDirection(0)).toBeUndefined();
		expect(changeDirection(undefined)).toBeUndefined();
		expect(changeDirection(Number.NaN)).toBeUndefined();
	});
});

describe('tradeMark', () => {
	it('tells a scheduled-plan sale from any other sale by fill, both in the loss colour', () => {
		expect(tradeMark('scheduled-sell')).toEqual({ shape: 'ring', tone: 'loss' });
		expect(tradeMark('market-sell')).toEqual({ shape: 'dot', tone: 'loss' });
	});

	it('draws a buy as a filled dot in the gain colour', () => {
		expect(tradeMark('market-buy')).toEqual({ shape: 'dot', tone: 'gain' });
	});

	it('draws a grant, a transfer and an unrecognised word as a neutral dash', () => {
		for (const kind of ['grant', 'disposal', 'other'] as const) {
			expect(tradeMark(kind)).toEqual({ shape: 'dash', tone: 'neutral' });
		}
	});

	it('agrees with tradeDirection on every kind: a dash is exactly no direction', () => {
		const kinds: TradeKind[] = ['market-buy', 'market-sell', 'scheduled-sell', 'grant', 'disposal', 'other'];
		for (const kind of kinds) {
			const tone = tradeMark(kind).tone;
			const dir = tradeDirection(kind);
			expect(tone).toBe(dir === 'up' ? 'gain' : dir === 'down' ? 'loss' : 'neutral');
		}
	});

	it('fills exactly the discretionary kinds', () => {
		const kinds: TradeKind[] = ['market-buy', 'market-sell', 'scheduled-sell', 'grant', 'disposal', 'other'];
		for (const kind of kinds) expect(tradeMark(kind).shape === 'dot').toBe(isDiscretionary(kind));
	});
});
