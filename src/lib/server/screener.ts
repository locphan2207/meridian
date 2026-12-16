/**
 * The market index the screener searches: every common-stock listing, joined
 * from three things this process already holds.
 *
 * - **The roster**, Nasdaq's screener feed (`nasdaq.universe()`): name,
 *   sector, industry, country and share count, common equity only, re-read
 *   every ten minutes. Its own prices are a session late and are never used:
 *   its cap is read only for the share count it implies (cap over the row's
 *   own close), and the row's market cap is that count at the store's price
 *   (`domain/marketCap.ts`), the figure the terminal header draws too (#405).
 *   **Exchange** is the same feed's three per-exchange lists
 *   (`nasdaq.exchanges()`), held six hours.
 * - **The price store** (`server/prices.ts`): price and move, the regular
 *   session's at every hour. A name the store has not priced has none.
 * - **The column warmer** (`server/screen.ts`): P/E, yield, beta, RSI, IV
 *   rank, 5-day relative strength and consensus, for listings over $2B,
 *   restored from the market-data store when the process starts.
 *
 * A search (`search()`) makes no upstream request: it joins those in memory,
 * then filters, counts, sorts and pages with `domain/marketScreen.ts`. The
 * join itself is rebuilt at most every `INDEX_MS`, since nothing it reads
 * moves faster than the store's twenty-second tier.
 *
 * ## Around a split
 *
 * For a name with a split in effect and kept (`server/splits.ts`), the store's
 * close from a session before it is put in new shares only where Nasdaq's
 * restated close shows it is in old (`closeInNewShares`), and has no price
 * where that cannot be told; the market cap, P/E and yield are absent, as on
 * the company record (`perShareShown`), because nothing shows Nasdaq has
 * restated them. A name filtered on those columns is not checked, never zero.
 *
 * ## Failure
 *
 * The roster is the one read that must succeed: without it there is no list
 * of listings to search, and the search throws with Nasdaq's words (502).
 * The exchange lists failing leaves every name without an exchange. A first
 * search right after boot waits for the store's first fast sweep (bounded),
 * rather than answering every price absent.
 */

import type { ApiScreen, ApiScreenRow } from '$lib/data/api';
import { runScreen, verdictOf, type ScreenQuery } from '$lib/domain/marketScreen';
import { closeInNewShares, effectiveSplits, type Split } from '$lib/domain/splits';
import { easternDate } from '$lib/domain/extendedBasis';
import { capAt, sharesOf } from '$lib/domain/marketCap';
import { knownSplits } from './splits';
import * as prices from './prices';
import * as screen from './screen';
import * as nasdaq from './sources/nasdaq';

/** How long one joined index answers searches before it is rebuilt. */
const INDEX_MS = 5_000;
/** Past this a held index is not answered while the next builds: the search waits. */
const STALE_MS = 30_000;
/** The most a search right after boot waits for the store's first sweep. */
const READY_WAIT_MS = 15_000;

interface Index {
	at: number;
	rows: ApiScreenRow[];
	prices: ApiScreen['prices'];
	sectors: string[];
}

let held: Index | undefined;
let building: Promise<Index> | undefined;

async function build(): Promise<Index> {
	const [roster, exchanges] = await Promise.all([
		nasdaq.universe(),
		nasdaq.exchanges().catch((e: unknown) => {
			console.warn(`[screener] exchange lists unreadable: ${e instanceof Error ? e.message : e}`);
			return new Map<string, nasdaq.Exchange>();
		})
	]);

	await Promise.race([prices.ready(), new Promise((r) => setTimeout(r, READY_WAIT_MS).unref?.())]);

	const priced = prices.prices(roster.map((r) => r.symbol));
	const split = await splitNames(roster.map((r) => r.symbol), priced);
	const bases = new Map<string, number>();
	let closeDate: string | undefined;
	let asOf: number | undefined;

	const rows = roster.map((r): ApiScreenRow => {
		const s = split.get(r.symbol);
		const held = priced.get(r.symbol);
		const p = s ? (s.px === undefined ? undefined : held && { ...held, px: s.px }) : held;
		const c = s ? screen.columns(r.symbol) && { ...screen.columns(r.symbol), peTTM: undefined, dividendYield: undefined } : screen.columns(r.symbol);
		const exchange = exchanges.get(r.symbol);
		if (p) {
			bases.set(p.basis, (bases.get(p.basis) ?? 0) + 1);
			if (p.basis === 'close' && p.closeDate && (!closeDate || p.closeDate > closeDate)) closeDate = p.closeDate;
			if (asOf === undefined || p.at < asOf) asOf = p.at;
		}
		const pct = p?.pct;
		// Shares at the price drawn in this row; none around a split, none unpriced.
		const cap = s ? undefined : capAt(sharesOf(r.marketCap, r.px), p?.px);
		return {
			symbol: r.symbol,
			name: r.name,
			sector: r.sector,
			...(r.industry ? { industry: r.industry } : {}),
			...(exchange ? { exchange } : {}),
			...(r.country ? { country: r.country } : {}),
			...(cap !== undefined ? { marketCap: cap } : {}),
			...(p ? { px: p.px } : {}),
			...(pct !== undefined ? { pct } : {}),
			...(c?.peTTM !== undefined ? { peTTM: c.peTTM } : {}),
			...(c?.dividendYield !== undefined ? { dividendYield: c.dividendYield } : {}),
			...(c?.beta !== undefined ? { beta: c.beta } : {}),
			...(c?.rsi14 !== undefined ? { rsi14: c.rsi14 } : {}),
			...(c?.relative5d !== undefined ? { relative5d: c.relative5d } : {}),
			...(c?.consensus ? { consensus: c.consensus } : {}),
			...(c?.analystCount !== undefined ? { analystCount: c.analystCount } : {}),
			...(pct !== undefined ? { verdict: verdictOf(pct, c?.rsi14, c?.consensus) } : {})
		};
	});

	// The basis most prices share: the session flips while a sweep is under way.
	const basis = (bases.get('live') ?? 0) > (bases.get('close') ?? 0) ? 'live' : bases.size ? 'close' : 'none';

	return {
		at: Date.now(),
		rows,
		prices: {
			basis,
			...(basis === 'close' && closeDate ? { closeDate } : {}),
			...(asOf !== undefined ? { asOf } : {}),
			priced: priced.size
		},
		sectors: [...new Set(rows.map((r) => r.sector))].sort((a, b) => a.localeCompare(b))
	};
}

/**
 * The roster's names with a split in effect, and each one's price in new
 * shares — `px` absent where the store's close is from before the split and
 * whether it is in old shares cannot be told. A few names at most; the chart
 * read behind the evidence is cached a minute.
 */
async function splitNames(
	symbols: readonly string[],
	priced: ReturnType<typeof prices.prices>
): Promise<Map<string, { px?: number }>> {
	const out = new Map<string, { px?: number }>();
	let known: Split[];
	try {
		known = await knownSplits();
	} catch {
		return out;
	}
	if (!known.length) return out;
	const today = easternDate(new Date());
	const listed = new Set(symbols);
	await Promise.all(
		[...new Set(known.map((k) => k.symbol))].map(async (app) => {
			const sym = app.replace('.', '/');
			if (!listed.has(sym)) return;
			const splits = effectiveSplits(known, app, today);
			if (!splits.length) return;
			const p = priced.get(sym);
			if (!p) return void out.set(sym, {});
			if (p.basis !== 'close' || !p.closeDate || splits.every((x) => p.closeDate! >= x.date)) {
				return void out.set(sym, { px: p.px });
			}
			const restated = await nasdaq.restatedPrevClose(app).catch(() => undefined);
			const c = closeInNewShares({ px: p.px, date: p.closeDate }, splits, restated);
			out.set(sym, c ? { px: c.px } : {});
		})
	);
	return out;
}

async function index(): Promise<Index> {
	if (held && Date.now() - held.at < INDEX_MS) return held;
	building ??= build()
		.then((i) => (held = i))
		.finally(() => (building = undefined));
	// A recent index answers while the next one builds; an old one does not,
	// since after a quiet spell it can predate whole sweeps. A rebuild that
	// fails leaves the held one, logged.
	const fallback = held;
	if (!fallback) return building;
	const logged = building.catch((e: unknown) => {
		console.warn(`[screener] index rebuild failed: ${e instanceof Error ? e.message : e}`);
		return fallback;
	});
	return Date.now() - fallback.at < STALE_MS ? fallback : logged;
}

/** One page of a search over every listing. */
export async function search(q: ScreenQuery): Promise<ApiScreen> {
	const i = await index();
	const s = screen.status();
	return {
		...runScreen(i.rows, q),
		prices: i.prices,
		columns: {
			floor: s.floor,
			eligible: s.eligible,
			warmed: s.warmed,
			...(s.last
				? { at: s.last.startedAt + s.last.ms }
				: s.restored
					? { at: s.restored.savedAt }
					: {})
		},
		sectors: i.sectors
	};
}

/** The `limit` largest listings, for the search box and the rail's suggestions. */
export async function largest(limit: number): Promise<ApiScreenRow[]> {
	return (await index()).rows.slice(0, limit);
}
