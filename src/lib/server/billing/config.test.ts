import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { billable, billingConfig, resetBillingConfig } from './config';

/**
 * Which driver a given environment selects, and the four refusals.
 *
 * These are startup behaviours, so getting one wrong is not a failing request —
 * it is a revision that comes up healthy and does the wrong thing with money for
 * as long as nobody looks. Three of the four cases below are refusals precisely
 * because the alternative failure is silent:
 *
 * - a key with no webhook secret can charge a card and never be told that it did
 * - the memory driver in production hands Pro to whoever asks
 * - Stripe with no `SITE_URL` returns paying customers to `localhost`
 *
 * The fourth behaviour is the one that fails *open* on purpose: nothing
 * configured means nothing sold and nothing gated, because a gate with no
 * checkout page behind it is a feature that stopped working rather than a
 * paywall.
 */

const VARS = [
	'BILLING_DRIVER',
	'STRIPE_SECRET_KEY',
	'STRIPE_WEBHOOK_SECRET',
	'STRIPE_PRICE_PRO',
	'SITE_URL',
	'BASE_PATH',
	'NODE_ENV'
] as const;

let saved: Record<string, string | undefined>;

beforeEach(() => {
	saved = Object.fromEntries(VARS.map((name) => [name, process.env[name]]));
	for (const name of VARS) delete process.env[name];
	resetBillingConfig();
});

afterEach(() => {
	for (const [name, value] of Object.entries(saved)) {
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
	}
	resetBillingConfig();
});

/** Everything Stripe needs, so a case can remove exactly one thing. */
function configureStripe() {
	process.env.STRIPE_SECRET_KEY = 'sk_test_x';
	process.env.STRIPE_WEBHOOK_SECRET = 'whsec_x';
	process.env.STRIPE_PRICE_PRO = 'price_x';
	process.env.SITE_URL = 'https://meridian.example.com';
}

describe('driver selection', () => {
	it('is off with nothing configured, and then sells nothing', () => {
		expect(billingConfig().driver).toBe('off');
		expect(billable()).toBe(false);
	});

	it('is stripe once all three variables are present', () => {
		configureStripe();
		expect(billingConfig().driver).toBe('stripe');
		expect(billable()).toBe(true);
	});

	it('takes an explicit driver over what the variables imply', () => {
		configureStripe();
		process.env.BILLING_DRIVER = 'off';
		expect(billingConfig().driver).toBe('off');
	});

	it('normalises the site url to an origin', () => {
		configureStripe();
		process.env.SITE_URL = 'https://meridian.example.com/terminal?x=1';
		expect(billingConfig().siteUrl).toBe('https://meridian.example.com');
	});

	/*
	 * The sub-path a GitHub Pages project site is served from. Kept apart from
	 * SITE_URL so that a pasted page URL still normalises away — the case above —
	 * while a deployment at /<repo> can still be returned to.
	 */
	it('appends the base path, so a project site is returned to its own sub-path', () => {
		configureStripe();
		process.env.SITE_URL = 'https://someone.github.io';
		process.env.BASE_PATH = '/meridian';
		expect(billingConfig().siteUrl).toBe('https://someone.github.io/meridian');
	});

	it('tolerates a trailing slash on the base path', () => {
		configureStripe();
		process.env.SITE_URL = 'https://someone.github.io';
		process.env.BASE_PATH = '/meridian/';
		expect(billingConfig().siteUrl).toBe('https://someone.github.io/meridian');
	});

	it('refuses a base path that is not a path', () => {
		configureStripe();
		process.env.BASE_PATH = 'meridian';
		expect(() => billingConfig()).toThrow(/BASE_PATH/);
	});

	/* `off` never builds a redirect, so it must not fail to start over one. */
	it('does not need a site url when it is off', () => {
		process.env.SITE_URL = 'not a url';
		expect(() => billingConfig()).not.toThrow();
	});
});

describe('refusals', () => {
	it('refuses a partial Stripe configuration, naming what is missing', () => {
		configureStripe();
		delete process.env.STRIPE_WEBHOOK_SECRET;
		process.env.BILLING_DRIVER = 'stripe';

		expect(() => billingConfig()).toThrow(/STRIPE_WEBHOOK_SECRET/);
	});

	/*
	 * The important half: a partial configuration must not quietly *fall back* to
	 * off, because off gives the paid features away.
	 */
	it('does not silently fall back to off when a variable is missing', () => {
		process.env.STRIPE_SECRET_KEY = 'sk_test_x';
		process.env.BILLING_DRIVER = 'stripe';
		expect(() => billingConfig()).toThrow();
	});

	it('refuses the memory driver in production', () => {
		process.env.BILLING_DRIVER = 'memory';
		process.env.NODE_ENV = 'production';
		expect(() => billingConfig()).toThrow(/granted to anyone|in-memory/i);
	});

	it('allows the memory driver outside production', () => {
		process.env.BILLING_DRIVER = 'memory';
		expect(billingConfig().driver).toBe('memory');
	});

	it('refuses Stripe in production with no site url', () => {
		configureStripe();
		delete process.env.SITE_URL;
		process.env.NODE_ENV = 'production';

		expect(() => billingConfig()).toThrow(/SITE_URL/);
	});

	it('allows the localhost default outside production', () => {
		configureStripe();
		delete process.env.SITE_URL;
		expect(billingConfig().siteUrl).toBe('http://localhost:5173');
	});
});
