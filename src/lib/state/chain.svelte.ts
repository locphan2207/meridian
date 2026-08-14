import type { ApiChain } from '$lib/data/api';
import { provider } from '$lib/data/provider';
import { Resource } from './resource.svelte';

/**
 * The option chain, keyed by symbol and expiry.
 *
 * An absent expiry means "the nearest one", which is how the tab opens: the
 * first response is also what tells the UI which expiry chips exist, since
 * `ApiChain.expiries` carries the whole listed set. So the sequence is always
 * ask for nothing in particular, render the chips from what comes back, then
 * ask again by date when one is clicked.
 *
 * ## `undefined` here has two meanings and the UI must tell them apart
 *
 * Most listings have no options at all. That comes back as a 404 from the route
 * and settles as an empty entry — a real answer, cached, meaning *this name has
 * no chain*. A symbol still in flight is `pending`. The tab should say "no
 * listed options" for the first and draw a skeleton for the second; drawing an
 * empty grid for both was the old behaviour and it read as a bug either way.
 */

const TTL_MS = 2 * 60_000;

const key = (symbol: string, expiry?: string) => `${symbol.toUpperCase()}|${expiry ?? ''}`;

const chains = new Resource<ApiChain>((compound, signal) => {
	const [symbol, expiry] = compound.split('|');
	if (!provider.chain) return Promise.resolve(null);
	return provider.chain(symbol, expiry || undefined, signal);
}, { ttl: TTL_MS });

class ChainState {
	get(symbol: string, expiry?: string): ApiChain | undefined {
		return chains.get(key(symbol, expiry));
	}

	pending(symbol: string, expiry?: string): boolean {
		return chains.pending(key(symbol, expiry));
	}

	/** True once we have asked and been answered — including "there are none". */
	settled(symbol: string, expiry?: string): boolean {
		return chains.settled(key(symbol, expiry));
	}

	get error(): string | null {
		return chains.error;
	}

	load(symbol: string, expiry?: string): void {
		if (!symbol) return;
		chains.load(key(symbol, expiry));
	}
}

export const chain = new ChainState();
