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
 * ## What absent means here
 *
 * A ticker the map does not list, and a `companyfacts` 404 — a fund like SPY
 * has a CIK and files no financial statements in XBRL — are answers, not
 * failures: `null`, which the composition turns into a stated absence.
 */

import type { CompanyFacts } from '$lib/domain/incomeStatement';
import { cached } from '../cache';
import { upstream, UpstreamError } from '../http';

const TICKERS = 'https://www.sec.gov/files/company_tickers.json';
const FACTS = (cik: number) =>
	`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, '0')}.json`;

const DAY_MS = 24 * 60 * 60_000;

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
