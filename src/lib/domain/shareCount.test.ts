import { describe, expect, it } from 'vitest';
import { latestPeriodic, shareCountFor, type CoverFact } from './shareCount';

const count = (value: number, date: string, cls?: string): CoverFact => ({
	concept: 'EntityCommonStockSharesOutstanding',
	value: String(value),
	date,
	...(cls ? { class: cls } : {})
});
const symbol = (value: string, cls?: string): CoverFact => ({
	concept: 'TradingSymbol',
	value,
	date: '2026-09-30',
	...(cls ? { class: cls } : {})
});
const title = (value: string, cls?: string): CoverFact => ({
	concept: 'Security12bTitle',
	value,
	date: '2026-09-30',
	...(cls ? { class: cls } : {})
});

const A = 'us-gaap:CommonClassAMember';
const B = 'us-gaap:CommonClassBMember';
const C = 'goog:CapitalClassCMember';

describe('shareCountFor', () => {
	it('takes a single-class filer’s one unbroken figure', () => {
		const cover = [symbol('AAPL'), title('Common Stock, $0.00001 par value per share'), count(14_532_182_000, '2026-10-23')];
		expect(shareCountFor('AAPL', cover)).toEqual({ count: { shares: 14_532_182_000, asOf: '2026-10-23' } });
	});

	// Alphabet, 10-Q for September 2026: three classes, two listed.
	const alphabet = [
		symbol('GOOGL', A),
		title('Class A Common Stock, $0.001 par value', A),
		symbol('GOOG', C),
		title('Class C Capital Stock, $0.001 par value', C),
		symbol('GOOGM', 'goog:SeriesAMandatoryConvertiblePreferredMember'),
		count(5_888_000_000, '2026-10-21', A),
		count(827_000_000, '2026-10-21', B),
		count(5_579_000_000, '2026-10-21', C)
	];

	it('ties each listed symbol of a multi-class filer to its own class', () => {
		expect(shareCountFor('GOOGL', alphabet).count).toEqual({ shares: 5_888_000_000, asOf: '2026-10-21', class: A });
		expect(shareCountFor('GOOG', alphabet).count).toEqual({ shares: 5_579_000_000, asOf: '2026-10-21', class: C });
	});

	it('gives a symbol the cover does not tie to a counted class nothing — never a sum', () => {
		expect(shareCountFor('GOOGM', alphabet)).toEqual({ absent: 'no-class' });
	});

	// Rivian: one listed class, its symbol unbroken, the class only in the title.
	const rivian = [
		symbol('RIVN'),
		title('Class A common stock, $0.001 par value per share'),
		count(1_455_696_138, '2026-10-20', A),
		count(3_912_500, '2026-10-20', B)
	];

	it('ties a lone listed class to its count by the class letter in its title', () => {
		expect(shareCountFor('RIVN', rivian).count).toEqual({ shares: 1_455_696_138, asOf: '2026-10-20', class: A });
	});

	it('refuses to choose when the title names no single class', () => {
		const vague = rivian.map((f) => (f.concept === 'Security12bTitle' ? title('Common stock') : f));
		expect(shareCountFor('RIVN', vague)).toEqual({ absent: 'no-class' });
	});

	it('takes the only class on the cover when the filer breaks one class down by habit', () => {
		const cover = [symbol('XYZ'), title('Common stock'), count(42_000_000, '2026-10-30', 'us-gaap:CommonStockMember')];
		expect(shareCountFor('XYZ', cover).count?.shares).toBe(42_000_000);
	});

	it('matches share-class spellings: BRK.B on the cover, BRK-B in the map', () => {
		const cover = [symbol('BRK.A', A), symbol('BRK.B', B), count(560_000, '2026-10-20', A), count(1_300_000_000, '2026-10-20', B)];
		expect(shareCountFor('BRK-B', cover).count?.shares).toBe(1_300_000_000);
	});

	it('reads the newest date when an older count rides along', () => {
		const cover = [count(1_000, '2026-07-20'), count(990, '2026-10-20')];
		expect(shareCountFor('X', cover).count).toEqual({ shares: 990, asOf: '2026-10-20' });
	});

	it('is absent for a cover with no count, or only unusable ones', () => {
		expect(shareCountFor('SPY', [symbol('SPY')])).toEqual({ absent: 'no-figure' });
		expect(shareCountFor('X', [count(0, '2026-10-20'), { ...count(1, '2026-10-20'), value: 'n/a' }])).toEqual({
			absent: 'no-figure'
		});
	});
});

describe('latestPeriodic', () => {
	it('takes the newest 10-Q or 10-K, past amendments, 8-Ks and 20-Fs', () => {
		expect(
			latestPeriodic([
				{ accession: 'a', form: '8-K', filed: '2026-11-02' },
				{ accession: 'b', form: '10-K/A', filed: '2026-11-01' },
				{ accession: 'c', form: '10-Q', filed: '2026-10-29' },
				{ accession: 'd', form: '20-F', filed: '2026-10-30' },
				{ accession: 'e', form: '10-K', filed: '2026-02-20' }
			])
		).toEqual({ accession: 'c', form: '10-Q', filed: '2026-10-29' });
	});

	it('is absent for a filer with no periodic report — a fund', () => {
		expect(latestPeriodic([{ accession: 'a', form: 'N-CSR', filed: '2026-10-01' }])).toBeUndefined();
	});
});
