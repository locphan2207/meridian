/**
 * Feed health.
 *
 * The design specifies a stale state precisely: a down-coloured banner with a
 * pulsing dot and Retry, values still visible at 45% opacity but no longer
 * updating, and The read holding its last sentence with an "as of HH:MM" stamp.
 * Modelling it as explicit state — rather than inferring it from a failed
 * request — is what lets the whole terminal degrade together.
 */
export type FeedStatus = 'live' | 'stale' | 'error';

class FeedState {
	status = $state<FeedStatus>('live');
	/** The timestamp The read freezes at when the feed drops. */
	asOf = $state('15:41');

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
		this.asOf = at.toLocaleTimeString('en-US', {
			hour: '2-digit',
			minute: '2-digit',
			hour12: false,
			timeZone: 'America/New_York'
		});
		this.status = 'stale';
	}

	retry(): void {
		this.status = 'live';
		this.#retry?.();
	}
}

export const feed = new FeedState();
