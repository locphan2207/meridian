import { untrack as peek } from 'svelte';

import { isLocked, type ApiMacro, type ApiMacroAnswer } from '$lib/data/api';
import { provider } from '$lib/data/provider';

/**
 * The policy view — the FOMC calendar, the target range, the releases, the curve.
 *
 * Not keyed, for the same reason `tape.svelte.ts` is not: there is one policy
 * rate. It is a fact about the rates every other figure in the terminal is
 * priced off, not about any one listing, and a per-symbol copy of it would be
 * the same mistake the simulated dataset made when it gave every ticker its own
 * fear & greed score.
 *
 * **It does not poll.** Everything on this view moves on a schedule measured in
 * days: the Committee meets eight times a year, the curve is published once
 * after the close, the reference rates once a morning. The one thing that
 * changes intraday is a release actual landing, and a timer fast enough to
 * catch that would spend a request a minute to be handed the same rows all day.
 * A `load()` on mount plus the TTL below is the honest cadence, and `at` is on
 * the wire so the panel can stamp what it has rather than implying it is live.
 *
 * **Plus**. The route answers the whole record or, for a reader who is not
 * entitled, a locked answer marked `locked`, carrying only what a free
 * feature reads (`domain/lockedAnswers.ts`). The store holds whichever came
 * (`answer`); `get` is the whole only, and the panel draws the lock card
 * alone over a locked answer (owner, 10 December 2026).
 */

const TTL_MS = 5 * 60_000;

function whole(answer: ApiMacroAnswer | undefined): ApiMacro | undefined {
	return answer && !isLocked(answer) ? answer : undefined;
}

class MacroState {
	/** Whatever the route answered — the whole view or the locked one. The rail's Rates block reads this. */
	answer = $state<ApiMacroAnswer | undefined>(undefined);
	/** The whole view; never a locked answer. */
	view = $derived(whole(this.answer));
	pending = $state(false);
	error = $state<string | null>(null);

	/** Whether a request has ever settled, so "no data" can be told from "waiting". */
	settled = $state(false);

	#inFlight = false;
	/** When the last attempt settled. Plain: control flow, not display. */
	#loadedAt = 0;

	/**
	 * Idempotent while a request is out and for the TTL after it settles, so it
	 * is safe to call from an `$effect` that reruns on every render.
	 *
	 * `force` is for the error panel's "Try again", which would otherwise be
	 * swallowed by the TTL stamped by the very failure it is retrying.
	 */
	load(force = false): void {
		if (this.#inFlight || !provider.macro) return;
		if (!force && Date.now() - this.#loadedAt < TTL_MS) return;

		this.#inFlight = true;
		// `peek` for the reason `tape.svelte.ts` gives at length: this is called
		// from an effect, and reading `settled` normally would subscribe that
		// effect to the flag this call is about to write.
		if (!peek(() => this.settled)) this.pending = true;

		void provider
			.macro()
			.then((view) => {
				if (view) this.answer = view;
				this.error = null;
			})
			.catch((e: unknown) => {
				this.error = e instanceof Error ? e.message : String(e);
			})
			.finally(() => {
				this.#inFlight = false;
				this.#loadedAt = Date.now();
				this.pending = false;
				this.settled = true;
			});
	}
}

export const macro = new MacroState();
