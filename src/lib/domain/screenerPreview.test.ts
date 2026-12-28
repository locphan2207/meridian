import { describe, expect, it } from 'vitest';
import type { ApiBar, ApiSignalRead, ApiVerdict } from '$lib/data/api';
import { BAND_COMPACT } from './meterCell';
import {
	formatWeek52Range,
	previewMeterCells,
	previewStance,
	sparklineAria,
	sparklineGeometry,
	verdictLabel
} from './screenerPreview';

const bar = (date: string, close: number): ApiBar => ({
	date,
	open: close,
	high: close,
	low: close,
	close,
	volume: 1000
});

describe('sparklineGeometry', () => {
	it('returns undefined for missing, empty, or single-bar inputs', () => {
		expect(sparklineGeometry(undefined)).toBeUndefined();
		expect(sparklineGeometry([])).toBeUndefined();
		expect(sparklineGeometry([bar('2026-08-01', 100)])).toBeUndefined();
	});

	it('computes upward linePath, closed areaPath, changePct, and extremes', () => {
		const bars = [
			bar('2026-08-01', 100),
			bar('2026-09-01', 110),
			bar('2026-10-01', 120)
		];
		const g = sparklineGeometry(bars, 200, 60, 5)!;
		expect(g).toBeDefined();
		expect(g.dir).toBe('up');
		expect(g.startClose).toBe(100);
		expect(g.endClose).toBe(120);
		expect(g.low).toBe(100);
		expect(g.high).toBe(120);
		expect(g.changePct).toBeCloseTo(20, 5);
		expect(g.fromDate).toBe('2026-08-01');
		expect(g.toDate).toBe('2026-10-01');
		expect(g.baseY).toBe(55);
		expect(g.lastX).toBe(200);
		expect(g.lastY).toBe(5);
		expect(g.linePath).toBe('M0,55 L100,30 L200,5');
		expect(g.areaPath).toBe('M0,55 L100,30 L200,5 L200,60 L0,60 Z');
	});

	it('marks downward moves cleanly and handles negative return', () => {
		const bars = [bar('2026-08-01', 200), bar('2026-10-01', 150)];
		const g = sparklineGeometry(bars, 100, 50, 5)!;
		expect(g.dir).toBe('down');
		expect(g.changePct).toBeCloseTo(-25, 5);
		expect(g.baseY).toBe(5);
		expect(g.lastY).toBe(45);
	});

	it('centers a flat price series vertically without NaN', () => {
		const bars = [bar('2026-08-01', 50), bar('2026-09-01', 50), bar('2026-10-01', 50)];
		const g = sparklineGeometry(bars, 100, 60, 6)!;
		expect(g.dir).toBe('up');
		expect(g.changePct).toBe(0);
		expect(g.baseY).toBe(30);
		expect(g.lastY).toBe(30);
		expect(g.linePath).toBe('M0,30 L50,30 L100,30');
	});

	it('filters out non-finite closes and leaves changePct absent when startClose <= 0', () => {
		const bars = [
			bar('2026-08-01', Number.NaN),
			bar('2026-08-02', 0),
			bar('2026-10-01', 10)
		];
		const g = sparklineGeometry(bars, 100, 40, 4)!;
		expect(g.startClose).toBe(0);
		expect(g.endClose).toBe(10);
		expect(g.changePct).toBeUndefined();
		expect(g.dir).toBe('up');
	});

	it('formats an accessible summary for the sparkline', () => {
		const g = sparklineGeometry([bar('2026-08-01', 100), bar('2026-10-01', 90)])!;
		expect(sparklineAria('NVDA', g)).toBe(
			'3-month price trend for NVDA, −10.00%, low 90.00, high 100.00'
		);
	});
});

describe('previewMeterCells', () => {
	const eleven: ApiVerdict[] = [
		'BULLISH',
		'BULLISH',
		'NEUTRAL',
		'BEARISH',
		'ABSENT',
		'BULLISH',
		'BULLISH',
		'NEUTRAL',
		'BULLISH',
		'BEARISH',
		'ABSENT'
	];

	it('returns an empty array for missing or empty meters', () => {
		expect(previewMeterCells(undefined)).toEqual([]);
		expect(previewMeterCells([])).toEqual([]);
	});

	it('builds 11 named cells with group gaps after indices 4, 6, and 9', () => {
		const cells = previewMeterCells(eleven, BAND_COMPACT);
		expect(cells).toHaveLength(11);
		expect(cells[0]).toMatchObject({
			index: 0,
			label: 'Trend',
			place: 'above',
			gapBefore: 0
		});
		expect(cells[1].gapBefore).toBe(BAND_COMPACT.gap);
		expect(cells[5].gapBefore).toBe(BAND_COMPACT.group);
		expect(cells[7].gapBefore).toBe(BAND_COMPACT.group);
		expect(cells[10].gapBefore).toBe(BAND_COMPACT.group);
		expect(cells[2].place).toBe('on');
		expect(cells[3].place).toBe('below');
		expect(cells[4].place).toBe('hollow');
	});

	it('falls back to ungrouped spacing for non-standard lengths', () => {
		const cells = previewMeterCells(['BULLISH', 'BEARISH'], BAND_COMPACT);
		expect(cells).toHaveLength(2);
		expect(cells[0].name).toBe('Check 1');
		expect(cells[1].gapBefore).toBe(BAND_COMPACT.gap);
	});
});

describe('previewStance', () => {
	const makeRead = (overrides: Partial<ApiSignalRead>): ApiSignalRead => ({
		symbol: 'NVDA',
		meter: Array(11).fill('NEUTRAL'),
		bullish: 0,
		bearish: 0,
		neutral: 11,
		absent: 0,
		stance: 'are neutral',
		partial: [],
		at: 1_700_000_000_000,
		...overrides
	});

	it('returns undefined when read is absent', () => {
		expect(previewStance(undefined)).toBeUndefined();
	});

	it('computes strong bullish step, tally, and scale aria', () => {
		const s = previewStance(
			makeRead({
				bullish: 7,
				bearish: 1,
				neutral: 2,
				absent: 1,
				stance: 'are strongly bullish'
			})
		)!;
		expect(s.answered).toBe(10);
		expect(s.step).toBe(3);
		expect(s.at).toBe(1);
		expect(s.tone).toBe('bull');
		expect(s.basis).toBe('on 10 of 11');
		expect(s.tally.map((t) => t.text)).toEqual([
			'7 bullish',
			'1 bearish',
			'2 neutral',
			'1 no data'
		]);
		expect(s.scaleAria).toContain('strongly bullish');
	});

	it('omits step and scale when all answered checks are neutral', () => {
		const s = previewStance(makeRead({ neutral: 11, stance: 'are neutral' }))!;
		expect(s.step).toBeUndefined();
		expect(s.at).toBeUndefined();
		expect(s.tone).toBe('ink');
		expect(s.basis).toBeUndefined();
	});

	it('reports only no-data count when nothing answered', () => {
		const s = previewStance(
			makeRead({ neutral: 0, absent: 11, stance: 'not yet readable' })
		)!;
		expect(s.answered).toBe(0);
		expect(s.step).toBeUndefined();
		expect(s.tally).toEqual([{ text: '11 no data', tone: 'absent' }]);
		expect(s.basis).toBeUndefined();
	});
});

describe('formatWeek52Range & verdictLabel', () => {
	it('formats valid ranges and returns em dash for absent or inverted bounds', () => {
		expect(formatWeek52Range(86.62, 153.13)).toBe('86.62 – 153.13');
		expect(formatWeek52Range(undefined, 153.13)).toBe('—');
		expect(formatWeek52Range(86.62, undefined)).toBe('—');
		expect(formatWeek52Range(200, 100)).toBe('—');
		expect(formatWeek52Range(Number.NaN, 100)).toBe('—');
	});

	it('maps verdicts to display words', () => {
		expect(verdictLabel('BULLISH')).toBe('Bullish');
		expect(verdictLabel('BEARISH')).toBe('Bearish');
		expect(verdictLabel('NEUTRAL')).toBe('Neutral');
		expect(verdictLabel('ABSENT')).toBe('No data');
	});
});
