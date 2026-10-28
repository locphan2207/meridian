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
 * be, the change is absent — a dash — never a substitute.
 *
 * Pure: the clock is an argument.
 */

export type ExtendedSession = 'pre' | 'post';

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
 * A weekday evening that is a market holiday still dashes: no session closed
 * today, so the latest close is dated before today and is rejected as a
 * straddle. That is acceptable, and fixing it would need a holiday calendar.
 */
function followsPrint(session: ExtendedSession, closeDate: string, now: Date): boolean {
	const today = easternDate(now);
	if (session === 'post' && easternMinutes(now) >= 16 * 60 && !easternWeekend(now)) {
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
	return { change: round(px - close.px, 4), pct: round((px / close.px - 1) * 100, 2) };
}
