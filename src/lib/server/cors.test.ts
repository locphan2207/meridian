import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { allowOrigin, corsConfigured, preflight, resetCors } from './cors';

/**
 * Who may read `/api/*` from another origin.
 *
 * Worth testing rather than eyeballing because both failure directions are
 * quiet. Too strict and a GitHub Pages deployment loads, draws its chrome, and
 * reports a failure in every panel with nothing in the server log to explain it
 * — the refusal happens in the browser. Too loose and any page on the internet
 * can read a signed-in visitor's account and option chain, which produces no
 * symptom at all.
 *
 * `Vary: Origin` gets a case of its own because it is the one header whose
 * absence breaks nothing until a CDN is involved, and then breaks it for
 * whoever asked second.
 */

const APP = 'https://someone.github.io';
const OTHER = 'https://not-the-app.example';

let saved: string | undefined;

beforeEach(() => {
	saved = process.env.ALLOWED_ORIGINS;
	delete process.env.ALLOWED_ORIGINS;
	resetCors();
});

afterEach(() => {
	if (saved === undefined) delete process.env.ALLOWED_ORIGINS;
	else process.env.ALLOWED_ORIGINS = saved;
	resetCors();
});

/** Only the headers are read, so only the headers are built. */
function event(headers: Record<string, string>, method = 'GET') {
	return {
		request: new Request('https://api.example/api/overview', { method, headers })
	} as Parameters<typeof allowOrigin>[0];
}

const cors = (origin: string) => ({ origin });

const asPreflight = (origin: string) => ({
	origin,
	'access-control-request-method': 'POST',
	'access-control-request-headers': 'content-type'
});

describe('with no allowlist', () => {
	it('is not configured, which is what every deploy/ deployment is', () => {
		expect(corsConfigured()).toBe(false);
	});

	it('grants nothing even to a request that asks nicely', () => {
		const response = allowOrigin(event(cors(APP)), new Response('{}'));
		expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
	});
});

describe('with an allowlist', () => {
	beforeEach(() => {
		process.env.ALLOWED_ORIGINS = `${APP}, https://second.example`;
		resetCors();
	});

	it('is configured', () => {
		expect(corsConfigured()).toBe(true);
	});

	it('echoes an allowlisted origin and permits credentials', () => {
		const response = allowOrigin(event(cors(APP)), new Response('{}'));
		expect(response.headers.get('Access-Control-Allow-Origin')).toBe(APP);
		expect(response.headers.get('Access-Control-Allow-Credentials')).toBe('true');
	});

	it('never answers with a wildcard, which a browser refuses alongside credentials', () => {
		const response = allowOrigin(event(cors(APP)), new Response('{}'));
		expect(response.headers.get('Access-Control-Allow-Origin')).not.toBe('*');
	});

	it('grants an origin that is not on the list nothing', () => {
		const response = allowOrigin(event(cors(OTHER)), new Response('{}'));
		expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
		expect(response.headers.get('Access-Control-Allow-Credentials')).toBeNull();
	});

	it('varies on Origin either way, so a CDN cannot hand one origin another’s answer', () => {
		for (const origin of [APP, OTHER]) {
			const response = allowOrigin(event(cors(origin)), new Response('{}'));
			expect(response.headers.get('Vary')).toContain('Origin');
		}
	});

	it('leaves a request with no Origin alone — the Stripe webhook is one', () => {
		const response = allowOrigin(event({}, 'POST'), new Response('{}'));
		expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
	});

	it('normalises a trailing slash and a default port, which Origin headers never carry', () => {
		process.env.ALLOWED_ORIGINS = 'https://someone.github.io:443/';
		resetCors();
		const response = allowOrigin(event(cors(APP)), new Response('{}'));
		expect(response.headers.get('Access-Control-Allow-Origin')).toBe(APP);
	});

	it('refuses an entry that is not a URL rather than dropping it', () => {
		process.env.ALLOWED_ORIGINS = `${APP}, someone.github.io`;
		resetCors();
		expect(() => corsConfigured()).toThrow(/not a URL/);
	});
});

describe('preflight', () => {
	beforeEach(() => {
		process.env.ALLOWED_ORIGINS = APP;
		resetCors();
	});

	it('answers an allowlisted preflight with the methods and headers the app uses', () => {
		const response = preflight(event(asPreflight(APP), 'OPTIONS'));
		expect(response?.status).toBe(204);
		expect(response?.headers.get('Access-Control-Allow-Origin')).toBe(APP);
		expect(response?.headers.get('Access-Control-Allow-Methods')).toContain('PATCH');
		expect(response?.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type');
		expect(response?.headers.get('Access-Control-Max-Age')).toBe('86400');
	});

	it('answers a foreign preflight without the headers that would let it proceed', () => {
		const response = preflight(event(asPreflight(OTHER), 'OPTIONS'));
		expect(response?.status).toBe(204);
		expect(response?.headers.get('Access-Control-Allow-Origin')).toBeNull();
		expect(response?.headers.get('Access-Control-Allow-Methods')).toBeNull();
	});

	it('is not a preflight without the request-method header, and says so with null', () => {
		expect(preflight(event(cors(APP), 'OPTIONS'))).toBeNull();
	});

	it('leaves every other method to the routes', () => {
		expect(preflight(event(cors(APP), 'GET'))).toBeNull();
		expect(preflight(event(cors(APP), 'POST'))).toBeNull();
	});
});
