import type { ApiSignalRead } from '$lib/data/api';
import { provider } from '$lib/data/provider';
import type { Failure } from '$lib/domain/failure';
import { Resource } from '$lib/state/resource.svelte';

/**
 * Single-symbol Signal Read loader for the Screener Quick-Preview Drawer (#492).
 *
 * Uses `Resource` directly against `/api/read/[symbol]` with the same 15-minute
 * TTL as the watchlist rail, strictly on demand for whichever single match the
 * reader clicked — never bulk-polling rows, and kept separate from
 * `signalReads.svelte.ts` so previewing a candidate never cancels or reorders
 * the watchlist rail's serialised queue.
 */
const TTL_MS = 15 * 60_000;

const store = new Resource<ApiSignalRead>(
	(symbol, signal) =>
		provider.signalRead ? provider.signalRead(symbol, signal) : Promise.resolve(null),
	{ ttl: TTL_MS }
);

class PreviewReadState {
	get(symbol: string): ApiSignalRead | undefined {
		return store.get(symbol.toUpperCase());
	}

	pending(symbol: string): boolean {
		return store.pending(symbol.toUpperCase());
	}

	settled(symbol: string): boolean {
		return store.settled(symbol.toUpperCase());
	}

	failure(symbol: string): Failure | undefined {
		return store.failure(symbol.toUpperCase());
	}

	load(symbol: string, force = false): void {
		if (!symbol) return;
		store.load(symbol.toUpperCase(), force);
	}

	cancel(symbol: string): void {
		if (!symbol) return;
		store.cancel(symbol.toUpperCase());
	}
}

export const previewRead = new PreviewReadState();
