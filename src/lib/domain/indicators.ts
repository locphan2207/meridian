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
 * Simple moving average with a widening window at the start, so the line
 * begins at the first bar rather than 19 bars in.
 */
export function sma(values: number[], period: number): number[] {
	const out: number[] = [];
	for (let i = 0; i < values.length; i++) {
		const start = Math.max(0, i - (period - 1));
		let sum = 0;
		for (let j = start; j <= i; j++) sum += values[j];
		out.push(sum / (i - start + 1));
	}
	return out;
}

/** RSI. Returns one value per close *after* the first. */
export function rsi(closes: number[], period = 14): number[] {
	const gains: number[] = [];
	const losses: number[] = [];
	for (let i = 1; i < closes.length; i++) {
		const delta = closes[i] - closes[i - 1];
		gains.push(Math.max(0, delta));
		losses.push(Math.max(0, -delta));
	}

	const out: number[] = [];
	for (let i = 0; i < gains.length; i++) {
		const start = Math.max(0, i - (period - 1));
		let g = 0;
		let l = 0;
		for (let j = start; j <= i; j++) {
			g += gains[j];
			l += losses[j];
		}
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
