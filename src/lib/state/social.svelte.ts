import type { ApiSymbolSocial } from '$lib/data/api';
import { provider } from '$lib/data/provider';
import type { Failure } from '$lib/domain/failure';
import { Resource } from './resource.svelte';

/**
 * Reddit chatter for the selected name.
 *
 * The same `Resource` shape as `crowd.svelte.ts`, with one behavioural
 * difference worth knowing before rendering it: **a quiet name settles with a
 * record, not with nothing.** Stocktwits has no stream at all for a symbol
 * nobody posts about, so `crowd` legitimately settles empty. Here the server
 * holds a complete snapshot of the hour and answers 200 with the counts absent
 * — "we looked and it is not being discussed" — so `get()` returning a value
 * whose `mentions` is `undefined` is the ordinary state of most listings and is
 * information rather than a gap.
 *
 * The TTL matches the collection cadence rather than the crowd's five minutes.
 * The upstream behind this recomputes hourly at best, so re-asking sooner would
 * spend a request to be told the same number.
 */

const TTL_MS = 30 * 60_000;

const chatter = new Resource<ApiSymbolSocial>((symbol, signal) => {
	if (!provider.social) return Promise.resolve(null);
	return provider.social(symbol, signal);
}, { ttl: TTL_MS });

class SocialState {
	get(symbol: string): ApiSymbolSocial | undefined {
		return chatter.get(symbol.toUpperCase());
	}

	pending(symbol: string): boolean {
		return chatter.pending(symbol.toUpperCase());
	}

	settled(symbol: string): boolean {
		return chatter.settled(symbol.toUpperCase());
	}

	/**
	 * Why the reading did not answer. A failed read settles with nothing, and
	 * nothing must not be drawn as "not being discussed" — that sentence is a
	 * claim about the name, and an ApeWisdom outage makes no claim at all.
	 */
	failure(symbol: string): Failure | undefined {
		return chatter.failure(symbol.toUpperCase());
	}

	load(symbol: string, force = false): void {
		if (!symbol) return;
		chatter.load(symbol.toUpperCase(), force);
	}
}

export const social = new SocialState();
