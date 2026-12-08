import { afterEach, describe, expect, it, vi } from 'vitest';

import { POSTER_HEADER, posterAllowed, posterTokenConfigured, resetPosterToken } from './poster';

/**
 * The X poster's token: what entitles its reads and nothing else. GET and
 * HEAD only, compared in constant time, and a token too short to be one is
 * treated as unset rather than accepted.
 */

const TOKEN = 'p'.repeat(40);
const request = (method: string, header?: string) =>
	new Request('http://localhost/api/income/META', {
		method,
		headers: header === undefined ? {} : { [POSTER_HEADER]: header }
	});

afterEach(() => {
	delete process.env.POSTER_TOKEN;
	resetPosterToken();
	vi.restoreAllMocks();
});

describe('posterAllowed', () => {
	it('entitles a GET or HEAD carrying the token', () => {
		process.env.POSTER_TOKEN = TOKEN;
		expect(posterAllowed(request('GET', TOKEN))).toBe(true);
		expect(posterAllowed(request('HEAD', TOKEN))).toBe(true);
	});

	it('never entitles a write, token or not', () => {
		process.env.POSTER_TOKEN = TOKEN;
		for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(posterAllowed(request(method, TOKEN))).toBe(false);
	});

	it('refuses a missing or wrong header, of any length', () => {
		process.env.POSTER_TOKEN = TOKEN;
		expect(posterAllowed(request('GET'))).toBe(false);
		expect(posterAllowed(request('GET', 'p'))).toBe(false);
		expect(posterAllowed(request('GET', `${TOKEN}x`))).toBe(false);
		expect(posterAllowed(request('GET', TOKEN.slice(1) + 'q'))).toBe(false);
	});

	it('entitles nothing when no token is configured', () => {
		expect(posterTokenConfigured()).toBe(false);
		expect(posterAllowed(request('GET', ''))).toBe(false);
		expect(posterAllowed(request('GET', 'anything'))).toBe(false);
	});

	it('logs a token under 32 characters and treats it as unset', () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		process.env.POSTER_TOKEN = 'short-token';
		expect(posterTokenConfigured()).toBe(false);
		expect(posterAllowed(request('GET', 'short-token'))).toBe(false);
		expect(warn).toHaveBeenCalledWith(expect.stringMatching(/11 characters, under 32 — treated as unset/));
		expect(String(warn.mock.calls[0][0])).not.toContain('short-token');
	});
});
