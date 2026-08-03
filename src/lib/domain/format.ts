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

/**
 * Where the last price sits inside the 52-week range, as a percentage.
 * Clamped to 3–97 so the marker dot never clips off either end of its track.
 */
export function rangePosition(px: number, lo: number, hi: number): number {
	const span = hi - lo || 1;
	return clamp(((px - lo) / span) * 100, 3, 97);
}
