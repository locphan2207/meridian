/** Technical indicators. Pure array maths — no chart geometry in here. */

export function ema(values: number[], period: number): number[] {
	const k = 2 / (period + 1);
	const out = [values[0]];
	for (let i = 1; i < values.length; i++) {
		out.push(values[i] * k + out[i - 1] * (1 - k));
	}
	return out;
}

/**
 * RSI, over `period` changes.
 *
 * Emits nothing until it has a full window, so a series too short to support
 * the indicator yields an empty array rather than a number.
 *
 * That warm-up is the whole point of this shape. The previous version started
 * at the first change and clamped the window (`start = max(0, i - (period-1))`),
 * so a ten-bar history produced nine values — each an average over fewer than
 * fourteen changes, all of them labelled "RSI 14" downstream. Both callers take
 * the last element and treat `undefined` as "no reading", and both carry an
 * absent branch for exactly this case: `checks.ts` says "Not enough history to
 * seed an RSI" and `ApiRow.rsi14` is documented as absent for "a recent listing
 * [with] too little history". Neither could ever fire, because there was always
 * a value. A recent listing got an RSI computed over four days and shown beside
 * one computed over fourteen, indistinguishably.
 *
 * Callers must keep taking the *last* value rather than indexing by bar: the
 * result is `closes.length - period` long, and is not aligned to the input.
 */
export function rsi(closes: number[], period = 14): number[] {
	const gains: number[] = [];
	const losses: number[] = [];
	for (let i = 1; i < closes.length; i++) {
		const delta = closes[i] - closes[i - 1];
		gains.push(Math.max(0, delta));
		losses.push(Math.max(0, -delta));
	}

	const out: number[] = [];
	for (let i = period - 1; i < gains.length; i++) {
		let g = 0;
		let l = 0;
		for (let j = i - (period - 1); j <= i; j++) {
			g += gains[j];
			l += losses[j];
		}
		// Capped rather than infinite when a window holds no down day at all,
		// which reads as 99.0 instead of 100.0 and keeps the arithmetic finite.
		const rs = l === 0 ? 100 : g / l;
		out.push(100 - 100 / (1 + rs));
	}
	return out;
}

export interface Macd {
	macd: number[];
	signal: number[];
	histogram: number[];
}

export function macd(closes: number[], fast = 12, slow = 26, smoothing = 9): Macd {
	const fastEma = ema(closes, fast);
	const slowEma = ema(closes, slow);
	const line = closes.map((_, i) => fastEma[i] - slowEma[i]);
	const signal = ema(line, smoothing);
	return {
		macd: line,
		signal,
		histogram: line.map((v, i) => v - signal[i])
	};
}
