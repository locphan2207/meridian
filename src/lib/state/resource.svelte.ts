/**
 * A keyed, lazy, TTL'd cache — the shape five stores in this directory needed.
 *
 * `company.svelte.ts` worked this pattern out first: a synchronous getter that
 * returns whatever is known right now, an explicit `load()` that is safe to
 * call from an `$effect` on every render, a TTL so that safety is real rather
 * than assumed, and an in-flight set so a burst of re-renders produces one
 * request instead of ten. Writing that five more times by hand would be five
 * more chances to forget the in-flight set, which is the part whose absence
 * fails quietly — as extra load on an upstream nobody is watching.
 *
 * ## The two rules it exists to enforce
 *
 * **Reading is pure.** `get()` never starts a request. A `$derived` that reads
 * a store must be free of side effects, or Svelte re-runs it during a flush and
 * the fetch fires again. Components call `load()` from an effect and `get()`
 * from a derived, and those are different methods on purpose.
 *
 * **"Loading" and "none" are different answers.** `get()` returning `undefined`
 * is ambiguous on its own, so `pending()` disambiguates: one means ask again in
 * a moment, the other means stop asking. The UI draws a skeleton for the first
 * and an em dash for the second, and getting that backwards tells a reader to
 * wait for something that is never coming.
 */

interface Entry<T> {
	value?: T;
	/** When the last attempt settled — success or failure. */
	at: number;
	/** True once a request has settled, whatever it returned. */
	settled: boolean;
}

export interface ResourceOptions {
	/** How long a settled answer stands, in ms. */
	ttl: number;
	/**
	 * Whether a settled-but-empty answer is cached like any other.
	 *
	 * It is, by default, and that is deliberate: "this name has no listed
	 * options" is an answer worth remembering, and re-asking every render would
	 * hammer an upstream to be told the same nothing. Set false only where an
	 * empty result is genuinely likely to become non-empty shortly.
	 */
	cacheEmpty?: boolean;
}

export class Resource<T> {
	#entries = $state<Record<string, Entry<T>>>({});
	#inFlight = new Set<string>();
	#controllers = new Map<string, AbortController>();

	error = $state<string | null>(null);

	constructor(
		private readonly fetcher: (key: string, signal: AbortSignal) => Promise<T | null>,
		private readonly options: ResourceOptions
	) {}

	/** What is known for this key right now. Never starts a request. */
	get(key: string): T | undefined {
		return this.#entries[key]?.value;
	}

	/** True while the first (or a refreshing) request for this key is out. */
	pending(key: string): boolean {
		return this.#inFlight.has(key) && !this.#entries[key]?.settled;
	}

	/** True once a request for this key has settled, whatever it returned. */
	settled(key: string): boolean {
		return this.#entries[key]?.settled ?? false;
	}

	/**
	 * Fetches if the answer in hand is missing or past its TTL.
	 *
	 * Idempotent and cheap to call repeatedly — that is the whole contract, and
	 * what lets a component call it from an effect that reruns on every render.
	 */
	load(key: string): void {
		if (!key) return;

		const entry = this.#entries[key];
		const fresh = entry?.settled && Date.now() - entry.at < this.options.ttl;
		const cacheable = this.options.cacheEmpty !== false || entry?.value !== undefined;

		if (fresh && cacheable) return;
		if (this.#inFlight.has(key)) return;

		this.#inFlight.add(key);

		const controller = new AbortController();
		this.#controllers.set(key, controller);

		void this.#run(key, controller);
	}

	/**
	 * Abandons an in-flight request for a key.
	 *
	 * For the stores whose key changes as fast as someone can click — an expiry
	 * chip, a chart range — where the answer to the previous question is no
	 * longer wanted and would otherwise land last and overwrite the right one.
	 */
	cancel(key: string): void {
		this.#controllers.get(key)?.abort();
		this.#controllers.delete(key);
		this.#inFlight.delete(key);
	}

	async #run(key: string, controller: AbortController): Promise<void> {
		try {
			const value = await this.fetcher(key, controller.signal);
			this.#entries[key] = { value: value ?? undefined, at: Date.now(), settled: true };
			this.error = null;
		} catch (e) {
			// An abort is a question withdrawn, not a question answered badly. It
			// must not surface as an error or a search box would flash red on
			// every keystroke — and it must not mark the entry settled, or the
			// superseding request would be considered redundant.
			if (isAbort(e)) return;

			this.#entries[key] = {
				value: this.#entries[key]?.value,
				at: Date.now(),
				settled: true
			};
			this.error = e instanceof Error ? e.message : String(e);
		} finally {
			this.#inFlight.delete(key);
			this.#controllers.delete(key);
		}
	}
}

function isAbort(e: unknown): boolean {
	return e instanceof DOMException ? e.name === 'AbortError' : (e as Error)?.name === 'AbortError';
}
