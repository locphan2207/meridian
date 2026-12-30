/**
 * A TTL cache with single-flight, in front of every upstream.
 *
 * Two separate jobs, deliberately in one object because doing either alone
 * leaves the other broken:
 *
 * - **TTL** keeps us inside what these upstreams will tolerate. None of them
 *   publishes a rate limit, which is a reason to be *more* careful rather than
 *   less: the ceiling exists, it just isn't written down. Every read goes
 *   through here, so the cadence is a property of the server rather than of
 *   however many browsers happen to be open.
 *
 * - **Single-flight** is what stops a cold cache from stampeding. Ten tiles
 *   mounting at once ask for ten quotes in the same tick; without coalescing
 *   that is ten identical requests upstream for one answer. The in-flight map
 *   is keyed the same as the cache, so the second caller waits on the first
 *   caller's promise instead of starting its own.
 *
 * Stale entries are served while a refresh runs when `staleWhileRevalidate` is
 * set. That matters for the slow, chunky reads — the screener universe is a
 * megabyte and takes a second — where making a user wait for a number that
 * moved by a cent is the wrong trade.
 */

interface Entry<T> {
	value: T;
	/** When the value was stored. */
	at: number;
	/** How long this value is fresh, in ms — decided when it was stored. */
	ttl: number;
	/** Approximate in-memory footprint of this entry (key + value), in bytes. */
	bytes: number;
}

export interface Options<T> {
	/**
	 * How long a value is fresh, in ms. A function where that depends on the
	 * answer: a composition that came back missing a read that *failed* is held
	 * for minutes rather than hours, so one refused minute upstream is not an
	 * hour of records that say so.
	 */
	ttl: number | ((value: T) => number);
	/**
	 * Serve a stale value immediately and refresh behind it, up to this age.
	 * Omit to make callers wait for the refresh instead.
	 */
	staleWhileRevalidate?: number;
}

export interface CacheLimits {
	maxEntries?: number;
	maxBytes?: number;
}

export interface CacheStats {
	entries: number;
	bytes: number;
	maxEntries: number;
	maxBytes: number;
}

/**
 * Both caps exist because count alone misses payload size and bytes alone
 * misses tiny-entry accumulation:
 *
 * - **Count (`MAX_ENTRIES = 600`)** holds the screener universe, macro/calendar
 *   reads, SEC ticker map, and hundreds of actively visited symbols without
 *   hoarding long-idle background entries.
 * - **Bytes (`MAX_BYTES = 48 MiB`)** caps the aggregate heap footprint of large
 *   entries (`nasdaq:screener`, `nasdaq:chain:*`, `sec:xbrl:*`, `nasdaq:bars:*`)
 *   so a handful of heavy records cannot push V8 past its old-space ceiling on
 *   small VMs.
 */
export const MAX_ENTRIES = 600;
export const MAX_BYTES = 48 * 1024 * 1024;

const ENTRY_OVERHEAD = 64;
const ARRAY_SAMPLE = 16;
const OBJECT_SAMPLE = 32;
const MAX_DEPTH = 12;
const MAX_VISITED = 2048;

function sizeOfObject(
	value: object,
	depth: number,
	seen: Set<object>,
	budget: { visited: number }
): number {
	if (seen.has(value)) return 8;
	if (depth >= MAX_DEPTH || budget.visited >= MAX_VISITED) return 64;
	seen.add(value);
	budget.visited++;

	if (value instanceof ArrayBuffer) return 32 + value.byteLength;
	if (ArrayBuffer.isView(value)) return 48 + value.byteLength;
	if (value instanceof Date) return 48;
	if (value instanceof RegExp) return 64 + value.source.length * 2;

	if (Array.isArray(value)) {
		const len = value.length;
		const base = 32 + len * 8;
		if (len === 0) return base;
		if (len <= ARRAY_SAMPLE) {
			let sum = 0;
			for (let i = 0; i < len; i++) sum += sizeOfAny(value[i], depth + 1, seen, budget);
			return base + sum;
		}
		// Sample evenly across large arrays (e.g. 5,800-row screener universe or
		// 400-bar OHLCV arrays) so estimating on `set()` stays O(1) microseconds.
		let sum = 0;
		for (let i = 0; i < ARRAY_SAMPLE; i++) {
			const idx = Math.floor((i * len) / ARRAY_SAMPLE);
			sum += sizeOfAny(value[idx], depth + 1, seen, budget);
		}
		return base + Math.round((sum / ARRAY_SAMPLE) * len);
	}

	if (value instanceof Map) {
		const size = value.size;
		const base = 48 + size * 32;
		if (size === 0) return base;
		let sum = 0;
		let sampled = 0;
		for (const [k, v] of value) {
			sum += sizeOfAny(k, depth + 1, seen, budget) + sizeOfAny(v, depth + 1, seen, budget);
			if (++sampled >= ARRAY_SAMPLE) break;
		}
		return base + Math.round((sum / sampled) * size);
	}

	if (value instanceof Set) {
		const size = value.size;
		const base = 48 + size * 16;
		if (size === 0) return base;
		let sum = 0;
		let sampled = 0;
		for (const item of value) {
			sum += sizeOfAny(item, depth + 1, seen, budget);
			if (++sampled >= ARRAY_SAMPLE) break;
		}
		return base + Math.round((sum / sampled) * size);
	}

	const keys = Object.keys(value);
	const len = keys.length;
	const base = 48;
	if (len === 0) return base;
	const rec = value as Record<string, unknown>;
	if (len <= OBJECT_SAMPLE) {
		let sum = 0;
		for (let i = 0; i < len; i++) {
			const k = keys[i];
			sum += 16 + k.length * 2 + sizeOfAny(rec[k], depth + 1, seen, budget);
		}
		return base + sum;
	}
	let sum = 0;
	for (let i = 0; i < OBJECT_SAMPLE; i++) {
		const k = keys[Math.floor((i * len) / OBJECT_SAMPLE)];
		sum += 16 + k.length * 2 + sizeOfAny(rec[k], depth + 1, seen, budget);
	}
	return base + Math.round((sum / OBJECT_SAMPLE) * len);
}

function sizeOfAny(
	value: unknown,
	depth: number,
	seen: Set<object>,
	budget: { visited: number }
): number {
	if (value === null || value === undefined) return 8;
	switch (typeof value) {
		case 'boolean':
			return 4;
		case 'number':
			return 8;
		case 'bigint':
			return 16;
		case 'string':
			return 32 + value.length * 2;
		case 'symbol':
		case 'function':
			return 8;
	}
	return sizeOfObject(value as object, depth, seen, budget);
}

/**
 * Lightweight, bounded approximate memory estimate for a cached value.
 *
 * Computed once on `set()` without serialising JSON; samples large arrays and
 * dictionaries, tracks seen objects for cycles, and caps recursion depth so
 * estimation cost is strictly bounded regardless of payload shape.
 */
export function estimateBytes(value: unknown): number {
	if (value === null || value === undefined) return 8;
	switch (typeof value) {
		case 'boolean':
			return 4;
		case 'number':
			return 8;
		case 'bigint':
			return 16;
		case 'string':
			return 32 + value.length * 2;
		case 'symbol':
		case 'function':
			return 8;
	}
	return sizeOfObject(value as object, 0, new Set<object>(), { visited: 0 });
}

export function createCache(limits?: CacheLimits) {
	const maxEntries = Math.max(1, limits?.maxEntries ?? MAX_ENTRIES);
	const maxBytes = Math.max(1, limits?.maxBytes ?? MAX_BYTES);

	const store = new Map<string, Entry<unknown>>();
	const inFlight = new Map<string, Promise<unknown>>();
	let totalBytes = 0;

	function evictIfLarge(): void {
		// Oldest first. Map preserves insertion order and every write is a fresh
		// insert (see `set` below), so the head is the least recently written.
		// Always keep the entry just inserted (`store.size > 1`) so a single
		// valid large entry (e.g. `nasdaq:screener`) is never dropped on arrival.
		while ((store.size > maxEntries || totalBytes > maxBytes) && store.size > 1) {
			const oldest = store.entries().next();
			if (oldest.done) break;
			const [key, entry] = oldest.value;
			store.delete(key);
			totalBytes -= entry.bytes;
		}
	}

	function set<T>(key: string, value: T, ttl: number): void {
		// Delete first so the re-insert moves the key to the tail, which is what
		// makes the eviction above least-recently-written rather than arbitrary.
		const prev = store.get(key);
		if (prev) {
			totalBytes -= prev.bytes;
			store.delete(key);
		}
		const bytes = ENTRY_OVERHEAD + key.length * 2 + estimateBytes(value);
		store.set(key, { value, at: Date.now(), ttl, bytes });
		totalBytes += bytes;
		evictIfLarge();
	}

	function run<T>(key: string, load: () => Promise<T>, ttlOf: (value: T) => number): Promise<T> {
		const existing = inFlight.get(key) as Promise<T> | undefined;
		if (existing) return existing;

		const promise = load()
			.then((value) => {
				set(key, value, ttlOf(value));
				return value;
			})
			.finally(() => {
				inFlight.delete(key);
			});

		inFlight.set(key, promise);
		return promise;
	}

	async function cached<T>(key: string, options: Options<T>, load: () => Promise<T>): Promise<T> {
		const hit = store.get(key) as Entry<T> | undefined;
		const age = hit ? Date.now() - hit.at : Infinity;
		const ttlOf = (value: T) =>
			typeof options.ttl === 'function' ? options.ttl(value) : options.ttl;

		if (hit && age < hit.ttl) return hit.value;

		const swr = options.staleWhileRevalidate ?? 0;
		if (hit && swr > 0 && age < hit.ttl + swr) {
			// Fresh enough to serve, stale enough to replace. The refresh is
			// deliberately not awaited, and its rejection is swallowed here rather
			// than left to become an unhandled rejection that takes the process down.
			void run(key, load, ttlOf).catch(() => {});
			return hit.value;
		}

		try {
			return await run(key, load, ttlOf);
		} catch (e) {
			if (hit) return hit.value;
			throw e;
		}
	}

	function held<T>(key: string): T | undefined {
		return store.get(key)?.value as T | undefined;
	}

	function ageOf(key: string): number | undefined {
		const hit = store.get(key);
		return hit ? Date.now() - hit.at : undefined;
	}

	function clearCache(): void {
		store.clear();
		inFlight.clear();
		totalBytes = 0;
	}

	function stats(): CacheStats {
		return { entries: store.size, bytes: totalBytes, maxEntries, maxBytes };
	}

	return { cached, held, ageOf, clearCache, stats };
}

const defaultCache = createCache();

/**
 * Reads `key`, calling `load` only when there is nothing fresh to return.
 *
 * `load` failing does not poison the cache: a stale value, if one exists, is
 * returned instead. An upstream that has started refusing us is exactly when
 * the last good answer is worth the most, and these are all delayed figures —
 * a quote from ninety seconds ago is a normal thing to show, an error page is
 * not.
 */
export function cached<T>(key: string, options: Options<T>, load: () => Promise<T>): Promise<T> {
	return defaultCache.cached(key, options, load);
}

/**
 * The value held under `key`, fresh or stale, without loading or waiting —
 * `undefined` when nothing is held. For a caller that must not reach an
 * upstream at all (the page shell's unfurl tags, `hooks.server.ts`), and so
 * takes what is there or nothing.
 */
export function held<T>(key: string): T | undefined {
	return defaultCache.held(key);
}

/** Age of a cached entry in ms, or undefined if there isn't one. Diagnostics. */
export function ageOf(key: string): number | undefined {
	return defaultCache.ageOf(key);
}

export function clearCache(): void {
	defaultCache.clearCache();
}

/** Current entry count, estimated byte footprint, and configured limits. Diagnostics. */
export function cacheStats(): CacheStats {
	return defaultCache.stats();
}
