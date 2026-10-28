import type { ApiIncome } from '$lib/data/api';
import { provider } from '$lib/data/provider';
import type { Failure } from '$lib/domain/failure';
import { Resource } from './resource.svelte';

/**
 * The latest filed quarter's income statement — the Earnings tab's Flow view.
 *
 * Six hours, matching the route's own cache. The figures change when a 10-Q
 * is filed and at no other time, so asking more often would spend SEC requests
 * to be told the same quarter.
 *
 * **Absent is a real answer and is cached like any other.** A fund or a 20-F
 * filer answers with `absent`, the view states why, and the store stops
 * asking. `pending` is what tells that from still loading — a skeleton means
 * ask again, a stated absence means stop.
 *
 * Its own store rather than a field on the earnings history: a separate read
 * against a separate upstream, so the SEC failing leaves the Bars and Table
 * views drawing, and the flow's error is scoped to the flow.
 */

const TTL_MS = 6 * 60 * 60_000;

const statements = new Resource<ApiIncome>(
	(symbol, signal) => {
		if (!provider.income) return Promise.resolve(null);
		return provider.income(symbol, signal);
	},
	{ ttl: TTL_MS }
);

class IncomeState {
	/** What is known for this symbol right now. Never starts a request. */
	get(symbol: string): ApiIncome | undefined {
		return statements.get(symbol.toUpperCase());
	}

	pending(symbol: string): boolean {
		return statements.pending(symbol.toUpperCase());
	}

	settled(symbol: string): boolean {
		return statements.settled(symbol.toUpperCase());
	}

	/** Why this symbol's read failed. Per symbol, as the other per-name stores keep it. */
	failure(symbol: string): Failure | undefined {
		return statements.failure(symbol.toUpperCase());
	}

	/** `force` is the error panel's retry; see `Resource.load`. */
	load(symbol: string, force = false): void {
		if (!symbol) return;
		statements.load(symbol.toUpperCase(), force);
	}
}

export const income = new IncomeState();
