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

/**
 * The time the feed was lost, on the reader's clock with its zone: "11:32 AM PST".
 *
 * It used to be `HH:MM` on New York's clock with "ET" after it. That is the
 * clock a session is *scheduled* on, but this is not a schedule — it is when
 * the last price arrived, and the owner asked (November 2026) that every such
 * stamp be the browser's own time rather than always ET.
 */
function localClock(at: Date = new Date()): string {
	return at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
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
	asOf = $state(localClock());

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
		this.asOf = localClock(at);
		this.status = 'stale';
	}

	retry(): void {
		this.status = 'live';
		this.#retry?.();
	}
}

export const feed = new FeedState();
