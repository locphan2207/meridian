/**
 * Reddit chatter, composed: collect it, store it, answer for it.
 *
 * Three entry points, and the split between them is the architecture:
 *
 * - `collect()` reads both upstreams and merges. Live, cached, no database.
 * - `ingest()` collects, writes the hour, appends the tracked series, prunes.
 *   Called by the scheduler and by nothing else.
 * - `market()` / `forSymbol()` answer requests, out of the store.
 *
 * ## Reads prefer the store, and that is the whole point
 *
 * A read could go live on every request — the cache would keep it cheap enough.
 * It deliberately does not. With the scheduler running, the entire deployment
 * touches ApeWisdom **nine times an hour**, from one ingest, no matter how many
 * instances are up or how many people are looking. Serving reads live instead
 * would multiply that by the instance count and the cache cadence, which is a
 * lot of traffic to point at a free endpoint that publishes no rate limit and
 * owes us nothing.
 *
 * The cost is that a figure can be up to an hour old. Mention counts move over
 * hours, so that is within the noise of the thing being measured — and the
 * response carries `at`, so the panel labels what it got rather than implying
 * it is live.
 *
 * ## The live fallback is a self-heal, not a second mode
 *
 * If the store is empty, or its newest snapshot is stale enough that the
 * scheduler has plainly stopped, reads go live and say so in `origin`. That
 * covers three real situations with one path: a fresh clone with no database, a
 * deployment whose first ingest has not run, and a cron that broke at 3am. In
 * all three the panel shows real current numbers and reports that it has no
 * history — which is the honest degradation, and better than an empty panel or
 * a stale one presented as current.
 */

import {
	hourBucket,
	mentionDelta,
	mergeSocial,
	missingHours,
	rowFor,
	trackable,
	type SocialPoint,
	type SocialRow,
	type SocialSnapshot
} from '$lib/domain/social';
import { retentionCutoff } from './history/config';
import { socialHistory } from './history/drivers';
import { mentions } from './sources/apewisdom';
import { tones } from './sources/tradestie';

/**
 * How stale a stored snapshot may be before reads bypass it.
 *
 * Two hours: one for the scheduler's own cadence, one of slack so a single
 * missed or slow run does not flip the whole app onto the live path. Beyond
 * that the cron is not merely late, it is not running.
 */
const STALE_MS = 2 * 60 * 60_000;

/** Where a reading came from, disclosed rather than assumed. */
export type SocialOrigin = 'stored' | 'live';

export interface MarketSocial {
	/** The hour this covers, epoch ms. */
	at: number;
	rows: SocialRow[];
	/** Names in the full snapshot, which is more than `rows` returns. */
	total: number;
	origin: SocialOrigin;
	/** False when this deployment keeps no history — an empty series means that. */
	durable: boolean;
}

export interface SymbolSocial {
	symbol: string;
	at: number;
	/** Absent when nobody mentioned the name in the latest snapshot. */
	mentions?: number;
	upvotes?: number;
	/** Comment tone, -1..1. Absent for most names; never substitute 0. */
	score?: number;
	comments?: number;
	/** 1-based position in the full snapshot. Absent when unmentioned. */
	rank?: number;
	/** Hourly history, oldest first. Empty when none has been collected. */
	series: SocialPoint[];
	/** Latest hour against the mean of the prior ones, percent. */
	delta?: number;
	/** Hours inside the series window that were never collected. */
	gaps: number;
	origin: SocialOrigin;
	durable: boolean;
	/** The series was withheld by plan — see `withholdHistory`. */
	withheld?: string;
}

/* ---- Collecting --------------------------------------------------------- */

/**
 * The current state of both upstreams, merged.
 *
 * Tone is allowed to fail on its own. ApeWisdom failing is the read failing —
 * with no mentions there is nothing to report — but Tradestie failing costs
 * only the direction on a few dozen names, and taking the whole snapshot down
 * for it would be exactly the chained-upstream mistake the rest of this server
 * avoids. Settled, not chained.
 */
export async function collect(at = Date.now()): Promise<SocialSnapshot> {
	const [counts, tone] = await Promise.all([mentions(), tones().catch(() => [])]);

	return { at: hourBucket(at), rows: mergeSocial(counts, tone) };
}

/* ---- Ingesting ---------------------------------------------------------- */

export interface IngestResult {
	at: number;
	/** Names in the stored snapshot. */
	rows: number;
	/** Names that cleared `SERIES_FLOOR` and got a series point. */
	tracked: number;
	/** Expired snapshots dropped this run. */
	pruned: number;
	/** How many names carried a tone. Zero means Tradestie was unavailable. */
	toned: number;
	store: string;
	durable: boolean;
}

/**
 * One scheduled collection: snapshot, series, prune.
 *
 * Idempotent by construction — the snapshot is keyed by its hour and the series
 * append replaces a point at an hour it already has — so a scheduler retrying a
 * request whose response was lost changes nothing. That property is why this is
 * safe to expose as an HTTP endpoint at all.
 *
 * The prune runs last and its failure is swallowed: housekeeping must not lose
 * the hour's data. A snapshot that was collected and stored is the valuable
 * part; expired documents surviving one more hour costs nothing.
 */
export async function ingest(at = Date.now()): Promise<IngestResult> {
	const store = socialHistory();
	const snapshot = await collect(at);
	const bucket = snapshot.at;

	await store.putSnapshot(snapshot);

	const tracked = trackable(snapshot.rows);
	await store.putPoints(
		bucket,
		tracked.map((row) => ({
			symbol: row.symbol,
			point: {
				at: bucket,
				mentions: row.mentions,
				upvotes: row.upvotes,
				...(row.score === undefined ? {} : { score: row.score })
			}
		}))
	);

	let pruned = 0;
	try {
		pruned = await store.prune(retentionCutoff(at));
	} catch (e) {
		console.warn('[meridian] social prune failed, data is intact:', e);
	}

	return {
		at: bucket,
		rows: snapshot.rows.length,
		tracked: tracked.length,
		pruned,
		toned: snapshot.rows.filter((r) => r.score !== undefined).length,
		store: store.name,
		durable: store.durable
	};
}

/* ---- Reading ------------------------------------------------------------ */

/** The stored snapshot if it is recent enough to serve; otherwise a live one. */
async function current(at: number): Promise<{ snapshot: SocialSnapshot; origin: SocialOrigin }> {
	const store = socialHistory();

	let stored: SocialSnapshot | null = null;
	try {
		stored = await store.latest();
	} catch (e) {
		// A database that will not answer is a reason to fall back to the source,
		// not a reason to fail: everything this endpoint needs is still fetchable.
		console.warn('[meridian] social history unreadable, falling back to live:', e);
	}

	if (stored && at - stored.at <= STALE_MS) return { snapshot: stored, origin: 'stored' };

	return { snapshot: await collect(at), origin: 'live' };
}

/** The whole market: the loudest names right now. */
export async function market(limit: number, at = Date.now()): Promise<MarketSocial> {
	const { snapshot, origin } = await current(at);

	return {
		at: snapshot.at,
		rows: snapshot.rows.slice(0, limit),
		total: snapshot.rows.length,
		origin,
		durable: socialHistory().durable
	};
}

/**
 * One name: where it sits now, and how it got there.
 *
 * A name nobody has mentioned is not an error and not a 404 — it is the
 * ordinary state of most listings, and the honest answer is a record with the
 * counts absent. `mentions: 0` would be a claim that we counted and found none,
 * which is true of the snapshot but reads as a statement about the name. The
 * caller renders absence as an em dash.
 */
export async function forSymbol(symbol: string, at = Date.now()): Promise<SymbolSocial> {
	const wanted = symbol.toUpperCase();
	const { snapshot, origin } = await current(at);
	const found = rowFor(snapshot, wanted);
	const store = socialHistory();

	let series: SocialPoint[] = [];
	try {
		series = (await store.series(wanted)).points;
	} catch (e) {
		console.warn('[meridian] social series unreadable:', e);
	}

	return {
		symbol: wanted,
		at: snapshot.at,
		...(found
			? {
					mentions: found.row.mentions,
					upvotes: found.row.upvotes,
					rank: found.rank,
					...(found.row.score === undefined
						? {}
						: { score: found.row.score, comments: found.row.comments })
				}
			: {}),
		series,
		delta: mentionDelta(series),
		gaps: missingHours(series),
		origin,
		durable: store.durable
	};
}
