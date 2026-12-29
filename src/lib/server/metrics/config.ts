/**
 * Metrics driver, flush interval, hash secret, and owner exclusion config.
 *
 * Completely independent of `server/accounts/` and `server/history/`: a
 * deployment without GCP credentials falls back honestly to the in-memory
 * driver (matching `history/config.ts`), so `npm run dev` and `npm test` work
 * out of the box with zero secrets.
 */

import { randomBytes } from 'node:crypto';
import { parseExcludeEmails } from '$lib/domain/metrics';

export type MetricsDriver = 'firestore' | 'memory';

export interface MetricsConfig {
	driver: MetricsDriver;
	projectId: string;
	/** How often buffered in-memory deltas flush to the store, in ms. */
	flushMs: number;
	/**
	 * HMAC secret for daily-salted visitor/user hashes (`INGEST_TOKEN` in
	 * production so hashes survive restarts within a PT day; a process-local
	 * ephemeral 32-byte key in dev when unset).
	 */
	hashSecret: string;
	/** Lower-cased emails excluded from all metrics (`METRICS_EXCLUDE_EMAILS`, fallback `PLUS_PREVIEW`). */
	excludeEmails: string[];
	production: boolean;
}

const DEFAULT_FLUSH_MS = 300_000;

let cached: MetricsConfig | undefined;
let ephemeralSecret: string | undefined;

function env(name: string): string {
	return process.env[name]?.trim() ?? '';
}

function processSecret(): string {
	ephemeralSecret ??= randomBytes(32).toString('hex');
	return ephemeralSecret;
}

export function metricsConfig(): MetricsConfig {
	if (cached) return cached;

	const production = process.env.NODE_ENV === 'production';
	const requested = env('METRICS_DRIVER').toLowerCase();
	const projectId = env('GOOGLE_CLOUD_PROJECT') || env('GCLOUD_PROJECT');

	const driver: MetricsDriver =
		requested === 'memory'
			? 'memory'
			: requested === 'firestore' || projectId
				? 'firestore'
				: 'memory';

	if (driver === 'firestore' && !projectId) {
		throw new Error('METRICS_DRIVER=firestore needs GOOGLE_CLOUD_PROJECT');
	}

	const rawFlush = Number(env('METRICS_FLUSH_MS'));
	const flushMs =
		Number.isFinite(rawFlush) && rawFlush > 0 ? Math.floor(rawFlush) : DEFAULT_FLUSH_MS;

	cached = {
		driver,
		projectId,
		flushMs,
		hashSecret: env('INGEST_TOKEN') || processSecret(),
		excludeEmails: parseExcludeEmails(
			process.env.METRICS_EXCLUDE_EMAILS,
			process.env.PLUS_PREVIEW
		),
		production
	};

	return cached;
}

/** Test seam: forgets the resolved config so a suite can vary env vars. */
export function resetMetricsConfig(): void {
	cached = undefined;
}
