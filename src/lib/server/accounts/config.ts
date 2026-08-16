/**
 * Which drivers the accounts layer runs on, and the refusal that keeps the
 * development one out of production.
 *
 * The app's market half needs no configuration at all — that is a stated
 * property of this product, and the reason `.env.example` opens by saying you
 * almost certainly do not need it. Accounts cannot keep that promise: a real
 * account needs somewhere durable to live, and that means a Google Cloud
 * project.
 *
 * What it *can* keep is the property that a fresh clone runs. So there are two
 * drivers, chosen explicitly:
 *
 * - **`gcp`** — Identity Platform and Firestore, as the design specifies. What
 *   deploys.
 * - **`memory`** — an in-process implementation with scrypt hashing, so
 *   `npm run dev` works and `npm test` needs no credentials. Everything it
 *   holds dies with the process.
 *
 * ## The two rules around `memory`
 *
 * **It announces itself.** Once at startup, on the server console, in a
 * sentence that says accounts will not survive a restart. A store that silently
 * forgets is the same failure mode as a dataset that silently invents, and this
 * repository has already thrown one of those out.
 *
 * **It refuses to run in production.** `NODE_ENV=production` with the memory
 * driver throws at startup rather than serving sign-ups into a void. That is a
 * deployment that looks healthy, accepts accounts, and loses every one of them
 * at the next revision — the sort of thing that is discovered by a user.
 */

export type DriverName = 'gcp' | 'memory';

export interface AccountsConfig {
	driver: DriverName;
	/** Identity Platform's browser API key. Required by the REST endpoints. */
	apiKey: string;
	projectId: string;
	/** Lifetime of a "keep me signed in" session. Identity Platform caps at 14 days. */
	sessionMs: number;
	/** Lifetime when the box was left unchecked; the cookie also dies with the browser. */
	shortSessionMs: number;
	/** `false` only for local http, where a browser would refuse a `Secure` cookie. */
	secureCookie: boolean;
}

const DAY_MS = 86_400_000;

function env(name: string): string {
	return process.env[name]?.trim() ?? '';
}

function positiveInt(raw: string, fallback: number): number {
	const n = Number(raw);
	return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

let cached: AccountsConfig | undefined;

export function accountsConfig(): AccountsConfig {
	if (cached) return cached;

	const production = process.env.NODE_ENV === 'production';
	const requested = env('ACCOUNTS_DRIVER').toLowerCase();
	const apiKey = env('IDENTITY_PLATFORM_API_KEY');
	const projectId = env('GOOGLE_CLOUD_PROJECT') || env('GCLOUD_PROJECT');

	// Configured means configured: the presence of a project and a key is what
	// selects the real driver, so a deployment cannot end up on the memory one
	// by forgetting a variable it never knew about.
	const driver: DriverName =
		requested === 'memory' ? 'memory' : requested === 'gcp' || (apiKey && projectId) ? 'gcp' : 'memory';

	if (driver === 'gcp' && (!apiKey || !projectId)) {
		throw new Error(
			'ACCOUNTS_DRIVER=gcp needs IDENTITY_PLATFORM_API_KEY and GOOGLE_CLOUD_PROJECT — see .env.example'
		);
	}

	if (driver === 'memory' && production) {
		throw new Error(
			'Refusing to start: accounts are configured in-memory and NODE_ENV=production. ' +
				'Every account created would be lost at the next restart. Set ' +
				'IDENTITY_PLATFORM_API_KEY and GOOGLE_CLOUD_PROJECT, or run without NODE_ENV=production.'
		);
	}

	cached = {
		driver,
		apiKey,
		projectId,
		// Five days, which is what the design picked and what the "keep me signed
		// in" checkbox now means. Identity Platform will not mint longer than 14.
		sessionMs: positiveInt(env('SESSION_DAYS'), 5) * DAY_MS,
		shortSessionMs: DAY_MS,
		secureCookie: env('COOKIE_INSECURE') !== 'true'
	};

	return cached;
}

/** Test seam: forgets the resolved config so a suite can vary the environment. */
export function resetAccountsConfig(): void {
	cached = undefined;
}
