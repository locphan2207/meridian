import { untrack as peek } from 'svelte';

import type { ApiRow, ApiUniverseRow } from '$lib/data/api';
import { provider } from '$lib/data/provider';

/**
 * The live universe, and the per-symbol columns hydrated on top of it.
 *
 * The split here is forced by the upstreams and is the whole design of the
 * module. `ApiUniverseRow` — price, day move, market cap, sector, volume — comes
 * back for thousands of names in **one** read, which is what makes a live market
 * map possible at all. `ApiRow` — P/E, yield, beta, RSI, implied-vol rank,
 * analyst consensus — is five reads **per symbol**.
 *
 * The version this replaces showed both for sixty names at once, because both
 * were derived from a hash of the ticker and so cost nothing. Real ones cost
 * requests, so only the rows actually on screen are hydrated: the screener asks
 * for its visible page, and scrolling asks for the next one.
 *
 * ## Why `request` coalesces
 *
 * Twenty rows mounting in the same tick would otherwise call this twenty times.
 * The queue drains on a microtask, so one screen of rows becomes one batched
 * request, capped at what the route accepts.
 */

/** The route caps here too; matching it keeps the failure at the caller. */
const BATCH_MAX = 40;

/** Detail columns are static enough to hold for the session's practical life. */
const DETAIL_TTL_MS = 60 * 60_000;

/**
 * How long a settled universe stands before `load()` will fetch it again.
 *
 * Sixty seconds, matching the `maxAge: 60` the route already serves it with, so
 * the client and the HTTP cache agree on how old this is allowed to be.
 *
 * There was no TTL here at all, and `load()` guarded only on the in-flight flag
 * — which reads as idempotent and is not, because the flag clears the moment the
 * request settles. `screener.load()` calls this on every filter and sort change
 * (its docblock says "idempotent and TTL-gated"), so changing a filter refetched
 * all ~5,800 names. The claim was true of `request()` below, which does have a
 * TTL, and false of this.
 */
const UNIVERSE_TTL_MS = 60_000;

class UniverseState {
	rows = $state<ApiUniverseRow[]>([]);
	pending = $state(false);
	error = $state<string | null>(null);
	/** Whether the universe read has settled, so empty can be told from waiting. */
	settled = $state(false);

	#details = $state<Record<string, ApiRow>>({});
	#detailAt = new Map<string, number>();
	#inFlight = new Set<string>();

	#queue = new Set<string>();
	#scheduled = false;

	#loading = false;
	/** When the last universe attempt settled. Plain: control flow, not display. */
	#loadedAt = 0;

	/**
	 * The universe. Idempotent; safe from an effect.
	 *
	 * `force` is what the screener's "Try again" passes: after a failure the
	 * attempt is stamped like any other, so without it the retry button would be
	 * swallowed by the TTL for a minute and appear to do nothing.
	 */
	load(limit?: number, force = false): void {
		if (this.#loading || !provider.universe) return;
		if (!force && Date.now() - this.#loadedAt < UNIVERSE_TTL_MS) return;
		this.#loading = true;
		// `peek` for the reason given in `tape.svelte.ts`: the shell calls this
		// from an `$effect`, and subscribing that effect to `settled` made the
		// flip to `true` re-run it — refetching all ~5,800 names a second time,
		// since there is no TTL here to catch it on the way back through.
		if (!peek(() => this.settled)) this.pending = true;

		void provider
			.universe(limit)
			.then((rows) => {
				this.rows = rows;
				this.error = null;
			})
			.catch((e: unknown) => {
				this.error = e instanceof Error ? e.message : String(e);
			})
			.finally(() => {
				this.#loading = false;
				this.pending = false;
				this.settled = true;
				// Stamped on failure too, so a filter change against a dead
				// upstream backs off for the TTL instead of re-asking each time.
				// Explicit retry passes `force` and is unaffected.
				this.#loadedAt = Date.now();
			});
	}

	/** Hydrated columns for one symbol. Pure read — `request` is what fetches. */
	detail(symbol: string): ApiRow | undefined {
		return this.#details[symbol.toUpperCase()];
	}

	detailPending(symbol: string): boolean {
		return this.#inFlight.has(symbol.toUpperCase());
	}

	/**
	 * Queues symbols for hydration, batched.
	 *
	 * Skips anything already known, already in flight, or asked for inside the
	 * TTL — so calling it from a `$derived`-driven effect on every scroll is
	 * cheap, and the same page of rows does not re-request itself.
	 */
	request(symbols: string[]): void {
		if (!provider.rows) return;

		const now = Date.now();
		for (const raw of symbols) {
			const symbol = raw.toUpperCase();
			if (!symbol) continue;
			if (this.#inFlight.has(symbol)) continue;
			if (now - (this.#detailAt.get(symbol) ?? 0) < DETAIL_TTL_MS) continue;
			this.#queue.add(symbol);
		}

		if (!this.#queue.size || this.#scheduled) return;

		// Drained on a microtask so a screen of rows mounting together becomes
		// one request rather than one per row.
		this.#scheduled = true;
		void Promise.resolve().then(() => this.#drain());
	}

	#drain(): void {
		this.#scheduled = false;

		const batch = [...this.#queue].slice(0, BATCH_MAX);
		if (!batch.length) return;
		for (const s of batch) this.#queue.delete(s);

		const now = Date.now();
		for (const s of batch) {
			this.#inFlight.add(s);
			// Stamped before the wire, so a second pass inside the round trip
			// doesn't queue the same symbols again.
			this.#detailAt.set(s, now);
		}

		void provider
			.rows!(batch)
			.then((rows) => {
				for (const row of rows) this.#details[row.symbol] = row;
			})
			.catch(() => {
				// Released so a later pass retries. Meanwhile those columns read
				// as absent, which is the honest state: we don't know them.
				for (const s of batch) this.#detailAt.delete(s);
			})
			.finally(() => {
				for (const s of batch) this.#inFlight.delete(s);
				// Anything queued while this batch was out goes now.
				if (this.#queue.size && !this.#scheduled) {
					this.#scheduled = true;
					void Promise.resolve().then(() => this.#drain());
				}
			});
	}
}

export const universe = new UniverseState();
