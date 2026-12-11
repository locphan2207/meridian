/**
 * The last regular session's move, for every name on the map, at any hour.
 *
 * finviz.com/map colours its tiles by the regular session's move and keeps
 * showing the last one after the close, overnight and before the open. Nasdaq
 * has no feed that answers that directly for five hundred names:
 *
 * - **The batch quote** follows the extended sessions. After the close it
 *   answers NVDA at $221.34, +2.25%, which is the after-hours print against
 *   the close — not the day, which was −0.29%.
 * - **The screener feed** carries a close and a move per name, but for the
 *   session it was published for, and it is published hours after the close:
 *   at 17:40 ET on Tuesday it still said Monday.
 * - **The quote page** states the last session exactly ("Closed at Oct 20,
 *   2026 4:00 PM ET", $216.47, −0.29%), one name per request. Forty took
 *   twelve seconds, so five hundred is not a cold start anyone would wait for.
 *
 * Each of the first two holds half of the answer. The batch quote knows the
 * last close: a name traded since sits at its price less its change, and one
 * not traded since sits *at* the close. The screener knows the close before
 * it, whenever it is a session behind. So:
 *
 * - **The screener is on the last session** (`'last'`): its move is the answer.
 * - **It is one session behind** (`'previous'`): the move is the last close
 *   over the screener's close. AAPL: 339.50 / 342.94 − 1 = −1.00%, which is
 *   the quote page's figure.
 *
 * Which of the two holds is decided once per snapshot, by dating the screener
 * (its `asof` line) against the last session (one quote page), and then
 * checking the date by price: the screener's close for that one name must be
 * the quote page's close (`'last'`) or the close before it (`'previous'`).
 * The price check is what makes it certain rather than likely — it fails if
 * the screener were two sessions behind, which a date comparison alone would
 * read as one, and it fails if the download and the dated read came from
 * different publications.
 *
 * When neither holds the snapshot is `undefined` and the move is known only
 * for a name nothing has traded in since the close, whose quote still states
 * the session's move itself — or, for a row whose close its own stamp dates,
 * from the batch quote's own previous close, once the same quote page
 * confirms the batch quote states that session's (`previousClosesConfirmed`
 * in `domain/priceStore.ts`). That is what colours the evening: on 6 November
 * 2026 the screener read Nov 5 at AAPL $345.15, a print after Nov 5's
 * $344.17 close, so neither basis could be established and, without it,
 * every member was uncoloured. Every other name is left without a move
 * rather than given a guess: absent means absent, and the map draws it
 * uncoloured.
 */

import type { TapeSession } from './session';

/** How the screener's snapshot relates to the last completed session. */
export type ScreenerBasis = 'last' | 'previous';

/** The last session as one quote page states it. */
export interface SessionAnchor {
	/** `YYYY-MM-DD`. */
	date: string;
	symbol: string;
	close: number;
	change: number;
}

/** The screener's dated read, and the same name's row in the download. */
export interface ScreenerDating {
	/** `YYYY-MM-DD`. */
	date: string;
	symbol: string;
	/** The close the dated read gave for `symbol`. */
	close: number;
	/** The close the download gave for `symbol` — must be the same publication. */
	downloaded?: number;
}

/**
 * Two closes are the same close. Nasdaq writes prices to two to four decimals
 * across these feeds (GOOGL closed at $340.275), so half a cent is the
 * tolerance, scaled up for a price in the hundreds of thousands.
 */
export function sameClose(a: number, b: number): boolean {
	return Math.abs(a - b) <= Math.max(0.005, Math.abs(b) * 1e-6) + 1e-9;
}

/**
 * Which session the screener snapshot holds, or `undefined` if that cannot
 * be established with certainty.
 */
export function screenerBasis(
	anchor: SessionAnchor | undefined,
	screener: ScreenerDating | undefined
): ScreenerBasis | undefined {
	if (!anchor || !screener || screener.symbol !== anchor.symbol) return undefined;
	if (screener.downloaded === undefined || !sameClose(screener.downloaded, screener.close)) {
		return undefined;
	}

	if (screener.date === anchor.date) {
		return sameClose(screener.close, anchor.close) ? 'last' : undefined;
	}
	if (screener.date < anchor.date) {
		return sameClose(screener.close, anchor.close - anchor.change) ? 'previous' : undefined;
	}
	return undefined;
}

/** What one name's batch quote says about the last session. */
export interface QuotedClose {
	lastClose?: number;
	/** Present only where nothing has traded since the close. */
	closeMove?: number;
}

/** One name's screener row: its close and move in the screener's session. */
export interface ScreenedClose {
	close: number;
	pct?: number;
}

/**
 * One name's move over the last completed session, in percent, or `undefined`
 * when it cannot be known.
 */
export function lastSessionMove(
	basis: ScreenerBasis | undefined,
	quoted: QuotedClose | undefined,
	screened: ScreenedClose | undefined
): number | undefined {
	if (basis === 'last' && screened?.pct !== undefined) return screened.pct;
	if (basis === 'previous' && quoted?.lastClose !== undefined && screened) {
		return (quoted.lastClose / screened.close - 1) * 100;
	}
	return quoted?.closeMove;
}

/* ---- Which session a close belongs to ----------------------------------- */

const MONTHS: Record<string, string> = {
	Jan: '01',
	Feb: '02',
	Mar: '03',
	Apr: '04',
	May: '05',
	Jun: '06',
	Jul: '07',
	Aug: '08',
	Sep: '09',
	Oct: '10',
	Nov: '11',
	Dec: '12'
};

/** `"Nov 5, 2026"` at the start of a display string, as `"2026-11-05"`. */
function dateOf(m: RegExpExecArray | null): string | undefined {
	const month = m && MONTHS[m[1]];
	return m && month ? `${m[3]}-${month}-${m[2].padStart(2, '0')}` : undefined;
}

/**
 * The session a batch-quote row's close belongs to, from its
 * `lastTradeTimestamp`, or `undefined` where the stamp does not say.
 *
 * - **Once the market is closed** (from 20:00 ET) an untraded row carries a
 *   bare date, and that date is the close's. On 5 November 2026 after 20:00
 *   ET it read `"Nov 4, 2026"` beside AAPL's $349.51 and +5.31% — Wednesday's
 *   close and Wednesday's move, a session behind, while the daily bars said
 *   Thursday closed at $344.17. Undated, that row was taken for Thursday's.
 * - **A trade at or after 16:00** (`"Nov 5, 2026 7:59 PM ET"`) is the
 *   evening after that day's session, so its close is that day's.
 * - **In the Night Session** (21:00–04:00 ET, from 6 December 2026) only a
 *   night trade dates anything (`nightTrade`): one before midnight
 *   (`"Dec 10, 2026 9:42 PM ET"`) follows that day's close, so the close is
 *   that day's; one after midnight (`"Dec 11, 2026 1:32 AM ET"`) is stamped
 *   the next day and says nothing — the join's date, the calendar's last
 *   session, stands in.
 * - **Anything else** — a pre-market trade, or the pre-market's bare date,
 *   which is *today's* stamped over yesterday's price — says nothing.
 */
export function closeDateOf(stamp: string | undefined, session: TapeSession | undefined): string | undefined {
	const m = STAMP.exec(stamp ?? '');
	const date = dateOf(m);
	if (!m || !date) return undefined;
	if (m[4] === undefined) return session === 'closed' ? date : undefined;
	const hour = hourOf(m);
	if (session === 'night') return hour >= NIGHT_OPEN_HOUR ? date : undefined;
	return (session === 'post' || session === 'closed') && hour >= 16 ? date : undefined;
}

const STAMP = /^\s*([A-Z][a-z]{2}) (\d{1,2}), (\d{4})(?:\s+(\d{1,2}):(\d{2})\s*([AP]M))?/i;
const hourOf = (m: RegExpExecArray) => (Number(m[4]) % 12) + (/pm/i.test(m[6]) ? 12 : 0);

/** The Night Session runs 21:00 to 04:00 ET. */
const NIGHT_OPEN_HOUR = 21;
const NIGHT_CLOSE_HOUR = 4;

/**
 * Whether a batch-quote row's `lastTradeTimestamp` is a trade in the Night
 * Session: 21:00–24:00, or 00:00–04:00 stamped the next day.
 *
 * It decides whether a night row's change runs from the last close. Read at
 * 01:38 ET on 11 December 2026, a row whose last trade is a night trade states
 * its change from the last close — AAPL $341.61 +0.18 at 1:38 AM, from
 * $341.43, Thursday's official close; RMCF at 10:37 PM, from Thursday's too.
 * A row whose last trade is the evening's after-hours one, or the close's
 * itself, states its change from the close *before* that — KRUS $19.38 −0.98
 * at 7:30 PM, from Wednesday's $20.36 (its `previousClosePrice`), where
 * Thursday closed at $19.41; AAME, CPSS, SGC and a dozen thin names likewise.
 * So only a night trade's row holds the last close, as its price less its
 * change; any other night row holds none (`parseWatchlist`).
 */
export function nightTrade(stamp: string | undefined): boolean {
	const m = STAMP.exec(stamp ?? '');
	if (!m || m[4] === undefined) return false;
	const hour = hourOf(m);
	return hour >= NIGHT_OPEN_HOUR || hour < NIGHT_CLOSE_HOUR;
}

/** Nasdaq's `/market-info`, the fields that date the last session. */
export interface MarketCalendar {
	/** `"2026-11-05T16:00:00"`, Eastern wall-clock time: the latest session's close. */
	closeRaw?: string;
	/** `"Nov 5, 2026"`. */
	previousTradeDate?: string;
	isBusinessDay?: boolean;
	/** `"Market Open"`, `"After Hours"`: the session, in the words `sessionOf` reads. */
	indicator?: string;
	/**
	 * The stated day's hours, Eastern wall-clock time as `YYYY-MM-DDTHH:MM`
	 * (`calendarWall`): the pre-market's open, the regular open and the
	 * after-hours close. `closeRaw` is the regular close. Read by `sessionAt`.
	 */
	preOpen?: string;
	open?: string;
	afterClose?: string;
	/**
	 * The Night Session's open for the stated day (`pmOpenRaw`), 21:00 ET the
	 * evening before it, in the same form. The calendar rolls to the next
	 * trade date at that minute (10 December 2026, 21:40 ET: `pmOpenRaw`
	 * `2026-12-10T21:00:00` over Friday's hours).
	 */
	nightOpen?: string;
}

/**
 * The last completed regular session's date, `YYYY-MM-DD`, from Nasdaq's
 * market calendar, or `undefined` when it does not say.
 *
 * The calendar is the one read that states this outright, and it kept
 * stating it when the quotes did not: at 21:05 ET on 5 November it read
 * `closeRaw: 2026-11-05T16:00:00` while the batch quote, the quote page and
 * the screener all said Wednesday. The session whose close has passed is the
 * last one; before it closes, the trade date before it is.
 *
 * `now` is the Eastern wall clock as `easternOf` gives it.
 */
export function lastSessionDate(
	cal: MarketCalendar | undefined,
	now: { date: string; minutes: number }
): string | undefined {
	if (!cal) return undefined;
	const close = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(cal.closeRaw ?? '');
	if (close && cal.isBusinessDay !== false) {
		const minutes = Number(close[2]) * 60 + Number(close[3]);
		const passed = close[1] < now.date || (close[1] === now.date && now.minutes >= minutes);
		if (passed) return close[1];
	}
	const previous = dateOf(/\b([A-Z][a-z]{2}) (\d{1,2}), (\d{4})\b/.exec(cal.previousTradeDate ?? ''));
	// A "previous" trade date that is not before a session yet to close is not one.
	if (previous && close && previous >= close[1] && cal.isBusinessDay !== false) return undefined;
	return previous && previous <= now.date ? previous : undefined;
}

/**
 * Whether a capture outside the session holds the last session's closes, so
 * the store may rest on it until the next open.
 *
 * It does not when the join is dated to another session than the calendar's,
 * or when most of the closes it dated are another session's — Nasdaq's quote
 * stack had rolled back a day, and resting on that would show Wednesday all
 * night. Nor when at most half of its names have a move (`moved`, one flag a
 * name): neither the join nor the rows' confirmed previous closes had yet
 * established the last session's move. Then it is read again later, until
 * the quotes catch up. With nothing to compare (no calendar, no dated close)
 * it is taken as it is, as before.
 */
export function captureSettled(
	closeDates: readonly (string | undefined)[],
	last: string | undefined,
	joinDate: string | undefined,
	moved?: readonly boolean[]
): boolean {
	// A capture that left most of its names without a move is not one to rest
	// on: on 6 November 2026 the 16:05 ET capture had a close for every name and
	// a move for none, and the store rested on it for the night.
	if (moved?.length && moved.filter(Boolean).length * 2 <= moved.length) return false;
	if (!last) return true;
	if (joinDate && joinDate !== last) return false;
	const counts = new Map<string, number>();
	for (const d of closeDates) if (d) counts.set(d, (counts.get(d) ?? 0) + 1);
	let best: string | undefined;
	for (const [d, n] of counts) if (best === undefined || n > counts.get(best)!) best = d;
	return best === undefined || best === last;
}

/* ---- The headline's close, confirmed ------------------------------------ */

/** One daily bar, as the historical read answers it. */
export interface DailyClose {
	date: string;
	close: number;
	volume?: number;
}

/** A headline outside the session: the close, its date, and its move where known. */
export interface ClosedHeadline {
	px: number;
	/** `YYYY-MM-DD` of the session `px` closed, where known. */
	date?: string;
	pct?: number;
	change?: number;
	prevClose?: number;
	/** The session's volume, where the daily bar carried it. */
	volume?: number;
}

/**
 * The headline outside the session for one name, from the official record
 * where it has the last session, else from what the quotes held.
 *
 * The daily bars are the exchange's closes as Nasdaq records them — the
 * session's official close, not the last print (MSFT: $535.93 against a
 * 16:00 chart bar of $534.40 on 5 November) — so when they hold a bar dated
 * `last` and the bar before it, that pair *is* the headline: the close and
 * its move from the close before. Otherwise the held figure stands only when
 * it is dated `last`; one dated to another session keeps its price and its
 * date but loses its move, and the header dashes it rather than show a day
 * it does not belong to. With no calendar, the held figure is taken as it is.
 *
 * A held close of the last session with no move takes its move from the
 * name's own quote page (`stated`, its "Closed at" block) — Nasdaq's
 * statement of that session — once the page is dated to the same session and
 * states the same close to the half cent. That is the evening the bars do not
 * hold yet and the store cannot measure: 9 December 2026 at 16:47 ET the
 * daily bars ended on the 8th, the screener read the 8th at AAPL $354.03
 * (not the 8th's $354.05 close, so the join could not be dated), and a store
 * restarted after the close had no session's previous close to vouch for the
 * batch quote's own, so every header read "— —" beside a dated close. The
 * page said $352.50, −1.55. A page dated to another session, or stating
 * another close, gives nothing, and the close keeps no move.
 */
export function confirmClose(
	last: string | undefined,
	daily: readonly DailyClose[] | undefined,
	held: ClosedHeadline | undefined,
	stated?: StatedSession
): ClosedHeadline | undefined {
	if (last && daily?.length) {
		const i = daily.findIndex((b) => b.date === last);
		if (i > 0 && daily[i].close > 0 && daily[i - 1].close > 0) {
			const px = daily[i].close;
			const prev = daily[i - 1].close;
			const volume = daily[i].volume;
			return {
				px,
				date: last,
				pct: (px / prev - 1) * 100,
				change: px - prev,
				prevClose: prev,
				...(volume !== undefined && volume > 0 ? { volume } : {})
			};
		}
	}
	if (!held) return undefined;
	if (!last || held.date === last) return held.pct === undefined ? statedMove(held, stated) ?? held : held;
	return { px: held.px, date: held.date };
}

/** One name's last session as its own quote page states it: `nasdaq.SessionClose`. */
export interface StatedSession {
	/** `YYYY-MM-DD`. */
	date: string;
	px: number;
	change: number;
	pct: number;
}

/**
 * `held`'s move from the quote page's statement of the same session, or
 * `undefined` where the page is not that session's or not that close. The
 * page's percentage is rounded to two places and its change is not, so the
 * percentage is the change over the close before.
 */
function statedMove(held: ClosedHeadline, stated: StatedSession | undefined): ClosedHeadline | undefined {
	if (!stated || held.date === undefined || stated.date !== held.date) return undefined;
	if (!sameClose(held.px, stated.px)) return undefined;
	const prevClose = stated.px - stated.change;
	if (!(prevClose > 0)) return undefined;
	return {
		...held,
		pct: (stated.change / prevClose) * 100,
		change: stated.change,
		prevClose
	};
}
