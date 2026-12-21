import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isRedirect } from '@sveltejs/kit';
import { BILLING_OFF_HREF } from '$lib/domain/plusPlans';
import { resetBillingConfig } from '$lib/server/billing/config';
import { setPayments } from '$lib/server/billing/drivers';
import { load } from './+page.server';

const VARS = [
	'BILLING_DRIVER',
	'STRIPE_SECRET_KEY',
	'STRIPE_WEBHOOK_SECRET',
	'STRIPE_PRICE_PLUS_MONTHLY',
	'STRIPE_PRICE_PLUS_YEARLY',
	'SITE_URL',
	'NODE_ENV'
] as const;

let saved: Record<string, string | undefined>;

beforeEach(() => {
	saved = Object.fromEntries(VARS.map((name) => [name, process.env[name]]));
	for (const name of VARS) delete process.env[name];
	resetBillingConfig();
	setPayments(undefined);
});

afterEach(() => {
	for (const [name, value] of Object.entries(saved)) {
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
	}
	resetBillingConfig();
	setPayments(undefined);
});

function callLoad(preview: App.Locals['preview'] = null) {
	const headers: Record<string, string> = {};
	const event = {
		locals: { session: null, poster: false, preview },
		setHeaders: (h: Record<string, string>) => Object.assign(headers, h)
	} as unknown as Parameters<typeof load>[0];
	return { run: () => load(event), headers };
}

describe('/plus +page.server.ts load', () => {
	it('redirects 302 to /terminal with private, no-store when billing is off', async () => {
		const { run, headers } = callLoad(null);
		let caught: unknown;
		try {
			await run();
		} catch (e) {
			caught = e;
		}
		expect(isRedirect(caught)).toBe(true);
		if (isRedirect(caught)) {
			expect(caught.status).toBe(302);
			expect(caught.location).toBe(BILLING_OFF_HREF);
		}
		expect(headers['cache-control']).toBe('private, no-store');
	});

	it('passes through with private, no-store when PLUS_PREVIEW is active while billing is off', async () => {
		const { run, headers } = callLoad({
			uid: 'owner-1',
			view: { as: 'free', offer: false }
		});
		await expect(run()).resolves.toBeUndefined();
		expect(headers['cache-control']).toBe('private, no-store');
	});

	it('passes through without redirect when billing is on', async () => {
		process.env.BILLING_DRIVER = 'memory';
		resetBillingConfig();
		setPayments(undefined);
		const { run, headers } = callLoad(null);
		await expect(run()).resolves.toBeUndefined();
		expect(headers['cache-control']).toBeUndefined();
	});
});
