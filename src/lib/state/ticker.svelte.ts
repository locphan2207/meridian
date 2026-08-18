/**
 * One second, shared.
 *
 * Anything on screen that has to age — a countdown to the next poll, a wall
 * clock — needs something to invalidate it, and there is nothing in the data to
 * do that job: `nextPollAt` is written once per poll and then sits still while
 * the number under it has to change twenty times. So the reactive input is the
 * clock itself, and the clock is an outside system. That makes the `$effect`
 * that drives this **category 1** under the rule in `CLAUDE.md` —
 * synchronising an outside system, the same class as the URL sync and the
 * TradingView re-injection — and not a fetch and not a substitute for
 * `$derived`.
 *
 * ## Why it is one ticker rather than one per component
 *
 * Two components each running their own `setInterval` do not agree: they tick
 * on different phases, so a status chip and a panel header can be showing
 * `12s` and `13s` for the same deadline at the same moment. One shared stamp
 * makes that impossible, and costs one timer for the whole app rather than one
 * per mounted consumer.
 *
 * ## What consumers must do with it
 *
 * Derive from a **deadline**, never from a counter:
 *
 * ```ts
 * const left = $derived(Math.ceil((deadline - ticker.now) / 1000));   // right
 * ```
 *
 * A background tab has its timers throttled to something like once a minute,
 * so a counter that decrements per tick loses most of them and comes back
 * reading a number that was never true. Recomputing from `Date.now()` against
 * a fixed timestamp is correct however many ticks were dropped — the display
 * is late, but it is never wrong.
 *
 * `visibilitychange` restamps on return so the number is right on the frame
 * the tab is looked at rather than up to a second later.
 *
 * ## Refcounted, so it stops
 *
 * `watch()` is called from an `$effect` and returns that effect's teardown. The
 * interval exists only while something is actually rendering a value from it;
 * a terminal with no countdown on screen runs no timer at all.
 */

/** Coarse enough that a whole-second readout never skips, cheap enough to ignore. */
const TICK_MS = 1000;

class Ticker {
	/**
	 * Wall-clock milliseconds, restamped about once a second while watched.
	 *
	 * `$state` because it exists to be rendered — every read is a `$derived`
	 * turning it into something on screen. Nothing reads it for control flow.
	 */
	now = $state(Date.now());

	#timer: ReturnType<typeof setInterval> | null = null;
	#watchers = 0;

	/**
	 * Starts the tick if it isn't running, and hands back the teardown.
	 *
	 * ```svelte
	 * $effect(() => ticker.watch());
	 * ```
	 *
	 * The effect reads nothing reactive and writes nothing it reads, so it runs
	 * once on mount and tears down on unmount — it cannot self-invalidate the
	 * way the feed's start effect once did.
	 */
	watch(): () => void {
		this.#watchers += 1;
		if (this.#watchers === 1) this.#start();

		let released = false;
		return () => {
			if (released) return;
			released = true;
			this.#watchers -= 1;
			if (this.#watchers === 0) this.#stop();
		};
	}

	#stamp = (): void => {
		this.now = Date.now();
	};

	#onVisible = (): void => {
		if (!document.hidden) this.#stamp();
	};

	#start(): void {
		if (this.#timer) return;
		this.#stamp();
		this.#timer = setInterval(this.#stamp, TICK_MS);
		document.addEventListener('visibilitychange', this.#onVisible);
	}

	#stop(): void {
		if (this.#timer) clearInterval(this.#timer);
		this.#timer = null;
		document.removeEventListener('visibilitychange', this.#onVisible);
	}
}

export const ticker = new Ticker();
