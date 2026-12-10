import { isLocked, type ApiOwnership, type ApiOwnershipAnswer } from '$lib/data/api';
import { provider } from '$lib/data/provider';
import type { Failure } from '$lib/domain/failure';
import { Resource } from './resource.svelte';

/**
 * Who owns a symbol, and who has been trading it.
 *
 * An hour, matching the route's own header. A Form 4 is filed within two
 * business days of the trade and a 13F once a quarter, so nothing here moves
 * on a tick — but filings do land through the day, which is why this is an hour
 * rather than the six the company record gets.
 *
 * **Empty is a real answer and is cached like any other.** An ETF has no
 * insiders and a recent listing has no institutional register; both settle with
 * nothing and the tab must stop asking. It tells that from "still loading"
 * through `pending`, which is the distinction `resource.svelte.ts` exists to
 * keep — a skeleton means ask again, a dash means stop.
 *
 * Read by one tab, so it is its own store rather than four more fields on the
 * company record every symbol loads.
 *
 * **Plus**. The route answers the whole record or, for a reader who is not
 * entitled, a locked answer marked `locked`, carrying only what a free
 * feature reads (`domain/lockedAnswers.ts`). The store holds whichever came
 * (`answer`); `get` is the whole only, and the panel draws the lock card
 * alone over a locked answer (owner, 10 December 2026).
 */

const TTL_MS = 60 * 60_000;

const records = new Resource<ApiOwnershipAnswer>(
	(symbol, signal) => {
		if (!provider.ownership) return Promise.resolve(null);
		return provider.ownership(symbol, signal);
	},
	{ ttl: TTL_MS }
);

class OwnershipState {
	/** The whole record known for this symbol right now; never a locked answer. Never starts a request. */
	get(symbol: string): ApiOwnership | undefined {
		const answer = records.get(symbol.toUpperCase());
		return answer && !isLocked(answer) ? answer : undefined;
	}

	/** Whatever the route answered — the whole or the locked answer. Signal Read reads this. */
	answer(symbol: string): ApiOwnershipAnswer | undefined {
		return records.get(symbol.toUpperCase());
	}

	pending(symbol: string): boolean {
		return records.pending(symbol.toUpperCase());
	}

	/** Settled with no filings means nobody has filed on this name. */
	settled(symbol: string): boolean {
		return records.settled(symbol.toUpperCase());
	}

	/**
	 * Why this symbol's read failed. Per symbol rather than the resource's
	 * last error, which belonged to whichever symbol failed most recently.
	 */
	failure(symbol: string): Failure | undefined {
		return records.failure(symbol.toUpperCase());
	}

	/** `force` is the error panel's retry; see `Resource.load`. */
	load(symbol: string, force = false): void {
		if (!symbol) return;
		records.load(symbol.toUpperCase(), force);
	}
}

export const ownership = new OwnershipState();
