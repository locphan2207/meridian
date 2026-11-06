import { afterEach, describe, expect, it } from 'vitest';
import type { ScrapeHeader, ScrapePart } from '$lib/domain/scrape';
import { memoryScrapeRuns } from './history/scrape-memory';
import { shortOf, load, setShortFloatIndex } from './shortFloat';

const STARTED = '2026-11-06T11:20:00.000Z';
const NOW = Date.parse('2026-11-06T15:00:00.000Z');
const header = (over: Partial<ScrapeHeader> = {}): ScrapeHeader => ({
	targetId: 'finviz-short',
	runDate: '2026-11-06',
	startedAt: STARTED,
	finishedAt: '2026-11-06T12:51:00.000Z',
	parts: 1,
	pages: 1,
	ok: 1,
	blocked: 0,
	failed: 0,
	...over
});
const part = (shortFloat: string, over: Partial<ScrapePart> = {}): ScrapePart => ({
	targetId: 'finviz-short',
	part: 0,
	runDate: '2026-11-06',
	startedAt: STARTED,
	results: [
		{
			id: 'finviz-short',
			symbol: 'RIVN',
			url: 'https://finviz.com/stock?t=RIVN',
			status: 200,
			fetchedAt: '2026-11-06T11:21:00.000Z',
			fields: { shortFloat, shortRatio: '6.53', shortInterest: '164.11M', sharesFloat: '950.54M' }
		}
	],
	...over
});

afterEach(() => setShortFloatIndex(undefined));

describe('the in-memory short interest', () => {
	it('holds nothing before any load, and nothing loads by itself', () => {
		expect(shortOf('RIVN', NOW)).toBeUndefined();
	});

	it("loads the header's parts and answers by symbol", async () => {
		const store = memoryScrapeRuns();
		await store.putPart(part('17.26%'));
		await store.putHeader(header());
		expect(await load(store)).toBe(1);
		expect(shortOf('rivn', NOW)).toEqual({
			shares: 164_110_000,
			percentOfFloat: 17.26,
			floatShares: 950_540_000,
			daysToCover: 6.53,
			source: 'finviz',
			asOf: '2026-11-06'
		});
	});

	it('finds no whole run with no header, and keeps what it held', async () => {
		const store = memoryScrapeRuns();
		await store.putPart(part('17.26%'));
		await store.putHeader(header());
		await load(store);

		const empty = memoryScrapeRuns();
		await empty.putPart(part('99.00%'));
		expect(await load(empty)).toBeUndefined();
		expect(shortOf('RIVN', NOW)?.percentOfFloat).toBe(17.26);
	});

	it('finds no whole run when a dead run overwrote a part', async () => {
		const store = memoryScrapeRuns();
		await store.putHeader(header());
		await store.putPart(part('20.00%', { startedAt: '2026-11-07T11:20:00.000Z', runDate: '2026-11-07' }));
		expect(await load(store)).toBeUndefined();
		expect(shortOf('RIVN', NOW)).toBeUndefined();
	});

	it("reads only the parts the header names: the memory driver's latest", async () => {
		const store = memoryScrapeRuns();
		await store.putPart(part('17.26%'));
		await store.putPart(part('1.00%', { part: 1, startedAt: 'old' }));
		await store.putHeader(header());
		const { header: h, parts } = await store.latest('finviz-short');
		expect(h?.parts).toBe(1);
		expect(parts).toHaveLength(1);
		expect(await store.latest('nothing')).toEqual({ header: null, parts: [] });
	});
});
