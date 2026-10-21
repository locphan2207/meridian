/**
 * Reddit chatter: the join, the packing, and the series maths.
 *
 * Two upstreams answer different halves of one question and neither answers
 * both. ApeWisdom counts *mentions* across a dozen subreddits — breadth, and no
 * direction at all. Tradestie scores the *tone* of r/wallstreetbets comments —
 * direction, over one board and a few dozen names. Merging them is the whole
 * job of `mergeSocial`, and the merge is a left join on ApeWisdom: a name
 * Tradestie scored but nobody mentioned is not evidence of chatter.
 *
 * ## Why the tone is optional and stays optional
 *
 * Roughly fifty of eight hundred names carry a score. For the rest we know how
 * loud they are and nothing about which way, and `score` is `undefined` rather
 * than `0` — the house rule, and it matters more here than almost anywhere
 * else, because 0 on a -1..1 scale is a *reading* of "the comments are
 * balanced" and looks identical to a fabrication. A panel must render the
 * absence as an em dash, never as a centred needle.
 *
 * ## Why there are no company names in here
 *
 * ApeWisdom publishes a `name` per ticker and this module drops it. Nasdaq is
 * already the source of company names for the whole app; carrying a second one
 * would let the social panel and the screener disagree about what NVDA is
 * called. Symbols join to names the client already holds. Two sources for one
 * fact is the bug this codebase keeps designing out.
 *
 * ## Storage lives here too
 *
 * `packSnapshot`/`unpackSnapshot` are in the domain rather than in the
 * Firestore driver because the packing is a decision with a *reason* — it is
 * what keeps an hourly write of the entire market inside a document — and a
 * reason worth testing. Measured on a live pull: 801 tickers are 107 KiB as the
 * upstream sends them and 9.7 KiB packed, against Firestore's 1 MiB ceiling.
 * The driver should be free of anything that needs a test.
 */

/* ---- Shapes ------------------------------------------------------------- */

/** One name's chatter at one moment. */
export interface SocialRow {
	symbol: string;
	/** Posts and comments naming the ticker, across the covered subreddits. */
	mentions: number;
	/** Reddit upvotes on those posts — reach, as distinct from count. */
	upvotes: number;
	/**
	 * Comment tone, -1..1, where the source covers the name.
	 *
	 * Absent for most names and that absence is the common case, not an error.
	 * Never substitute 0: on this scale 0 is "balanced", which is a claim.
	 */
	score?: number;
	/** How many comments the tone was read from. Absent with `score`. */
	comments?: number;
}

/** One hour of the whole market. */
export interface SocialSnapshot {
	/** The hour this covers, epoch ms, truncated to the hour. */
	at: number;
	rows: SocialRow[];
}

/** One name's chatter over time — a row per hour, oldest first. */
export interface SocialPoint {
	at: number;
	mentions: number;
	upvotes: number;
	score?: number;
}

export const HOUR_MS = 60 * 60_000;

/**
 * Below this many mentions a name gets no stored series.
 *
 * Not a judgement about what is interesting — the hourly snapshot keeps every
 * name regardless, so nothing is lost. It is a write budget: a series document
 * per name per hour across ~800 names is ~19k writes a day, which is most of
 * Firestore's free daily allowance on its own. At three mentions it is ~80
 * names and ~2k writes, and a name quieter than that has a series of noise.
 */
export const SERIES_FLOOR = 3;

/** How much history a series document holds — two weeks at hourly resolution. */
export const SERIES_HOURS = 336;

/* ---- The join ----------------------------------------------------------- */

/** What ApeWisdom contributes: how loud, with no direction. */
export interface MentionRow {
	symbol: string;
	mentions: number;
	upvotes: number;
}

/** What Tradestie contributes: which way, over a much smaller set of names. */
export interface ToneRow {
	symbol: string;
	score: number;
	comments: number;
}

/**
 * Merges the two upstreams into one row per name.
 *
 * A left join on mentions, deliberately. Tradestie occasionally scores a name
 * ApeWisdom has not seen — a symbol matched out of comment text that nobody
 * actually posted about — and admitting it would put a row on screen whose
 * mention count we would have to invent. Sorted by mentions so the caller never
 * has to, and so rank is a property of position rather than a stored field that
 * can drift out of agreement with the order.
 */
export function mergeSocial(mentions: MentionRow[], tones: ToneRow[]): SocialRow[] {
	const tone = new Map<string, ToneRow>();
	for (const t of tones) tone.set(t.symbol, t);

	const rows = mentions.map((m) => {
		const t = tone.get(m.symbol);
		return {
			symbol: m.symbol,
			mentions: m.mentions,
			upvotes: m.upvotes,
			...(t ? { score: t.score, comments: t.comments } : {})
		} satisfies SocialRow;
	});

	// Mentions first, then upvotes as the tiebreak, then symbol so the order is
	// total. An unstable order would make every hourly snapshot differ from the
	// last in ways that mean nothing.
	return rows.sort(
		(a, b) => b.mentions - a.mentions || b.upvotes - a.upvotes || a.symbol.localeCompare(b.symbol)
	);
}

/* ---- Time buckets ------------------------------------------------------- */

/** Truncates to the top of the hour. Every stored point is on one of these. */
export function hourBucket(at: number): number {
	return Math.floor(at / HOUR_MS) * HOUR_MS;
}

/**
 * The document id for an hour: `2026-08-16T14`.
 *
 * UTC, and lexicographically sortable, which is what lets the store find a
 * range of hours by key ordering instead of an index on a timestamp field.
 */
export function hourKey(at: number): string {
	return new Date(hourBucket(at)).toISOString().slice(0, 13);
}

/* ---- Series ------------------------------------------------------------- */

/**
 * Appends a point, replacing any point already at that hour, and trims.
 *
 * Re-running an ingest for an hour that was already collected must not double
 * the series — the operation has to be idempotent, because a scheduler that
 * retries a request whose response was lost is a normal event rather than a
 * fault. Replacing on equal `at` is what makes a retry a no-op.
 */
export function appendPoint(
	points: SocialPoint[],
	next: SocialPoint,
	hours = SERIES_HOURS
): SocialPoint[] {
	const at = hourBucket(next.at);
	const kept = points.filter((p) => p.at !== at);
	kept.push({ ...next, at });
	kept.sort((a, b) => a.at - b.at);
	return kept.slice(-hours);
}

/**
 * The latest bucket against the mean of the ones before it, as a percentage.
 *
 * The same statistic `hourlyBuzz` (`domain/buzz.ts`) reports for the Stocktwits
 * buzz series, computed the same way for the same reason — so a panel showing
 * both is not showing two differently-defined numbers under one word. `undefined` with fewer than two
 * points or a zero baseline, where there is no trend to state rather than a
 * trend of zero.
 */
export function mentionDelta(points: SocialPoint[]): number | undefined {
	if (points.length < 2) return undefined;

	const prior = points.slice(0, -1);
	const mean = prior.reduce((sum, p) => sum + p.mentions, 0) / prior.length;
	if (mean <= 0) return undefined;

	return (points[points.length - 1].mentions / mean - 1) * 100;
}

/**
 * Gaps stay gaps.
 *
 * A missing hour in a series is an hour we did not collect — the scheduler was
 * paused, the deploy was mid-revision, the name sat below `SERIES_FLOOR`. None
 * of those is "nobody posted", so this reports the holes rather than filling
 * them with zeros. `stocktwits.ts` fills its gaps and is right to: its sample is
 * complete over its own span, so a quiet hour inside it really is a zero. Ours
 * is not, and the difference is the whole reason this function exists.
 */
export function missingHours(points: SocialPoint[]): number {
	if (points.length < 2) return 0;

	const span = (points[points.length - 1].at - points[0].at) / HOUR_MS + 1;
	return Math.max(0, span - points.length);
}

/**
 * One name's reading with the accumulated history taken out, for a caller whose
 * plan does not carry it.
 *
 * What is sold is the *history* — the series `deploy/collect.sh` pays to build
 * an hour at a time. The current hour is not: the free `/api/social` already
 * publishes every name's mentions market-wide, so refusing them here would hide
 * on one route what another hands out. The counts, the rank and the delta stay;
 * the series goes, and `gaps` with it, since it describes a series the caller
 * no longer has.
 *
 * `delta` stays although it is computed from the series. It is one figure
 * about the latest hour, of the kind `/api/social` answers for the whole
 * market, and not the trajectory being sold.
 *
 * `withheld` carries the refusal's sentence so the panel can say why there is
 * no history rather than implying none was collected.
 */
export function withholdHistory<T extends { series: SocialPoint[]; gaps: number }>(
	reading: T,
	sentence: string
): T & { withheld: string } {
	return { ...reading, series: [], gaps: 0, withheld: sentence };
}

/* ---- Packing ------------------------------------------------------------ */

/** A packed row: `"symbol mentions upvotes"`, plus `score comments` where tone exists. */
export type PackedRow = string;

/** A packed point: `"at mentions upvotes"`, plus `score` where tone exists. */
export type PackedPoint = string;

export interface PackedSnapshot {
	at: number;
	rows: PackedRow[];
}

/**
 * Positional fields instead of objects, which is most of the size win.
 *
 * `{"symbol":"NVDA","mentions":45,"upvotes":101}` is 46 bytes of which 30 are
 * repeated keys; `"NVDA 45 101"` is 13. Across 800 names that is the
 * difference between a document Firestore will refuse and one that costs a
 * single write an hour.
 *
 * A row is one string rather than an inner array because Firestore refuses an
 * array that directly contains an array — "Nested arrays are not allowed" —
 * and the memory driver, which accepts anything, hid that until the first write
 * to a real database. No symbol contains a space, so a space separates fields.
 */
export function packSnapshot(snapshot: SocialSnapshot): PackedSnapshot {
	return {
		at: hourBucket(snapshot.at),
		rows: snapshot.rows.map((r) =>
			r.score === undefined
				? `${r.symbol} ${r.mentions} ${r.upvotes}`
				: `${r.symbol} ${r.mentions} ${r.upvotes} ${r.score} ${r.comments ?? 0}`
		)
	};
}

/**
 * One name's series, packed the same way for the same reasons: a fortnight of
 * hourly points is 336 entries, and positional fields rather than three
 * repeated keys keep a series document small enough that reading one is
 * genuinely one cheap read.
 */
export function packPoints(points: SocialPoint[]): PackedPoint[] {
	return points.map((p) =>
		p.score === undefined
			? `${p.at} ${p.mentions} ${p.upvotes}`
			: `${p.at} ${p.mentions} ${p.upvotes} ${p.score}`
	);
}

/** One packed field as a finite number, or undefined — never a coerced zero. */
function field(token: string | undefined): number | undefined {
	if (token === undefined || token.trim() === '') return undefined;
	const n = Number(token);
	return Number.isFinite(n) ? n : undefined;
}

/**
 * The inverse, defensively.
 *
 * These documents outlive deploys, so a row written by an older revision has to
 * survive being read by a newer one. Anything malformed is dropped rather than
 * coerced — a row we cannot read is a row we do not have, and inventing a zero
 * mention count for it would put a name on screen that nobody mentioned.
 */
export function unpackSnapshot(packed: unknown): SocialSnapshot | null {
	if (!packed || typeof packed !== 'object') return null;

	const { at, rows } = packed as { at?: unknown; rows?: unknown };
	if (typeof at !== 'number' || !Number.isFinite(at) || !Array.isArray(rows)) return null;

	const out: SocialRow[] = [];
	for (const row of rows) {
		if (typeof row !== 'string') continue;

		const [symbol, ...rest] = row.split(' ');
		const [mentions, upvotes, score, comments] = rest.map(field);
		if (!symbol || mentions === undefined || upvotes === undefined) continue;

		out.push({
			symbol,
			mentions,
			upvotes,
			// A score of exactly 0 is a legitimate reading and must survive the
			// round trip, so this tests for absence rather than truthiness.
			...(score !== undefined ? { score, comments } : {})
		});
	}

	return { at: hourBucket(at), rows: out };
}

/** The inverse of `packPoints`, as defensive as `unpackSnapshot`, in time order. */
export function unpackPoints(packed: unknown): SocialPoint[] {
	if (!Array.isArray(packed)) return [];

	const out: SocialPoint[] = [];
	for (const row of packed) {
		if (typeof row !== 'string') continue;

		const [at, mentions, upvotes, score] = row.split(' ').map(field);
		if (at === undefined || mentions === undefined || upvotes === undefined) continue;

		// Absence, not truthiness: a score of exactly 0 is a reading.
		out.push({ at, mentions, upvotes, ...(score !== undefined ? { score } : {}) });
	}

	out.sort((a, b) => a.at - b.at);
	return out;
}

/** The names worth keeping a series for. See `SERIES_FLOOR`. */
export function trackable(rows: SocialRow[], floor = SERIES_FLOOR): SocialRow[] {
	return rows.filter((r) => r.mentions >= floor);
}

/** Finds one name in a snapshot, with its rank. Rank is 1-based, or absent. */
export function rowFor(
	snapshot: SocialSnapshot,
	symbol: string
): { row: SocialRow; rank: number } | null {
	const wanted = symbol.toUpperCase();
	const index = snapshot.rows.findIndex((r) => r.symbol === wanted);
	return index === -1 ? null : { row: snapshot.rows[index], rank: index + 1 };
}
