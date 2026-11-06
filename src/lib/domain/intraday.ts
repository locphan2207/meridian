/**
 * Intraday history: the sessions behind the `5D` chart, which no free source
 * answers for the past.
 *
 * Nasdaq's chart feed (`api.nasdaq.com/api/quote/{SYM}/chart?charttype=rs`,
 * the read `1D` already makes) serves **one session** of minute prices — the
 * current or the last one — and ignores every date parameter. Five sessions of
 * intraday prices can therefore only be **accumulated**: once a session has
 * closed, a scheduled run reads it and keeps it. That is the third dataset this
 * app stores rather than fetches, after chatter history and GDELT coverage, and
 * for the same reason as the first: the upstream answers *now* and keeps no
 * archive.
 *
 * Everything here is pure — the session clock, the downsampling, the packed
 * document, the population and the "recently requested" list — so each
 * decision with a reason is a decision with a test.
 *
 * ## Fifteen-minute closes, 26 a session
 *
 * The run keeps the **close** of each fifteen-minute bucket of the regular
 * session, 09:30–16:00 ET: 26 numbers a name. Closes rather than OHLC because
 * the chart draws a line of closes, and because the feed is a price line, not
 * a chain of bars — a high and low per bucket would be our reduction of it,
 * stored as though the exchange had reported it. Fifteen minutes because five
 * sessions at that resolution is 130 points, as dense as `1D`'s 78 and as much
 * as a chart the width of a phone can draw; five-minute buckets would triple
 * the document for detail nobody can see at that span.
 *
 * Each bucket is stamped at its **start**, as `1D`'s five-minute bars are, so a
 * session's points sit at 09:30, 09:45 … 15:45, and the last carries the price
 * as of the close.
 *
 * A bucket with no print is `null`, never a carried-forward price: a name
 * nobody traded for fifteen minutes has no close for them, and a repeated one
 * would draw a flat stretch nobody traded at.
 *
 * ## The session clock, and a half-day
 *
 * The feed writes Eastern wall-clock time as if it were UTC
 * (`sources/nasdaq.ts` converts it); everything here works on real instants
 * and reads them back on the exchange's calendar through `Intl`, which knows
 * when daylight saving changes — so the week the clocks change is not a
 * special case, and the tests hold one.
 *
 * The `rs` read also states the session's own hours (`chartOpenTime`,
 * `chartCloseTime`). On an early close — the day after Thanksgiving, Christmas
 * Eve — its close is 13:00 and the session has 14 buckets, not 26, and what is
 * stored is what the session had. Prints between the early close and 16:00 are
 * after-hours trading, and are no more part of the session than any other.
 *
 * ## Gaps stay gaps
 *
 * A name whose read failed, came back empty, or answered for a different
 * session is a **gap** for that session: recorded by name, never written as
 * zeros, and never filled from another source. Minute prices differ slightly
 * from feed to feed, so stitching two of them together would draw a session
 * from two markets. A later run *for the same session* — the 20:20 retry — may
 * still read it, because the feed is still serving that session; once the feed
 * has moved on, the gap is permanent.
 *
 * ## The document: one packed session a day
 *
 * The other shape considered was one document per name holding a rolling six
 * sessions. Measured on 30 October 2026's session, a full run of 520 names (the
 * S&P 500's 503, fifteen funds, two recent names): the packed document is
 * 97,494 bytes, 187 a name, so ~116 KB at the 620-name cap.
 *
 * |                   | one doc per session            | one doc per name, six sessions |
 * | ----------------- | ------------------------------ | ------------------------------ |
 * | writes a day      | **1** (2 when the retry adds)  | ~520, each a read and a write  |
 * | size              | 97 KB, ~9% of the 1 MiB cap    | ~1.1 KB                        |
 * | a 5D read, cold   | 6 documents, then cached       | 1 document per name            |
 *
 * The packed session wins on every axis that is scarce. Firestore's free tier
 * is 20,000 writes and 50,000 reads a day; a per-name design spends ~1,240
 * operations a day just to write, and a read per name per cache period. One
 * packed document is written once, read six at a time into `cache.ts` and
 * served to every name from memory — whole-deployment reads are a few hundred
 * a day however many people look. Its size scales with the population, not
 * with time, and at 187 bytes a name the ceiling is ~5,500 names away.
 *
 * Rows are positional strings, `"AAPL 271.42 271.80 - 272.05 …"`, for the
 * reason `packSnapshot` gives in `domain/social.ts`: Firestore refuses an array
 * directly inside an array, and repeated keys are most of a document's size.
 * A `-` is a bucket with no print.
 *
 * Each run also stamps `bases`, `"AAPL 349.51 344.17"` (symbol, previous close,
 * close), from the price store's close where it is dated to the session — a
 * separate field so a reader that predates it, which drops any row of the wrong
 * width, reads the rows unchanged; a later run fills what is missing, and a
 * later close dated to the same session replaces an earlier one, never another
 * session's or an undated one; a name the store cannot date has none (`baseOf`).
 * After the close the store states both from the batch quote's own dated row
 * — its close, and its previous close, confirmed against one quote page — so
 * the 16:20 run stamps them without waiting for the screener to roll.
 *
 * ## Kept only as long as `5D` needs it
 *
 * A session expires ten calendar days after its date (`INTRADAY_RETENTION_DAYS`,
 * owner's call: nothing older than the window is left to pile up). `5D` reads
 * the four sessions before the newest, and four sessions back reaches at most
 * six calendar days over a weekend, seven with a holiday beside it (Tuesday
 * after Memorial Day reaches back to the Tuesday before), eight in the rare
 * week with two. Ten covers that with two days' slack, which keeps about six
 * to eight sessions stored — never fewer than the five the chart needs.
 * Firestore's TTL deletes on `expireAt`, as news does, and every read filters
 * on it too, because TTL can lag a day.
 */

/** Minutes per stored bucket. */
export const INTERVAL_MINUTES = 15;

/** The regular session on the exchange's clock, in minutes after midnight ET. */
export const SESSION_OPEN_MINUTE = 9 * 60 + 30;
export const SESSION_CLOSE_MINUTE = 16 * 60;

/** Buckets in a full session: 09:30 … 15:45. */
export const FULL_SESSION_BUCKETS = (SESSION_CLOSE_MINUTE - SESSION_OPEN_MINUTE) / INTERVAL_MINUTES;

/** Calendar days after its date that a stored session expires. See above. */
export const INTRADAY_RETENTION_DAYS = 10;

/**
 * How long after a session's close before it is stored. The closing print
 * lands on the 16:00 minute and the feed publishes it a minute or two later;
 * ten minutes is margin, and the scheduled run is at twenty past.
 */
export const SETTLE_MS = 10 * 60_000;

const DAY_MS = 86_400_000;

/* ---- The exchange's clock ---------------------------------------------- */

const EASTERN = new Intl.DateTimeFormat('en-US', {
	timeZone: 'America/New_York',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23'
});

export interface Eastern {
	/** `YYYY-MM-DD` on the exchange's calendar. */
	date: string;
	/** Minutes after midnight, exchange time. */
	minutes: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** An instant read on the exchange's calendar and clock. */
export function easternOf(ms: number): Eastern {
	const p: Record<string, number> = {};
	for (const part of EASTERN.formatToParts(new Date(ms))) {
		if (part.type !== 'literal') p[part.type] = Number(part.value);
	}
	return { date: `${p.year}-${pad(p.month)}-${pad(p.day)}`, minutes: (p.hour % 24) * 60 + p.minute };
}

/**
 * The market's calendar date at an instant — New York's, never UTC's.
 *
 * From 19:00 or 20:00 in New York (UTC midnight) until its own midnight the
 * UTC date is already tomorrow; "today" for anything the market does is this.
 */
export function marketToday(ms: number): string {
	return easternOf(ms).date;
}

/**
 * The instant at which the exchange's clock reads `minutes` on `date`.
 *
 * Eastern is UTC−4 in summer and UTC−5 in winter; whichever offset reads back
 * as the asked-for wall time is the one in force that day. Session hours never
 * fall in the hour a clock change skips or repeats (02:00), so there is always
 * exactly one.
 */
export function easternInstant(date: string, minutes: number): number {
	const [y, m, d] = date.split('-').map(Number);
	const wall = Date.UTC(y, m - 1, d, 0, minutes);
	for (const hours of [4, 5]) {
		const instant = wall + hours * 3_600_000;
		const back = easternOf(instant);
		if (back.date === date && back.minutes === minutes) return instant;
	}
	return wall + 5 * 3_600_000;
}

/**
 * An instant as an ISO timestamp carrying the exchange's own offset:
 * `2026-10-30T09:30:00-04:00`. Unambiguous to a machine and readable as
 * exchange time to a person, which a `Z` instant is not.
 */
export function easternStamp(ms: number): string {
	const e = easternOf(ms);
	const offset = Math.round((Date.UTC(...wallParts(e)) - Math.floor(ms / 60_000) * 60_000) / 60_000);
	const sign = offset < 0 ? '-' : '+';
	const abs = Math.abs(offset);
	return (
		`${e.date}T${pad(Math.floor(e.minutes / 60))}:${pad(e.minutes % 60)}:00` +
		`${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
	);
}

function wallParts(e: Eastern): [number, number, number, number, number] {
	const [y, m, d] = e.date.split('-').map(Number);
	return [y, m - 1, d, Math.floor(e.minutes / 60), e.minutes % 60];
}

/** Buckets in a session that closes at `closeMinute`: 26, or 14 on an early close. */
export function bucketCount(closeMinute: number): number {
	return Math.max(0, Math.ceil((closeMinute - SESSION_OPEN_MINUTE) / INTERVAL_MINUTES));
}

/** The minute bucket `i` starts at. */
export const bucketMinute = (i: number) => SESSION_OPEN_MINUTE + i * INTERVAL_MINUTES;

/**
 * A session close the feed stated, as a minute of the day, or the regular
 * 16:00 when it stated nothing usable. Only an early close is believed: a
 * close before the open, or after 16:00, is not a session's.
 */
export function closeMinuteOf(stated: number | undefined): number {
	if (stated === undefined || !Number.isFinite(stated)) return SESSION_CLOSE_MINUTE;
	return stated > SESSION_OPEN_MINUTE && stated <= SESSION_CLOSE_MINUTE ? stated : SESSION_CLOSE_MINUTE;
}

/** Whether a session has closed and settled at `now`, so storing it stores all of it. */
export function sessionOver(date: string, closeMinute: number, now: number): boolean {
	return now >= easternInstant(date, closeMinute) + SETTLE_MS;
}

/* ---- Downsampling ------------------------------------------------------ */

/** What downsampling reads: anything with an instant and a close. */
export interface Timed {
	/** An ISO instant. */
	date: string;
	close: number;
}

/** One session of one name, at fifteen minutes. */
export interface SessionCloses {
	/** `YYYY-MM-DD`, the session's date on the exchange's calendar. */
	date: string;
	/** Minute of the day the session closed: 960, or 780 on an early close. */
	closeMinute: number;
	/** One per bucket, from 09:30; `null` where the bucket had no print. */
	closes: (number | null)[];
}

/**
 * A session's finer bars — the feed's five-minute bars, or its minutes —
 * reduced to the close of each fifteen-minute bucket.
 *
 * The close of a bucket is the close of the last bar that starts inside it.
 * Bars outside the regular session (before 09:30, at or after `closeMinute`)
 * are not part of it and are dropped. Bars from more than one date are a
 * caller's mistake rather than a session; the latest date is kept, since that
 * is the session the feed is serving. `null` for no bars at all.
 */
export function downsample(bars: readonly Timed[], closeMinute = SESSION_CLOSE_MINUTE): SessionCloses | null {
	const timed = bars
		.map((b) => ({ at: Date.parse(b.date), close: b.close }))
		.filter((b) => Number.isFinite(b.at) && Number.isFinite(b.close) && b.close > 0)
		.sort((a, b) => a.at - b.at);
	if (!timed.length) return null;

	const date = easternOf(timed[timed.length - 1].at).date;
	const closes: (number | null)[] = Array(bucketCount(closeMinute)).fill(null);
	let any = false;

	for (const b of timed) {
		const e = easternOf(b.at);
		if (e.date !== date || e.minutes < SESSION_OPEN_MINUTE || e.minutes >= closeMinute) continue;
		closes[Math.floor((e.minutes - SESSION_OPEN_MINUTE) / INTERVAL_MINUTES)] = b.close;
		any = true;
	}

	return any ? { date, closeMinute, closes } : null;
}

/** A session's closes as instants, oldest first, skipping buckets with no print. */
export function sessionPoints(session: SessionCloses): { at: number; close: number }[] {
	const out: { at: number; close: number }[] = [];
	session.closes.forEach((close, i) => {
		if (close !== null) out.push({ at: easternInstant(session.date, bucketMinute(i)), close });
	});
	return out;
}

/* ---- The stored session ------------------------------------------------- */

/** One session of the whole population, as the store holds it. */
export interface SessionPack {
	/** `YYYY-MM-DD`; also the document id. */
	date: string;
	closeMinute: number;
	/** Each stored name's closes, `FULL_SESSION_BUCKETS` long (fewer on an early close). */
	rows: Record<string, (number | null)[]>;
	/** Names that were in the population and whose read failed, came back empty, or was another session. */
	gaps: string[];
	/**
	 * Each stored name's previous close and official close for this session,
	 * where the price store held them dated to it (`baseOf`). Absent on a
	 * document written before bases were stamped, and absent rather than empty
	 * when no name has one; a name with a row and no base has no base.
	 */
	bases?: Record<string, SessionBase>;
	/** When the last run that wrote to it finished, epoch ms. */
	collectedAt: number;
	/** When Firestore's TTL may delete it, epoch ms. */
	expireAt: number;
}

/** The packed form the store writes: rows as positional strings. */
export interface PackedSession {
	date: string;
	closeMinute: number;
	interval: number;
	rows: string[];
	gaps: string[];
	/** `"AAPL 349.51 344.17"`: symbol, previous close, close. Only where any name has one. */
	bases?: string[];
	collectedAt: number;
	expireAt: number;
}

/** When a session's document expires: retention days after the session itself. */
export function expiryOf(date: string): number {
	return Date.parse(`${date}T00:00:00Z`) + INTRADAY_RETENTION_DAYS * DAY_MS;
}

/** A close as written: as precise as the feed gave it, without float noise. */
const written = (n: number) => String(Number(n.toFixed(4)));

export function packSession(pack: SessionPack): PackedSession {
	return {
		date: pack.date,
		closeMinute: pack.closeMinute,
		interval: INTERVAL_MINUTES,
		rows: Object.entries(pack.rows).map(
			([symbol, closes]) => `${symbol} ${closes.map((c) => (c === null ? '-' : written(c))).join(' ')}`
		),
		gaps: [...pack.gaps],
		...(pack.bases && Object.keys(pack.bases).length
			? {
					bases: Object.entries(pack.bases).map(
						([symbol, b]) => `${symbol} ${written(b.prev)} ${written(b.close)}`
					)
				}
			: {}),
		collectedAt: pack.collectedAt,
		expireAt: pack.expireAt
	};
}

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPrice = (v: number) => Number.isFinite(v) && v > 0;

/**
 * The inverse, defensively — these documents outlive deploys. A row that does
 * not have the session's bucket count, or carries anything but a positive
 * number or `-`, is dropped whole: a row we cannot read is a row we do not
 * have, and a half-read row would draw a session that stops partway.
 */
export function unpackSession(raw: unknown): SessionPack | null {
	if (!raw || typeof raw !== 'object') return null;
	const d = raw as Partial<PackedSession> & Record<string, unknown>;
	if (!isDate(d.date) || !Array.isArray(d.rows)) return null;
	if (d.interval !== undefined && d.interval !== INTERVAL_MINUTES) return null;

	const closeMinute = closeMinuteOf(isNum(d.closeMinute) ? d.closeMinute : undefined);
	const width = bucketCount(closeMinute);
	const rows: Record<string, (number | null)[]> = {};

	for (const row of d.rows) {
		if (typeof row !== 'string') continue;
		const [symbol, ...fields] = row.split(' ');
		if (!symbol || fields.length !== width) continue;
		const closes = fields.map((f) => (f === '-' ? null : Number(f)));
		if (closes.some((c) => c !== null && !(Number.isFinite(c) && c > 0))) continue;
		rows[symbol] = closes;
	}

	// Bases are a separate field so a reader that predates them still reads
	// the rows; a base that does not parse, or names no stored row, is dropped.
	const bases: Record<string, SessionBase> = {};
	if (Array.isArray(d.bases)) {
		for (const row of d.bases) {
			if (typeof row !== 'string') continue;
			const [symbol, ...fields] = row.split(' ');
			if (!symbol || !(symbol in rows) || fields.length !== 2) continue;
			const [prev, close] = fields.map(Number);
			if (isPrice(prev) && isPrice(close)) bases[symbol] = { prev, close };
		}
	}

	return {
		date: d.date,
		closeMinute,
		rows,
		gaps: Array.isArray(d.gaps) ? d.gaps.filter((g): g is string => typeof g === 'string' && !(g in rows)) : [],
		...(Object.keys(bases).length ? { bases } : {}),
		collectedAt: isNum(d.collectedAt) ? d.collectedAt : 0,
		expireAt: isNum(d.expireAt) ? d.expireAt : expiryOf(d.date)
	};
}

/**
 * A run's session merged into what is already stored for that date.
 *
 * Every run adds; nothing is rewritten except by the same feed's answer for
 * the same session. A name the incoming run read replaces its stored row (the
 * same feed, the same session — a rerun writes the same numbers) and leaves
 * the gap list. A name the incoming run failed is a gap **only if nothing is
 * stored for it**: a retry that fails a name the first run read must not erase
 * the first run's read.
 *
 * An incoming base is one `baseOf` dated to this same session, so it is the
 * later read of that session's close: it fills a missing base and replaces a
 * stored one (the official close can land after the 16:20 run's last print).
 * A name with no incoming base keeps its stored one — a base is never removed.
 */
export function mergeSession(prior: SessionPack | null, incoming: SessionPack): SessionPack {
	if (prior && prior.date !== incoming.date) throw new Error(`merging ${incoming.date} into ${prior.date}`);

	const rows = { ...prior?.rows, ...incoming.rows };
	const gaps = [...new Set([...(prior?.gaps ?? []), ...incoming.gaps])].filter((s) => !(s in rows));
	const bases = Object.fromEntries(
		Object.entries({ ...prior?.bases, ...incoming.bases }).filter(([s]) => s in rows)
	);
	return {
		date: incoming.date,
		closeMinute: incoming.closeMinute,
		rows,
		gaps,
		...(Object.keys(bases).length ? { bases } : {}),
		collectedAt: Math.max(prior?.collectedAt ?? 0, incoming.collectedAt),
		expireAt: Math.max(prior?.expireAt ?? 0, incoming.expireAt)
	};
}

/** Whether a stored session is still inside the retention window at `now`. */
export const readableSession = (pack: SessionPack, now: number): boolean => pack.expireAt > now;

/**
 * The newest `limit` readable sessions, newest first. Both drivers call this,
 * so the order and the expiry filter are one decision: the store hands over
 * whatever it holds (a few documents — one a session, expired after ten days)
 * and the choosing happens here, in code, where a test can reach it.
 */
export function newestSessions(packs: SessionPack[], now: number, limit: number): SessionPack[] {
	return packs
		.filter((p) => readableSession(p, now))
		.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
		.slice(0, limit);
}

/* ---- Bases: what a session's moves are measured from -------------------- */

/** One name's previous close and official close for a stored session. */
export interface SessionBase {
	prev: number;
	close: number;
}

/**
 * The fields of the price store's `StoredPrice` a base is read from: its
 * regular-session price and move, and the date of the close it holds.
 */
export interface StoredClose {
	basis: 'live' | 'close';
	px: number;
	/** In dollars, from the previous close. Absent where the store cannot state the move. */
	change?: number;
	closeDate?: string;
}

/**
 * A name's base for `session`, or `undefined`.
 *
 * Only a close the store holds **dated to that session** is one: `basis`
 * `close` (outside the regular session, the last regular close) and
 * `closeDate` equal to the session. A live price, an undated close or another
 * session's close — the quotes can roll back a session after 20:00 — is no
 * base, and neither is a close without a move, since the previous close is
 * the close less its change. Absent, never guessed.
 */
export function baseOf(held: StoredClose | undefined, session: string): SessionBase | undefined {
	if (!held || held.basis !== 'close' || held.closeDate !== session || held.change === undefined) return undefined;
	const prev = Number((held.px - held.change).toFixed(4));
	return isPrice(held.px) && isPrice(prev) ? { prev, close: held.px } : undefined;
}

/** A stored session's bases by symbol; empty for a session stored before they were stamped. */
export function basesOf(session: SessionPack): Map<string, SessionBase> {
	return new Map(Object.entries(session.bases ?? {}));
}

/**
 * The bases a run should write: each fresh one (already dated to the session
 * by `baseOf`) that is missing from what is stored or differs from it. A name
 * with no fresh base is left out, so its stored base stands; one that matches
 * is left out, so a run that learns nothing writes nothing.
 */
export function rebase(
	prior: SessionPack | null,
	fresh: Readonly<Record<string, SessionBase>>
): Record<string, SessionBase> {
	return Object.fromEntries(
		Object.entries(fresh).filter(([s, b]) => {
			const stored = prior?.bases?.[s];
			return !stored || stored.prev !== b.prev || stored.close !== b.close;
		})
	);
}

/** The stored names that have no base. */
export function unbased(rows: Iterable<string>, prior: SessionPack | null): string[] {
	return [...new Set(rows)].filter((s) => !(prior?.bases && s in prior.bases));
}

/* ---- The population ----------------------------------------------------- */

/** The most names one run reads. With the funds and the index, ~100 places for recent names. */
export const POPULATION_CAP = 620;

/** How many recently requested names are remembered, and for how long. */
export const RECENT_CAP = 100;
export const RECENT_DAYS = 7;

/**
 * Who a run reads, in priority order, de-duplicated and capped.
 *
 * The index funds the app draws first (they are on every screen), then the
 * S&P 500 in index-weight order (the map's population, and most of what anyone
 * opens), then the names readers opened recently, newest first. The cap cuts
 * from the end, so what is lost under pressure is the least-recent request,
 * never SPY.
 */
export function planPopulation(
	groups: { funds: readonly string[]; members: readonly string[]; recent: readonly string[] },
	cap = POPULATION_CAP
): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const symbol of [...groups.funds, ...groups.members, ...groups.recent]) {
		const s = symbol.trim().toUpperCase();
		if (!s || seen.has(s)) continue;
		seen.add(s);
		out.push(s);
		if (out.length >= cap) break;
	}
	return out;
}

/** The names a run still has to read for a session: everyone not already stored. */
export function stillToRead(population: readonly string[], prior: SessionPack | null): string[] {
	return prior ? population.filter((s) => !(s in prior.rows)) : [...population];
}

/* ---- Recently requested ------------------------------------------------- */

/**
 * A name a reader asked the chart for, and the exchange day it was last asked.
 *
 * Nothing else: no who, no how often, no watchlist. It is a public set — the
 * names are what anyone could see in a URL — and a day's resolution is all the
 * population needs, so that is all that is kept.
 */
export interface RecentRequest {
	symbol: string;
	/** `YYYY-MM-DD`, exchange calendar. */
	day: string;
}

/**
 * Newly requested names folded into the list: the newest day wins, the list is
 * newest first, and it is trimmed to `RECENT_DAYS` and `RECENT_CAP`.
 */
export function noteRecent(
	list: readonly RecentRequest[],
	incoming: readonly RecentRequest[],
	today: string,
	cap = RECENT_CAP
): RecentRequest[] {
	const latest = new Map<string, string>();
	for (const r of [...list, ...incoming]) {
		const s = r.symbol.toUpperCase();
		if (!isDate(r.day)) continue;
		const prev = latest.get(s);
		if (!prev || r.day > prev) latest.set(s, r.day);
	}

	const cutoff = new Date(Date.parse(`${today}T00:00:00Z`) - RECENT_DAYS * DAY_MS).toISOString().slice(0, 10);
	return [...latest]
		.filter(([, day]) => day > cutoff)
		.sort((a, b) => (a[1] === b[1] ? a[0].localeCompare(b[0]) : a[1] < b[1] ? 1 : -1))
		.slice(0, cap)
		.map(([symbol, day]) => ({ symbol, day }));
}
