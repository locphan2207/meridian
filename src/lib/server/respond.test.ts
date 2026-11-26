import { describe, expect, it } from 'vitest';
import { UpstreamError } from './http';
import { failed, notFound } from './respond';

/*
 * An upstream's status is never ours. Whatever it answered — a refusal, a
 * "not found" of its own, no answer at all — the route answers 502, the feed
 * is down, and the body keeps the upstream's words and status so the panel
 * can say who refused and how. A 404 is only ever a route's own `notFound`.
 */

describe('failed', () => {
	it.each([
		[403, 'nasdaq/quote 403: Akamai "Access Denied" page'],
		[429, 'stocktwits/stream 429: Rate limit exceeded'],
		[404, 'commons 404'],
		[0, 'nasdaq/chain unreachable'],
		[503, 'sec 503: Service Unavailable'],
		[504, 'nasdaq/chart timed out']
	])('answers an upstream %i as our 502, with its status and words in the body', async (status, words) => {
		const res = failed(new UpstreamError('upstream', status, words));
		expect(res.status).toBe(502);
		expect(res.headers.get('Cache-Control')).toBe('no-store');
		expect(await res.json()).toEqual({ error: words, source: 'upstream', status });
	});

	it('answers a bug of our own as a 500', async () => {
		const res = failed(new TypeError('x is undefined'));
		expect(res.status).toBe(500);
		expect(res.headers.get('Cache-Control')).toBe('no-store');
		expect(await res.json()).toEqual({ error: 'x is undefined' });
	});
});

describe('notFound', () => {
	it('is the only 404: no such thing, held a minute', async () => {
		const res = notFound('ZZZQX');
		expect(res.status).toBe(404);
		expect(res.headers.get('Cache-Control')).toBe('public, max-age=60');
		expect(await res.json()).toEqual({ error: 'ZZZQX not found' });
	});
});
