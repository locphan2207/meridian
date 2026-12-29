import type { Headline, SymbolMatch } from '$lib/data/provider';
import { provider } from '$lib/data/provider';
import { universeMatches } from '$lib/domain/search';
import { live } from './live.svelte';
import { metrics } from './metrics.svelte';
import { universe } from './universe.svelte';

/**
 * The remote half of search.
 *
 * Everything the search box can answer from the local universe is synchronous
 * and always will be — 60 names in memory, matched on every keystroke. This is
 * the part that can't be: resolving a typed fragment against the whole exchange
 * and reading the live wire. So this module owns the three things a network
 * behind a text input needs — a debounce, a cancellation, and a cache — and
 * exposes the settled answer as plain reactive state.
 *
 * `searchModel` then treats it as one more input. That's what keeps the domain
 * synchronous and pure: it never awaits anything, it just re-derives when
 * results land, and renders whatever has arrived by then.
 */

/** Long enough that a typed ticker is one request, short enough to feel instant. */
const DEBOUNCE_MS = 180;

/**
 * A one-character query matches a sixth of the exchange and none of it usefully.
 * The local universe still matches from the first keystroke; only the network
 * waits.
 */
const MIN_QUERY = 2;

/** The wire is market-wide, so one fetch serves every query typed into it. */
const HEADLINE_TTL_MS = 5 * 60_000;

class LookupState {
	/** Listings for the settled query. Empty until one comes back. */
	symbols = $state<SymbolMatch[]>([]);
	/**
	 * Which query `symbols` answers. Published because it is usually one
	 * keystroke behind what's in the box, and the model needs to know that.
	 */
	resolved = $state('');
	/** Recent market headlines. Empty means the mock set stands in. */
	headlines = $state<Headline[]>([]);
	/** A lookup is in flight — the overlay says so instead of "no matches". */
	loading = $state(false);
	error = $state<string | undefined>(undefined);

	#timer: ReturnType<typeof setTimeout> | null = null;
	#trackTimer: ReturnType<typeof setTimeout> | null = null;
	#abort: AbortController | null = null;
	/**
	 * The query the newest request belongs to. Responses don't come back in the
	 * order they went out, so a slow `nv` landing after a fast `nvda` would
	 * otherwise overwrite the right answer with an older one.
	 */
	#latest = '';
	#lastTracked = '';
	#cache = new Map<string, SymbolMatch[]>();
	#wire: Promise<void> | null = null;
	#wireAt = 0;

	/** Whether there is a provider to ask at all. */
	get available(): boolean {
		return typeof provider.lookup === 'function';
	}

	/**
	 * Called on every keystroke. Cheap by design: it cancels what's outstanding
	 * and sets a timer, and nothing reaches the network until typing pauses.
	 */
	query(q: string): void {
		const key = q.trim().toLowerCase();
		this.#latest = key;

		if (this.#timer) clearTimeout(this.#timer);
		if (this.#trackTimer) clearTimeout(this.#trackTimer);
		this.#timer = null;
		this.#trackTimer = null;
		this.#abort?.abort();
		this.#abort = null;

		if (!key) {
			this.#lastTracked = '';
			this.#settle('', []);
			return;
		}

		const cached = this.#cache.get(key);
		if (cached) {
			// A backspace usually lands on a query already answered. Showing it
			// immediately is the difference between search feeling local and
			// feeling like a network. Debounce the metric so cached prefixes
			// typed on the way to a longer word are never counted per keystroke.
			this.#settle(key, cached);
			this.#trackTimer = setTimeout(() => {
				this.#trackTimer = null;
				this.#noteQueryResolved(key);
			}, DEBOUNCE_MS);
			return;
		}

		this.loading = this.available && key.length >= MIN_QUERY;
		this.#timer = setTimeout(() => void this.#run(key), DEBOUNCE_MS);
	}

	/**
	 * Pulls the wire ahead of the first query.
	 *
	 * Called when the overlay opens rather than when a word is typed: matching
	 * happens locally over the fetched list, so the fetch has to have finished
	 * before the first search can find anything in it.
	 */
	warm(): void {
		if (!provider.headlines) return;
		if (this.#wire || Date.now() - this.#wireAt < HEADLINE_TTL_MS) return;

		this.#wire = provider
			.headlines()
			.then((items) => {
				this.headlines = items;
				this.#wireAt = Date.now();
			})
			// Left empty on purpose: the mock headlines are what search falls
			// back to, and they read the same as they did before the wire
			// existed. A dead wire narrows the results, it doesn't break them.
			.catch(() => {})
			.finally(() => {
				this.#wire = null;
			});
	}

	/** Drops in-flight work when the overlay closes. Caches survive. */
	reset(): void {
		if (this.#timer) clearTimeout(this.#timer);
		if (this.#trackTimer) clearTimeout(this.#trackTimer);
		this.#timer = null;
		this.#trackTimer = null;
		this.#abort?.abort();
		this.#abort = null;
		this.#latest = '';
		this.#lastTracked = '';
		this.#settle('', []);
	}

	async #run(key: string): Promise<void> {
		// Universe names are priced whether or not there's a lookup to run, so
		// this settles before the early return: typing NFLX should quote NFLX.
		if (!this.available || key.length < MIN_QUERY) {
			this.#settle(key, []);
			this.#noteQueryResolved(key);
			return;
		}

		const controller = new AbortController();
		this.#abort = controller;

		try {
			const hits = await provider.lookup!(key, controller.signal);
			if (key !== this.#latest) return;

			this.#cache.set(key, hits);
			this.#settle(key, hits);
			this.#noteQueryResolved(key);
		} catch (e) {
			// An abort is this module superseding itself, not a failure.
			if (controller.signal.aborted || key !== this.#latest) return;
			this.#settle(key, []);
			this.error = e instanceof Error ? e.message : String(e);
			this.#noteQueryResolved(key);
		}
	}

	#noteQueryResolved(key: string): void {
		if (!key || key !== this.#latest || key === this.#lastTracked) return;
		this.#lastTracked = key;
		metrics.track('search.query');
	}

	/**
	 * Publishes an answer and quotes what it's about to show.
	 *
	 * Universe names go on the wave first because they render first, and
	 * `live.prime` caps it — so this order is what decides who gets a price when
	 * a query matches more names than the rate limit will carry.
	 */
	#settle(key: string, hits: SymbolMatch[]): void {
		this.symbols = hits;
		this.resolved = key;
		this.error = undefined;
		if (key === this.#latest) this.loading = false;
		if (key) void live.prime([...universeMatches(universe.names, key), ...hits.map((h) => h.symbol)]);
	}
}

export const lookup = new LookupState();
