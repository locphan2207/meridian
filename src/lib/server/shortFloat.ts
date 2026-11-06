/**
 * finviz's short interest — shares short, Short Float, Short Ratio and the
 * float — in memory, by symbol.
 *
 * The daily scrape (`server/scrape.ts`) leaves its latest `finviz-short` run
 * in the market-data store; this reads that run whole into a `Map` keyed by
 * the app's own spelling (`domain/finvizShort.ts` `symbolKey`), so
 * `market.ts` `company` joins a name's figures with a lookup — no upstream
 * read, nothing that can fail on a request.
 *
 * Loaded twice, never per request: once on start (`hooks.server.ts` `init`)
 * and again when a run has written its `finviz-short` header
 * (`runTarget`'s `loaded` hook). Each load is two store reads — the header,
 * then exactly the parts it names. A load that finds no whole run, or fails,
 * keeps whatever index was already held, and says so in the log: the morning
 * run is the only thing that replaces it. Under Vitest nothing loads by
 * itself; a suite calls `load` with its own store, or `setShortFloatIndex`.
 *
 * In development only, `SHORT_FLOAT_SEED` names a JSON file of one run —
 * `{ header, parts }`, as the store holds it — written into the in-memory
 * store before the first load, so the Signals tab can be drawn without
 * scraping finviz from a developer's address. It is never read under
 * `NODE_ENV=production`, and only ever into a store that is not durable.
 */

import { readFile } from 'node:fs/promises';
import {
	completeRun,
	FINVIZ_SHORT_TARGET,
	indexRun,
	shortFor,
	type FinvizShortIndex,
	type ShortFigures
} from '$lib/domain/finvizShort';
import type { ScrapeHeader, ScrapePart } from '$lib/domain/scrape';
import { scrapeRunsHistory } from './history/drivers';
import type { ScrapeRunsHistory } from './history/ports';

let index: FinvizShortIndex | undefined;

/**
 * Reads the latest whole run into memory. Answers how many symbols it holds,
 * or `undefined` when the store had no whole run (the previous index stays).
 * Throws when the store does not answer; the caller logs it.
 */
export async function load(store: ScrapeRunsHistory = scrapeRunsHistory()): Promise<number | undefined> {
	const { header, parts } = await store.latest(FINVIZ_SHORT_TARGET);
	const results = completeRun(header, parts);
	if (!header || !results) return undefined;
	index = indexRun(header, results);
	return index.rows.size;
}

/** `load`, logged and never thrown: what start and the run's end call. */
export async function reload(store?: ScrapeRunsHistory): Promise<void> {
	const started = Date.now();
	try {
		const n = await load(store);
		console.info(
			n === undefined
				? `[short-float] no whole ${FINVIZ_SHORT_TARGET} run in the store${index ? '; keeping the one held' : ''}`
				: `[short-float] loaded ${n} symbols from the ${index?.runDate} run in ${Date.now() - started}ms`
		);
	} catch (e) {
		console.warn(
			`[short-float] the store did not answer: ${e instanceof Error ? e.message : String(e)}` +
				(index ? '; keeping the one held' : '')
		);
	}
}

/** One name's short interest from finviz, or `undefined` when there is none to show. */
export function shortOf(symbol: string, now = Date.now()): ShortFigures | undefined {
	return shortFor(index, symbol, now);
}

/** For tests. */
export function setShortFloatIndex(next: FinvizShortIndex | undefined): void {
	index = next;
}

/** From `hooks.server.ts` `init`: the first load. Never under Vitest. */
export function start(): void {
	if (process.env.VITEST) return;
	void (async () => {
		const store = scrapeRunsHistory();
		const seedFile = process.env.NODE_ENV === 'production' ? undefined : process.env.SHORT_FLOAT_SEED;
		if (seedFile && !store.durable) await seed(store, seedFile);
		await reload(store);
	})();
}

async function seed(store: ScrapeRunsHistory, file: string): Promise<void> {
	try {
		const run = JSON.parse(await readFile(file, 'utf8')) as { header: ScrapeHeader; parts: ScrapePart[] };
		for (const part of run.parts) await store.putPart(part);
		await store.putHeader(run.header);
		console.info(`[short-float] seeded the in-memory store from ${file}`);
	} catch (e) {
		console.warn(`[short-float] SHORT_FLOAT_SEED ${file} was not read: ${e instanceof Error ? e.message : String(e)}`);
	}
}
