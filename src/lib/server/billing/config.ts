/**
 * Which payment driver this process runs on, and the refusals around it.
 *
 * Three states rather than the accounts layer's two, because "no payment
 * provider configured" is a legitimate way to run this app and "no identity
 * provider configured" is not.
 *
 * - **`stripe`** — a real secret key, a real webhook secret, a real price. What
 *   deploys, and the only one that can take money.
 * - **`memory`** — an in-process substitute that grants Pro without charging
 *   for it, so the paywall can be exercised in development and in tests.
 * - **`off`** — nothing configured. **Nothing is gated.** Every feature is free,
 *   exactly as the app behaved before any of this existed.
 *
 * ## Why `off` unlocks rather than locks
 *
 * A gate is a promise that there is a way through it. With no provider
 * configured there is no checkout page, no card form and no way for anyone to
 * become Pro — so gating would not be a paywall, it would be a feature that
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
 * **It announces itself**, once at startup, in a sentence saying it grants Pro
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
	/** The recurring price Checkout subscribes people to. */
	priceId: string;
	/**
	 * Where Stripe returns the browser, with no trailing slash.
	 *
	 * An origin plus the app's base path, which are two variables because they
	 * are two different facts — see `siteUrlOf` and `basePathOf`.
	 */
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

/**
 * The sub-path the app is served from, appended to the origin above.
 *
 * A second variable rather than a path on `SITE_URL`, because they answer
 * different questions and only one of them tolerates being pasted wrong.
 * `SITE_URL` is normalised down to an origin precisely so that someone handing
 * it a page URL — `https://…/terminal?checkout=done`, copied out of a browser —
 * cannot produce `/terminal/terminal`. A base path has no such failure mode: it
 * is `/<repo>` or it is nothing.
 *
 * It exists for GitHub Pages, where a project site lives at
 * `https://<user>.github.io/<repo>/` and a return URL that forgot the middle
 * segment lands on GitHub's 404 rather than on the terminal. It is the same
 * `BASE_PATH` the client build reads (see `vite.config.ts`), and the two have to
 * agree — which is why it is one variable and not two.
 */
function basePathOf(raw: string): string {
	const trimmed = raw.replace(/\/+$/, '');
	if (!trimmed) return '';
	if (!trimmed.startsWith('/')) {
		throw new Error(`BASE_PATH must start with a slash and not end with one — got ${raw}`);
	}
	return trimmed;
}

let cached: BillingConfig | undefined;

export function billingConfig(): BillingConfig {
	if (cached) return cached;

	const production = process.env.NODE_ENV === 'production';
	const requested = env('BILLING_DRIVER').toLowerCase();
	const secretKey = env('STRIPE_SECRET_KEY');
	const webhookSecret = env('STRIPE_WEBHOOK_SECRET');
	const priceId = env('STRIPE_PRICE_PRO');

	// All three, or none. A key without a webhook secret is a deployment that
	// can charge a card and can never be told that it did.
	const configured = Boolean(secretKey && webhookSecret && priceId);

	const driver: BillingDriverName =
		requested === 'off'
			? 'off'
			: requested === 'memory'
				? 'memory'
				: requested === 'stripe' || configured
					? 'stripe'
					: 'off';

	if (driver === 'stripe' && !configured) {
		const missing = [
			secretKey ? '' : 'STRIPE_SECRET_KEY',
			webhookSecret ? '' : 'STRIPE_WEBHOOK_SECRET',
			priceId ? '' : 'STRIPE_PRICE_PRO'
		].filter(Boolean);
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
				'It grants Meridian Pro to anyone who asks and forgets every subscription at the ' +
				'next restart. Set STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and STRIPE_PRICE_PRO, ' +
				'or unset BILLING_DRIVER to run with nothing gated.'
		);
	}

	cached = {
		driver,
		secretKey,
		webhookSecret,
		priceId,
		// Only the driving states need somewhere to return to; `off` never builds
		// a redirect, so it must not fail to start over a variable it cannot use.
		siteUrl:
			driver === 'off'
				? ''
				: siteUrlOf(env('SITE_URL') || 'http://localhost:5173') + basePathOf(env('BASE_PATH'))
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
