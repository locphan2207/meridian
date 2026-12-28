/**
 * Pure SVG curve resampling and interpolation for `PriceChart.svelte` (#501).
 *
 * Kept strictly pure and framework-free so every resampling, easing, clamping,
 * and SVG path invariant is unit-tested independently of the DOM.
 *
 * When a reader switches timeframe (`1D` → `1Y`, `3M` → `5D`) or symbol, the
 * incoming and outgoing curves rarely hold the same number of points — `5D`
 * daily has 5 points while `1Y` holds ~252. Resampling both series onto a
 * uniform point count along parameter space (`0..1`) lets every vertex travel
 * smoothly from its outgoing coordinate to its incoming coordinate over one
 * cubic ease-out gesture, with zero division by zero even when endpoints share
 * an `x` coordinate or a series holds a single point.
 */

/** One 2D point in the chart SVG's pixel coordinate space. */
export interface MorphPoint {
	readonly x: number;
	readonly y: number;
}

/** Uniform vertex count used while morphing between two curves. */
export const DEFAULT_MORPH_SAMPLES = 120;

/** Total morph duration in milliseconds (~500ms cubic ease-out, no bounce). */
export const MORPH_DURATION_MS = 500;

/** Clamps `t` to `[0, 1]`, treating non-finite values as `0`. */
export function clamp01(t: number): number {
	if (!Number.isFinite(t) || t <= 0) return 0;
	if (t >= 1) return 1;
	return t;
}

/**
 * Cubic ease-out (`1 - (1 - t)^3`), clamped to `[0, 1]`.
 * Decelerates smoothly into the target curve without ever overshooting.
 */
export function easeOutCubic(t: number): number {
	const c = clamp01(t);
	const inv = 1 - c;
	return 1 - inv * inv * inv;
}

/**
 * Resamples `points` to exactly `count` points via linear interpolation along
 * uniform index parameter `u ∈ [0, 1]`.
 *
 * - Empty input or non-positive `count` returns `[]`.
 * - A single-point series expands to `count` identical points so it can morph
 *   cleanly into or out of any multi-point curve.
 * - First and last points are preserved identically (`out[0] === points[0]`,
 *   `out[count - 1] === points[points.length - 1]` for `count >= 2`).
 */
export function resamplePoints(points: readonly MorphPoint[], count: number): MorphPoint[] {
	if (!points.length || !Number.isFinite(count) || count < 1) return [];
	const n = Math.floor(count);

	if (n === 1) {
		return [{ x: points[0].x, y: points[0].y }];
	}

	if (points.length === 1) {
		const { x, y } = points[0];
		return Array.from({ length: n }, () => ({ x, y }));
	}

	const last = points.length - 1;
	const out: MorphPoint[] = new Array(n);
	for (let i = 0; i < n; i++) {
		const pos = (i / (n - 1)) * last;
		const lo = Math.floor(pos);
		const hi = Math.min(last, lo + 1);
		const frac = pos - lo;
		const a = points[lo];
		const b = points[hi];
		out[i] = {
			x: a.x + (b.x - a.x) * frac,
			y: a.y + (b.y - a.y) * frac
		};
	}
	return out;
}

/**
 * Normalizes a source and target point series to a matching uniform length.
 *
 * - If `to` is empty, both returned series are empty (nothing to draw).
 * - If `from` is empty, `from` mirrors `to` so an initial curve never jumps in
 *   from `(0, 0)`.
 */
export function normalizeSeriesPair(
	from: readonly MorphPoint[],
	to: readonly MorphPoint[],
	count = DEFAULT_MORPH_SAMPLES
): { from: MorphPoint[]; to: MorphPoint[] } {
	if (!to.length || !Number.isFinite(count) || count < 1) {
		return { from: [], to: [] };
	}
	const target = resamplePoints(to, count);
	if (!from.length) {
		return {
			from: target.map((p) => ({ x: p.x, y: p.y })),
			to: target
		};
	}
	return {
		from: resamplePoints(from, count),
		to: target
	};
}

/**
 * Linearly interpolates point-by-point between `from` and `to` at `easedT ∈ [0, 1]`.
 *
 * When `from` and `to` already share a length (the animation-frame hot path),
 * no resampling occurs. Unequal-length inputs are automatically normalized to
 * `Math.max(from.length, to.length)` so direct callers cannot produce `NaN` or
 * misaligned tails.
 */
export function lerpPoints(
	from: readonly MorphPoint[],
	to: readonly MorphPoint[],
	easedT: number
): MorphPoint[] {
	if (!to.length) return [];
	if (!from.length) return to.map((p) => ({ x: p.x, y: p.y }));

	const t = clamp01(easedT);
	const pair =
		from.length === to.length
			? { from, to }
			: normalizeSeriesPair(from, to, Math.max(from.length, to.length));

	if (t === 0) return pair.from.map((p) => ({ x: p.x, y: p.y }));
	if (t === 1) return pair.to.map((p) => ({ x: p.x, y: p.y }));

	const out: MorphPoint[] = new Array(pair.from.length);
	for (let i = 0; i < pair.from.length; i++) {
		const a = pair.from[i];
		const b = pair.to[i];
		out[i] = {
			x: a.x + (b.x - a.x) * t,
			y: a.y + (b.y - a.y) * t
		};
	}
	return out;
}

/** Builds an SVG polyline path (`M x,y L x,y ...`) rounded to 0.1px. */
export function buildLinePath(points: readonly MorphPoint[]): string {
	if (!points.length) return '';
	let d = '';
	for (let i = 0; i < points.length; i++) {
		const p = points[i];
		d += `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
	}
	return d;
}

/**
 * Builds the closed SVG area wash path beneath `points` down to `baselineY`.
 * Returns `''` for an empty series.
 */
export function buildAreaPath(points: readonly MorphPoint[], baselineY: number): string {
	if (!points.length) return '';
	const line = buildLinePath(points);
	const first = points[0];
	const last = points[points.length - 1];
	const base = baselineY.toFixed(1);
	return `${line}L${last.x.toFixed(1)},${base}L${first.x.toFixed(1)},${base}Z`;
}

/** True when two point series are already visually identical within `epsilon` px. */
export function seriesEqual(
	a: readonly MorphPoint[],
	b: readonly MorphPoint[],
	epsilon = 0.05
): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) {
		if (Math.abs(a[i].x - b[i].x) > epsilon || Math.abs(a[i].y - b[i].y) > epsilon) {
			return false;
		}
	}
	return true;
}
