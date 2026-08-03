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

	get stale(): boolean {
		return this.status === 'stale';
	}

	markStale(): void {
		this.status = 'stale';
	}

	retry(): void {
		this.status = 'live';
	}
}

export const feed = new FeedState();
