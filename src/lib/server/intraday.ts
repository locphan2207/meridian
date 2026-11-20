/**
 * Intraday sessions, composed: store each session as it closes, answer `5D`
 * from what was stored.
 *
 * Three entry points, the split `social.ts` and `news.ts` make:
 *
 * - `ingest()` — the scheduled run, after the close on trading days. Reads
 *   Nasdaq's one-session chart feed for the population, reduces each name to
 *   fifteen-minute closes and merges the session into the store. Called by
 *   `POST /api/ingest/intraday` and nothing else.
 * - `sessionsFor()` — a read. One name's stored sessions, out of the newest
 *   few session documents held in `cache.ts`. Never touches Nasdaq.
 * - `noteRequested()` — `/api/bars` saying which name it was asked for, so a
 *   name outside the index is collected once readers open it.
 *
 * Why stored, the document shape and its measurements are in
 * `domain/intraday.ts`; how `5D` is drawn from it in `domain/fiveDay.ts`.
 *
 * ## The population, and what a run costs
 *
 * The fifteen index funds the app draws (SPY, QQQ, DIA, IWM and the eleven
 * sector SPDRs), the S&P 500 from State Street's holdings in index-weight
 * order, and up to a hundred names readers asked the chart for in the last
 * week — capped at `POPULATION_CAP` (620) all told. One request a name, through
 * the same gate as every other Nasdaq read: the index and the funds are passed
 * their asset class, so only a recent name the process has not seen today
 * costs a lookup as well.
 *
 * The run paces itself at six starts a second, four in flight, under the
 * gate's ten: about 105 seconds for a full population, leaving four starts a
 * second for readers while it runs. The 20:20 retry reads only the names the
 * first run did not store — usually none.
 *
 * ## What it never reads
 *
 * The recent list is written from `/api/bars` requests: a symbol and a day,
 * no identity. Nothing here imports `server/accounts/`, and no one's watchlist
 * is read — "the accounts layer is the only code that can read private data"
 * stays true.
 */

import type { ApiIntradayHistory } from '$lib/data/api';
import {
	INTERVAL_MINUTES,
	SESSION_CLOSE_MINUTE,
	baseOf,
	bucketMinute,
	downsample,
	easternInstant,
	easternOf,
	easternStamp,
	expiryOf,
	planPopulation,
	rebase,
	sessionOver,
	stillToRead,
	unbased,
	type SessionCloses,
	type SessionPack
} from '$lib/domain/intraday';
import { INDEX_FUNDS } from '$lib/domain/relative';
import { factorAfter } from '$lib/domain/splits';
import { cached } from './cache';
import { intradayHistory } from './history/drivers';
import * as priceStore from './prices';
import { splitsOf } from './splits';
import { intradaySession, type AssetClass } from './sources/nasdaq';
import { SECTOR_FUNDS, sp500 } from './sources/ssga';

/** The funds the app draws, read first: the rail's four, then the map's eleven. */
export const FUNDS: readonly string[] = [...INDEX_FUNDS.map((f) => f.symbol), ...Object.keys(SECTOR_FUNDS)];

/** The run's own pace, under the gate's ten a second. */
const RUN_RATE_PER_SECOND = 6;
const RUN_CONCURRENCY = 4;

/** Stored sessions read for `5D`: four, the one `1D` draws, and one spare across a gap. */
const READ_SESSIONS = 6;
/** They change once a day; ten minutes keeps an ingest visible soon after it lands. */
const READ_TTL_MS = 10 * 60_000;

/** Recent requests are written at most this often. */
const FLUSH_MS = 15 * 60_000;

/* ---- Ingest ------------------------------------------------------------- */

export interface IngestReport {
	/**
	 * `stored` — the session was written. `up-to-date` — every name was already
	 * stored for it, nothing was written. `in-progress` — the session the feed
	 * is serving has not closed and settled, so nothing was read past the probe.
	 */
	status: 'stored' | 'up-to-date' | 'in-progress';
	/** `YYYY-MM-DD` of the session the feed served. */
	session?: string;
	/** Minute of the day it closed: 960, or 780 on an early close. */
	closeMinute?: number;
	population: { funds: number; members: number; recent: number; total: number };
	/** Why the index was not in the population, when State Street did not answer. */
	membersFailed?: string;
	/** Names read this run (each one request, more for an unseen recent name). */
	read: number;
	/** Names written with closes this run. */
	stored: number;
	/** Names that failed, came back empty or answered for another session this run. */
	gaps: number;
	/** The first few of them, for a log. */
	gapSample: string[];
	/** Bases written this run: new, or a stored one replaced by a different close dated to the session. */
	bases: number;
	/** Of those, stored bases replaced. */
	rebased: number;
	/** Stored names still without a base afterwards, and the first few of them. */
	unbased?: number;
	unbasedSample?: string[];
	/** The stored session afterwards: names held, and the document's size in bytes. */
	rows?: number;
	bytes?: number;
	ms: number;
}

type Read = { symbol: string; closes: SessionCloses | null };

async function readName(symbol: string, klass: AssetClass | undefined, closeMinute?: number): Promise<Read> {
	try {
		const s = await intradaySession(symbol, klass);
		return { symbol, closes: downsample(s.bars, closeMinute ?? s.closeMinute) };
	} catch {
		// Failed — refused, timed out, malformed. A gap, never a zero.
		return { symbol, closes: null };
	}
}

/** Runs `fn` over `items`, starting at most `rate` a second with `concurrency` out. */
async function paced<T, R>(items: readonly T[], fn: (item: T) => Promise<R>): Promise<R[]> {
	const out: R[] = new Array(items.length);
	const start = Date.now();
	const interval = 1000 / RUN_RATE_PER_SECOND;
	let next = 0;

	const worker = async () => {
		for (let i = next++; i < items.length; i = next++) {
			const due = start + i * interval - Date.now();
			if (due > 0) await new Promise((r) => setTimeout(r, due));
			out[i] = await fn(items[i]);
		}
	};
	await Promise.all(Array.from({ length: Math.min(RUN_CONCURRENCY, items.length) }, worker));
	return out;
}

/**
 * One run. `limit` reads only the first names of the population — funds
 * first, then the index by weight — for a run by hand.
 */
export async function ingest(options: { now?: number; limit?: number } = {}): Promise<IngestReport> {
	const began = Date.now();
	const now = options.now ?? began;
	const store = intradayHistory();

	await flushRecent();
	const [membership, recentList] = await Promise.allSettled([sp500(), store.recent()]);
	const members = membership.status === 'fulfilled' ? membership.value.members.map((m) => m.symbol) : [];
	const recent = recentList.status === 'fulfilled' ? recentList.value.map((r) => r.symbol) : [];

	let population = planPopulation({ funds: FUNDS, members, recent });
	if (options.limit !== undefined) population = population.slice(0, options.limit);

	const memberSet = new Set(members);
	const fundSet = new Set(FUNDS);
	const classOf = (s: string): AssetClass | undefined =>
		fundSet.has(s) ? 'etf' : memberSet.has(s) ? 'stocks' : undefined;

	const report: IngestReport = {
		status: 'up-to-date',
		population: {
			funds: population.filter((s) => fundSet.has(s)).length,
			members: population.filter((s) => memberSet.has(s)).length,
			recent: population.filter((s) => !fundSet.has(s) && !memberSet.has(s)).length,
			total: population.length
		},
		...(membership.status === 'rejected'
			? { membersFailed: membership.reason instanceof Error ? membership.reason.message : String(membership.reason) }
			: {}),
		read: 0,
		stored: 0,
		gaps: 0,
		gapSample: [],
		bases: 0,
		rebased: 0,
		ms: 0
	};

	// Which session the feed is serving, from the benchmark. Without it there
	// is no date to store anything under, so its failure is the run's.
	const probeSymbol = population[0] ?? FUNDS[0];
	const probe = await intradaySession(probeSymbol, classOf(probeSymbol));
	report.read++;
	const probed = downsample(probe.bars, probe.closeMinute);
	if (!probed || !sessionOver(probed.date, probed.closeMinute, now)) {
		return { ...report, status: 'in-progress', session: probed?.date, ms: Date.now() - began };
	}

	const { date, closeMinute } = probed;
	report.session = date;
	report.closeMinute = closeMinute;

	const prior = await store.session(date);
	const toRead = stillToRead(population, prior).filter((s) => s !== probeSymbol);
	const reads: Read[] = [
		...(prior && probeSymbol in prior.rows ? [] : [{ symbol: probeSymbol, closes: probed }]),
		...(await paced(toRead, (s) => readName(s, classOf(s), closeMinute)))
	];
	report.read += toRead.length;

	const incoming: SessionPack = {
		date,
		closeMinute,
		rows: {},
		gaps: [],
		collectedAt: Date.now(),
		expireAt: expiryOf(date)
	};
	for (const r of reads) {
		// Another session's answer is not this session's prices.
		if (r.closes && r.closes.date === date) incoming.rows[r.symbol] = r.closes.closes;
		else incoming.gaps.push(r.symbol);
	}
	report.stored = Object.keys(incoming.rows).length;
	report.gaps = incoming.gaps.length;
	report.gapSample = incoming.gaps.slice(0, 20);

	// Each stored name's previous close and close, from the price store and
	// only where it holds them dated to this session — no request. A later run
	// fills the names the first could not date, and replaces a stored base
	// when the store now holds a different close for the same session (the
	// official close can land after 16:20). Never removed, never another
	// session's.
	await priceStore.ready();
	const stored = [...new Set([...Object.keys(prior?.rows ?? {}), ...Object.keys(incoming.rows)])];
	const held = priceStore.prices(stored);
	const fresh: NonNullable<SessionPack['bases']> = {};
	for (const s of stored) {
		const base = baseOf(held.get(s), date);
		if (base) fresh[s] = base;
	}
	const bases = rebase(prior, fresh);
	if (Object.keys(bases).length) incoming.bases = bases;
	report.bases = Object.keys(bases).length;
	report.rebased = Object.keys(bases).filter((s) => prior?.bases?.[s]).length;

	if (!reads.length && !report.bases) {
		const without = unbased(Object.keys(prior?.rows ?? {}), prior);
		return {
			...report,
			rows: prior ? Object.keys(prior.rows).length : 0,
			unbased: without.length,
			unbasedSample: without.slice(0, 20),
			ms: Date.now() - began
		};
	}

	const written = await store.mergeSession(incoming);
	readVersion++;
	const without = unbased(Object.keys(written.pack.rows), written.pack);
	return {
		...report,
		status: 'stored',
		rows: Object.keys(written.pack.rows).length,
		unbased: without.length,
		unbasedSample: without.slice(0, 20),
		bytes: written.bytes,
		ms: Date.now() - began
	};
}

/* ---- Answer ------------------------------------------------------------- */

/** Bumped by an ingest, so the next read sees what it wrote. */
let readVersion = 0;

/**
 * The newest stored sessions, held ten minutes and re-read after an ingest.
 * `5D` and the map's replay (`server/mapReplay.ts`) read the same packs.
 */
export function latest(): Promise<SessionPack[]> {
	return cached(`intraday:latest:${readVersion}`, { ttl: READ_TTL_MS }, () =>
		intradayHistory().latest(READ_SESSIONS)
	);
}

/**
 * One name's stored sessions, oldest first, and the stored sessions it is a
 * gap in. A session stored before a split the calendar lists as in effect is
 * read in today's shares — its closes divided by the split's factor — and is
 * never rewritten: what was stored is what traded. No upstream restates our
 * own store, so there is nothing to tell here, unlike the daily bars
 * (`server/splits.ts`). A store that cannot be read throws — that is not the same answer as
 * a store with nothing for the name, and the client labels the two
 * differently.
 */
export async function sessionsFor(symbol: string): Promise<ApiIntradayHistory> {
	const store = intradayHistory();
	const [packs, splits] = await Promise.all([latest(), splitsOf(symbol)]);
	const oldestFirst = [...packs].sort((a, b) => (a.date < b.date ? -1 : 1));

	return {
		symbol,
		durable: store.durable,
		interval: INTERVAL_MINUTES,
		sessions: oldestFirst
			.filter((p) => symbol in p.rows)
			.map((p) => ({
				date: p.date,
				closeAt: easternStamp(easternInstant(p.date, p.closeMinute ?? SESSION_CLOSE_MINUTE)),
				// In today's shares: divided by any split since the session.
				points: p.rows[symbol].flatMap((close, i) =>
					close === null
						? []
						: [{ at: easternStamp(easternInstant(p.date, bucketMinute(i))), close: close / factorAfter(p.date, splits) }]
				)
			})),
		gaps: oldestFirst.filter((p) => p.gaps.includes(symbol)).map((p) => p.date)
	};
}

/* ---- Recently requested ------------------------------------------------- */

const pending = new Map<string, string>();
let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * Notes that the chart was asked for `symbol`. In memory until the next
 * flush — at most one write every fifteen minutes, and one before each
 * ingest — so a busy afternoon is a handful of writes, not one per request.
 * The index funds are already in every run and are not noted.
 */
export function noteRequested(symbol: string, now = Date.now()): void {
	if (FUNDS.includes(symbol)) return;
	pending.set(symbol, easternOf(now).date);
	if (!timer) {
		timer = setTimeout(() => void flushRecent(), FLUSH_MS);
		timer.unref?.();
	}
}

async function flushRecent(): Promise<void> {
	if (timer) clearTimeout(timer);
	timer = undefined;
	if (!pending.size) return;

	// The index is collected anyway; its names would only crowd the list.
	let members = new Set<string>();
	try {
		members = new Set((await sp500()).members.map((m) => m.symbol));
	} catch {
		// Without the membership every name is kept; the population de-duplicates.
	}

	const batch = [...pending]
		.filter(([symbol]) => !members.has(symbol))
		.map(([symbol, day]) => ({ symbol, day }));
	pending.clear();
	if (!batch.length) return;

	try {
		await intradayHistory().noteRecent(batch, easternOf(Date.now()).date);
	} catch (e) {
		// A best-effort list: losing one flush loses a quarter-hour of requests.
		console.warn('[meridian] could not note recent chart requests:', e instanceof Error ? e.message : e);
	}
}
