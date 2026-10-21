import type { ApiCrowd } from '$lib/data/api';
import { provider } from '$lib/data/provider';
import type { Failure } from '$lib/domain/failure';
import { Resource } from './resource.svelte';

/**
 * Retail positioning, from Stocktwits' tagged messages.
 *
 * Read the `ApiCrowd` docblock in `api.ts` before rendering any of this. The
 * short version: it is **not a survey and not "the crowd"**, it is the bull/bear
 * split of the subset of recent messages whose authors tagged one, and the
 * panel is expected to say what the split is of. `tagged` and `messages` are
 * both on the record for that reason.
 *
 * Failure is quiet. A name nobody is posting about answers 404 and settles
 * empty, which is an ordinary state for most listings rather than a fault —
 * it must not raise the stale banner, and it must not render as 50/50.
 */

const TTL_MS = 5 * 60_000;

const crowds = new Resource<ApiCrowd>((symbol, signal) => {
	if (!provider.crowd) return Promise.resolve(null);
	return provider.crowd(symbol, signal);
}, { ttl: TTL_MS });

class CrowdState {
	get(symbol: string): ApiCrowd | undefined {
		return crowds.get(symbol.toUpperCase());
	}

	pending(symbol: string): boolean {
		return crowds.pending(symbol.toUpperCase());
	}

	/** Settled with nothing means nobody is posting — a real answer. */
	settled(symbol: string): boolean {
		return crowds.settled(symbol.toUpperCase());
	}

	/** A Stocktwits outage, as distinct from the 404 a quiet name settles with. */
	failure(symbol: string): Failure | undefined {
		return crowds.failure(symbol.toUpperCase());
	}

	load(symbol: string, force = false): void {
		if (!symbol) return;
		crowds.load(symbol.toUpperCase(), force);
	}
}

export const crowd = new CrowdState();
