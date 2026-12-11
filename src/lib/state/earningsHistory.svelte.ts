import { isLocked, type ApiEarningsAnswer, type ApiEarningsHistory } from '$lib/data/api';
import { provider } from '$lib/data/provider';
import type { Failure } from '$lib/domain/failure';
import { Resource } from './resource.svelte';

/**
 * The quarters a symbol has already reported.
 *
 * Six hours, matching the route's own cache. A reported quarter is a settled
 * fact and the only thing that changes this answer is the next print landing,
 * so re-asking on a shorter cadence would spend requests to be told the same
 * four rows.
 *
 * **Empty is a real answer and is cached like any other.** A listing that has
 * never reported and a fund that never will both settle with no prints, and
 * `cacheEmpty` is left at its default so the tab stops asking. The tab tells
 * that state from "still loading" through `pending`, which is the distinction
 * `resource.svelte.ts` exists to keep — a skeleton means ask again, a dash
 * means stop.
 *
 * The reaction columns are *not* here. They are computed in `domain/earnings.ts`
 * from the daily bars the terminal already holds, so this store carries the
 * accounting and nothing else — one fetch, not two, and no second copy of the
 * bars to fall out of step with the checks.
 *
 * **Plus**. The route answers the whole record or, for a reader who is not
 * entitled, a locked answer marked `locked`, carrying only what a free
 * feature reads (`domain/lockedAnswers.ts`). The store holds whichever came
 * (`answer`); `get` is the whole only, and the panel draws the lock card
 * alone over a locked answer (owner, 10 December 2026).
 */

const TTL_MS = 6 * 60 * 60_000;

const histories = new Resource<ApiEarningsAnswer>(
	(symbol, signal) => {
		if (!provider.earningsHistory) return Promise.resolve(null);
		return provider.earningsHistory(symbol, signal);
	},
	{ ttl: TTL_MS }
);

class EarningsHistoryState {
	/** The whole history known for this symbol right now; never a locked answer. Never starts a request. */
	get(symbol: string): ApiEarningsHistory | undefined {
		const answer = histories.get(symbol.toUpperCase());
		return answer && !isLocked(answer) ? answer : undefined;
	}

	/** Whatever the route answered — the whole or the locked answer. Signal Read and the chart's badges read this. */
	answer(symbol: string): ApiEarningsAnswer | undefined {
		return histories.get(symbol.toUpperCase());
	}

	pending(symbol: string): boolean {
		return histories.pending(symbol.toUpperCase());
	}

	/** Settled with no prints means this name has never reported. */
	settled(symbol: string): boolean {
		return histories.settled(symbol.toUpperCase());
	}

	/**
	 * Why this symbol's read failed. Per symbol rather than the resource's
	 * last error, which belonged to whichever symbol failed most recently.
	 */
	failure(symbol: string): Failure | undefined {
		return histories.failure(symbol.toUpperCase());
	}

	/** `force` is the error panel's retry; see `Resource.load`. */
	load(symbol: string, force = false): void {
		if (!symbol) return;
		histories.load(symbol.toUpperCase(), force);
	}
}

export const earningsHistory = new EarningsHistoryState();
