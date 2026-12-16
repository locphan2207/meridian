/**
 * The market-wide reads: the tape, the universe, lookup and the wire.
 *
 * Everything here describes the market rather than one company, which is the
 * line between this module and `market.ts`.
 *
 * The map and the screener are two different populations now, deliberately.
 * The map is the S&P 500 as finviz.com/map draws it — State Street's holdings
 * for membership, weight and GICS sector, coloured by the last regular
 * session's move. The screener is every common-equity listing Nasdaq carries,
 * priced from the current session, with Nasdaq's own sectors. Breadth, the
 * sector averages and the rail's movers are all reductions of the map's rows,
 * so those three cannot disagree with the map or with each other.
 *
 * The map's prices are the price store's (`prices.ts`): this module makes no
 * price read of its own for it. In the session a tile's move is the store's
 * `live` basis; outside it, the store's `close` basis — the last regular
 * session's move by the dated join, which the store builds and
 * `domain/lastSession.ts` defines, once.
 */

import type { ApiError } from '$lib/data/api';
import { reduceTape, type TapeRow } from '$lib/domain/heat';
import { prevailing, sessionAt, sessionNow, sessionOf, type TapeSession } from '$lib/domain/session';
import { easternOf } from '$lib/domain/intraday';
import { capAt, sharesOf } from '$lib/domain/marketCap';
import { UpstreamError } from './http';
import * as prices from './prices';
import * as cnn from './sources/cnn';
import * as nasdaq from './sources/nasdaq';
import * as ssga from './sources/ssga';

export interface SectorHeat {
	name: string;
	/** The Select Sector SPDR holding the sector: `XLK`, `XLF`… */
	fund: string;
	/** The sector's share of the index, in percent of SPY. */
	weight: number;
	/** Weighted move of the members that have one; absent if none does. */
	pct?: number;
	names: {
		symbol: string;
		name: string;
		industry: string;
		/** The name's weight in the index, in percent — the tile's area. */
		weight: number;
		/** The last regular session's move, or absent where it is not known. */
		pct?: number;
		/** The whole company's market cap, as Nasdaq states it. */
		marketCap?: number;
	}[];
}

export interface MarketOverview {
	fearGreed?: cnn.FearGreed;
	/** Nasdaq's own word for the session: "Open", "Closed", "Pre Market". */
	status: string;
	/** The session the tape is in, from the quotes that priced it. */
	session?: TapeSession;
	/** The session now, by Nasdaq's calendar: the top bar's word (`sessionNow`). */
	sessionNow?: TapeSession;
	/**
	 * Outside the regular session, the date of the completed session whose
	 * moves colour the map. Absent during the session, and absent if no quote
	 * page dated it.
	 */
	lastSession?: string;
	/** The date State Street's holdings are as of. */
	membersAsOf?: string;
	/** Members drawn without a move, because none could be established. */
	unpriced: number;
	advancing: number;
	declining: number;
	/** Members whose move is exactly zero. */
	unchanged: number;
	sectors: SectorHeat[];
	/** Why the map has no sectors, in the failing upstream's words. */
	mapError?: ApiError;
	at: number;
}

/** The benchmark the session status and every relative figure come from. */
export const BENCHMARK = 'SPY';

/** State Street writes a share class `BRK.B`; Nasdaq's screener and batch quote `BRK/B`. */
export const nasdaqSpelling = (symbol: string) => symbol.replace('.', '/');

/**
 * The head of the universe, priced from the price store.
 *
 * `nasdaq.universe()` decides which names and how large; the store says where
 * each trades, as every other reader now does — no quote read of its own. A
 * name the store does not hold yet is left out rather than drawn with the
 * roster's price, which is a session late. Right after boot it waits for the
 * store's first fast sweep, which holds the largest thousand names.
 */
async function priced(limit: number): Promise<nasdaq.UniverseRow[]> {
	const head = (await nasdaq.universe()).slice(0, limit);
	await prices.ready();
	const held = prices.prices(head.map((r) => r.symbol));

	return head.flatMap((row) => {
		const p = held.get(row.symbol);
		return p && p.pct !== undefined ? [{ ...row, px: p.px, pct: p.pct, session: p.session }] : [];
	});
}

type MapRow = TapeRow;

/**
 * The S&P 500, each member with its sector, industry, weight and the move the
 * map colours it by.
 *
 * Membership is the one read that has to succeed; it is State Street's or
 * nothing, because a map of some other population labelled "S&P 500" is the
 * thing this replaced. The move is the price store's: every member is in its
 * fast tier, so this reads memory, not Nasdaq. During the session that is the
 * `live` basis; outside it the `close` basis, the last regular session's move
 * by the store's dated join, and the date that join names is the close the
 * eyebrow states. A member the store does not hold, or holds without a move
 * the join could establish, is drawn without one. The screener feed, cached
 * for hours, is read only for each name's industry and company cap; without it
 * a name has neither, and keeps its colour.
 */
async function sp500(): Promise<{
	rows: MapRow[];
	session?: TapeSession;
	lastSession?: string;
	asOf?: string;
}> {
	const membership = await ssga.sp500();
	// Straight after boot the store may not have swept yet; a map drawn then
	// would be uncoloured for no reason but the order of operations.
	await prices.ready();

	const symbols = membership.members.map((m) => m.symbol);
	const screener = await nasdaq.screenerRows().catch((): nasdaq.ScreenerRow[] => []);
	const bySymbol = new Map(screener.map((r) => [r.symbol, r]));
	const held = prices.prices(symbols);

	const stored = [...held.values()];
	const session = prevailing(stored.map((p) => p.session));
	const closeDate = stored.find((p) => p.basis === 'close' && p.closeDate)?.closeDate;

	const rows = membership.members.map((m): MapRow => {
		const screened = bySymbol.get(nasdaqSpelling(m.symbol));
		return {
			symbol: m.symbol,
			name: screened?.name || m.name,
			sector: m.sector,
			fund: m.fund,
			// Blank rather than absent: the map groups by it, and an unclassified
			// name still has to land somewhere. `heatGroups` files those under
			// the sector's own name.
			industry: screened?.industry ?? '',
			weight: m.weight,
			pct: held.get(m.symbol)?.pct,
			// Nasdaq's shares at the store's price: the header's and the
			// screener's figure, not the feed's cap at its session-late close (#405).
			marketCap: capAt(sharesOf(screened?.marketCap, screened?.close), held.get(m.symbol)?.px)
		};
	});

	return {
		rows,
		session,
		// The calendar's last session where the store has read it: a held close
		// can be another session's when Nasdaq's quotes have rolled back.
		lastSession: session === 'regular' ? undefined : (prices.lastSession() ?? closeDate),
		asOf: membership.asOf
	};
}

/** A failure as the wire states it, in the upstream's own words. */
function asApiError(e: unknown): ApiError {
	if (e instanceof UpstreamError) {
		return { error: e.message, source: e.source, status: e.status >= 500 || e.status === 0 ? 502 : e.status };
	}
	return { error: e instanceof Error ? e.message : String(e), status: 502 };
}

/**
 * The session Nasdaq's market calendar puts this moment in (`sessionAt`). The
 * calendar is held five minutes in `cache.ts`; a failed read is no session.
 */
const calendarSession = () =>
	nasdaq
		.marketCalendar()
		.then((c) => sessionAt(c, easternOf(Date.now())))
		.catch(() => undefined);

/** The tape: sectors by weight, their moves, and the breadth behind them. */
export async function overview(): Promise<MarketOverview> {
	// Never rejects: a failed calendar read is no session.
	const calendarRead = calendarSession();
	const [mapRes, fgRes, statusRes] = await Promise.allSettled([
		sp500(),
		cnn.fearGreed(),
		nasdaq.quote(BENCHMARK)
	]);
	const calendar = await calendarRead;

	const map = mapRes.status === 'fulfilled' ? mapRes.value : undefined;
	const rows = map?.rows ?? [];
	const status = statusRes.status === 'fulfilled' ? (statusRes.value?.marketStatus ?? '') : '';

	const reduced = reduceTape(rows);

	return {
		fearGreed: fgRes.status === 'fulfilled' ? (fgRes.value ?? undefined) : undefined,
		status,
		// How the moves were measured: the store's session, which outside the
		// session is the capture's and can be a night old. The map, its
		// eyebrow, the movers and the live folds read this.
		session: map?.session ?? sessionOf(status) ?? calendar,
		// The session now, for the top bar's word and dot alone.
		sessionNow: sessionNow(calendar, map?.session),
		lastSession: map?.lastSession,
		membersAsOf: map?.asOf,
		// Over the whole index rather than the drawn tiles — see `reduceTape`.
		unpriced: reduced.unpriced,
		advancing: reduced.advancing,
		declining: reduced.declining,
		unchanged: reduced.unchanged,
		sectors: reduced.sectors,
		mapError: mapRes.status === 'rejected' ? asApiError(mapRes.reason) : undefined,
		at: Date.now()
	};
}

/** The largest `limit` listings, each with a sector, priced now. A new account's seed. */
export async function screenerUniverse(limit: number): Promise<nasdaq.UniverseRow[]> {
	return priced(limit);
}

export async function search(query: string, limit?: number): Promise<nasdaq.NasdaqMatch[]> {
	return nasdaq.search(query, limit);
}

export async function news(symbol?: string, limit?: number): Promise<nasdaq.NewsArticle[]> {
	return nasdaq.news(symbol, limit);
}

export type { FearGreed } from './sources/cnn';
export type { NasdaqMatch as SymbolMatch, NewsArticle, UniverseRow } from './sources/nasdaq';
