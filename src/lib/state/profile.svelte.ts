import type { ApiProfile } from "$lib/data/api";
import { provider } from "$lib/data/provider";
import type { Failure } from "$lib/domain/failure";
import { Resource } from "./resource.svelte";

/**
 * The company profile at the top of Overview.
 *
 * An hour, shorter than the route's day on purpose. A complete profile asked
 * for again is answered by the edge and costs no upstream read; a profile
 * that came back with a read missing is held for five minutes by the server,
 * and an hour here is what lets an open tab pick up the filled-in one
 * without holding the hole for the day a complete answer earns.
 *
 * **A fund's empty profile is a real answer and is cached like any other.**
 * `pending` is what tells it from still loading.
 *
 * Its own store, read by one block, for the reason the ownership store is:
 * three upstreams nothing else on the page reads.
 */

const TTL_MS = 60 * 60_000;

const profiles = new Resource<ApiProfile>(
  (symbol, signal) => {
    if (!provider.companyProfile) return Promise.resolve(null);
    return provider.companyProfile(symbol, signal);
  },
  { ttl: TTL_MS },
);

class ProfileState {
  /** What is known for this symbol right now. Never starts a request. */
  get(symbol: string): ApiProfile | undefined {
    return profiles.get(symbol.toUpperCase());
  }

  pending(symbol: string): boolean {
    return profiles.pending(symbol.toUpperCase());
  }

  settled(symbol: string): boolean {
    return profiles.settled(symbol.toUpperCase());
  }

  /** Why this symbol's read failed. Per symbol, as the other per-name stores keep it. */
  failure(symbol: string): Failure | undefined {
    return profiles.failure(symbol.toUpperCase());
  }

  /** `force` is the error panel's retry; see `Resource.load`. */
  load(symbol: string, force = false): void {
    if (!symbol) return;
    profiles.load(symbol.toUpperCase(), force);
  }
}

export const profile = new ProfileState();
