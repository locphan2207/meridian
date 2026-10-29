/**
 * GDELT coverage as we store it: the shapes, the merge, the cursor.
 *
 * The second dataset this app keeps rather than reads through — see CLAUDE.md,
 * "What we store rather than fetch", and `design/gdelt-news.md`. GDELT's
 * search API allows about one request every five seconds per address, and
 * production reaches every upstream from one address, so per-symbol lookups
 * at read time would run out after a handful of readers. Its raw 15-minute
 * files have no such limit. So a scheduled run reads each new file once, for
 * everyone, and a News tab read is one stored document.
 *
 * ## Three documents
 *
 * - **A company's coverage** (`CompanyNews`), keyed by company id — the SEC
 *   CIK, so GOOGL and GOOG share it — holding every tagged item of the last
 *   fourteen days. A News tab read is this document, nothing else.
 * - **A slot's pack** (`SlotPack`): every allow-listed article of one
 *   15-minute file, tagged or not, with GDELT's organisation and person lists
 *   — the archive a later tagger re-tags from.
 * - **The cursor** (`NewsCursor`): the last slot read, and the gaps.
 *
 * ## Every run adds; nothing is rewritten
 *
 * `mergeItems` upserts by item key — a hash of the normalised URL — into
 * whatever the document already holds, and trims what has aged past the
 * window. Re-reading a slot, a scheduler retry, a cursor write that was lost:
 * each replaces an item with itself. No item a run did not read is dropped by
 * it, except by age.
 *
 * ## Measured, 28 October 2026 (all 96 files)
 *
 * 3,146 articles on listed outlets; 1,169 tagged (694 in their headline);
 * 466 companies; 1,509 company-slot merges, which is the company-document
 * write count, plus 96 slot packs and 96 cursor writes — about 1,700 writes a
 * day against Firestore's free 20,000. 252 bytes per item; the busiest company (SK Hynix,
 * on its results day) 12 KB a day, so ~170 KB at fourteen days, against a
 * 1 MiB document. Deletes are Firestore's TTL on `expireAt`: 96 slot packs a
 * day, and at most one per company that goes quiet.
 */

import { SLOT_MS, slotOf, CATCH_UP_SLOTS } from './gkg';
import type { ApiNews } from '$lib/data/api';
import type { NewsTier } from './newsTagger';

/**
 * How long anything is kept: fourteen days, the owner's figure.
 *
 * A news list is read for its last few days, and two weeks covers a quiet
 * name's whole recent story. It is also what keeps a company's document
 * small: the busiest name measured is ~170 KB at fourteen days. Reads filter
 * by it too, so nothing older is ever drawn, whether or not Firestore's TTL
 * has got round to deleting it.
 */
export const NEWS_RETENTION_DAYS = 14;
export const NEWS_WINDOW_MS = NEWS_RETENTION_DAYS * 86_400_000;

/* ---- URLs ---------------------------------------------------------------- */

/** Parameters that say who sent the reader, never which article. */
const TRACKING = new Set([
	'mod',
	'fbclid',
	'gclid',
	'msclkid',
	'mc_cid',
	'mc_eid',
	'cmpid',
	'smid',
	'ref',
	'ref_src',
	'ncid',
	'taid',
	'guccounter'
]);

/**
 * A URL reduced to what identifies the article, or `undefined` if it is not
 * an http(s) URL.
 *
 * In order: the scheme is ignored, the host lowercased and a leading `www.`
 * and default port dropped, the fragment dropped, tracking parameters
 * (`utm_*` and `TRACKING`) dropped and the rest sorted, and a trailing slash
 * dropped. The path's case is kept — paths are case-sensitive — and so is
 * every other parameter, because some sites put the article id in the query.
 */
export function normaliseUrl(raw: string): string | undefined {
	let url: URL;
	try {
		url = new URL(raw.trim());
	} catch {
		return undefined;
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;

	const host = url.hostname.toLowerCase().replace(/^www\./, '');
	const port = url.port && url.port !== '80' && url.port !== '443' ? `:${url.port}` : '';
	const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : '';

	const params = [...url.searchParams]
		.filter(([k]) => !k.toLowerCase().startsWith('utm_') && !TRACKING.has(k.toLowerCase()))
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
	const query = params.length ? `?${new URLSearchParams(params).toString()}` : '';

	return `${host}${port}${path}${query}`;
}

/* ---- Shapes -------------------------------------------------------------- */

/** One article as a company's document holds it. */
export interface StoredNews {
	/** The publisher's page — what the row opens. */
	url: string;
	title: string;
	/** The publisher's domain, which the row names as its source. */
	domain: string;
	/** When GDELT processed it, epoch ms. GDELT carries no publication time. */
	at: number;
	tier: NewsTier;
	/** `rules@1`: which tagger, at which version, made the call. */
	tagger: string;
}

/** One article as a slot's pack holds it: everything a re-tag needs. */
export interface SlotNews {
	url: string;
	title: string;
	domain: string;
	at: number;
	orgs: string[];
	persons: string[];
	/** Possibly empty: an allow-listed article no company was found in. */
	tags: { companyId: string; tier: NewsTier }[];
	tagger: string;
}

/** Items by key — the first 16 hex characters of the SHA-256 of `normaliseUrl`. */
export type Items<T> = Record<string, T>;

export interface CompanyNews {
	companyId: string;
	name: string;
	symbols: string[];
	/** The slot of the last merge, epoch ms. */
	updatedAt: number;
	/** The newest item plus the window, epoch ms; the driver stores a Timestamp. */
	expireAt: number;
	items: Items<StoredNews>;
}

export interface SlotPack {
	/** The slot's start, epoch ms. */
	slot: number;
	/** GDELT's name for it: `20261028114500`. */
	key: string;
	/** When the run read it, epoch ms. */
	read: number;
	/** Articles in the file, and how many were on a listed outlet. */
	rows: number;
	kept: number;
	expireAt: number;
	items: Items<SlotNews>;
}

export interface NewsCursor {
	/** The last slot read, epoch ms. */
	cursor: number;
	/** Slots given up on inside the window, oldest first. */
	gaps: number[];
	updatedAt: number;
	tagger: string;
}

/* ---- Merging ------------------------------------------------------------- */

/**
 * `existing` with `incoming` upserted into it, and anything older than the
 * window dropped.
 *
 * Additive by construction: a key in `existing` that `incoming` does not carry
 * survives, a key in both takes the incoming item (the same article, perhaps
 * re-tagged), and the only thing that removes an item is age. That is what
 * makes a re-run harmless.
 */
export function mergeItems<T extends { at: number }>(
	existing: Items<T> | undefined,
	incoming: Items<T>,
	now: number,
	window = NEWS_WINDOW_MS
): Items<T> {
	const out: Items<T> = {};
	const cutoff = now - window;
	for (const [key, item] of Object.entries({ ...(existing ?? {}), ...incoming })) {
		if (item.at >= cutoff) out[key] = item;
	}
	return out;
}

/** When a company's document should expire: its newest item plus the window. */
export function expiryOf(items: Items<{ at: number }>, fallback: number, window = NEWS_WINDOW_MS): number {
	let newest = -Infinity;
	for (const item of Object.values(items)) newest = Math.max(newest, item.at);
	return (Number.isFinite(newest) ? newest : fallback) + window;
}

/**
 * A company's document after a merge. `incoming` replaces nothing but the
 * items it carries; the name and symbols are refreshed from the index, which
 * is where they come from in the first place.
 */
export function mergeCompany(
	existing: CompanyNews | null | undefined,
	incoming: Omit<CompanyNews, 'expireAt'>,
	now: number
): CompanyNews {
	const items = mergeItems(existing?.items, incoming.items, now);
	return {
		companyId: incoming.companyId,
		name: incoming.name,
		symbols: incoming.symbols,
		updatedAt: Math.max(existing?.updatedAt ?? 0, incoming.updatedAt),
		expireAt: expiryOf(items, incoming.updatedAt),
		items
	};
}

/** A slot's pack after a merge — the same rule as a company's. */
export function mergeSlot(existing: SlotPack | null | undefined, incoming: SlotPack): SlotPack {
	return {
		...incoming,
		items: { ...(existing?.items ?? {}), ...incoming.items }
	};
}

/* ---- The cursor ---------------------------------------------------------- */

/**
 * Which slots a run reads, and which it gives up before starting.
 *
 * The slots after the cursor, oldest first, up to `newest`. At most
 * `CATCH_UP_SLOTS` of them: a cursor further behind than that — the job was
 * down — starts the run that many slots before the newest, and the slots it
 * jumps are gaps. With no cursor at all, the first run starts from now: the
 * same bounded window, never GDELT's history.
 *
 * The same rule is what retries a late file and, eventually, gives it up.
 * GDELT lists a file minutes before it serves it, so a run that meets a 404
 * stops there and leaves the cursor before it (`server/news.ts`): the next run
 * plans from that slot and asks first. A file that never appears falls out of
 * the window after two hours and is skipped here, as a gap — so one file GDELT
 * never published cannot hold the archive still.
 */
export function planRun(
	cursor: number | undefined,
	newest: number,
	window = CATCH_UP_SLOTS
): { slots: number[]; skipped: number[] } {
	const top = slotOf(newest);
	const earliest = top - (window - 1) * SLOT_MS;
	const from = cursor === undefined ? earliest : Math.max(slotOf(cursor) + SLOT_MS, earliest);

	const skipped: number[] = [];
	if (cursor !== undefined) {
		for (let s = slotOf(cursor) + SLOT_MS; s < from; s += SLOT_MS) skipped.push(s);
	}

	const slots: number[] = [];
	for (let s = from; s <= top; s += SLOT_MS) slots.push(s);
	return { slots, skipped };
}

/** The gap list after a run: the new ones added, anything past the window dropped. */
export function nextGaps(previous: readonly number[], added: readonly number[], now: number): number[] {
	const cutoff = now - NEWS_WINDOW_MS;
	return [...new Set([...previous, ...added])].filter((s) => s >= cutoff).sort((a, b) => a - b);
}

/* ---- Reading ------------------------------------------------------------- */

/**
 * A company's items inside the window, newest first, with their keys.
 *
 * The window is applied here as well as on write, because Firestore's TTL can
 * lag expiry by a day: a read never depends on a deletion having happened.
 */
export function readable(doc: CompanyNews | null | undefined, now: number): (StoredNews & { key: string })[] {
	if (!doc) return [];
	const cutoff = now - NEWS_WINDOW_MS;
	return Object.entries(doc.items ?? {})
		.map(([key, item]) => ({ ...item, key }))
		.filter((i) => Number.isFinite(i.at) && i.at >= cutoff && i.at <= now + SLOT_MS)
		.sort((a, b) => b.at - a.at || (a.key < b.key ? -1 : 1));
}

/**
 * A stored document read back defensively.
 *
 * A document written by an earlier revision has to survive being read by a
 * later one, and an item we cannot read is an item we do not have — the same
 * rule as the chatter history's unpackers.
 */
export function unpackCompany(raw: unknown): CompanyNews | null {
	if (!raw || typeof raw !== 'object') return null;
	const r = raw as Record<string, unknown>;
	if (typeof r.companyId !== 'string') return null;

	const items: Items<StoredNews> = {};
	for (const [key, v] of Object.entries((r.items as Record<string, unknown>) ?? {})) {
		const i = v as Partial<StoredNews> | null;
		if (
			i &&
			typeof i.url === 'string' &&
			typeof i.title === 'string' &&
			typeof i.domain === 'string' &&
			typeof i.at === 'number' &&
			(i.tier === 'about' || i.tier === 'mentions')
		) {
			items[key] = {
				url: i.url,
				title: i.title,
				domain: i.domain,
				at: i.at,
				tier: i.tier,
				tagger: typeof i.tagger === 'string' ? i.tagger : ''
			};
		}
	}

	return {
		companyId: r.companyId,
		name: typeof r.name === 'string' ? r.name : '',
		symbols: Array.isArray(r.symbols) ? r.symbols.filter((s): s is string => typeof s === 'string') : [],
		updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : 0,
		expireAt: typeof r.expireAt === 'number' ? r.expireAt : 0,
		items
	};
}

/* ---- Two sources, one list ----------------------------------------------- */

/**
 * Nasdaq's articles and the stored GDELT ones as one list, newest first.
 *
 * The same article reached through both is drawn once: matched first by
 * normalised URL, then by headline, because the two often link the same
 * story at different addresses (Nasdaq republishes, GDELT has the original).
 * Nasdaq's copy is kept, since it carries a summary and GDELT's never does.
 * An undated item sorts after every dated one, as on Nasdaq's own list.
 */
export function mergeWire(wire: readonly ApiNews[], stored: readonly ApiNews[], limit: number): ApiNews[] {
	const seenUrl = new Set<string>();
	const seenTitle = new Set<string>();
	const out: ApiNews[] = [];

	for (const item of [...wire, ...stored]) {
		const url = normaliseUrl(item.url) ?? item.url;
		const title = item.title.trim().toLowerCase().replace(/\s+/g, ' ');
		if (seenUrl.has(url) || (title && seenTitle.has(title))) continue;
		seenUrl.add(url);
		if (title) seenTitle.add(title);
		out.push(item);
	}

	return out
		.sort((a, b) => {
			if (a.at === undefined || b.at === undefined) return (a.at === undefined ? 1 : 0) - (b.at === undefined ? 1 : 0);
			return b.at - a.at;
		})
		.slice(0, limit);
}
