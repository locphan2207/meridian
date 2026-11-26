/**
 * Statistics over a real price series.
 *
 * These are the functions that replaced the seeded generators. Every figure the
 * terminal used to hash out of a symbol name — beta, relative strength,
 * trailing returns — is computed here from actual closes instead. (Realised
 * volatility and its rank against implied vol lived here too, until implied
 * vol left the product in November 2026.)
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
