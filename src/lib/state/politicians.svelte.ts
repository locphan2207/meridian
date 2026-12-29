import type { ApiChamber, ApiParty, ApiPolitician, ApiPoliticians, ApiPoliticiansWindow } from '$lib/data/api';
import { provider } from '$lib/data/provider';
import type { Failure } from '$lib/domain/failure';
import { metrics } from './metrics.svelte';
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
 * **Plus**. Nothing free reads the feed, so a reader who is not entitled is
 * refused `402` before the read, as on a member page (owner, 10 December
 * 2026: the whole feature is locked); `failure` carries it and the page
 * draws the lock card and its fictional sample (`isRefusal`).
 */

const TTL_MS = 5 * 60_000;
const FILTER_QUERY_DEBOUNCE_MS = 350;

const feeds = new Resource<ApiPoliticians>(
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

	#queryTimer: ReturnType<typeof setTimeout> | null = null;
	#lastTrackedQuery = '';

	setWindow(window: ApiPoliticiansWindow): void {
		if (window === this.window) return;
		this.window = window;
		metrics.track('congress.window_change');
	}

	setChamber(chamber: ApiChamber | 'all'): void {
		if (chamber === this.chamber) return;
		this.chamber = chamber;
		metrics.track('congress.filter');
	}

	setParty(party: ApiParty | 'all'): void {
		if (party === this.party) return;
		this.party = party;
		metrics.track('congress.filter');
	}

	setSide(side: SideFilter): void {
		if (side === this.side) return;
		this.side = side;
		metrics.track('congress.filter');
	}

	setQuery(q: string): void {
		this.query = q;
		if (this.#queryTimer) {
			clearTimeout(this.#queryTimer);
			this.#queryTimer = null;
		}
		const key = q.trim().toLowerCase();
		if (!key) {
			this.#lastTrackedQuery = '';
			return;
		}
		this.#queryTimer = setTimeout(() => {
			this.#queryTimer = null;
			if (key === this.#lastTrackedQuery) return;
			this.#lastTrackedQuery = key;
			metrics.track('congress.filter');
		}, FILTER_QUERY_DEBOUNCE_MS);
	}

	clearFilters(): void {
		const hadFilter =
			this.chamber !== 'all' ||
			this.party !== 'all' ||
			this.side !== 'all' ||
			this.query.trim() !== '';
		if (this.#queryTimer) {
			clearTimeout(this.#queryTimer);
			this.#queryTimer = null;
		}
		this.#lastTrackedQuery = '';
		this.chamber = 'all';
		this.party = 'all';
		this.side = 'all';
		this.query = '';
		if (hadFilter) metrics.track('congress.filter');
	}

	/** The feed known for this window right now. Never starts a request. */
	get(window: ApiPoliticiansWindow): ApiPoliticians | undefined {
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
