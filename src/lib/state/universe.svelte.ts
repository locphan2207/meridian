import { untrack as peek } from 'svelte';

import type { ApiScreenRow } from '$lib/data/api';
import { provider } from '$lib/data/provider';
import { toRow, type ScreenerName } from '$lib/domain/screenerQuery';

/**
 * The largest listings, held in every tab: the search box's instant matches,
 * its sector suggestions and the watchlist rail's add-symbol suggestions.
 *
 * Not the screener. The screener searches every listing on the server
 * (`/api/screen`); this is the head of the same rows (`/api/universe`),
 * small enough to match on each keystroke without a round trip. The
 * long tail is the lookup's job.
 */

/** How long a settled list stands before `load()` fetches it again. */
const UNIVERSE_TTL_MS = 60_000;

class UniverseState {
	rows = $state<ApiScreenRow[]>([]);
	names: ScreenerName[] = $derived(this.rows.map(toRow));
	pending = $state(false);
	error = $state<string | null>(null);
	settled = $state(false);

	#loading = false;
	#loadedAt = 0;

	/** Idempotent and TTL-gated; safe from an effect. */
	load(force = false): void {
		if (this.#loading || !provider.universe) return;
		if (!force && Date.now() - this.#loadedAt < UNIVERSE_TTL_MS) return;
		this.#loading = true;
		// `peek`: the shell calls this from an `$effect`, which must not
		// subscribe to `settled` and rerun when it flips.
		if (!peek(() => this.settled)) this.pending = true;

		void provider
			.universe()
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
				this.#loadedAt = Date.now();
			});
	}
}

export const universe = new UniverseState();
