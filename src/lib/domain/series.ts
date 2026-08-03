import { DB } from '$lib/data/mock/db';
import { hash, rng } from './random';

export const RANGES = ['1D', '5D', '1M', '3M', '6M', '1Y', '5Y'] as const;
export type Range = (typeof RANGES)[number];

export interface Bar {
	o: number;
	c: number;
	hi: number;
	lo: number;
	/** Relative volume — arbitrary units, only ever compared to its own max. */
	v: number;
}

interface RangeConfig {
	/** Number of bars. */
	n: number;
	/** Per-bar volatility. */
	v: number;
	drift: number;
}

const CONFIG: Record<Range, RangeConfig> = {
	'1D': { n: 78, v: 0.0055, drift: 0.05 },
	'5D': { n: 60, v: 0.008, drift: 0.04 },
	'1M': { n: 22, v: 0.015, drift: 0.05 },
	'3M': { n: 63, v: 0.017, drift: 0.05 },
	'6M': { n: 126, v: 0.018, drift: 0.045 },
	'1Y': { n: 120, v: 0.022, drift: 0.05 },
	'5Y': { n: 130, v: 0.038, drift: 0.06 }
};

export const AXIS_LABELS: Record<Range, string[]> = {
	'1D': ['09:30', '11:00', '12:30', '14:00', '15:30'],
	'5D': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
	'1M': ['Jul 07', 'Jul 14', 'Jul 21', 'Jul 28', 'Aug 01'],
	'3M': ['May', 'Jun', 'Jul', 'Aug', ''],
	'6M': ['Feb', 'Apr', 'May', 'Jun', 'Aug'],
	'1Y': ['Sep', 'Nov', 'Feb', 'May', 'Aug'],
	'5Y': ['2022', '2023', '2024', '2025', '2026']
};

/**
 * Memoised by (symbol, range) — the same key the design doc names. When this
 * is replaced by a real feed, these become query keys and the Map goes away.
 */
const cache = new Map<string, Bar[]>();

export function series(symbol: string, range: Range): Bar[] {
	const key = `${symbol}|${range}`;
	const hit = cache.get(key);
	if (hit) return hit;

	const cfg = CONFIG[range] ?? CONFIG['3M'];
	const r = rng(hash(symbol + range));
	const n = cfg.n;

	// Random walk, then rescaled so the final close lands exactly on today's
	// real last price. That's what ties the chart to the quote header.
	const closes = [1];
	for (let i = 1; i < n; i++) {
		closes.push(closes[i - 1] * (1 + (r() - 0.5 + cfg.drift * 0.12) * cfg.v * 2));
	}
	const scale = DB[symbol].px / closes[n - 1];
	const scaled = closes.map((c) => c * scale);

	const bars: Bar[] = [];
	for (let i = 0; i < n; i++) {
		const c = scaled[i];
		const o = i ? scaled[i - 1] * (1 + (r() - 0.5) * cfg.v * 0.6) : c * (1 - cfg.v * 0.4);
		const hi = Math.max(o, c) * (1 + r() * cfg.v * 0.7);
		const lo = Math.min(o, c) * (1 - r() * cfg.v * 0.7);
		bars.push({ o, c, hi, lo, v: (0.55 + r()) * (1 + (Math.abs(c - o) / c) * 22) });
	}

	cache.set(key, bars);
	return bars;
}
