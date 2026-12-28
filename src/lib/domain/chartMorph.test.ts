import { describe, expect, it } from 'vitest';
import {
	DEFAULT_MORPH_SAMPLES,
	MORPH_DURATION_MS,
	buildAreaPath,
	buildLinePath,
	clamp01,
	easeOutCubic,
	lerpPoints,
	normalizeSeriesPair,
	resamplePoints,
	seriesEqual,
	type MorphPoint
} from './chartMorph';

const makeSeries = (n: number, startX = 0, endX = 100, baseY = 50): MorphPoint[] =>
	Array.from({ length: n }, (_, i) => {
		const f = n > 1 ? i / (n - 1) : 0;
		return {
			x: startX + (endX - startX) * f,
			y: baseY + Math.sin(f * Math.PI * 2) * 20
		};
	});

describe('clamp01 & easeOutCubic', () => {
	it('clamps below 0, above 1, and non-finite inputs', () => {
		expect(clamp01(-0.5)).toBe(0);
		expect(clamp01(0)).toBe(0);
		expect(clamp01(0.4)).toBe(0.4);
		expect(clamp01(1)).toBe(1);
		expect(clamp01(2.5)).toBe(1);
		expect(clamp01(Number.NaN)).toBe(0);
		expect(clamp01(Number.POSITIVE_INFINITY)).toBe(0);
		expect(clamp01(Number.NEGATIVE_INFINITY)).toBe(0);
	});

	it('evaluates cubic ease-out monotonically without overshoot', () => {
		expect(easeOutCubic(-1)).toBe(0);
		expect(easeOutCubic(0)).toBe(0);
		expect(easeOutCubic(0.5)).toBeCloseTo(0.875, 6);
		expect(easeOutCubic(1)).toBe(1);
		expect(easeOutCubic(1.5)).toBe(1);

		let prev = -1;
		for (let i = 0; i <= 20; i++) {
			const val = easeOutCubic(i / 20);
			expect(val).toBeGreaterThanOrEqual(prev);
			expect(val).toBeLessThanOrEqual(1);
			prev = val;
		}
	});

	it('exports sane default constants', () => {
		expect(DEFAULT_MORPH_SAMPLES).toBeGreaterThanOrEqual(64);
		expect(MORPH_DURATION_MS).toBe(500);
	});
});

describe('resamplePoints', () => {
	it('handles empty series and invalid counts', () => {
		expect(resamplePoints([], 10)).toEqual([]);
		expect(resamplePoints([{ x: 1, y: 2 }], 0)).toEqual([]);
		expect(resamplePoints([{ x: 1, y: 2 }], -5)).toEqual([]);
		expect(resamplePoints([{ x: 1, y: 2 }], Number.NaN)).toEqual([]);
	});

	it('expands a single-point series to the requested count', () => {
		const resampled = resamplePoints([{ x: 42, y: 84 }], 5);
		expect(resampled).toHaveLength(5);
		for (const p of resampled) {
			expect(p).toEqual({ x: 42, y: 84 });
		}
	});

	it('handles count === 1 by returning the first point', () => {
		expect(resamplePoints([{ x: 10, y: 20 }, { x: 30, y: 40 }], 1)).toEqual([{ x: 10, y: 20 }]);
	});

	it('upsamples 5 points to 250 while preserving endpoints and linearity', () => {
		const five: MorphPoint[] = [
			{ x: 0, y: 100 },
			{ x: 25, y: 75 },
			{ x: 50, y: 50 },
			{ x: 75, y: 25 },
			{ x: 100, y: 0 }
		];
		const up = resamplePoints(five, 250);
		expect(up).toHaveLength(250);
		expect(up[0]).toEqual({ x: 0, y: 100 });
		expect(up[249]).toEqual({ x: 100, y: 0 });
		for (const p of up) {
			expect(p.x + p.y).toBeCloseTo(100, 6);
		}
	});

	it('downsamples 250 points to 12 while preserving exact endpoints', () => {
		const dense = makeSeries(250, 4, 600, 100);
		const down = resamplePoints(dense, 12);
		expect(down).toHaveLength(12);
		expect(down[0].x).toBeCloseTo(dense[0].x, 6);
		expect(down[0].y).toBeCloseTo(dense[0].y, 6);
		expect(down[11].x).toBeCloseTo(dense[249].x, 6);
		expect(down[11].y).toBeCloseTo(dense[249].y, 6);
	});

	it('handles identical endpoints without NaN or division by zero', () => {
		const same: MorphPoint[] = [
			{ x: 50, y: 80 },
			{ x: 50, y: 80 },
			{ x: 50, y: 80 }
		];
		const out = resamplePoints(same, 10);
		expect(out).toHaveLength(10);
		for (const p of out) {
			expect(p).toEqual({ x: 50, y: 80 });
		}
	});
});

describe('normalizeSeriesPair', () => {
	it('returns empty arrays when target is empty or count is invalid', () => {
		expect(normalizeSeriesPair(makeSeries(5), [], 20)).toEqual({ from: [], to: [] });
		expect(normalizeSeriesPair([], [], 20)).toEqual({ from: [], to: [] });
		expect(normalizeSeriesPair(makeSeries(5), makeSeries(10), 0)).toEqual({ from: [], to: [] });
	});

	it('mirrors target when source is empty so initial renders do not jump from origin', () => {
		const target = makeSeries(8, 4, 300, 60);
		const pair = normalizeSeriesPair([], target, 16);
		expect(pair.from).toHaveLength(16);
		expect(pair.to).toHaveLength(16);
		expect(pair.from).toEqual(pair.to);
		// Ensure distinct object references so mutating one cannot corrupt the other.
		expect(pair.from[0]).not.toBe(pair.to[0]);
	});

	it('normalizes unequal series (5 -> 250 and 250 -> 12) to uniform count', () => {
		const upPair = normalizeSeriesPair(makeSeries(5), makeSeries(250), 64);
		expect(upPair.from).toHaveLength(64);
		expect(upPair.to).toHaveLength(64);

		const downPair = normalizeSeriesPair(makeSeries(250), makeSeries(12), 64);
		expect(downPair.from).toHaveLength(64);
		expect(downPair.to).toHaveLength(64);
	});
});

describe('lerpPoints', () => {
	it('handles empty inputs gracefully', () => {
		expect(lerpPoints([], [], 0.5)).toEqual([]);
		expect(lerpPoints(makeSeries(5), [], 0.5)).toEqual([]);
		const target = [{ x: 10, y: 20 }];
		expect(lerpPoints([], target, 0.5)).toEqual(target);
	});

	it('clamps t at 0 and 1 and interpolates linearly at midpoints', () => {
		const from: MorphPoint[] = [
			{ x: 0, y: 100 },
			{ x: 100, y: 100 }
		];
		const to: MorphPoint[] = [
			{ x: 20, y: 0 },
			{ x: 200, y: 40 }
		];

		expect(lerpPoints(from, to, -0.25)).toEqual(from);
		expect(lerpPoints(from, to, 0)).toEqual(from);
		expect(lerpPoints(from, to, 1)).toEqual(to);
		expect(lerpPoints(from, to, 1.75)).toEqual(to);

		const mid = lerpPoints(from, to, 0.5);
		expect(mid).toEqual([
			{ x: 10, y: 50 },
			{ x: 150, y: 70 }
		]);
	});

	it('handles unequal lengths directly without NaN (5 -> 250 and 250 -> 12)', () => {
		const s5 = makeSeries(5, 0, 100, 20);
		const s250 = makeSeries(250, 0, 400, 80);
		const s12 = makeSeries(12, 10, 200, 40);

		const upMid = lerpPoints(s5, s250, 0.5);
		expect(upMid).toHaveLength(250);
		expect(upMid[0].x).toBeCloseTo(0, 6);
		expect(upMid[249].x).toBeCloseTo(250, 6);
		expect(upMid.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);

		const downMid = lerpPoints(s250, s12, 0.5);
		expect(downMid).toHaveLength(250);
		expect(downMid[0].x).toBeCloseTo(5, 6);
		expect(downMid[249].x).toBeCloseTo(300, 6);
		expect(downMid.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
	});

	it('morphs cleanly between a single-point series and a multi-point series', () => {
		const single: MorphPoint[] = [{ x: 10, y: 90 }];
		const multi: MorphPoint[] = [
			{ x: 10, y: 10 },
			{ x: 50, y: 30 },
			{ x: 90, y: 50 }
		];

		const mid = lerpPoints(single, multi, 0.5);
		expect(mid).toEqual([
			{ x: 10, y: 50 },
			{ x: 30, y: 60 },
			{ x: 50, y: 70 }
		]);
	});
});

describe('buildLinePath & buildAreaPath', () => {
	it('returns empty strings for empty series', () => {
		expect(buildLinePath([])).toBe('');
		expect(buildAreaPath([], 196)).toBe('');
	});

	it('builds accurate SVG paths for single-point and multi-point series', () => {
		expect(buildLinePath([{ x: 4, y: 12.34 }])).toBe('M4.0,12.3');
		expect(buildAreaPath([{ x: 4, y: 12.34 }], 196)).toBe('M4.0,12.3L4.0,196.0L4.0,196.0Z');

		const pts: MorphPoint[] = [
			{ x: 4, y: 120.04 },
			{ x: 150.56, y: 64.25 },
			{ x: 300, y: 20 }
		];
		expect(buildLinePath(pts)).toBe('M4.0,120.0L150.6,64.3L300.0,20.0');
		expect(buildAreaPath(pts, 196)).toBe('M4.0,120.0L150.6,64.3L300.0,20.0L300.0,196.0L4.0,196.0Z');
	});
});

describe('seriesEqual', () => {
	it('compares point series within tolerance', () => {
		const a = [{ x: 10, y: 20 }, { x: 30, y: 40 }];
		const b = [{ x: 10.02, y: 19.99 }, { x: 30.01, y: 40.04 }];
		const c = [{ x: 10.2, y: 20 }, { x: 30, y: 40 }];

		expect(seriesEqual([], [])).toBe(true);
		expect(seriesEqual(a, b)).toBe(true);
		expect(seriesEqual(a, c)).toBe(false);
		expect(seriesEqual(a, a.slice(0, 1))).toBe(false);
	});
});
