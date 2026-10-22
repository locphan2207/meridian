/**
 * Feed health.
 *
 * The design specifies a stale state precisely: a down-coloured banner with a
 * pulsing dot and Retry, values still visible at 45% opacity but no longer
 * updating, and Signal Read holding its last sentence with an "as of HH:MM" stamp.
 * Modelling it as explicit state — rather than inferring it from a failed
 * request — is what lets the whole terminal degrade together.
 */
export type FeedStatus = 'live' | 'stale' | 'error';

/** `HH:MM` in the only timezone a US session is defined in. */
function easternClock(at: Date = new Date()): string {
	return at.toLocaleTimeString('en-US', {
		hour: '2-digit',
		minute: '2-digit',
		hour12: false,
		timeZone: 'America/New_York'
	});
}

class FeedState {
	status = $state<FeedStatus>('live');
	/**
	 * The timestamp Signal Read freezes at when the feed drops.
	 *
	 * Seeded from the real clock. It used to be the literal string `15:41` —
	 * the time showing in the design prototype's screenshots — which meant a
	 * terminal that dropped its feed before the first failure stamped an "as of"
	 * that was simply a number from a mockup.
	 */
	asOf = $state(easternClock());

	/**
	 * What Retry actually does. Registered by the live feed rather than
	 * imported, so this module stays a leaf — `live.svelte.ts` already depends
	 * on it, and importing back would close the cycle.
	 */
	#retry: (() => void) | null = null;

	get stale(): boolean {
		return this.status === 'stale';
	}

	onRetry(fn: () => void): void {
		this.#retry = fn;
	}

	/** Stamps the freeze time from a real clock instead of the fixed prototype one. */
	markStale(at: Date = new Date()): void {
		this.asOf = easternClock(at);
		this.status = 'stale';
	}

	retry(): void {
		this.status = 'live';
		this.#retry?.();
	}
}

export const feed = new FeedState();
