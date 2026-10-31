import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCache } from '../cache';
import { resetGates, UpstreamError } from '../http';
import { summaryUrl, wikipediaLead } from './wikipedia';

/**
 * The read behind the profile's summary. A page that is not there is an
 * answer — no article — and is held like one; a refusal is a failure, thrown
 * and never cached as that absence.
 */

const intel = readFileSync(new URL('../../domain/fixtures/profile/INTC.wikipedia.json', import.meta.url), 'utf8');
const mercury = readFileSync(new URL('../../domain/fixtures/profile/Mercury.wikipedia.json', import.meta.url), 'utf8');

const fetch = vi.fn();

beforeEach(() => {
	resetGates();
	clearCache();
	fetch.mockReset();
	vi.stubGlobal('fetch', fetch);
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
	vi.unstubAllGlobals();
});

const answer = (status: number, body: string, type = 'application/json') =>
	fetch.mockResolvedValueOnce(new Response(body, { status, headers: { 'content-type': type } }));

describe('summaryUrl', () => {
	it('asks for the title as one path segment', () => {
		expect(summaryUrl('Apple Inc.')).toBe('https://en.wikipedia.org/api/rest_v1/page/summary/Apple_Inc.');
		expect(summaryUrl('AT&T')).toBe('https://en.wikipedia.org/api/rest_v1/page/summary/AT%26T');
	});
});

describe('wikipediaLead', () => {
	it('reads the lead of the entity’s article, as an identified client', async () => {
		answer(200, intel);
		const lead = await wikipediaLead('Intel', 'Q248');
		expect(lead?.title).toBe('Intel');
		expect(lead?.text).toMatch(/^Intel Corporation is/);
		const [url, init] = fetch.mock.calls[0];
		expect(url).toBe('https://en.wikipedia.org/api/rest_v1/page/summary/Intel');
		// The identifying agent the Wikidata and Commons reads send, not a browser's.
		expect(init.headers['User-Agent']).not.toMatch(/Mozilla/);
	});

	it('is null for a disambiguation page and for a page that is not there, and holds both', async () => {
		answer(200, mercury);
		expect(await wikipediaLead('Mercury', 'Q48397')).toBeNull();
		answer(404, '{"type":"https://mediawiki.org/wiki/HyperSwitch/errors/not_found"}');
		expect(await wikipediaLead('No such article', 'Q1')).toBeNull();
		// Asked again within the day: answered from the cache.
		expect(await wikipediaLead('No such article', 'Q1')).toBeNull();
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it('throws a refusal rather than caching it as no article', async () => {
		answer(429, 'You are making too many requests to the API.', 'text/plain');
		const failed = await wikipediaLead('Intel', 'Q248').catch((e) => e);
		expect(failed).toBeInstanceOf(UpstreamError);
		expect(failed.status).toBe(429);
		// Once the cool-down is over, the next ask goes to the wire and is answered.
		resetGates();
		answer(200, intel);
		expect((await wikipediaLead('Intel', 'Q248'))?.title).toBe('Intel');
	});
});
