import { untrack as peek } from 'svelte';

import type { ApiOverview } from '$lib/data/api';
import { provider } from '$lib/data/provider';

/**
 * The market-wide reading: sectors, breadth, session status, fear & greed.
 *
 * Not keyed, because there is one market. That sounds trivial and is the point
 * of the module: **fear & greed is a property of the market, not of a symbol.**
 * The simulated dataset gave every ticker its own score, which was never a real
 * quantity — CNN publishes one composite index for the whole tape. So the
 * Sentiment tab and the right rail read the same number here, and it is the
 * same number the market map's headline is derived from.
 *
 * ## Started once, by the shell
 *
 * Both the map and the top bar want this, and polling it twice would be two
 * requests for one fact. `start()` is reference-counted so each caller can
 * start and stop independently without either turning the other off.
 *
 * ## Paused while nobody is looking
 *
 * A hidden tab does not poll. This read is not cheap on the far side: the
 * server prices the map's five hundred names in twenty-five Nasdaq requests,
 * and it only re-prices when asked. One tab left open behind others overnight
 * was enough to keep that cycle running every minute — some thirty-six
 * thousand upstream requests a day on behalf of nobody. Browsers do throttle
 * timers in background tabs, but to about once a minute, which is this poll's
 * own cadence, so it saved nothing here.
 *
 * Coming back calls the TTL-gated `load()` rather than forcing one, so a
 * glance at another tab costs nothing and a tab left for an hour opens onto
 * the current tape instead of the one it was hidden on.
 */

const POLL_MS = 60_000;

/**
 * How long a settled tape stands before an incidental `load()` refetches it.
 *
 * The timer below is the intended cadence and passes `force`, so this only
 * dedupes the *other* callers — the shell's `start()`, and the terminal page,
 * which calls `load()` from an effect that reruns on every symbol change. Those
 * were each a second request for a figure the poll was already keeping current.
 */
const TTL_MS = POLL_MS;

class TapeState {
	overview = $state<ApiOverview | undefined>(undefined);
	pending = $state(false);
	error = $state<string | null>(null);

	#timer: ReturnType<typeof setInterval> | null = null;
	#users = 0;
	#inFlight = false;
	/** When the last attempt settled. Plain: control flow, not display. */
	#loadedAt = 0;

	/** Whether a request has ever settled, so "no data" can be told from "waiting". */
	settled = $state(false);

	/** Begins polling. Balanced by `stop()`; safe to call from several places. */
	start(): void {
		this.#users += 1;
		this.load();
		if (this.#users > 1) return;
		document.addEventListener('visibilitychange', this.#onVisibility);
		if (!document.hidden) this.#resume();
	}

	stop(): void {
		this.#users = Math.max(0, this.#users - 1);
		if (this.#users > 0) return;
		document.removeEventListener('visibilitychange', this.#onVisibility);
		this.#pause();
	}

	#onVisibility = (): void => {
		if (document.hidden) return this.#pause();
		this.load();
		this.#resume();
	};

	#resume(): void {
		if (this.#timer) return;
		// Forced: the timer *is* the cadence, so it must not be deduped by the
		// TTL it is pacing.
		this.#timer = setInterval(() => this.load(true), POLL_MS);
	}

	#pause(): void {
		if (!this.#timer) return;
		clearInterval(this.#timer);
		this.#timer = null;
	}

	/**
	 * One-shot. Idempotent while a request is out *and* for the TTL after it
	 * settles, so it is safe in an effect that reruns.
	 *
	 * `force` is for the two callers that mean "now regardless": the poll timer,
	 * and the map's "Try again" — which would otherwise be swallowed by the TTL
	 * stamped by the failure it is retrying.
	 */
	load(force = false): void {
		if (this.#inFlight || !provider.overview) return;
		if (!force && Date.now() - this.#loadedAt < TTL_MS) return;
		this.#inFlight = true;
		// `peek` because the shell calls `start()` — and so this — from inside an
		// `$effect`. Reading `settled` normally subscribed that effect to it, so
		// the flip to `true` when the first read landed tore the effect down and
		// re-ran it: `stop()` then `start()`, which polled the tape a second time
		// on every page load. Only `pending` and `overview` are rendered.
		if (!peek(() => this.settled)) this.pending = true;

		void provider
			.overview()
			.then((tape) => {
				if (tape) this.overview = tape;
				this.error = null;
			})
			.catch((e: unknown) => {
				// The map keeps the last tape it had rather than emptying. A
				// failed refresh is a stale map, not an absent market.
				this.error = e instanceof Error ? e.message : String(e);
			})
			.finally(() => {
				this.#inFlight = false;
				this.pending = false;
				this.settled = true;
				this.#loadedAt = Date.now();
			});
	}
}

export const tape = new TapeState();
