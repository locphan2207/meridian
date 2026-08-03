/**
 * Deterministic per-symbol metrics.
 *
 * Most of the 60-name universe has no modelled fundamentals. Rather than
 * random values — which would reshuffle on every render and make the table
 * feel broken — the missing metrics are derived from a hash of the symbol, so
 * a given name always shows the same numbers.
 *
 * In production these come from the market-data provider and this file goes away.
 */

/** Hash a string to a stable value in [0, 1). */
export function symbolHash(input: string): number {
	let h = 7;
	for (let i = 0; i < input.length; i++) {
		h = (h * 31 + input.charCodeAt(i)) % 9973;
	}
	return h / 9973;
}

export const CONSENSUS = ['Strong buy', 'Buy', 'Hold', 'Reduce'] as const;
export type Consensus = (typeof CONSENSUS)[number];

/** Index into CONSENSUS: 0 = Strong buy … 3 = Reduce. */
export function consensusIndex(symbol: string): number {
	const h = symbolHash(symbol + 'z');
	return h > 0.62 ? 0 : h > 0.32 ? 1 : h > 0.12 ? 2 : 3;
}

export function derivedPrice(symbol: string): number {
	return Math.round((18 + symbolHash(symbol) * 640) * 100) / 100;
}

export function derivedPe(symbol: string): number {
	return Math.round((11 + symbolHash(symbol + 'x') * 46) * 10) / 10;
}

export function derivedYield(symbol: string): number {
	return Math.round(symbolHash(symbol + 'y') * 32) / 10;
}

export function derivedRsi(symbol: string): number {
	return Math.round(32 + symbolHash(symbol + 'z') * 46);
}

export function derivedIvRank(symbol: string): number {
	return Math.round(12 + symbolHash(symbol) * 74);
}
