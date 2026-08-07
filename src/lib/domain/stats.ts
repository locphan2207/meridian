/**
 * Statistics over a real price series.
 *
 * These are the functions that replaced the seeded generators. Every figure the
 * terminal used to hash out of a symbol name — beta, volatility, relative
 * strength, where implied vol sits in its range — is computed here from actual
 * closes instead.
 *
 * Pure and array-only, like `indicators.ts` beside it, so both the server
 * (composing a company record) and the browser (deriving a check) can call
 * them. Everything returns `undefined` rather than a plausible-looking number
 * when there isn't enough history to support one: a beta from nine days of
 * closes is worse than no beta, because it looks exactly like a real one.
 */

/** Simple period-over-period returns. One shorter than `closes`. */
export function returns(closes: number[]): number[] {
	const out: number[] = [];
	for (let i = 1; i < closes.length; i++) {
		const prev = closes[i - 1];
		if (!prev) continue;
		out.push(closes[i] / prev - 1);
	}
	return out;
}

export function mean(values: number[]): number {
	if (!values.length) return 0;
	return values.reduce((a, b) => a + b, 0) / values.length;
}

/** Sample standard deviation — n−1, because these are samples of a process. */
export function stdev(values: number[]): number {
	if (values.length < 2) return 0;
	const m = mean(values);
	const sum = values.reduce((acc, v) => acc + (v - m) ** 2, 0);
	return Math.sqrt(sum / (values.length - 1));
}

/** Trading days in a year. The annualisation constant for daily data. */
const YEAR = 252;

/**
 * Annualised realised volatility, as a fraction — `0.31` is 31%.
 *
 * The same units implied volatility is quoted in, which is the whole point:
 * these two numbers are only comparable if they are scaled the same way.
 */
export function realisedVol(closes: number[], window = 30): number | undefined {
	if (closes.length < window + 1) return undefined;
	const r = returns(closes.slice(-(window + 1)));
	if (r.length < 2) return undefined;
	return stdev(r) * Math.sqrt(YEAR);
}

/**
 * Realised volatility computed at every point in the series.
 *
 * What makes an implied-vol rank possible without a vendor's IV history: the
 * range this series covers over a year is a real, observed range, and placing
 * today's implied vol inside it is a real statistic rather than a guess.
 */
export function rollingVol(closes: number[], window = 30): number[] {
	const r = returns(closes);
	const out: number[] = [];
	for (let i = window; i <= r.length; i++) {
		out.push(stdev(r.slice(i - window, i)) * Math.sqrt(YEAR));
	}
	return out;
}

/**
 * Where `value` sits inside `sample`, 0–100.
 *
 * The fraction of observations at or below it — so 0 means nothing has ever
 * been lower and 100 means nothing has ever been higher.
 */
export function percentileRank(value: number, sample: number[]): number | undefined {
	if (!sample.length) return undefined;
	const below = sample.filter((v) => v <= value).length;
	return (below / sample.length) * 100;
}

/**
 * Beta against a benchmark: covariance over the benchmark's variance.
 *
 * Both series must be the *same sessions*. They are aligned by date before they
 * get here (see `alignClosings`), because a holiday one exchange takes and the
 * other doesn't would otherwise shift every subsequent pair by one day and
 * quietly produce a beta near zero.
 */
export function beta(assetReturns: number[], benchmarkReturns: number[]): number | undefined {
	const n = Math.min(assetReturns.length, benchmarkReturns.length);
	if (n < 60) return undefined;

	const a = assetReturns.slice(-n);
	const b = benchmarkReturns.slice(-n);
	const ma = mean(a);
	const mb = mean(b);

	let covariance = 0;
	let variance = 0;
	for (let i = 0; i < n; i++) {
		covariance += (a[i] - ma) * (b[i] - mb);
		variance += (b[i] - mb) ** 2;
	}

	if (!variance) return undefined;
	return covariance / variance;
}

/** Total return over the last `sessions` bars, in percent. */
export function trailingReturn(closes: number[], sessions: number): number | undefined {
	if (closes.length < sessions + 1) return undefined;
	const from = closes[closes.length - 1 - sessions];
	const to = closes[closes.length - 1];
	if (!from) return undefined;
	return (to / from - 1) * 100;
}

/** Simple moving average of the last `period` values. */
export function sma(values: number[], period: number): number | undefined {
	if (values.length < period) return undefined;
	return mean(values.slice(-period));
}

export interface DatedClose {
	date: string;
	close: number;
}

/**
 * Two series reduced to the sessions they share, in order.
 *
 * Necessary before any pairwise statistic. A symbol that listed part-way
 * through the window, or a benchmark with a different holiday calendar, gives
 * two arrays of different lengths where index `i` is a different day in each.
 */
export function alignClosings(
	a: DatedClose[],
	b: DatedClose[]
): { a: number[]; b: number[]; dates: string[] } {
	const byDate = new Map(b.map((row) => [row.date, row.close]));
	const outA: number[] = [];
	const outB: number[] = [];
	const dates: string[] = [];

	for (const row of a) {
		const match = byDate.get(row.date);
		if (match === undefined) continue;
		outA.push(row.close);
		outB.push(match);
		dates.push(row.date);
	}

	return { a: outA, b: outB, dates };
}
