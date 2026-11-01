import type { ApiChamber, ApiParty, ApiPoliticians, ApiPoliticiansWindow } from '$lib/data/api';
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
 */

const TTL_MS = 5 * 60_000;

const feeds = new Resource<ApiPoliticians>(
	(window, signal) => {
		if (!provider.politicians) return Promise.resolve(null);
		return provider.politicians(window as ApiPoliticiansWindow, signal);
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

	/** What is known for this window right now. Never starts a request. */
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
}

export const politicians = new PoliticiansState();
