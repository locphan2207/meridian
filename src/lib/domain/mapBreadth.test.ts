import { describe, expect, it } from 'vitest';

import type { ApiOverview } from '$lib/data/api';
import { overlayMoves } from './heat';
import {
	breadthSummary,
	findTileReadout,
	moveTone,
	resolveFocusedSector,
	sectorBreadthItems,
	toggleFocusedSector
} from './mapBreadth';

const OVERVIEW: ApiOverview = {
	status: 'Open',
	unpriced: 0,
	unchanged: 1,
	advancing: 3,
	declining: 2,
	at: 1_760_000_000_000,
	sectors: [
		{
			name: 'Information Technology',
			fund: 'XLK',
			weight: 31.4,
			pct: 1.45,
			names: [
				{
					symbol: 'NVDA',
					name: 'NVIDIA Corp.',
					industry: 'Semiconductors',
					weight: 7.42,
					pct: 2.35,
					marketCap: 3_450_000_000_000
				},
				{
					symbol: 'AAPL',
					name: 'Apple Inc.',
					industry: 'Consumer Electronics',
					weight: 6.81,
					pct: 0.42,
					marketCap: 3_210_000_000_000
				},
				{
					symbol: 'ORCL',
					name: 'Oracle Corp.',
					industry: 'Software',
					weight: 1.25,
					pct: 0,
					marketCap: 420_000_000_000
				}
			]
		},
		{
			name: 'Financials',
			fund: 'XLF',
			weight: 13.8,
			pct: -0.62,
			names: [
				{
					symbol: 'BRK.B',
					name: 'Berkshire Hathaway Inc.',
					industry: '',
					weight: 1.72,
					pct: -0.95,
					marketCap: 980_000_000_000
				},
				{
					symbol: 'JPM',
					name: 'JPMorgan Chase & Co.',
					industry: 'Major Banks',
					weight: 1.58,
					pct: 0.28,
					marketCap: 670_000_000_000
				}
			]
		},
		{
			name: 'Energy',
			fund: 'XLE',
			weight: 3.6,
			pct: -1.84,
			names: [
				{
					symbol: 'XOM',
					name: 'Exxon Mobil Corp.',
					industry: 'Oil & Gas Integrated',
					weight: 1.12,
					pct: -1.84
				}
			]
		}
	]
};

describe('moveTone', () => {
	it('returns up for positive, down for negative, and undefined for flat or absent', () => {
		expect(moveTone(0.01)).toBe('up');
		expect(moveTone(-0.01)).toBe('down');
		expect(moveTone(0)).toBeUndefined();
		expect(moveTone(-0)).toBeUndefined();
		expect(moveTone(-0.001)).toBeUndefined();
		expect(moveTone(0.004)).toBeUndefined();
		expect(moveTone(undefined)).toBeUndefined();
		expect(moveTone(Number.NaN)).toBeUndefined();
	});
});

describe('sectorBreadthItems', () => {
	it('returns empty array when overview is absent or has no sectors', () => {
		expect(sectorBreadthItems(undefined)).toEqual([]);
		expect(sectorBreadthItems({ ...OVERVIEW, sectors: [] })).toEqual([]);
	});

	it('derives sector ETF pills from overview.sectors in weight order with per-sector counts', () => {
		const items = sectorBreadthItems(OVERVIEW);
		expect(items.map((s) => s.fund)).toEqual(['XLK', 'XLF', 'XLE']);
		expect(items[0]).toMatchObject({
			name: 'Information Technology',
			fund: 'XLK',
			pct: 1.45,
			weight: 31.4,
			advancing: 2,
			declining: 0,
			unchanged: 1,
			priced: 3,
			count: 3,
			tone: 'up'
		});
		expect(items[1]).toMatchObject({
			name: 'Financials',
			fund: 'XLF',
			pct: -0.62,
			advancing: 1,
			declining: 1,
			unchanged: 0,
			priced: 2,
			count: 2,
			tone: 'down'
		});
	});

	it('keeps absent sector pct as undefined rather than zero and reports priced = 0', () => {
		const unpriced = overlayMoves(OVERVIEW, () => undefined);
		const [item] = sectorBreadthItems(unpriced);
		expect(item.pct).toBeUndefined();
		expect(item.tone).toBeUndefined();
		expect(item.priced).toBe(0);
	});
});

describe('breadthSummary', () => {
	it('returns empty summary when overview is absent', () => {
		const summary = breadthSummary(undefined);
		expect(summary).toEqual({ total: 0 });
		expect(summary.advancing).toBeUndefined();
		expect(summary.declining).toBeUndefined();
	});

	it('computes advancing/declining counts, advance share, leader and laggard', () => {
		const summary = breadthSummary(OVERVIEW);
		expect(summary.advancing).toBe(3);
		expect(summary.declining).toBe(2);
		expect(summary.unchanged).toBe(1);
		expect(summary.total).toBe(6);
		expect(summary.advanceShare).toBeCloseTo(60, 5);
		expect(summary.leader?.fund).toBe('XLK');
		expect(summary.laggard?.fund).toBe('XLE');
	});

	it('treats fully unpriced overview as absent breadth rather than 0 up / 0 down', () => {
		const allUnpriced = overlayMoves(OVERVIEW, () => undefined);
		const summary = breadthSummary(allUnpriced);
		expect(summary.total).toBe(6);
		expect(summary.unpriced).toBe(6);
		expect(summary.advancing).toBeUndefined();
		expect(summary.declining).toBeUndefined();
		expect(summary.advanceShare).toBeUndefined();
		expect(summary.leader).toBeUndefined();
		expect(summary.laggard).toBeUndefined();
	});

	it('reflects replay frames overlaid via overlayMoves', () => {
		const replayed = overlayMoves(OVERVIEW, (sym) => {
			if (sym === 'XOM') return 3.1;
			if (sym === 'NVDA') return -2.2;
			if (sym === 'AAPL') return -1.1;
			return -0.5;
		});
		const summary = breadthSummary(replayed);
		expect(summary.advancing).toBe(1);
		expect(summary.declining).toBe(5);
		expect(summary.leader?.fund).toBe('XLE');
		expect(summary.laggard?.fund).toBe('XLK');
	});
});

describe('findTileReadout', () => {
	it('returns undefined when overview or symbol is missing or unknown', () => {
		expect(findTileReadout(undefined, 'NVDA')).toBeUndefined();
		expect(findTileReadout(OVERVIEW, undefined)).toBeUndefined();
		expect(findTileReadout(OVERVIEW, 'NOPE')).toBeUndefined();
	});

	it('extracts symbol, Nasdaq industry, sector, move, weight, and market cap', () => {
		const readout = findTileReadout(OVERVIEW, 'NVDA');
		expect(readout).toEqual({
			symbol: 'NVDA',
			company: 'NVIDIA Corp.',
			industryLabel: 'Semiconductors',
			hasNasdaqIndustry: true,
			sector: 'Information Technology',
			sectorFund: 'XLK',
			pct: 2.35,
			tone: 'up',
			weight: 7.42,
			marketCap: 3_450_000_000_000
		});
	});

	it('falls back to company name when Nasdaq industry is blank, and keeps missing marketCap absent', () => {
		const brk = findTileReadout(OVERVIEW, 'BRK.B');
		expect(brk?.industryLabel).toBe('Berkshire Hathaway Inc.');
		expect(brk?.hasNasdaqIndustry).toBe(false);
		expect(brk?.sector).toBe('Financials');
		expect(brk?.sectorFund).toBe('XLF');
		expect(brk?.tone).toBe('down');

		const xom = findTileReadout(OVERVIEW, 'XOM');
		expect(xom?.marketCap).toBeUndefined();
	});

	it('updates move honestly when read against a replayed overview', () => {
		const replayed = overlayMoves(OVERVIEW, (sym) => (sym === 'NVDA' ? -1.75 : undefined));
		const nvda = findTileReadout(replayed, 'NVDA');
		expect(nvda?.pct).toBe(-1.75);
		expect(nvda?.tone).toBe('down');

		const aapl = findTileReadout(replayed, 'AAPL');
		expect(aapl?.pct).toBeUndefined();
		expect(aapl?.tone).toBeUndefined();
	});
});

describe('sector focus helpers', () => {
	it('toggles sector focus on and off cleanly', () => {
		expect(toggleFocusedSector(undefined, 'Information Technology')).toBe('Information Technology');
		expect(toggleFocusedSector('Information Technology', 'Information Technology')).toBeUndefined();
		expect(toggleFocusedSector('Information Technology', 'Financials')).toBe('Financials');
		expect(toggleFocusedSector('Financials', undefined)).toBeUndefined();
	});

	it('clears focused sector if it disappears from the active sector set', () => {
		const sectors = [{ name: 'Information Technology' }, { name: 'Financials' }];
		expect(resolveFocusedSector('Financials', sectors)).toBe('Financials');
		expect(resolveFocusedSector('Energy', sectors)).toBeUndefined();
		expect(resolveFocusedSector(undefined, sectors)).toBeUndefined();
	});
});
