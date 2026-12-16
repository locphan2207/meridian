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
}

interface Options<T> {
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

const store = new Map<string, Entry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();

/** Entries older than this are dropped wholesale when the map grows. */
const MAX_ENTRIES = 2000;

function evictIfLarge(): void {
	if (store.size <= MAX_ENTRIES) return;
	// Oldest first. Map preserves insertion order and every write is a fresh
	// insert (see `set` below), so the head is the least recently written.
	const excess = store.size - MAX_ENTRIES;
	let i = 0;
	for (const key of store.keys()) {
		if (i++ >= excess) break;
		store.delete(key);
	}
}

function set<T>(key: string, value: T, ttl: number): void {
	// Delete first so the re-insert moves the key to the tail, which is what
	// makes the eviction above least-recently-written rather than arbitrary.
	store.delete(key);
	store.set(key, { value, at: Date.now(), ttl });
	evictIfLarge();
}

/**
 * Reads `key`, calling `load` only when there is nothing fresh to return.
 *
 * `load` failing does not poison the cache: a stale value, if one exists, is
 * returned instead. An upstream that has started refusing us is exactly when
 * the last good answer is worth the most, and these are all delayed figures —
 * a quote from ninety seconds ago is a normal thing to show, an error page is
 * not.
 */
export async function cached<T>(key: string, options: Options<T>, load: () => Promise<T>): Promise<T> {
	const hit = store.get(key) as Entry<T> | undefined;
	const age = hit ? Date.now() - hit.at : Infinity;
	const ttlOf = (value: T) => (typeof options.ttl === 'function' ? options.ttl(value) : options.ttl);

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

/**
 * The value held under `key`, fresh or stale, without loading or waiting —
 * `undefined` when nothing is held. For a caller that must not reach an
 * upstream at all (the page shell's unfurl tags, `hooks.server.ts`), and so
 * takes what is there or nothing.
 */
export function held<T>(key: string): T | undefined {
	return store.get(key)?.value as T | undefined;
}

/** Age of a cached entry in ms, or undefined if there isn't one. Diagnostics. */
export function ageOf(key: string): number | undefined {
	const hit = store.get(key);
	return hit ? Date.now() - hit.at : undefined;
}

export function clearCache(): void {
	store.clear();
	inFlight.clear();
}
