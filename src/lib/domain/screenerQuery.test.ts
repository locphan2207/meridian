import { describe, expect, it } from 'vitest';

import type { ApiScreenRow } from '$lib/data/api';
import { NONE } from './format';
import { formatMobileMetric, toRow } from './screenerQuery';

const wire = (over: Partial<ApiScreenRow> = {}): ApiScreenRow => ({
	symbol: 'AAA',
	name: 'A Company',
	sector: 'Technology',
	marketCap: 50e9,
	...over
});

describe('toRow', () => {
	it('keeps an unpriced, unwarmed listing absent rather than zero', () => {
		const row = toRow(wire());
		expect(row.sym).toBe('AAA');
		expect(row.cap).toBe(50e9);
		expect(row.px).toBeUndefined();
		expect(row.pct).toBeUndefined();
		expect(row.rsi).toBeUndefined();
		expect(row.today).toBeUndefined();
		expect(row.beta).toBeUndefined();
		expect(row.rel5d).toBeUndefined();
	});

	it('carries the warmer columns and ranks the consensus', () => {
		const row = toRow(
			wire({
				px: 10,
				pct: 1,
				peTTM: 22.5,
				dividendYield: 1.45,
				beta: 1.12,
				rsi14: 61,
				relative5d: 3.4,
				consensus: 'Buy',
				today: 'UP',
				exchange: 'Nasdaq'
			})
		);
		expect(row.pe).toBe(22.5);
		expect(row.dy).toBe(1.45);
		expect(row.beta).toBe(1.12);
		expect(row.rsi).toBe(61);
		expect(row.rel5d).toBe(3.4);
		expect(row.ci).toBe(0);
		expect(row.today).toBe('UP');
		expect(row.exchange).toBe('Nasdaq');
	});
});

describe('formatMobileMetric (#458)', () => {
	it('formats present hidden metrics with compact labels and desktop-matching values', () => {
		const row = toRow(
			wire({
				marketCap: 4.93e12,
				peTTM: 24.56,
				dividendYield: 0.45,
				rsi14: 28.4,
				beta: 1.234,
				relative5d: -2.15,
				consensus: 'Strong Buy',
				today: 'DOWN',
				exchange: 'NYSE'
			})
		);

		expect(formatMobileMetric(row, 'cap')).toEqual({
			column: 'cap',
			label: 'Mkt cap',
			value: '4.93T',
			absent: false,
			numeric: true
		});
		expect(formatMobileMetric(row, 'rsi')).toEqual({
			column: 'rsi',
			label: 'RSI',
			value: '28',
			absent: false,
			numeric: true
		});
		expect(formatMobileMetric(row, 'pe')).toEqual({
			column: 'pe',
			label: 'P/E',
			value: '24.6',
			absent: false,
			numeric: true
		});
		expect(formatMobileMetric(row, 'dy')).toEqual({
			column: 'dy',
			label: 'Yield',
			value: '0.45%',
			absent: false,
			numeric: true
		});
		expect(formatMobileMetric(row, 'today')).toEqual({
			column: 'today',
			label: 'Today',
			value: 'Down',
			absent: false,
			numeric: false,
			dir: 'down'
		});
		expect(formatMobileMetric(row, 'rel5d')).toEqual({
			column: 'rel5d',
			label: '5D vs SPY',
			value: '−2.15%',
			absent: false,
			numeric: true,
			dir: 'down'
		});
		expect(formatMobileMetric(row, 'cons')).toEqual({
			column: 'cons',
			label: 'Consensus',
			value: 'Strong Buy',
			absent: false,
			numeric: false
		});
		expect(formatMobileMetric(row, 'sector')).toEqual({
			column: 'sector',
			label: 'Sector',
			value: 'Technology',
			absent: false,
			numeric: false
		});
		expect(formatMobileMetric(row, 'exchange')).toEqual({
			column: 'exchange',
			label: 'Exchange',
			value: 'NYSE',
			absent: false,
			numeric: false
		});
	});

	it('renders absent values as an em dash, never zero', () => {
		const row = toRow(wire({ marketCap: undefined, sector: '' }));
		for (const col of ['cap', 'pe', 'dy', 'rsi', 'beta', 'rel5d', 'cons', 'today', 'sector', 'exchange'] as const) {
			const m = formatMobileMetric(row, col);
			expect(m.absent).toBe(true);
			expect(m.value).toBe(NONE);
		}
	});
});
