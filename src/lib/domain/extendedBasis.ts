/**
 * What an extended-hours print is measured against, and the arithmetic.
 *
 * Nasdaq's own figure — the `+0.3896 (+3.41%)` in the extended-trading row — is
 * not measured from the session that just ended. RIVN's payload on 27 October
 * read `$11.8196 +0.3896 (+3.41%)` beside `Market Close: $11.43`, which is the
 * close of the session *before* the one that had just finished: the whole day's
 * move plus the after-hours move, under a label that says "After hours". So the
 * change is recomputed here from the regular session's close, and Nasdaq's
 * change and percent are not used at all.
 *
 * The basis is always the most recent regular close, and it has to be the right
 * one: a close read from a cache that straddles 16:00, or a post-midnight print
 * paired with the wrong calendar day, would be a plausible number under a label
 * that disagrees with it. So the close carries its date and is used only when
 * that date is the one this print's session follows. When it cannot be shown to
 * be, the change is absent — a dash — never a substitute. The same holds for a
 * print under a third of the close or over three times it (`plausibleMove` in
 * `domain/splits.ts`): that is a split the close was not adjusted for far more
 * often than it is a session, as SNDK's 8:1 read −88% before the open on
 * 20 November 2026.
 *
 * Pure: the clock is an argument.
 */

import { easternInstant } from './intraday';
import { plausibleMove } from './splits';

/**
 * `night` is Nasdaq's Night Session, 21:00–04:00 ET (from 6 December 2026).
 * Its print is measured from the same last regular close as after hours'
 * (`followsPrint`), and Nasdaq's own change is not used for it either
 * (`design/overnight-session.md`, B1).
 */
export type ExtendedSession = 'pre' | 'post' | 'night';

/**
 * The trade date a Night Session minute belongs to, `YYYY-MM-DD`, from the
 * instant's own Eastern date and time: 21:00–24:00 is the next calendar day's
 * night, 00:00–04:00 that day's own. Nothing outside 21:00–04:00.
 *
 * By the stamp alone, never a weekday rule: Sunday 21:30 is Monday's night,
 * and whether a night trades at all is the market calendar's to say
 * (`sessionAt`), not this function's.
 */
export function nightDateOf(at: Date): string | undefined {
	const m = easternMinutes(at);
	const date = easternDate(at);
	if (m < 4 * 60) return date;
	if (m < 21 * 60) return undefined;
	const [y, mo, d] = date.split('-').map(Number);
	const next = new Date(Date.UTC(y, mo - 1, d + 1));
	return next.toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` on the Eastern calendar, which is the one a US session is dated in. */
export function easternDate(now: Date): string {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: 'America/New_York',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(now);
	const part = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
	return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Whether the Eastern calendar day of `now` is a Saturday or a Sunday. */
function easternWeekend(now: Date): boolean {
	const day = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' }).format(now);
	return day === 'Sat' || day === 'Sun';
}

function easternMinutes(now: Date): number {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: 'America/New_York',
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	}).formatToParts(now);
	const num = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
	return (num('hour') % 24) * 60 + num('minute');
}

/**
 * Whether a close dated `closeDate` is the one this print follows.
 *
 * The quote page's last close is always the most recent completed session, so
 * no calendar of sessions is needed — only which side of today it must fall on:
 *
 * - **Post-market from 16:00 ET to midnight on a weekday** follows today's
 *   session, so the close must be dated today. An earlier date is a cache that
 *   straddles 16:00.
 * - **Post-market from 16:00 ET on a Saturday or Sunday** follows no session
 *   today: `currentSession()` still reports `post` then, and the latest close is
 *   Friday's (Thursday's after a Friday holiday), so the close must be dated
 *   strictly before today, as in the small hours.
 * - **Post-market from midnight to 04:00**, when the Eastern date has already
 *   turned over but the evening's print is still the one on screen, and
 *   **pre-market** follow a session strictly before today. Whether that was
 *   yesterday, Friday or the Wednesday before Thanksgiving is the quote page's
 *   business, and weekends and holidays need no special case.
 * - A close dated today during either of those is not the one this print
 *   follows, and a close dated after today is not a close at all.
 *
 * - **The Night Session** follows the same rule as post-market: from 21:00 to
 *   midnight on a weekday, today's close; after midnight, and on Sunday
 *   night (Monday's night, which opens Sunday 21:00), the last close before
 *   today — Friday's.
 *
 * A weekday evening that is a market holiday still dashes: no session closed
 * today, so the latest close is dated before today and is rejected as a
 * straddle. That is acceptable, and fixing it would need a holiday calendar.
 */
function followsPrint(session: ExtendedSession, closeDate: string, now: Date): boolean {
	const today = easternDate(now);
	if (session !== 'pre' && easternMinutes(now) >= 16 * 60 && !easternWeekend(now)) {
		return closeDate === today;
	}
	return closeDate < today;
}

const round = (n: number, places: number): number => {
	const f = 10 ** places;
	// `+ 0` turns a rounded -0 into 0.
	return Math.round(n * f) / f + 0;
};

/** A close's date and price, as the quote page states them. */
export interface BasisClose {
	/** `YYYY-MM-DD`. */
	date: string;
	px: number;
}

/**
 * The change and percent of an extended print from the regular close, or
 * nothing when there is no close, it is not the right session's, or it is not
 * a price. Change to the four places a print is quoted in, percent to two.
 */
export function extendedMove(
	session: ExtendedSession,
	px: number | undefined,
	close: BasisClose | undefined,
	now: Date
): { change?: number; pct?: number } {
	if (px === undefined || !close || !(close.px > 0)) return {};
	if (!followsPrint(session, close.date, now)) return {};
	// A move past `MOVE_BOUND` is a split nobody told us of, more likely than a
	// session: the price stands and the move is a dash (`domain/splits.ts`).
	if (!plausibleMove(px, close.px)) return {};
	return { change: round(px - close.px, 4), pct: round((px / close.px - 1) * 100, 2) };
}

/* ---- The print's own time ------------------------------------------------ */

/**
 * When an extended print traded, epoch ms, from the extended-trading page's
 * trades table — or nothing when it cannot be established.
 *
 * `extended-trading?…&time=0` answers, beside the consolidated last trade, the
 * session's last hundred trades newest first, each `{ time: "16:30:04", price }`
 * on the Eastern clock. The first row *is* the consolidated last trade (ten of
 * ten names on 5 November 2026, price for price), so its time is the print's.
 * It is taken only when that row's price is exactly the print's; any other
 * row is a different trade, and its time would be a time for the wrong price.
 *
 * The table and the print are **about fifteen minutes behind**: at 16:45 ET
 * every name's newest trade was stamped 16:29–16:30. That is also why the
 * print is absent for the first quarter-hour after the close (NVDA's row read
 * `consolidated: null` at 16:05 beside millions of shares of volume) — the
 * delayed table holds no post-market trade yet. Showing the trade's own time is
 * how a reader sees that delay, rather than a fetch time that would hide it.
 *
 * The row carries a time and no date, so the date is the session's:
 *
 * - **post**: the session the print follows, which is the quote page's last
 *   regular close (`closeDate`) — today's in the evening, yesterday's after
 *   midnight, Friday's on a weekend. No close, no date, no time.
 * - **pre**: today's, on a weekday. A weekend pre-market has no session.
 * - **night**: the night's own, by the clock alone (`nightDateOf`) — a time at
 *   or after 21:00 the evening before the night's trade date, one before
 *   04:00 that date — Sunday's evening included, with no weekday rule.
 *   Nasdaq publishes no night table (`design/overnight-session.md`, §2); the
 *   night print is the quote page's, which carries its own dated stamp.
 *
 * And a time later than now is not a trade that has happened: refused.
 */
export function tableTradeTime(
	session: ExtendedSession,
	row: { time?: string; price?: number } | undefined,
	px: number | undefined,
	closeDate: string | undefined,
	now: Date
): number | undefined {
	if (!row || px === undefined || row.price === undefined) return undefined;
	// Exact, not to the cent: prints are quoted to four places, and 181.6971 is
	// a different trade from 181.70.
	if (Math.abs(row.price - px) > 1e-6) return undefined;

	const m = /^\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*$/.exec(row.time ?? '');
	if (!m) return undefined;
	const [hour, minute, second] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
	if (hour > 23 || minute > 59 || second > 59) return undefined;

	const date =
		session === 'post'
			? closeDate && /^\d{4}-\d{2}-\d{2}$/.test(closeDate) ? closeDate : undefined
			: session === 'night'
				? nightRowDate(hour, now)
				: easternWeekend(now) ? undefined : easternDate(now);
	if (!date) return undefined;

	const at = easternInstant(date, hour * 60 + minute) + second * 1000;
	return at <= now.getTime() + 60_000 ? at : undefined;
}

/** The calendar date a night time of day `hour` fell on, in the night `now` is in. */
function nightRowDate(hour: number, now: Date): string | undefined {
	const night = nightDateOf(now);
	if (!night || !(hour >= 21 || hour < 4)) return undefined;
	if (hour < 4) return night;
	const [y, m, d] = night.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}
