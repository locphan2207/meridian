import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Cookies } from '@sveltejs/kit';

import { resetCors } from '../cors';
import { resetAccountsConfig } from './config';
import { clearSessionCookie, sessionCookieName, setSessionCookie } from './session';

/**
 * The attributes on the session cookie, which are the security properties.
 *
 * Every one of these fails silently if it is wrong. A cookie that is not
 * `Secure` is simply not stored; a `SameSite` that does not match the topology
 * is simply not sent; a `delete` whose attributes do not match the cookie it is
 * replacing leaves the original in place and signs nobody out. None of that
 * shows up in a status code, so it is asserted here instead.
 */

const VARS = ['ALLOWED_ORIGINS', 'COOKIE_INSECURE'] as const;

let saved: Record<string, string | undefined>;

beforeEach(() => {
	saved = Object.fromEntries(VARS.map((name) => [name, process.env[name]]));
	for (const name of VARS) delete process.env[name];
	resetAccountsConfig();
	resetCors();
});

afterEach(() => {
	for (const [name, value] of Object.entries(saved)) {
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
	}
	resetAccountsConfig();
	resetCors();
});

/** A jar that keeps the options, which is the whole point of this suite. */
function recorder() {
	const calls: { name: string; options: Record<string, unknown> }[] = [];
	const cookies = {
		set: (name: string, _value: string, options: Record<string, unknown>) =>
			calls.push({ name, options }),
		delete: (name: string, options: Record<string, unknown>) => calls.push({ name, options })
	} as unknown as Cookies;

	return { cookies, calls };
}

describe('single-origin, which is every deployment in deploy/', () => {
	it('is __Host-, Secure, httpOnly and SameSite=Lax', () => {
		const { cookies, calls } = recorder();
		setSessionCookie(cookies, { value: 'token' });

		expect(calls[0].name).toBe('__Host-session');
		expect(calls[0].options).toMatchObject({
			path: '/',
			httpOnly: true,
			secure: true,
			sameSite: 'lax'
		});
	});

	it('omits Max-Age when the box was left unchecked, so the browser drops it', () => {
		const { cookies, calls } = recorder();
		setSessionCookie(cookies, { value: 'token' });
		expect(calls[0].options).not.toHaveProperty('maxAge');
	});

	it('carries Max-Age in seconds when it was checked', () => {
		const { cookies, calls } = recorder();
		setSessionCookie(cookies, { value: 'token', maxAgeMs: 5 * 86_400_000 });
		expect(calls[0].options.maxAge).toBe(432_000);
	});
});

describe('split across origins, which is what GitHub Pages forces', () => {
	beforeEach(() => {
		process.env.ALLOWED_ORIGINS = 'https://someone.github.io';
		resetCors();
	});

	it('switches to SameSite=None, or the cookie is never sent at all', () => {
		const { cookies, calls } = recorder();
		setSessionCookie(cookies, { value: 'token' });
		expect(calls[0].options.sameSite).toBe('none');
	});

	it('keeps the __Host- prefix, which SameSite=None does not disturb', () => {
		expect(sessionCookieName()).toBe('__Host-session');
		const { cookies, calls } = recorder();
		setSessionCookie(cookies, { value: 'token' });
		expect(calls[0].options).toMatchObject({ secure: true, path: '/' });
	});

	it('refuses the one combination a browser discards without saying so', () => {
		process.env.COOKIE_INSECURE = 'true';
		resetAccountsConfig();

		const { cookies } = recorder();
		expect(() => setSessionCookie(cookies, { value: 'token' })).toThrow(/SameSite=None/);
	});
});

describe('clearing', () => {
	it('matches the attributes of the cookie it replaces, or it removes nothing', () => {
		for (const origins of [undefined, 'https://someone.github.io']) {
			if (origins) process.env.ALLOWED_ORIGINS = origins;
			else delete process.env.ALLOWED_ORIGINS;
			resetCors();

			const { cookies, calls } = recorder();
			setSessionCookie(cookies, { value: 'token' });
			clearSessionCookie(cookies);

			const [set, cleared] = calls;
			expect(cleared.name).toBe(set.name);
			expect(cleared.options.path).toBe(set.options.path);
			expect(cleared.options.secure).toBe(set.options.secure);
			expect(cleared.options.sameSite).toBe(set.options.sameSite);
		}
	});
});
