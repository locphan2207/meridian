/**
 * SEC EDGAR — who files under a ticker, and every figure that filer has tagged.
 *
 * Two reads, both keyless and both published by the SEC for exactly this use:
 *
 * - **`company_tickers.json`** on www.sec.gov: every ticker with a filer
 *   behind it, mapped to the filer's CIK. About 10,000 rows and 800 KB, so it
 *   is read once a day, reduced to a map, and the map is what is cached.
 * - **`companyfacts`** on data.sec.gov: one JSON document per filer holding
 *   every XBRL fact it has filed, keyed by concept. 70–550 KB on the wire,
 *   up to 25 MB parsed (JPM), so the raw document is never cached: it is read,
 *   reduced to one quarter and its year-ago comparison by
 *   `domain/incomeStatement.ts`, and the reduction is cached for six hours,
 *   like fundamentals. A new 10-Q is the only thing that changes it.
 *
 * ## Fair access
 *
 * The SEC asks for at most ten requests a second per agent and a User-Agent
 * that names the requester and how to reach them. The gate for both hosts is
 * shared (`http.ts`) and paced at five a second, half the allowance. The
 * User-Agent comes from `SEC_USER_AGENT`; unset, it is
 * `Meridian (https://meridianstock.app)`, which names the site and no
 * address, and the server says so once at startup. Measured on 28 October
 * 2026 from a cloud egress, the SEC answered that fallback with a 200 on both
 * hosts — but a deployment is expected to set its own contact, and the SEC
 * can start refusing an agent without one at any time.
 *
 * An SEC refusal is a 403 (and a ten-minute block), sometimes a 429. Both go
 * through the gate's cool-down like Nasdaq's, keep their status and words, and
 * are never cached as an absence.
 *
 * Three more, for the segments `companyfacts` leaves out, all from the
 * filing's own folder on www.sec.gov and all keyed by its accession number:
 *
 * - **`index.json`**: the folder's listing, with each document's size. It
 *   names the XBRL instance (`*_htm.xml`, extracted from the inline 10-Q) and
 *   the label linkbase (`*_lab.xml`, or the schema, where a filing agent
 *   embeds the linkbases in it).
 * - **The instance**: 1–2 MB for most filers, 11 MB for MSFT's 10-K, 13 MB
 *   for a bank's. Read with a cap (`INSTANCE_LIMIT`), reduced to its
 *   segment and product facts by `server/xbrl.ts`, and only the reduction is
 *   kept. A document over the cap is not read at all, and that is an answer —
 *   "too large" — not a failure.
 * - **The labels**, only when there is a column to name: the filer's own
 *   words, `iPhone` and `Wearables, Home and Accessories`, where the member
 *   names say `IPhone` and `WearablesHomeandAccessories`. 0.5–2 MB, read
 *   with a cap of its own, reduced to the members asked for.
 *
 * The same instance carries the cover page, which is where the short
 * interest's share count is read (`filingCover`, `domain/shareCount.ts`):
 * one download, reduced once to both.
 *
 * A filed document never changes, so each reduction is held for a month. The
 * raw XML never is.
 *
 * And one for the company profile and the share count: **`submissions`** on
 * data.sec.gov, the filer's own record — its industry code, the business
 * address it files, which is the profile's headquarters, and its newest 10-Q
 * or 10-K, whose cover states the share count (`filerRecord`).
 *
 * ## What absent means here
 *
 * A ticker the map does not list, and a `companyfacts` 404 — a fund like SPY
 * has a CIK and files no financial statements in XBRL — are answers, not
 * failures: `null`, which the composition turns into a stated absence.
 */

import type { CompanyFacts } from '$lib/domain/incomeStatement';
import type { FiledAddress } from '$lib/domain/profile';
import { latestPeriodic, type CoverFact, type RecentFiling } from '$lib/domain/shareCount';
import { isSegmentBreakdown, SEGMENT_CONCEPTS, type DimFact } from '$lib/domain/incomeSegments';
import { cached } from '../cache';
import { TooLarge, upstream, UpstreamError } from '../http';
import { coverFacts, instanceFacts, memberLabels } from '../xbrl';

const TICKERS = 'https://www.sec.gov/files/company_tickers.json';
const FACTS = (cik: number) =>
	`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, '0')}.json`;

const FOLDER = (cik: number, accession: string) =>
	`https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, '')}`;

const DAY_MS = 24 * 60 * 60_000;
/** A filed document's reduction: it cannot change, so a month is only a memory bound. */
const FILED_MS = 30 * DAY_MS;

/**
 * The most of an instance the server will read. Above every non-bank filer
 * measured (MSFT's 10-K, 11 MB) and above the banks' (JPM's 10-Q 13 MB,
 * Citigroup's 10-K 19 MB, the largest found), so a document is not refused
 * for its size if a bank ever reaches here. Citigroup's parses in 59 ms with
 * 69 MB of RSS at the peak (`server/xbrl.ts`); the cap is what bounds that.
 */
export const INSTANCE_LIMIT = 20_000_000;
/** The label linkbase: 0.5 MB for AAPL, 2 MB for JPM's and for a schema that embeds it. */
export const LABELS_LIMIT = 8_000_000;

/** What the fallback names: the site, and no address nobody reads. */
export const FALLBACK_USER_AGENT = 'Meridian (https://meridianstock.app)';

/**
 * The User-Agent every SEC request carries.
 *
 * Pure over its inputs so the fallback and the warning are tested without an
 * environment; `secUserAgent()` below reads the real one, once.
 */
export function userAgentFrom(value: string | undefined, warn: (message: string) => void): string {
	const set = value?.trim();
	if (set) return set;
	warn(
		`SEC_USER_AGENT is not set; SEC requests identify as "${FALLBACK_USER_AGENT}". ` +
			'SEC fair access asks for a contact address — set it to e.g. "Meridian ops@your-domain".'
	);
	return FALLBACK_USER_AGENT;
}

let agent: string | undefined;

/** Resolved on first use and kept: the process restarts when its environment changes. */
export function secUserAgent(): string {
	agent ??= userAgentFrom(process.env.SEC_USER_AGENT, (m) => console.warn(`[sec] ${m}`));
	return agent;
}

// Compression is fetch's own default; the SEC asks for it and gets it.
const headers = () => ({ 'User-Agent': secUserAgent() });

export interface Filer {
	cik: number;
	/** The filer's name as the map spells it. */
	title: string;
}

type TickerFile = Record<string, { cik_str: number; ticker: string; title: string }>;

/**
 * The ticker→filer map, a day at a time and served stale for a week if the SEC
 * stops answering: a ticker does not change filer because a download failed.
 */
async function tickerMap(): Promise<Map<string, Filer>> {
	return cached('sec:tickers', { ttl: DAY_MS, staleWhileRevalidate: 7 * DAY_MS }, async () => {
		const file = await upstream<TickerFile>(TICKERS, { source: 'sec', headers: headers() });
		const map = new Map<string, Filer>();
		for (const row of Object.values(file ?? {})) {
			if (!row?.ticker || !Number.isFinite(row.cik_str)) continue;
			// The first row for a ticker wins; the file lists a filer's primary listing first.
			const key = row.ticker.toUpperCase();
			if (!map.has(key)) map.set(key, { cik: row.cik_str, title: row.title });
		}
		if (!map.size) throw new UpstreamError('sec', 502, 'sec sent an empty ticker map');
		return map;
	});
}

/**
 * The filer behind a ticker, or `null` when the SEC lists none.
 *
 * SEC writes share classes with a hyphen — `BRK-B` — where the rest of the
 * terminal may carry `BRK.B`, so both spellings are tried.
 */
export async function filerOf(symbol: string): Promise<Filer | null> {
	const map = await tickerMap();
	const sym = symbol.toUpperCase();
	return map.get(sym) ?? map.get(sym.replace('.', '-')) ?? null;
}

/**
 * Every ticker the SEC lists, with its filer — what the news tagger joins
 * Nasdaq's listings to, so share classes become one company. The same cached
 * map `filerOf` reads; nothing extra goes on the wire.
 */
export async function filers(): Promise<{ symbol: string; cik: number; title: string }[]> {
	const map = await tickerMap();
	return [...map].map(([symbol, f]) => ({ symbol, cik: f.cik, title: f.title }));
}

/**
 * One filer's `companyfacts`, or `null` when the SEC has none for it.
 *
 * Not cached here: the caller caches its reduction, and holding a document
 * that can parse to 25 MB for six hours to answer one quarter would be the
 * cache spending memory on everything it was not asked.
 */
export async function companyFacts(cik: number): Promise<CompanyFacts | null> {
	try {
		return await upstream<CompanyFacts>(FACTS(cik), { source: 'sec', headers: headers(), timeoutMs: 20_000 });
	} catch (e) {
		if (e instanceof UpstreamError && e.status === 404) return null;
		throw e;
	}
}

/* ---- One filing's segments ------------------------------------------------ */

interface Listed {
	name: string;
	/** As the listing states it; absent when it does not. */
	size?: number;
}

/** The two documents of a filing the segment read wants. */
export interface FilingDocuments {
	instance?: Listed;
	labels?: Listed;
}

type FolderIndex = { directory?: { item?: { name?: string; size?: string | number }[] } };

/**
 * Which listed documents are the instance and the label linkbase.
 *
 * The instance EDGAR extracts from an inline filing is `*_htm.xml`; a filing
 * from before inline XBRL names it `ticker-yyyymmdd.xml`. Labels are
 * `*_lab.xml`, or failing that the schema (`*.xsd`), where some filing agents
 * put every linkbase.
 */
export function documentsOf(index: FolderIndex | null | undefined): FilingDocuments {
	const items = (index?.directory?.item ?? []).filter((i): i is { name: string; size?: string | number } => !!i?.name);
	const listed = (i: { name: string; size?: string | number }): Listed => {
		const size = Number(i.size);
		return { name: i.name, ...(i.size !== '' && Number.isFinite(size) && size > 0 ? { size } : {}) };
	};
	const find = (re: RegExp) => items.find((i) => re.test(i.name));
	const instance = find(/_htm\.xml$/i) ?? find(/^[a-z0-9]+-\d{8}\.xml$/i);
	const labels = find(/_lab\.xml$/i) ?? find(/\.xsd$/i);
	return { ...(instance ? { instance: listed(instance) } : {}), ...(labels ? { labels: listed(labels) } : {}) };
}

async function documents(cik: number, accession: string): Promise<FilingDocuments> {
	return cached(`sec:filing:${accession}`, { ttl: FILED_MS }, async () => {
		const index = await upstream<FolderIndex>(`${FOLDER(cik, accession)}/index.json`, { source: 'sec', headers: headers() });
		return documentsOf(index);
	});
}

/** A filing's segment facts, or that its instance is too large to read, or that it has none. */
export type FilingFacts =
	| { facts: DimFact[]; tooLarge?: undefined }
	| { facts?: undefined; tooLarge: { bytes: number; limit: number } };

/** A filing's cover-page facts, or that its instance is too large to read. */
export type FilingCover =
	| { cover: CoverFact[]; tooLarge?: undefined }
	| { cover?: undefined; tooLarge: { bytes: number; limit: number } };

type InstanceRead =
	| { facts: DimFact[]; cover: CoverFact[]; tooLarge?: undefined }
	| { facts?: undefined; cover?: undefined; tooLarge: { bytes: number; limit: number } };

/**
 * One filing's instance, reduced once to both things read from it: the
 * segment facts and the cover page. One cache entry, so the Flow section and
 * the short interest's share count never download the same document twice.
 *
 * A filing with no instance (a paper-era filing, or one EDGAR has not
 * finished extracting) is a filing with no breakdowns and no cover:
 * empty lists. A filing whose listed size is over the cap is not downloaded;
 * one that lists no size and runs over it is stopped where it crosses.
 */
async function instanceRead(cik: number, accession: string): Promise<InstanceRead> {
	return cached(`sec:xbrl:${accession}`, { ttl: FILED_MS }, async () => {
		const { instance } = await documents(cik, accession);
		if (!instance) return { facts: [], cover: [] };
		if (instance.size && instance.size > INSTANCE_LIMIT)
			return { tooLarge: { bytes: instance.size, limit: INSTANCE_LIMIT } };
		try {
			const xml = await upstream<string>(`${FOLDER(cik, accession)}/${instance.name}`, {
				source: 'sec',
				headers: headers(),
				accept: 'text',
				timeoutMs: 30_000,
				maxBytes: INSTANCE_LIMIT
			});
			return { facts: instanceFacts(xml, SEGMENT_CONCEPTS, isSegmentBreakdown), cover: coverFacts(xml) };
		} catch (e) {
			if (e instanceof TooLarge) return { tooLarge: { bytes: e.bytes, limit: e.limit } };
			throw e;
		}
	});
}

/** One filing's revenue and operating income, by segment and by product. */
export async function filingFacts(cik: number, accession: string): Promise<FilingFacts> {
	const read = await instanceRead(cik, accession);
	return read.tooLarge ? { tooLarge: read.tooLarge } : { facts: read.facts };
}

/** One filing's cover page: its share counts, symbols and titles, by class. */
export async function filingCover(cik: number, accession: string): Promise<FilingCover> {
	const read = await instanceRead(cik, accession);
	return read.tooLarge ? { tooLarge: read.tooLarge } : { cover: read.cover };
}

/**
 * The filer's labels for a filing's members. An empty map when the filing
 * lists no label document or its document is over the cap — the members are
 * then named from their QNames, which is a worse name and not a wrong one.
 * A failed read throws, so the caller can decide how long to hold the
 * fallback names.
 */
export async function filingLabels(cik: number, accession: string, members: readonly string[]): Promise<Record<string, string>> {
	const wanted = [...new Set(members)].sort();
	return cached(`sec:labels:${accession}:${wanted.join(',')}`, { ttl: FILED_MS }, async () => {
		const { labels } = await documents(cik, accession);
		if (!labels || (labels.size && labels.size > LABELS_LIMIT)) return {};
		try {
			const xml = await upstream<string>(`${FOLDER(cik, accession)}/${labels.name}`, {
				source: 'sec',
				headers: headers(),
				accept: 'text',
				timeoutMs: 20_000,
				maxBytes: LABELS_LIMIT
			});
			return memberLabels(xml, wanted);
		} catch (e) {
			if (e instanceof TooLarge) return {};
			throw e;
		}
	});
}

/* ---- The filer's own record ---------------------------------------------- */

const SUBMISSIONS = (cik: number) => `https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`;

/** What the company profile keeps of a filer's submissions record. */
export interface FilerRecord {
	/** Its industry code's description; empty for a trust such as SPY. */
	sic?: string;
	/** The business address it files, which is where it says it is. */
	address?: FiledAddress;
	/** Its newest 10-Q or 10-K, whose cover states its share count; absent for a fund. */
	periodic?: RecentFiling;
}

type Submissions = {
	sicDescription?: string;
	sic?: string;
	addresses?: { business?: FiledAddress };
	filings?: { recent?: { accessionNumber?: string[]; form?: string[]; filingDate?: string[] } };
};

/** `filings.recent`'s parallel arrays, as rows. */
function recentOf(body: Submissions): RecentFiling[] {
	const r = body.filings?.recent;
	const accessions = r?.accessionNumber ?? [];
	return accessions.map((accession, i) => ({ accession, form: r?.form?.[i] ?? '', filed: r?.filingDate?.[i] ?? '' }));
}

/**
 * One filer's submissions record, reduced to its industry code, business
 * address and newest 10-Q or 10-K, or `null` when the SEC has none.
 *
 * 50–170 KB on the wire, most of it the filing index, so the reduction is
 * what is cached — for a day, served stale for a week: a company moves its
 * headquarters about as often as it changes its CIK, and a new quarter's
 * share count is read a day after its 10-Q at the latest.
 */
export async function filerRecord(cik: number): Promise<FilerRecord | null> {
	return cached(`sec:submissions:${cik}`, { ttl: DAY_MS, staleWhileRevalidate: 7 * DAY_MS }, async () => {
		let body: Submissions | null;
		try {
			body = await upstream<Submissions>(SUBMISSIONS(cik), { source: 'sec', headers: headers() });
		} catch (e) {
			if (e instanceof UpstreamError && e.status === 404) return null;
			throw e;
		}
		if (!body) return null;
		const b = body.addresses?.business;
		const periodic = latestPeriodic(recentOf(body));
		return {
			...(periodic ? { periodic } : {}),
			...(body.sic?.trim() ? { sic: body.sicDescription?.trim() || body.sic.trim() } : {}),
			...(b
				? {
						address: {
							city: b.city ?? null,
							stateOrCountry: b.stateOrCountry ?? null,
							country: b.country ?? null,
							isForeignLocation: b.isForeignLocation ?? null
						}
					}
				: {})
		};
	});
}
