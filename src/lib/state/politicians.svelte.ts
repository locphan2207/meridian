import {
	isPreview,
	type ApiChamber,
	type ApiParty,
	type ApiPolitician,
	type ApiPoliticians,
	type ApiPoliticiansAnswer,
	type ApiPoliticiansWindow
} from '$lib/data/api';
import { provider } from '$lib/data/provider';
import type { Failure } from '$lib/domain/failure';
import { Resource } from './resource.svelte';

/**
 * The Politicians view: one window of congressional trades, and the reader's
 * filters over it.
 *
 * Keyed by window, because the window is the one choice that changes which
 * documents the server reads; the chamber, party, trade and member filters
 * are `$derived` in the page from the window's rows and never reach the
 * wire. They live here rather than in the page so leaving for the terminal
 * and coming back finds the same view.
 *
 * Five minutes, the route's own header. The collection runs twice a day, so
 * nothing here moves faster; it does not poll.
 *
 * **Plus** (#357). The route answers the whole record or, for a reader who
 * is not entitled, a free slice marked `preview`. The store holds whichever
 * came (`answer`); `get` is the whole only, so a panel handed a slice stays
 * in its loading or empty state until the lock UI draws it (#361).
 */

const TTL_MS = 5 * 60_000;

const feeds = new Resource<ApiPoliticiansAnswer>(
	(window, signal) => {
		if (!provider.politicians) return Promise.resolve(null);
		return provider.politicians(window as ApiPoliticiansWindow, signal);
	},
	{ ttl: TTL_MS }
);

/** Member pages, by bioguide ID, on the same five minutes. A 404 settles as none. */
const pages = new Resource<ApiPolitician>(
	(id, signal) => {
		if (!provider.politician) return Promise.resolve(null);
		return provider.politician(id, signal);
	},
	{ ttl: TTL_MS }
);

export type SideFilter = 'all' | 'purchase' | 'sale';

class PoliticiansState {
	window = $state<ApiPoliticiansWindow>('14D');
	chamber = $state<ApiChamber | 'all'>('all');
	party = $state<ApiParty | 'all'>('all');
	side = $state<SideFilter>('all');
	query = $state('');
	/** The member page's Transactions / Holdings switch; kept across members, as the filters are. */
	record = $state<'transactions' | 'holdings'>('transactions');

	/** The whole feed known for this window right now; never a slice. Never starts a request. */
	get(window: ApiPoliticiansWindow): ApiPoliticians | undefined {
		const answer = feeds.get(window);
		return answer && !isPreview(answer) ? answer : undefined;
	}

	/** Whatever the route answered for this window — the whole feed or the free slice. */
	answer(window: ApiPoliticiansWindow): ApiPoliticiansAnswer | undefined {
		return feeds.get(window);
	}

	pending(window: ApiPoliticiansWindow): boolean {
		return feeds.pending(window);
	}

	settled(window: ApiPoliticiansWindow): boolean {
		return feeds.settled(window);
	}

	failure(window: ApiPoliticiansWindow): Failure | undefined {
		return feeds.failure(window);
	}

	/** Idempotent and TTL-gated: safe from an `$effect`. */
	load(window: ApiPoliticiansWindow, force = false): void {
		feeds.load(window, force);
	}

	/* ---- One member's page ---- */

	member(id: string): ApiPolitician | undefined {
		return pages.get(id);
	}

	memberPending(id: string): boolean {
		return pages.pending(id);
	}

	memberSettled(id: string): boolean {
		return pages.settled(id);
	}

	memberFailure(id: string): Failure | undefined {
		return pages.failure(id);
	}

	/** Idempotent and TTL-gated: safe from an `$effect`. */
	loadMember(id: string, force = false): void {
		pages.load(id, force);
	}
}

export const politicians = new PoliticiansState();
