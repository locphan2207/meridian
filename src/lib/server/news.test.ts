import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SLOT_MS } from '$lib/domain/gkg';
import type { Listing } from '$lib/domain/newsTagger';

/**
 * The scheduled run and the read, against the in-memory store.
 *
 * GDELT, Nasdaq and the SEC are mocked — a run is a sequence of files, and the
 * real feed cannot be asked to be a different quarter hour — but what they
 * answer is real: every slot serves the twenty GKG rows of 28 October in
 * `domain/fixtures/news`, and the listings are that day's Nasdaq and SEC rows.
 * `scripts/api-check.mjs` is where the live endpoints get exercised.
 *
 * What is pinned is what the design promises: a run reads only what is newer
 * than the cursor, a 404 stops the cursor and is retried, an outage is gaps
 * rather than a backfill, a re-run adds nothing, and GOOG and GOOGL read one
 * document.
 */

const tsv = readFileSync(new URL('../domain/fixtures/news/gkg-2026-10-28.tsv', import.meta.url), 'utf8');
const listings = JSON.parse(
	readFileSync(new URL('../domain/fixtures/news/listings-2026-10-29.json', import.meta.url), 'utf8')
) as Listing[];

const NOW = Date.UTC(2026, 9, 29, 0, 0);
const slot = (n: number) => NOW + n * SLOT_MS;

let newest = slot(0);
let missing = new Set<number>();
let failing = false;
const asked: number[] = [];

vi.mock('./sources/gdelt', () => ({
	newestSlot: async () => newest,
	slotFile: async (s: number) => {
		asked.push(s);
		if (failing) throw new Error('gdelt 503');
		return missing.has(s) ? null : tsv;
	}
}));
vi.mock('./sources/nasdaq', () => ({
	universe: async () => listings.map((l) => ({ symbol: l.symbol, name: l.name }))
}));
vi.mock('./sources/sec', () => ({
	filers: async () => listings.flatMap((l) => (l.cik ? [{ symbol: l.symbol, cik: l.cik, title: l.title }] : []))
}));

const { clearCache } = await import('./cache');
const { setNewsHistory, newsHistory } = await import('./history/drivers');
const { memoryNews } = await import('./history/news-memory');
const { forSymbol, ingest, itemKey } = await import('./news');

beforeEach(() => {
	clearCache();
	setNewsHistory(memoryNews());
	newest = slot(0);
	missing = new Set();
	failing = false;
	asked.length = 0;
});

afterEach(() => setNewsHistory(undefined));

describe('ingest', () => {
	it('starts from now on the first run: the last eight slots, never history', async () => {
		const report = await ingest(NOW);
		expect(asked).toEqual(Array.from({ length: 8 }, (_, i) => slot(i - 7)));
		expect(report.read).toHaveLength(8);
		expect(report.cursor).toBe('20261029000000');
		expect(report.skipped).toEqual([]);
	});

	it('keeps the allow-listed articles and tags them', async () => {
		newest = slot(0);
		const report = await ingest(NOW);
		// Of twenty rows: three are on outlets not listed, two are quote pages.
		expect(report.rows).toBe(8 * 20);
		expect(report.kept).toBe(8 * 15);
		expect(report.durable).toBe(false);
	});

	it('reads only what is newer than the last run', async () => {
		await ingest(NOW);
		asked.length = 0;
		newest = slot(2);
		const report = await ingest(NOW + 2 * SLOT_MS);
		expect(asked).toEqual([slot(1), slot(2)]);
		expect(report.cursor).toBe('20261029003000');
	});

	it('stops at a late file and asks for it first next time', async () => {
		await ingest(NOW);
		newest = slot(2);
		missing = new Set([slot(1)]);
		const late = await ingest(NOW + 2 * SLOT_MS);
		expect(late.waiting).toBe('20261029001500');
		expect(late.cursor).toBe('20261029000000');

		missing = new Set();
		asked.length = 0;
		await ingest(NOW + 2 * SLOT_MS);
		expect(asked).toEqual([slot(1), slot(2)]);
	});

	it('records an outage as gaps rather than catching up on it', async () => {
		await ingest(NOW);
		newest = slot(20);
		asked.length = 0;
		const report = await ingest(NOW + 20 * SLOT_MS);
		expect(asked).toHaveLength(8);
		expect(report.skipped).toHaveLength(12);
		expect(report.gaps).toBe(12);
	});

	it('fails, and moves no cursor, when nothing could be read', async () => {
		failing = true;
		await expect(ingest(NOW)).rejects.toThrow('gdelt 503');
		expect(await newsHistory().cursor()).toBeNull();
	});

	it('adds nothing on a re-run of slots already held', async () => {
		await ingest(NOW);
		const before = await forSymbol('GOOGL', NOW);
		await newsHistory().putCursor({ cursor: slot(-8), gaps: [], updatedAt: NOW, tagger: 'rules@1' });
		await ingest(NOW);
		expect(await forSymbol('GOOGL', NOW)).toEqual(before);
	});
});

describe('forSymbol', () => {
	it('reads one company for every share class, both tiers, newest first', async () => {
		await ingest(NOW);
		clearCache();
		const goog = await forSymbol('GOOG', NOW);
		expect(await forSymbol('GOOGL', NOW)).toEqual(goog);
		expect(goog.map((a) => `${a.tier}: ${a.title}`)).toEqual([
			'about: Google Earnings: Search Revenue Miss Is a Big Red Flag',
			'mentions: Dropbox Drops the Layoffs Hammer. Read the Memo.',
			'about: South Korea Fines Google And Apple Over App Store Payment Restrictions',
			"about: OpenAI Is Buying Google's AI Chips, a Hit to Nvidia's Biggest Customer Bond"
		]);
		expect(new Set(goog.map((a) => a.tier))).toEqual(new Set(['about', 'mentions']));
		expect(goog[0]).toMatchObject({ origin: 'gdelt', source: expect.any(String), summary: '' });
	});

	it('names the publisher as the source and links its page', async () => {
		await ingest(NOW);
		const [wendy] = await forSymbol('WEN', NOW);
		expect(wendy.source).toBe('rttnews.com');
		expect(wendy.url).toMatch(/^https:\/\/www\.rttnews\.com\//);
		expect(wendy.related).toEqual(['WEN']);
	});

	it('answers nothing for an unknown ticker, or one with no coverage', async () => {
		await ingest(NOW);
		expect(await forSymbol('ZZZZ', NOW)).toEqual([]);
		expect(await forSymbol('TOWN', NOW)).toEqual([]);
	});

	it('ignores items past fourteen days', async () => {
		await ingest(NOW);
		clearCache();
		expect(await forSymbol('WEN', NOW + 15 * 86_400_000)).toEqual([]);
	});
});

describe('itemKey', () => {
	it('is the first 16 hex characters of the SHA-256 of the normalised URL', () => {
		expect(
			itemKey('businessinsider.com/google-q3-2026-earnings-ai-advancements-search-revenue-lags-2026-10')
		).toBe('8fdd6c040f54dd70');
	});
});
