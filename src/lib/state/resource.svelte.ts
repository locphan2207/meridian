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
 * ## The rules it exists to enforce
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
 *
 * **"None" and "failed" are different answers too.** A failure settles the key
 * — a skeleton must end — but it also records `failure(key)`, with the status
 * the route answered. Without it a settled-and-empty key was the only shape an
 * outage could leave, so a `502` and a `402` both rendered as the absence
 * sentence a `404` earns. `domain/failure.ts` decides which one a panel draws.
 * The failure is per key: a store-wide `error` let one symbol's outage paint the
 * next symbol's panel, and let the next symbol's success erase it.
 */

import { untrack as peek } from 'svelte';
import { NotOk } from '$lib/data/meridian';
import type { Failure } from '$lib/domain/failure';

interface Entry<T> {
	value?: T;
	/** When the last attempt settled — success or failure. */
	at: number;
	/** True once a request has settled, whatever it returned. */
	settled: boolean;
	/** Why the last attempt did not answer. Cleared by the next one that does. */
	failure?: Failure;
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
	/**
	 * Keys with a request out.
	 *
	 * `$state`, and it has to be: `pending()` is read from `$derived` to choose
	 * between a skeleton and an em dash, and this was a plain `Set` — so the
	 * value it returned could never change *as far as a component was concerned*.
	 * Nothing invalidated on `add`, and by the time anything did invalidate (the
	 * entry landing in `#entries`) the key had already been deleted from here and
	 * `settled` was true. `pending()` was therefore false at every moment a
	 * component ever observed it, which is why the toolbar printed
	 * `O — H — L — C —` through every load despite being wired to it.
	 *
	 * The reads inside `load` go through `peek` for the reason the module
	 * docblock in `live.svelte.ts` gives at length: `load` is called from
	 * `$effect`s, and an effect that subscribes to the value its own call writes
	 * is the `effect_update_depth_exceeded` loop this codebase has already paid
	 * for once.
	 */
	#inFlight = $state<Record<string, true>>({});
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

	/**
	 * True while the first request for this key is out — or a retry of one that
	 * failed with nothing in hand, so "Try again" visibly does something rather
	 * than leaving the error panel up until the answer lands.
	 *
	 * Only with nothing in hand: a key that holds a value and whose last refresh
	 * failed is still drawing that value, and its next background refresh must
	 * not flash a skeleton over it — `bars.pending()` feeds the toolbar straight.
	 */
	pending(key: string): boolean {
		const entry = this.#entries[key];
		if (this.#inFlight[key] !== true) return false;
		return !entry?.settled || (entry.failure !== undefined && entry.value === undefined);
	}

	/** True once a request for this key has settled, whatever it returned. */
	settled(key: string): boolean {
		return this.#entries[key]?.settled ?? false;
	}

	/** Why the last request for this key failed, or `undefined` if it did not. */
	failure(key: string): Failure | undefined {
		return this.#entries[key]?.failure;
	}

	/**
	 * Fetches if the answer in hand is missing or past its TTL.
	 *
	 * Idempotent and cheap to call repeatedly — that is the whole contract, and
	 * what lets a component call it from an effect that reruns on every render.
	 *
	 * `force` is for an error panel's "Try again", and skips the TTL alone: a
	 * failure stamps the entry like any settled answer, so without it the retry
	 * would be swallowed as a question already answered. A request already out
	 * still blocks, forced or not — two would race to write the same key.
	 */
	load(key: string, force = false): void {
		if (!key) return;

		// Every read here decides what this method does next; none of it is
		// rendered. Wrapped in `peek` so calling `load` from an `$effect` does not
		// subscribe that effect to the state this call is about to write.
		const blocked = peek(() => {
			const entry = this.#entries[key];
			const fresh = entry?.settled && Date.now() - entry.at < this.options.ttl;
			const cacheable = this.options.cacheEmpty !== false || entry?.value !== undefined;
			return (!force && fresh && cacheable) || this.#inFlight[key] === true;
		});
		if (blocked) return;

		this.#inFlight[key] = true;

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
		delete this.#inFlight[key];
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

			const message = e instanceof Error ? e.message : String(e);
			this.#entries[key] = {
				value: this.#entries[key]?.value,
				at: Date.now(),
				settled: true,
				failure: e instanceof NotOk ? { message, status: e.status } : { message }
			};
			this.error = message;
		} finally {
			// Only this run's own marks. A cancelled run settles a tick after
			// `cancel` cleared them, and by then a fresh `load` of the key may be
			// out under a controller of its own.
			if (this.#controllers.get(key) === controller) {
				delete this.#inFlight[key];
				this.#controllers.delete(key);
			}
		}
	}
}

function isAbort(e: unknown): boolean {
	return e instanceof DOMException ? e.name === 'AbortError' : (e as Error)?.name === 'AbortError';
}
