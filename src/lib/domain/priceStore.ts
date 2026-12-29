/**
 * The price store's rules: who is in which tier, how a sweep lands, when the
 * next one is due, and what a held price means in each session.
 *
 * The store itself — the sweeps, the gate, the switch — is
 * `server/prices.ts`. Everything here is pure, so each rule is a test.
 *
 * ## Two tiers, one population
 *
 * Every common-stock listing Nasdaq's screener carries is held, ~5,300 names,
 * because the owner chose one source and one shared read for every price on
 * screen. Repricing all of them every twenty seconds would be 266 requests
 * three times a minute, so the population is split by how often a reader
 * looks:
 *
 * - **Fast**, every 20 s in the session: the index and sector funds the app
 *   draws, the symbols open in a terminal right now (`promoted`), the 1,000
 *   largest listings by market cap, and any S&P 500 member outside them.
 *   About 1,024 names, 52 requests.
 * - **Slow**, every 5 minutes: every other listing. About 4,300 names, 216
 *   requests.
 *
 * That is ~3.3 requests a second in the session against the Nasdaq gate's ten,
 * and it does not change with the number of readers. A watchlist or rail name
 * is never promoted: the store reads nothing from the accounts layer.
 *
 * ## A failed read is never an absent price
 *
 * `merge` applies a sweep batch by batch. A batch that failed leaves every one
 * of its names as it was — the previous price *and its time* — so the entry
 * ages honestly instead of being blanked or re-stamped. A name a batch that
 * answered simply left out (a listing Nasdaq no longer quotes) is likewise
 * kept and ages. A name that has never been priced is absent: `undefined`,
 * never a zero.
 *
 * ## What a price means, by session
 *
 * The headline is the regular session's at every hour (CLAUDE.md, "The
 * terminal's headline price and day move"). During `regular` that is the
 * batch quote's live price and move. Outside it the batch quote follows the
 * extended session, so the headline is instead the last regular close and
 * that session's move, from the dated join `domain/lastSession.ts` defines —
 * the same one that colours the map — or, where the join cannot be dated, the
 * row's own close over its own previous close, once one quote page confirms
 * both (`previousClosesConfirmed`). The extended print is never the
 * headline. A name whose last-session move cannot be established keeps its
 * close and has no move: absent, not guessed.
 */

import { lastSessionMove, sameClose, type ScreenerBasis, type SessionAnchor } from './lastSession';
import { easternOf } from './intraday';
import type { TapeSession } from './session';

/** The most symbols Nasdaq's batch quote answers in one request. */
export const BATCH_SIZE = 20;
/** How many of the largest listings are in the fast tier, before the index. */
export const FAST_TOP = 1000;
/** At most this many terminal symbols are promoted at once. */
export const PROMOTED_MAX = 40;

export type Tier = 'fast' | 'slow';

/* ---- Tiers -------------------------------------------------------------- */

export interface TierInput {
	/** Every common-stock listing, largest market cap first, as Nasdaq spells it (`BRK/B`). */
	roster: readonly string[];
	/** S&P 500 members, spelled the same way. */
	members: readonly string[];
	/** The index and sector funds the app draws. */
	funds: readonly string[];
	/** Symbols open in a terminal, most recent first. */
	promoted: readonly string[];
}

export interface TierPlan {
	fast: string[];
	slow: string[];
}

/**
 * Splits the population into tiers. Fast is funds, then promoted, then the
 * largest `FAST_TOP` listings, then index members outside them; slow is the
 * rest of the roster. Every name is in exactly one tier, and a name outside
 * the roster (a fund, a promoted ETF, a member the roster missed) is still
 * fast — it is in the population because someone draws it.
 */
export function planTiers(input: TierInput, top = FAST_TOP): TierPlan {
	const fast: string[] = [];
	const seen = new Set<string>();
	const add = (s: string) => {
		if (!s || seen.has(s)) return;
		seen.add(s);
		fast.push(s);
	};

	input.funds.forEach(add);
	input.promoted.slice(0, PROMOTED_MAX).forEach(add);
	input.roster.slice(0, top).forEach(add);
	input.members.forEach(add);

	const slow = input.roster.filter((s) => !seen.has(s));
	return { fast, slow: [...new Set(slow)] };
}

/**
 * Keeps the most recent promotions inside `windowMs`, most recent first.
 * `noted` maps a symbol to when a terminal last asked for it.
 */
export function promotedAt(noted: ReadonlyMap<string, number>, now: number, windowMs: number): string[] {
	return [...noted]
		.filter(([, at]) => now - at <= windowMs)
		.sort((a, b) => b[1] - a[1])
		.slice(0, PROMOTED_MAX)
		.map(([s]) => s);
}

/** Groups of `size`, in order. The last may be short. */
export function batches<T>(items: readonly T[], size = BATCH_SIZE): T[][] {
	if (size < 1) throw new RangeError('batch size must be at least 1');
	const out: T[][] = [];
	for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
	return out;
}

/* ---- Entries and merging ------------------------------------------------ */

/** One name as the batch quote last answered it. The fields of `nasdaq.BatchQuote`. */
export interface Quoted {
	px: number;
	pct: number;
	/** The stated net change, where the feed stated one. */
	change?: number;
	session?: TapeSession;
	/** Outside the session: the last regular close. */
	lastClose?: number;
	/** Outside the session, for a name not traded since the close: that session's move. */
	closeMove?: number;
	/** `YYYY-MM-DD` of the session `lastClose` closed, where the row's stamp says (`closeDateOf`). */
	closeDate?: string;
	/**
	 * The close of the session before `closeDate`, as the row states it; only
	 * on a dated row. A move is drawn from it only once confirmed
	 * (`previousClosesConfirmed`).
	 */
	prevClose?: number;
	/** Shares traded in the session. Absent outside it, where Nasdaq's figure mixes two days. */
	volume?: number;
	/**
	 * Epoch ms of the row's last trade time (`stampInstant(lastTradeTimestamp)`).
	 * Present when the batch quote's timestamp carries a wall-clock time
	 * (`"Dec 29, 2026 6:42 PM ET"`), absent for date-only closes.
	 */
	tradedAt?: number;
}

/** A held price: the last answer for the name, and when it was read. */
export interface Entry extends Quoted {
	/** Epoch ms the batch that priced it answered. */
	at: number;
	/**
	 * The previous close the regular session's live move was measured from —
	 * the price less its change, as this store's last regular-session sweep
	 * of the name read it — and that session's Eastern date. Kept across the
	 * sweeps after the close, which replace everything else. It is what
	 * vouches for the row's own `prevClose` after the close (`headline`), and
	 * a store started after the close has none.
	 */
	sessionPrev?: { date: string; close: number };
}

/** One batch of a sweep: what was asked, and either the answer or the failure. */
export type BatchResult =
	| { symbols: readonly string[]; quotes: ReadonlyMap<string, Quoted> }
	| { symbols: readonly string[]; error: unknown };

export interface MergeCount {
	/** Names this sweep priced. */
	priced: number;
	/** Names in batches that answered but left them out. Kept, ageing. */
	unanswered: number;
	/** Names in batches that failed. Kept, ageing. */
	failed: number;
	/** Names answered with a close older than the one held. The held one is kept. */
	behind: number;
	/** Names answered in the Night Session over a close already held. The held one is kept. */
	kept: number;
}

/**
 * Applies a sweep's batches to the held entries, in place.
 *
 * In place because the map holds ~5,300 entries and a sweep lands every
 * twenty seconds; copying it each time would be the store's main cost. Only
 * names a batch priced are written; everything else keeps its last value and
 * its time.
 */
export function merge(held: Map<string, Entry>, results: readonly BatchResult[], at: number): MergeCount {
	const count: MergeCount = { priced: 0, unanswered: 0, failed: 0, behind: 0, kept: 0 };
	for (const r of results) {
		if ('error' in r) {
			count.failed += r.symbols.length;
			continue;
		}
		for (const s of r.symbols) {
			const q = r.quotes.get(s);
			if (!q) {
				count.unanswered++;
				continue;
			}
			// Nasdaq's quotes can roll back a session after 20:00 ET (5 November
			// 2026: Wednesday's close again, after Thursday's had been read), so a
			// dated close never replaces a later one. The entry keeps its time.
			const before = held.get(s);
			if (before?.closeDate && q.closeDate && q.closeDate < before.closeDate) {
				count.behind++;
				continue;
			}
			// A Night Session row never replaces a close already held: the store
			// holds the regular session's price, and a night row carries at most
			// the same close with less beside it — no previous close, no stated
			// move, and often no close at all (`nightTrade`). Only a close dated
			// later than the held one replaces it. The entry keeps its time.
			if (q.session === 'night' && keepsClose(before, q)) {
				count.kept++;
				continue;
			}
			const sessionPrev = q.session === 'regular' ? sessionPrevOf(q, at) : before?.sessionPrev;
			held.set(s, { ...q, at, ...(sessionPrev ? { sessionPrev } : {}) });
			count.priced++;
		}
	}
	return count;
}

/** Whether a held entry's close outranks a Night Session row's: held, outside the session, and not older. */
function keepsClose(before: Entry | undefined, q: Quoted): boolean {
	if (!before || before.session === 'regular' || before.lastClose === undefined) return false;
	return !(q.closeDate && q.lastClose !== undefined && (!before.closeDate || q.closeDate > before.closeDate));
}

/** A regular-session row's previous close, `px − change`, dated by when it was read. */
function sessionPrevOf(q: Quoted, at: number): Entry['sessionPrev'] {
	const change = q.change ?? changeOf(q.px, q.pct);
	const close = q.px - change;
	return close > 0 && Number.isFinite(close) ? { date: easternOf(at).date, close } : undefined;
}

/* ---- Meaning ------------------------------------------------------------ */

/** The dated join for the outside-session move, as `server/prices.ts` builds it. */
export interface SessionJoin {
	basis?: ScreenerBasis;
	/** `YYYY-MM-DD` of the session the join describes, where a quote page dated it. */
	date?: string;
	/** `YYYY-MM-DD` of the last completed session, by Nasdaq's market calendar. */
	last?: string;
	/** The quote page the join was dated by: one name's "Closed at" close and change. */
	anchor?: SessionAnchor;
	/** The screener feed's close and move for a name, in Nasdaq's spelling. */
	screened: (symbol: string) => { close: number; pct?: number } | undefined;
	/**
	 * The last session as a name's own quote page states it ("Closed at"),
	 * for the names the screener does not carry: the index and sector funds,
	 * which are ETFs and have no screener row. Nasdaq's spelling.
	 */
	stated?: (symbol: string) => StatedClose | undefined;
}

/** One name's last session, as its quote page states it: `nasdaq.SessionClose`. */
export interface StatedClose {
	/** `YYYY-MM-DD`. */
	date: string;
	px: number;
	change: number;
	pct: number;
}

/** What a held price says, for a headline. */
export interface Headline {
	px: number;
	/** In dollars. Absent where the move is not known. */
	change?: number;
	/** In percent. Absent where the move is not known. */
	pct?: number;
	/** The session the batch quote was read in. */
	session?: TapeSession;
	/** `live` during the regular session; `close` is the last regular close and its move. */
	basis: 'live' | 'close';
	/** For `close`, the date of the session `px` closed, where it is known. */
	closeDate?: string;
}

/**
 * Two statements of one session's move disagree by more than rounding: the
 * row's own (`closeMove`, two decimals) and the join's. Five hundredths of a
 * point is ten times the rounding; AAPL on 5 November was +5.31 against 0.
 */
const MOVES_DISAGREE = 0.05;

/**
 * The session whose previous closes the batch quote states correctly, or
 * `undefined`: the anchor's held row must be dated to the anchor's session,
 * hold its close, and state as its previous close the close less the
 * change — the quote page's own figures, to the half cent.
 *
 * This is the third way to the last session's move, and the one that does
 * not wait on the screener. After the close the batch quote states both
 * halves of it itself: the close (`lastClose`, dated by the row's stamp)
 * and the close before it (`previousClosePrice`). 6 November 2026 at 16:38
 * ET: AAPL $342.37 from $344.17, NVDA $186.64 from $181.60, BRK.B $571.06
 * from $572.33, MSFT from $535.93 — every one the daily bars' official
 * close, while the screener still read Nov 5 at a price that was not Nov 5's
 * close (AAPL $345.15), so the join could not be dated and the whole map was
 * uncoloured. One quote page confirms that the batch quote is answering for
 * that session, as one quote page dates the screener for the join.
 */
export function previousClosesConfirmed(
	anchor: SessionAnchor | undefined,
	held: Pick<Quoted, 'lastClose' | 'prevClose' | 'closeDate'> | undefined
): string | undefined {
	if (!anchor || !held || held.closeDate !== anchor.date) return undefined;
	if (held.lastClose === undefined || held.prevClose === undefined) return undefined;
	return sameClose(held.lastClose, anchor.close) && sameClose(held.prevClose, anchor.close - anchor.change)
		? anchor.date
		: undefined;
}

/** The dollar change that `pct` is of a price `px`. */
function changeOf(px: number, pct: number): number {
	return px - px / (1 + pct / 100);
}

/**
 * The regular session's price and move for one held entry.
 *
 * During the session it is the quote itself. Outside it, the last regular
 * close — `lastClose`, or the screener's close when the join says the screener
 * is on that session — and the last session's move by `lastSessionMove`. With
 * no close, there is no headline: `undefined`, never the extended print.
 *
 * Where the join gives no move, a row dated to the session `confirmed` names
 * (`previousClosesConfirmed`) and stating its previous close is measured
 * from that: the batch quote's own close over its own previous close — once
 * that previous close is the one the same session's live move was measured
 * from (`sessionPrev`), because the batch quote states a session-stale
 * previous close for some rows and not others.
 *
 * A name the join cannot price because the screener does not carry it — a
 * fund — takes its own quote page's statement of the session
 * (`join.stated`) first, once it is dated to the calendar's last session and
 * its close is the row's close to the half cent; only then its confirmed
 * previous close. On 18 November 2026 the batch quote's `previousClosePrice`
 * was a session stale for some rows and not others, read to read (SPY
 * $739.95, the 16th's close, against the 17th's $732.44), so the funds read
 * a dash outside the session wherever the anchor's row was stale, and a
 * wrong move wherever only theirs was.
 *
 * The move is absent, never zero, when it cannot be the last session's: the
 * close is dated to another session than the calendar's last, the join is,
 * or the row's own statement of the move disagrees with the join's.
 */
export function headline(
	entry: Entry,
	join: SessionJoin | undefined,
	symbol: string,
	confirmed?: string
): Headline | undefined {
	if (entry.session === 'regular') {
		return {
			px: entry.px,
			pct: entry.pct,
			change: entry.change ?? changeOf(entry.px, entry.pct),
			session: 'regular',
			basis: 'live'
		};
	}

	const screened = join?.screened(symbol);
	const px = entry.lastClose ?? (join?.basis === 'last' ? screened?.close : undefined);
	if (px === undefined) return undefined;

	const closeDate = entry.closeDate ?? join?.date;
	const last = join?.last;
	// A close that is another session's than the last — the entry's own date,
	// or the join's — keeps its price and its date and has no move: the join
	// describes a session this price is not from.
	const otherSession =
		last !== undefined &&
		((entry.closeDate !== undefined && entry.closeDate !== last) ||
			(join?.date !== undefined && join.date !== last));
	let pct = otherSession ? undefined : lastSessionMove(join?.basis, entry, screened);
	// The row and the join each state the session's move; where they disagree
	// the close is not the session the join was dated to (AAPL, 5 November
	// 2026: $349.51 read as Thursday's close, +0.00% beside a stated +17.61).
	if (
		pct !== undefined &&
		entry.closeMove !== undefined &&
		Math.abs(pct - entry.closeMove) > MOVES_DISAGREE
	) {
		pct = undefined;
	}
	// The name's own quote page, for a name the join cannot price: dated to
	// the last session, and stating the close the row holds. Ahead of the
	// row's previous close, which one anchor's row confirms for the batch but
	// not for this row: on 18 November 2026 Nasdaq answered SPY's previous
	// close as $732.44 alone and as $739.95 (the 16th's) in a batch of funds,
	// within a minute.
	const stated = pct === undefined && !otherSession ? join?.stated?.(symbol) : undefined;
	if (
		stated &&
		(last !== undefined ? stated.date === last : entry.closeDate === stated.date) &&
		(entry.closeDate === undefined || entry.closeDate === stated.date) &&
		entry.lastClose !== undefined &&
		sameClose(entry.lastClose, stated.px)
	) {
		// The page's percentage is rounded to two places; its change is not.
		const base = stated.px - stated.change;
		return {
			px,
			pct: base > 0 ? (stated.change / base) * 100 : stated.pct,
			change: stated.change,
			session: entry.session,
			basis: 'close',
			closeDate: closeDate ?? stated.date
		};
	}
	// The row's own previous close, where one quote page confirmed the batch
	// quote states that session's (6 November 2026: the screener a session
	// behind at a price that was not its close, and every name uncoloured).
	const fromPrevious =
		pct === undefined &&
		!otherSession &&
		confirmed !== undefined &&
		(last === undefined || confirmed === last) &&
		entry.closeDate === confirmed &&
		entry.lastClose !== undefined &&
		entry.prevClose !== undefined &&
		// A previous close that is the close itself is a row rolled forward a
		// session, not a flat day: left absent rather than drawn as 0.00%.
		!sameClose(entry.lastClose, entry.prevClose) &&
		// The anchor's row vouches for the batch's date, not for this row's
		// previous close: on 18 November 2026, 408 of 503 S&P rows stated
		// the 16th's close as the 17th's, read to read. So the row's own
		// previous close must be the one its session's live move was
		// measured from; a row nothing vouches for has no move.
		entry.sessionPrev?.date === confirmed &&
		sameClose(entry.prevClose, entry.sessionPrev.close);
	if (fromPrevious) {
		const change = entry.lastClose! - entry.prevClose!;
		return {
			px,
			pct: (change / entry.prevClose!) * 100,
			change,
			session: entry.session,
			basis: 'close',
			closeDate
		};
	}
	// The stated change is the session's own only where nothing has traded
	// since the close; otherwise it is the extended print's, so it is derived.
	const change =
		pct === undefined
			? undefined
			: entry.closeMove !== undefined && entry.change !== undefined
				? entry.change
				: changeOf(px, pct);

	return {
		px,
		pct,
		change,
		session: entry.session,
		basis: 'close',
		closeDate
	};
}

/* ---- Freshness ---------------------------------------------------------- */

export interface TierClock {
	/** When the tier's last completed sweep started, epoch ms. */
	lastSweepStart?: number;
	/** The tier's cadence while the market is open. */
	cadenceMs: number;
	/** Whether sweeps are running at cadence (the session) rather than resting. */
	live: boolean;
}

/**
 * A held price is stale when its tier's last sweep did not reprice it — the
 * batch failed, or Nasdaq left it out — or, while sweeps should be running,
 * when it is older than three of its tier's cycles (the sweeps have stopped).
 * Outside the session a close does not age, so only the first test applies.
 */
export function isStale(at: number, clock: TierClock, now: number): boolean {
	if (clock.lastSweepStart !== undefined && at < clock.lastSweepStart) return true;
	return clock.live && now - at > 3 * clock.cadenceMs;
}

/* ---- Scheduling --------------------------------------------------------- */

/**
 * The clock window inside which sweeps run at cadence: weekdays, 09:25 to
 * 16:10 Eastern — a few minutes either side of the session so the first
 * regular quote and the close are both caught. A clock is wrong on holidays,
 * so it only bounds the window; the feed's own session decides inside it.
 */
export const WINDOW_OPEN_MINUTE = 9 * 60 + 25;
export const WINDOW_CLOSE_MINUTE = 16 * 60 + 10;
/** Past this, a feed that still does not say `regular` is believed (a holiday, an early close). */
export const OPEN_GRACE_MINUTE = 9 * 60 + 35;
/** Inside the window with the feed closed, the fast tier looks this often for a late open. */
export const PROBE_MS = 5 * 60_000;

export interface Clock {
	/** 0 Sunday … 6 Saturday, Eastern. */
	weekday: number;
	/** Minutes since Eastern midnight. */
	minutes: number;
}

export interface TierState {
	/** When the tier's last sweep started (completed or not), epoch ms. */
	lastStart?: number;
	/** The session most of the tier's last completed sweep was read in. */
	lastSession?: TapeSession;
	/** Epoch ms before which nothing may be sent: the gate's cool-down, if any. */
	holdUntil?: number;
	/**
	 * `false` when the tier's last capture outside the session did not hold
	 * the last session's closes (`captureSettled`). It is read again every
	 * `RESETTLE_MS` rather than rested on.
	 */
	settled?: boolean;
}

/** An unsettled capture outside the session is read again this often. */
export const RESETTLE_MS = 15 * 60_000;

export interface Cadence {
	cadenceMs: number;
	/** Outside the session, repeat at this interval; 0 = capture the close once and rest. */
	outsideMs: number;
}

/** Whether the market is plausibly open: in the window, and the feed has not said otherwise. */
export function isLive(clock: Clock, feedSession: TapeSession | undefined): boolean {
	const weekday = clock.weekday >= 1 && clock.weekday <= 5;
	const inWindow = weekday && clock.minutes >= WINDOW_OPEN_MINUTE && clock.minutes < WINDOW_CLOSE_MINUTE;
	if (!inWindow) return false;
	return feedSession === 'regular' || feedSession === undefined || clock.minutes < OPEN_GRACE_MINUTE;
}

/**
 * When a tier's next sweep is due, epoch ms, or `undefined` for "not until
 * something changes".
 *
 * - **Live**: at its cadence.
 * - **Not live, close not captured** — never swept, or the last sweep was
 *   still read in the regular session: at its cadence, until a sweep answers
 *   for the closed market. That one sweep is the close every name rests on.
 * - **Not live, captured but not settled** — the closes were another
 *   session's than the last: every `RESETTLE_MS`, until they are not.
 * - **Not live, inside the window** (a holiday, an early close): the fast
 *   tier probes every `PROBE_MS` for a late open; the slow tier rests.
 * - **Otherwise** — nights, weekends: `outsideMs` if set, else nothing.
 *
 * A gate cool-down holds every tier until it ends, whatever is due.
 * `feedSession` is the fast tier's last answer, which decides for both.
 */
export function nextDue(
	tier: Tier,
	state: TierState,
	cadence: Cadence,
	clock: Clock,
	feedSession: TapeSession | undefined
): number | undefined {
	const after = (ms: number) => Math.max((state.lastStart ?? -Infinity) + ms, state.holdUntil ?? -Infinity);

	if (isLive(clock, feedSession)) return after(cadence.cadenceMs);

	const captured =
		state.lastStart !== undefined && state.lastSession !== undefined && state.lastSession !== 'regular';
	if (!captured) return after(cadence.cadenceMs);

	const weekday = clock.weekday >= 1 && clock.weekday <= 5;
	const inWindow = weekday && clock.minutes >= WINDOW_OPEN_MINUTE && clock.minutes < WINDOW_CLOSE_MINUTE;
	if (inWindow && tier === 'fast') return after(Math.max(cadence.cadenceMs, PROBE_MS));
	if (state.settled === false) return after(Math.max(cadence.cadenceMs, RESETTLE_MS));

	return cadence.outsideMs > 0 ? after(Math.max(cadence.cadenceMs, cadence.outsideMs)) : undefined;
}
