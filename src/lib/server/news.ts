/**
 * GDELT coverage, composed: read each new 15-minute file once, keep what is
 * company news, answer a News tab from one stored document.
 *
 * Two entry points, the same split as `social.ts`:
 *
 * - `ingest()` — the scheduled run. Reads the slots after the cursor, tags
 *   them, merges them into the store, moves the cursor. Called by
 *   `POST /api/ingest/news` and by nothing else.
 * - `forSymbol()` — a read. Ticker → company → one document, newest first.
 *   Never touches GDELT.
 *
 * Why stored rather than fetched, the measurements, and the shapes are in
 * `domain/newsArchive.ts`; how a headline becomes a company in
 * `domain/newsTagger.ts`; which outlets in `domain/newsDomains.ts`.
 */

import { createHash } from 'node:crypto';

import type { ApiNews } from '$lib/data/api';
import { parseGkgRow, slotKey, slotOf } from '$lib/domain/gkg';
import {
	NEWS_WINDOW_MS,
	nextGaps,
	normaliseUrl,
	planRun,
	readable,
	type CompanyNews,
	type SlotNews,
	type SlotPack
} from '$lib/domain/newsArchive';
import { isArticle, outletOf } from '$lib/domain/newsDomains';
import {
	buildNameIndex,
	companyOf,
	rulesTagger,
	terminalSymbol,
	type Listing,
	type NameIndex,
	type NewsTagger
} from '$lib/domain/newsTagger';
import { cached } from './cache';
import { newsHistory } from './history/drivers';
import { newestSlot, slotFile } from './sources/gdelt';
import { universe } from './sources/nasdaq';
import { filers } from './sources/sec';

const HOUR_MS = 60 * 60_000;

/* ---- The name index ------------------------------------------------------ */

/**
 * Every listed company under every name, from Nasdaq's universe and the SEC's
 * ticker map — both already cached for other reasons, so building this puts
 * nothing new on the wire.
 *
 * Settled, not chained: with one source down the index is built from the
 * other (Nasdaq's names alone lose the share-class join; the SEC's alone add
 * funds and lose nothing a headline names). With both down there is no index
 * and the run fails — storing untagged items would be storing nothing.
 */
export async function newsIndex(): Promise<NameIndex> {
	return cached('news:index', { ttl: 6 * HOUR_MS, staleWhileRevalidate: 24 * HOUR_MS }, async () => {
		const [listed, sec] = await Promise.allSettled([universe(), filers()]);
		if (listed.status === 'rejected' && sec.status === 'rejected') throw listed.reason;

		const bySymbol = new Map((sec.status === 'fulfilled' ? sec.value : []).map((f) => [terminalSymbol(f.symbol), f]));
		const listings: Listing[] =
			listed.status === 'fulfilled'
				? listed.value.map((row) => {
						const f = bySymbol.get(terminalSymbol(row.symbol));
						return { symbol: row.symbol, name: row.name, ...(f ? { cik: f.cik, title: f.title } : {}) };
					})
				: [...bySymbol.values()].map((f) => ({ symbol: f.symbol, name: f.title, cik: f.cik }));

		return buildNameIndex(listings);
	});
}

/** An item's key: the first 16 hex characters of the SHA-256 of its normalised URL. */
export function itemKey(normalisedUrl: string): string {
	return createHash('sha256').update(normalisedUrl).digest('hex').slice(0, 16);
}

/* ---- One slot ------------------------------------------------------------ */

export interface SlotRead {
	pack: SlotPack;
	companies: Omit<CompanyNews, 'expireAt'>[];
}

/**
 * One GKG file reduced to what is kept: its pack, and each tagged company's
 * new items, grouped so a company is written once however many share classes
 * it has.
 */
export function reduceSlot(text: string, slot: number, index: NameIndex, tagger: NewsTagger, now: number): SlotRead {
	const taggerId = `${tagger.name}@${tagger.version}`;
	const items: Record<string, SlotNews> = {};
	const companies = new Map<string, Omit<CompanyNews, 'expireAt'>>();
	let rows = 0;

	for (const line of text.split('\n')) {
		const article = parseGkgRow(line);
		if (!article) continue;
		rows++;
		if (!outletOf(article.domain) || !isArticle(article.url)) continue;

		const normal = normaliseUrl(article.url);
		if (!normal) continue;
		const key = itemKey(normal);
		const tags = tagger.tag(article);

		items[key] = {
			url: article.url,
			title: article.title,
			domain: article.domain,
			at: article.at,
			orgs: article.orgs,
			persons: article.persons,
			tags: tags.map((t) => ({ companyId: t.companyId, tier: t.tier })),
			tagger: taggerId
		};

		for (const tag of tags) {
			const company = companyOf(index, tag.symbols[0]);
			if (!company) continue;
			const doc = companies.get(company.id) ?? {
				companyId: company.id,
				name: company.name,
				symbols: company.symbols,
				updatedAt: slot,
				items: {}
			};
			doc.items[key] = {
				url: article.url,
				title: article.title,
				domain: article.domain,
				at: article.at,
				tier: tag.tier,
				tagger: taggerId
			};
			companies.set(company.id, doc);
		}
	}

	// A copy, on purpose: the strings above are slices of a 16 MB file, and a
	// store holding a slice holds the whole file.
	return structuredClone({
		pack: {
			slot,
			key: slotKey(slot),
			read: now,
			rows,
			kept: Object.keys(items).length,
			expireAt: slot + NEWS_WINDOW_MS,
			items
		},
		companies: [...companies.values()]
	});
}

/* ---- Ingesting ----------------------------------------------------------- */

export interface NewsIngestResult {
	/** Slots read and stored this run, as GDELT names them. */
	read: string[];
	/** The slot the run stopped at because GDELT does not serve it yet. */
	waiting?: string;
	/** Slots given up this run — the job was down longer than the catch-up window. */
	skipped: string[];
	/** Gaps inside the retention window, including this run's. */
	gaps: number;
	cursor?: string;
	rows: number;
	kept: number;
	tagged: number;
	companies: number;
	/** The upstream's words, when a read failed after others succeeded. */
	error?: string;
	store: string;
	durable: boolean;
}

/**
 * One scheduled run.
 *
 * Reads the slots after the cursor, oldest first (`planRun`), merging each
 * into the store before reading the next, and writes the cursor last. A 404
 * stops the run there: the file is late, and the next run asks for it first.
 * Any other failure stops it too — if nothing was read the run fails with the
 * upstream's status; if something was, the cursor records the progress and
 * the report carries the error.
 *
 * Idempotent: every write is a merge by item key, so a retry, an overlapping
 * run or a lost cursor write re-adds what is already there.
 */
export async function ingest(now = Date.now()): Promise<NewsIngestResult> {
	const store = newsHistory();
	const index = await newsIndex();
	const tagger = rulesTagger(index);
	const prior = await store.cursor();

	// The newest file GDELT lists, or the clock's slot if the list will not
	// answer; a slot too new for GDELT is a 404, which only stops the run.
	const newest = (await newestSlot().catch(() => undefined)) ?? slotOf(now);
	const { slots, skipped } = planRun(prior?.cursor, newest);

	let cursor = prior?.cursor;
	const read: string[] = [];
	let waiting: string | undefined;
	let error: string | undefined;
	let rows = 0;
	let kept = 0;
	let tagged = 0;
	const touched = new Set<string>();

	for (const slot of slots) {
		let text: string | null;
		try {
			text = await slotFile(slot);
		} catch (e) {
			if (!read.length) throw e;
			error = e instanceof Error ? e.message : String(e);
			break;
		}
		if (text === null) {
			waiting = slotKey(slot);
			break;
		}

		const { pack, companies } = reduceSlot(text, slot, index, tagger, now);
		await store.mergeSlot(pack);
		await store.mergeCompanies(companies, now);

		cursor = slot;
		read.push(pack.key);
		rows += pack.rows;
		kept += pack.kept;
		tagged += Object.values(pack.items).filter((i) => i.tags.length).length;
		for (const c of companies) touched.add(c.companyId);
	}

	const gaps = nextGaps(prior?.gaps ?? [], skipped, now);
	if (cursor !== undefined) {
		await store.putCursor({ cursor, gaps, updatedAt: now, tagger: `${tagger.name}@${tagger.version}` });
	}

	return {
		read,
		...(waiting ? { waiting } : {}),
		skipped: skipped.map(slotKey),
		gaps: gaps.length,
		...(cursor !== undefined ? { cursor: slotKey(cursor) } : {}),
		rows,
		kept,
		tagged,
		companies: touched.size,
		...(error ? { error } : {}),
		store: store.name,
		durable: store.durable
	};
}

/* ---- Reading ------------------------------------------------------------- */

/**
 * One company's stored coverage, as wire articles, newest first.
 *
 * Both tiers: the owner's call is that an article mentioning a company is
 * that company's news. A ticker the index does not list has none — `[]`, not
 * an error. A store or index that will not answer throws, and the route
 * settles that apart from Nasdaq's half.
 */
export async function forSymbol(symbol: string, now = Date.now()): Promise<ApiNews[]> {
	const company = companyOf(await newsIndex(), symbol);
	if (!company) return [];

	const doc = await cached(`news:company:${company.id}`, { ttl: 2 * 60_000 }, () =>
		newsHistory().company(company.id)
	);

	return readable(doc, now).map((item) => ({
		id: `gdelt:${item.key}`,
		title: item.title,
		source: item.domain,
		at: item.at,
		url: item.url,
		summary: '',
		related: company.symbols,
		origin: 'gdelt',
		tier: item.tier
	}));
}

