/**
 * Somewhere to keep chatter that the upstreams do not keep themselves.
 *
 * ApeWisdom and Tradestie both answer one question — *what is happening now* —
 * and neither carries a usable archive. That is the gap this port exists to
 * fill, and it is the only reason the app has a market-data database at all:
 * every other figure on screen is fetched, cached and thrown away, because
 * every other upstream will answer for the past when asked.
 *
 * ## This is not the accounts store, and must not become it
 *
 * `server/accounts/` holds one person's private data and is the only code in
 * the repository allowed to read a credential. What is behind this port is the
 * opposite: public, shared, identical for every visitor, and safe to serve to
 * anyone. They share a Firestore project and nothing else — no types, no
 * driver, no code path. Keeping them apart is what keeps "the accounts layer is
 * the only thing that can read private data" a true sentence rather than an
 * aspiration.
 *
 * ## Why the memory driver is allowed in production here
 *
 * `accounts/config.ts` refuses to start under `NODE_ENV=production` on its
 * in-memory driver, because a deployment that accepts sign-ups and loses them
 * is a failure a *user* discovers. This port makes the opposite call
 * deliberately: with no database configured, the social panel shows the live
 * snapshot and reports that it has no history. Nothing is lost, because nothing
 * here was ever the user's. That is the "degrade honestly" rule, and it is why
 * a fresh clone still runs `npm run dev` with no Google Cloud project — the
 * property the market half of this app has always had.
 */

import type { SocialPoint, SocialSnapshot } from '$lib/domain/social';

/** One name's series, plus what the store can say about its completeness. */
export interface StoredSeries {
	symbol: string;
	/** Hourly, oldest first. Empty when nothing has been collected for the name. */
	points: SocialPoint[];
}

export interface SocialHistory {
	/** Human-readable driver name, logged once at startup. */
	readonly name: string;

	/**
	 * Whether this driver keeps anything across a restart.
	 *
	 * Reported rather than inferred, because the API has to tell the client
	 * which of two very different things an empty series means: "nothing has
	 * been collected yet" or "this deployment does not collect".
	 */
	readonly durable: boolean;

	/** The most recent hourly snapshot, or `null` before the first ingest. */
	latest(): Promise<SocialSnapshot | null>;

	/**
	 * Stores a snapshot under its hour.
	 *
	 * Keyed by hour rather than appended, so re-running an ingest for an hour
	 * already collected overwrites instead of duplicating. A scheduler retrying
	 * a request whose response was lost is ordinary, and idempotence is what
	 * makes that a no-op rather than a corrupted series.
	 */
	putSnapshot(snapshot: SocialSnapshot): Promise<void>;

	/** One name's stored history, oldest first. */
	series(symbol: string): Promise<StoredSeries>;

	/**
	 * Appends one hour's point to many names at once.
	 *
	 * Plural because the caller always has the whole snapshot in hand, and one
	 * batched write of eighty names is the difference between a viable write
	 * budget and an unviable one.
	 */
	putPoints(at: number, rows: { symbol: string; point: SocialPoint }[]): Promise<void>;

	/**
	 * Drops snapshots older than `before`. Returns how many went.
	 *
	 * Bounded by the driver so that a long-paused scheduler resuming does not
	 * spend an entire day's write allowance catching up on deletions.
	 */
	prune(before: number): Promise<number>;
}
