/**
 * Storage port for daily product metrics.
 *
 * Strictly separated from `server/accounts/`: no user documents, no emails, no
 * raw UIDs, and no raw IPs ever cross this boundary — only daily event totals,
 * validated ticker view counts, and capped daily-salted 12-hex-char hashes.
 */

import type { DailyMetricsDelta, DailyMetricsDoc } from '$lib/domain/metrics';

export interface MetricsStore {
	readonly name: 'firestore' | 'memory';
	readonly durable: boolean;

	/** Atomically merges `delta` into `{date}`'s daily document (`YYYY-MM-DD`, PT). */
	mergeDelta(date: string, delta: DailyMetricsDelta, updatedAt: string): Promise<void>;

	/** Reads one day's metrics document, or `null` when nothing was stored for `date`. */
	getDay(date: string): Promise<DailyMetricsDoc | null>;

	/** Reads multiple days at once, keyed by `YYYY-MM-DD` (missing days are omitted). */
	getDays(dates: string[]): Promise<Map<string, DailyMetricsDoc>>;

	/** Stamps `emailedAt` on `{date}`'s document after the daily digest is sent. */
	markEmailed(date: string, at: string): Promise<void>;
}
