/**
 * Whether this process keeps chatter history, and who is allowed to write it.
 *
 * Firestore needs only a project here — no API key. Session cookies need
 * Identity Platform's browser key and that is why `accounts/config.ts` asks for
 * both; a database reached through application-default credentials does not.
 * The two configs are deliberately independent: a deployment can perfectly well
 * collect market history without offering accounts, and the reverse.
 *
 * ## The ingest token, and why a shared secret rather than OIDC
 *
 * `/api/ingest/social`, `/api/ingest/news`, `/api/ingest/intraday` and
 * `/api/ingest/politicians` write, on the same token. Every
 * other route in this app reads, which is why `warm.sh` can point Cloud
 * Scheduler straight at public paths and think no further about it. A write
 * endpoint on a site that is deliberately open to anyone — it serves a public
 * terminal — has to check the caller itself,
 * because nothing in front of it is checking for it.
 *
 * Cloud Scheduler can send an OIDC token, and validating one properly means
 * fetching Google's JWKS, checking the audience, the issuer and the service
 * account, and keeping that current. That is a meaningful amount of security
 * code to own for one endpoint whose worst case is a stranger causing us to
 * re-fetch two public JSON feeds and overwrite an hour bucket with the same
 * numbers. A shared secret compared in constant time is the proportionate
 * control, and the reasoning is written down here so the choice can be revisited
 * if the endpoint ever does something that matters more.
 *
 * **Unset in production, the route refuses.** Not "allows anyone" — refuses.
 * The failure mode of a forgotten variable has to be a closed door.
 */

export type HistoryDriver = 'firestore' | 'memory';

export interface HistoryConfig {
	driver: HistoryDriver;
	projectId: string;
	/** Shared secret the ingest route requires. Empty means "not configured". */
	ingestToken: string;
	/** How long an hourly snapshot is kept before `prune` drops it. */
	retentionDays: number;
	production: boolean;
}

const DAY_MS = 86_400_000;

function env(name: string): string {
	return process.env[name]?.trim() ?? '';
}

let cached: HistoryConfig | undefined;

export function historyConfig(): HistoryConfig {
	if (cached) return cached;

	const production = process.env.NODE_ENV === 'production';
	const requested = env('SOCIAL_HISTORY_DRIVER').toLowerCase();
	const projectId = env('GOOGLE_CLOUD_PROJECT') || env('GCLOUD_PROJECT');

	// A project is what selects the durable driver, so a deployment cannot end
	// up in memory by forgetting a variable it never knew existed.
	const driver: HistoryDriver =
		requested === 'memory' ? 'memory' : requested === 'firestore' || projectId ? 'firestore' : 'memory';

	if (driver === 'firestore' && !projectId) {
		throw new Error(
			'SOCIAL_HISTORY_DRIVER=firestore needs GOOGLE_CLOUD_PROJECT — see .env.example'
		);
	}

	const days = Number(env('SOCIAL_RETENTION_DAYS'));

	cached = {
		driver,
		projectId,
		ingestToken: env('INGEST_TOKEN'),
		// Ninety days of hourly snapshots is about 21 MB at the measured packed
		// size, against a free tier of 1 GiB. Retention is generous because the
		// snapshots are what let a series be rebuilt for a name that only became
		// interesting later.
		retentionDays: Number.isFinite(days) && days > 0 ? Math.floor(days) : 90,
		production
	};

	return cached;
}

/** The cutoff `prune` should be called with, from the retention setting. */
export function retentionCutoff(now: number): number {
	return now - historyConfig().retentionDays * DAY_MS;
}

/**
 * Whether a presented token may write.
 *
 * Constant-time so the comparison cannot be walked a character at a time, and
 * length-agnostic in its timing for the same reason — a short-circuit on
 * mismatched lengths leaks how long the secret is.
 */
export function ingestAllowed(presented: string | null): boolean {
	const { ingestToken, production } = historyConfig();

	if (!ingestToken) {
		// Unconfigured: open on a developer's laptop so the ingest path can be
		// exercised without ceremony, closed anywhere that calls itself
		// production. A forgotten variable must fail shut.
		return !production;
	}

	return timingSafeEqual(presented ?? '', ingestToken);
}

function timingSafeEqual(a: string, b: string): boolean {
	// Compare over the longer of the two so the loop count does not vary with
	// the presented value, and fold the length difference into the result.
	const length = Math.max(a.length, b.length);
	let diff = a.length ^ b.length;

	for (let i = 0; i < length; i++) {
		diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
	}

	return diff === 0;
}

/** Test seam: forgets the resolved config so a suite can vary the environment. */
export function resetHistoryConfig(): void {
	cached = undefined;
}
