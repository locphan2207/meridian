/**
 * Which payment driver this process runs on, and the refusals around it.
 *
 * Three states rather than the accounts layer's two, because "no payment
 * provider configured" is a legitimate way to run this app and "no identity
 * provider configured" is not.
 *
 * - **`stripe`** — a real secret key, a real webhook secret and the two Plus
 *   prices, monthly and yearly. What deploys, and the only one that can take
 *   money.
 * - **`memory`** — an in-process substitute that grants Plus without charging
 *   for it, so the paywall can be exercised in development and in tests.
 * - **`off`** — nothing configured. **Nothing is gated.** Every feature is free,
 *   exactly as the app behaved before any of this existed.
 *
 * ## Why `off` unlocks rather than locks
 *
 * A gate is a promise that there is a way through it. With no provider
 * configured there is no checkout page, no card form and no way for anyone to
 * become Plus — so gating would not be a paywall, it would be a feature that
 * silently stopped working on `git clone`. The failure has to land on the side
 * that keeps a fresh clone whole, and this is the only deployment state where
 * the answer is not obvious, so it is written down rather than inferred.
 *
 * That is also why this is the **default**. Forgetting `STRIPE_SECRET_KEY` in
 * production gives away the paid features, which is a bad day; the alternative
 * default would refuse to serve the option chain to anyone, including people who
 * have paid, which is a worse one.
 *
 * ## The two rules around `memory`
 *
 * **It announces itself**, once at startup, in a sentence saying it grants Plus
 * to anybody who asks — the same reason the accounts layer announces its own.
 *
 * **It refuses to run in production.** A deployment that hands out the paid tier
 * for free, or worse loses a real customer's subscription state at the next
 * revision, is not something to discover from a support mail.
 */

export type BillingDriverName = 'stripe' | 'memory' | 'off';

export interface BillingConfig {
	driver: BillingDriverName;
	/** `sk_live_…` / `sk_test_…`. The one real secret in this file. */
	secretKey: string;
	/** `whsec_…`, used to verify that a webhook actually came from Stripe. */
	webhookSecret: string;
	/** The two recurring prices: $2 a month, $20 a year (owner, 7 December 2026). */
	prices: { month: string; year: string };
	/** Origin Stripe returns the browser to, with no trailing slash. */
	siteUrl: string;
}

function env(name: string): string {
	return process.env[name]?.trim() ?? '';
}

/**
 * The return origin, validated.
 *
 * Configured explicitly rather than derived from the request's `Host`, and that
 * is a security decision rather than a preference: the URLs built from this are
 * handed to Stripe as the place to send someone *after* they have paid. Deriving
 * them from a header the caller controls would turn the checkout flow into an
 * open redirect with a payment attached to it.
 */
function siteUrlOf(raw: string): string {
	let parsed: URL;
	try {
		parsed = new URL(raw);
	} catch {
		throw new Error(`SITE_URL is not a valid URL: ${raw || '(empty)'} — see .env.example`);
	}
	if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
		throw new Error(`SITE_URL must be http or https, not ${parsed.protocol}`);
	}
	return parsed.origin;
}

let cached: BillingConfig | undefined;

/** The four names the `stripe` driver needs, in the order a refusal lists them. */
const STRIPE_VARS = [
	'STRIPE_SECRET_KEY',
	'STRIPE_WEBHOOK_SECRET',
	'STRIPE_PRICE_PLUS_MONTHLY',
	'STRIPE_PRICE_PLUS_YEARLY'
] as const;

export function billingConfig(): BillingConfig {
	if (cached) return cached;

	const production = process.env.NODE_ENV === 'production';
	const requested = env('BILLING_DRIVER').toLowerCase();
	const secretKey = env('STRIPE_SECRET_KEY');
	const webhookSecret = env('STRIPE_WEBHOOK_SECRET');
	const month = env('STRIPE_PRICE_PLUS_MONTHLY');
	const year = env('STRIPE_PRICE_PLUS_YEARLY');

	// The single price of the dormant layer, replaced by the two Plus prices
	// (#358). Said once rather than read: a deployment that still sets it would
	// otherwise sell whatever that price was and never say so.
	if (env('STRIPE_PRICE_PRO')) {
		console.warn(
			'[meridian] STRIPE_PRICE_PRO is retired and ignored — set STRIPE_PRICE_PLUS_MONTHLY and ' +
				'STRIPE_PRICE_PLUS_YEARLY instead.'
		);
	}

	// All four, or none. A key without a webhook secret is a deployment that
	// can charge a card and can never be told that it did; one price without
	// the other is an upgrade sheet with a button that fails.
	const values: Record<(typeof STRIPE_VARS)[number], string> = {
		STRIPE_SECRET_KEY: secretKey,
		STRIPE_WEBHOOK_SECRET: webhookSecret,
		STRIPE_PRICE_PLUS_MONTHLY: month,
		STRIPE_PRICE_PLUS_YEARLY: year
	};
	const missing = STRIPE_VARS.filter((name) => !values[name]);
	const configured = missing.length === 0;

	const driver: BillingDriverName =
		requested === 'off'
			? 'off'
			: requested === 'memory'
				? 'memory'
				: requested === 'stripe' || configured
					? 'stripe'
					: 'off';

	if (driver === 'stripe' && !configured) {
		throw new Error(`BILLING_DRIVER=stripe needs ${missing.join(', ')} — see .env.example`);
	}

	// Localhost is a fine default for `npm run dev` and a catastrophe in
	// production: it is where Stripe sends people *after* they have paid, so an
	// unset variable would bounce every paying customer to a machine that is not
	// theirs. There is no safe value to guess — the service's own URL is not
	// knowable from inside the process — so this fails shut.
	if (driver === 'stripe' && production && !env('SITE_URL')) {
		throw new Error(
			'Refusing to start: STRIPE_SECRET_KEY is set and SITE_URL is not. Stripe would return ' +
				'paying customers to http://localhost:5173. Set SITE_URL to this deployment’s origin.'
		);
	}

	if (driver === 'memory' && production) {
		throw new Error(
			'Refusing to start: billing is the in-memory driver and NODE_ENV=production. ' +
				'It grants Meridian Plus to anyone who asks and forgets every subscription at the ' +
				'next restart. Set STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_PLUS_MONTHLY ' +
				'and STRIPE_PRICE_PLUS_YEARLY, ' +
				'or unset BILLING_DRIVER to run with nothing gated.'
		);
	}

	cached = {
		driver,
		secretKey,
		webhookSecret,
		prices: { month, year },
		// Only the driving states need somewhere to return to; `off` never builds
		// a redirect, so it must not fail to start over a variable it cannot use.
		siteUrl: driver === 'off' ? '' : siteUrlOf(env('SITE_URL') || 'http://localhost:5173')
	};

	return cached;
}

/** Whether this deployment can sell anything — what `ApiEntitlements.billable` reports. */
export function billable(): boolean {
	return billingConfig().driver !== 'off';
}

/** Test seam: forgets the resolved config so a suite can vary the environment. */
export function resetBillingConfig(): void {
	cached = undefined;
}
