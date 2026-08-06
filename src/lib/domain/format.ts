/**
 * Formatting helpers. Pure functions, no Svelte — unit-testable on their own.
 *
 * The one rule that matters everywhere: negative numbers use a real minus sign
 * (U+2212), never a hyphen. It aligns with digits in a tabular font; a hyphen
 * does not.
 */

const MINUS = '−';

/** Fixed-decimal number with thousands separators. 1234.5 -> "1,234.50" */
export function num(value: number, decimals = 2): string {
	return value.toLocaleString('en-US', {
		minimumFractionDigits: decimals,
		maximumFractionDigits: decimals
	});
}

/** Signed percentage, always with an explicit sign. 2.36 -> "+2.36%" */
export function pct(value: number, decimals = 2): string {
	return `${value >= 0 ? '+' : MINUS}${Math.abs(value).toFixed(decimals)}%`;
}

/** Signed absolute change. -4.28 -> "−4.28" */
export function signed(value: number, decimals = 2): string {
	return `${value >= 0 ? '+' : MINUS}${num(Math.abs(value), decimals)}`;
}

export function direction(value: number): 'up' | 'down' {
	return value >= 0 ? 'up' : 'down';
}

export function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * How long ago something was published, in the shape the news items already
 * use: "41m", "1h 12m", "3d". Timestamps off the wire are absolute; every
 * place they're shown wants the age instead.
 */
export function ago(at: number, now: number = Date.now()): string {
	const elapsed = Math.max(0, now - at);
	if (elapsed < MINUTE) return 'now';
	if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m`;

	if (elapsed < DAY) {
		const hours = Math.floor(elapsed / HOUR);
		const minutes = Math.floor((elapsed % HOUR) / MINUTE);
		return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
	}

	return `${Math.floor(elapsed / DAY)}d`;
}

/**
 * Where the last price sits inside the 52-week range, as a percentage.
 * Clamped to 3–97 so the marker dot never clips off either end of its track.
 */
export function rangePosition(px: number, lo: number, hi: number): number {
	const span = hi - lo || 1;
	return clamp(((px - lo) / span) * 100, 3, 97);
}

/** What the simulated dataset writes for a field with no value. */
export const NONE = '—';

/**
 * A market cap in the shape the rest of the app already writes it: `4.41T`,
 * `273.1B`, `812.0M`.
 *
 * **Takes millions**, because that is the unit the provider reports in and
 * converting at the call site is how a market cap ends up a million times off.
 */
export function marketCap(millions: number): string {
	if (!Number.isFinite(millions) || millions <= 0) return NONE;
	if (millions >= 1e6) return `${(millions / 1e6).toFixed(2)}T`;
	if (millions >= 1e3) return `${(millions / 1e3).toFixed(1)}B`;
	return `${millions.toFixed(1)}M`;
}

/** A share count, also in millions in and `182.4M` out. */
export function shareVolume(millions: number): string {
	if (!Number.isFinite(millions) || millions <= 0) return NONE;
	if (millions >= 1e3) return `${(millions / 1e3).toFixed(2)}B`;
	return `${millions.toFixed(1)}M`;
}

/** A dividend yield already in percent. Nothing paid reads as a dash, not 0%. */
export function yieldPct(percent: number | undefined): string {
	if (percent === undefined || !Number.isFinite(percent) || percent <= 0) return NONE;
	return `${percent.toFixed(2)}%`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * `2026-08-27` -> `Aug 27`, matching the earnings dates already in the dataset.
 *
 * Split rather than parsed. `new Date('2026-08-27')` is midnight *UTC*, so
 * formatting it anywhere west of Greenwich renders the day before — which for a
 * date this is only ever displayed as would be a silent off-by-one.
 */
export function monthDay(isoDate: string): string {
	const [y, m, d] = (isoDate ?? '').split('-').map(Number);
	if (!y || !m || !d || m < 1 || m > 12) return NONE;
	return `${MONTHS[m - 1]} ${String(d).padStart(2, '0')}`;
}
