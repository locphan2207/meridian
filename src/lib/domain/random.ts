/**
 * Seeded pseudo-randomness.
 *
 * Every generated series in the app is driven from a hash of its own key, so
 * the "market" is stable: NVDA's 3M chart looks the same on every render and
 * across reloads. Nothing here uses Math.random().
 */

/** FNV-1a. Distinct from the screener's hash — this one seeds the generators. */
export function hash(input: string): number {
	let h = 2166136261;
	for (let i = 0; i < input.length; i++) {
		h ^= input.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}

/** Linear congruential generator returning values in [0, 1). */
export function rng(seed: number): () => number {
	let s = (seed || 1) >>> 0;
	return () => {
		s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
		return s / 4294967296;
	};
}
