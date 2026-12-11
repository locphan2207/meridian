/**
 * Which session the tape's moves were measured in, and how to say so.
 *
 * The screener is priced from Nasdaq's batch quote, and that quote follows the
 * extended sessions: before the open and after the close its move is measured
 * from the last regular close, not over a trading day. That is the same figure
 * the terminal's own quote shows at those hours, so it is not wrong — but a
 * column captioned "today's move" at six in the morning is describing a day
 * that has not started. `sessionTag` and `moveBasis` say what it is instead.
 *
 * The map is coloured by the last regular session at every hour, so it needs
 * the other question answered — which close — and `closeTag` and `closeBasis`
 * answer it.
 *
 * The session is read from the rows the moves came from, not from a clock and
 * not from the benchmark's quote, because it is a fact about how *those*
 * figures were measured. A clock would be wrong on every market holiday.
 */

import { monthDay } from './format';

/**
 * `night` is Nasdaq's Night Session, 21:00–04:00 ET from Sunday 6 December
 * 2026. It is read as a session outside the regular one, as `post` is: its
 * prices are measured from the last regular close, and nothing here shows them
 * as a headline (`design/overnight-session.md`, Part A).
 */
export type TapeSession = 'regular' | 'pre' | 'post' | 'night' | 'closed';

/**
 * Nasdaq's word for a session as one of ours, or nothing for a word it has not
 * used before.
 *
 * The batch quote says "Pre Market" and "Market Closed"; the per-symbol quote
 * says "Pre-Market", "Open" and "Closed". Both vocabularies are read, and an
 * unknown word is left unknown rather than guessed, so the caption falls back
 * to the plain day's move it said before any of this existed.
 */
export function sessionOf(status: string | undefined): TapeSession | undefined {
	const s = (status ?? '').trim().toLowerCase();
	if (/^pre[\s-]?market$/.test(s)) return 'pre';
	if (/^(after[\s-]?hours|post[\s-]?market)$/.test(s)) return 'post';
	if (/^(market\s)?open$/.test(s)) return 'regular';
	// The per-symbol quote's word for the regular session since 8 December 2026.
	// Its other new word, "Global Trading Session", is sent in the pre-market
	// (09:12 ET, 9 December) and in the Night Session alike, so it says nothing
	// about which session and stays unknown.
	if (/^u\.?s\.?\s+trading\s+session$/.test(s)) return 'regular';
	// The Night Session, 21:00–04:00 ET (from 6 December 2026): the batch
	// quote's and the calendar's "PRE_MID_GT" before midnight and
	// "POST_MID_GT" after it (probed 10–11 December 2026, 21:40 and 01:30 ET).
	if (/^(pre|post)_mid_gt$/.test(s)) return 'night';
	if (/^(market\s)?closed$/.test(s)) return 'closed';
	return undefined;
}

/**
 * The word the top bar prints for the session: Nasdaq's own when `sessionOf`
 * reads it as `session` ("Open", "Pre Market", "After Hours", "Closed"), else
 * the short word for `session` — the session now (`sessionNow`).
 *
 * The per-symbol quote began answering "U.S. Trading Session" in the regular
 * session and "Global Trading Session" outside it (8 December 2026) — words
 * that name no session and ran 13px past a 390px bar, as the calendar's
 * "PRE_MID_GT" in the Night Session would. Printed as sent they
 * overflowed the row, so an unrecognised word gives way to the same short word
 * the exchange sends for that session. With neither a known word nor a known
 * session, a word that names no session or is too long for the bar prints
 * `UNKNOWN_SESSION_WORD`, which claims nothing; a short unrecognised word
 * ("Halted") is still printed as sent.
 */
export const UNKNOWN_SESSION_WORD = 'Market';
const LONGEST_WORD = 14;

export function sessionWord(status: string | undefined, session: TapeSession | undefined): string {
	const word = (status ?? '').trim();
	const known = session ?? sessionOf(word);
	if (!known) {
		if (!word) return '';
		return word.length > LONGEST_WORD || /trading session/i.test(word) ? UNKNOWN_SESSION_WORD : word;
	}
	// Nasdaq's word as sent only where it names the same session: the quote it
	// comes from is held minutes, and the session it names can be over.
	if (sessionOf(word) === known && !/trading session|_mid_gt/i.test(word)) return word;
	// "Overnight" for the Night Session is an interim word, the length of
	// "After Hours"; the final one is the owner's (design/overnight-session.md, decision 2).
	return { regular: 'Open', pre: 'Pre Market', post: 'After Hours', night: 'Overnight', closed: 'Closed' }[known];
}

/**
 * The session Nasdaq's market calendar states: its indicator where `sessionOf`
 * reads it, else "closed" on a day it says is not a business day (weekends and
 * holidays). Nothing when it says neither — never a guess from the clock.
 */
export function sessionFromCalendar(
	c: { indicator?: string; isBusinessDay?: boolean } | null | undefined
): TapeSession | undefined {
	return sessionOf(c?.indicator) ?? (c?.isBusinessDay === false ? 'closed' : undefined);
}

const pad = (n: number) => String(n).padStart(2, '0');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * A time on Nasdaq's market calendar as `YYYY-MM-DDTHH:MM`, Eastern wall
 * clock, from either of its spellings — `"2026-12-09T09:30:00"` or
 * `"Dec 9, 2026 04:00 AM ET"`. Nothing for anything else.
 */
export function calendarWall(raw: string | undefined): string | undefined {
	const iso = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(raw ?? '');
	if (iso) return `${iso[1]}T${iso[2]}:${iso[3]}`;
	const us = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4}) (\d{1,2}):(\d{2}) (AM|PM)\b/.exec((raw ?? '').trim());
	const month = us ? MONTHS.indexOf(us[1]) + 1 : 0;
	if (!us || !month) return undefined;
	const hour = (Number(us[4]) % 12) + (us[6] === 'PM' ? 12 : 0);
	return `${us[3]}-${pad(month)}-${pad(Number(us[2]))}T${pad(hour)}:${us[5]}`;
}

/** The calendar fields `sessionAt` reads: `MarketCalendar`'s, in `calendarWall`'s form or raw. */
export interface CalendarDay {
	indicator?: string;
	isBusinessDay?: boolean;
	preOpen?: string;
	open?: string;
	closeRaw?: string;
	afterClose?: string;
	/** The Night Session's open, the evening before the stated day (`pmOpenRaw`). */
	nightOpen?: string;
}

/**
 * The session now, by Nasdaq's market calendar: the session its stated hours
 * put `now` in, else its indicator (`sessionFromCalendar`).
 *
 * The hours come first because they are compared with the moment of asking,
 * where the indicator is as old as the calendar's five-minute hold — at 09:31
 * the held indicator can still say "Pre Market". They are the calendar's own
 * statement for the day, an early close included, not a clock's guess: a day
 * it says is no business day is closed whatever its hours, and hours that
 * cannot place `now` — a day already over, read on another date — say nothing,
 * so the indicator decides.
 *
 * - the Night Session's open (`nightOpen`, 21:00 the evening before) to the
 *   pre-market open: `night`;
 * - pre-market open to the open: `pre`;
 * - open to close: `regular`;
 * - close to the after-hours close: `post`;
 * - earlier the same day or the evening before, or later the same day: `closed`
 *   — the 20:00–21:00 pause included, which the calendar answers before it
 *   rolls to the next day at 21:00.
 *
 * The night is read from the calendar's own `nightOpen` before its
 * `isBusinessDay`, so a night is never inferred from a weekday rule: a
 * calendar that states none, or states one that is not the evening before its
 * pre-market, has no night (`design/overnight-session.md`, A4 and B6).
 */
export function sessionAt(
	c: CalendarDay | null | undefined,
	now: { date: string; minutes: number }
): TapeSession | undefined {
	if (!c) return undefined;
	const [preOpen, open, close, afterClose, nightOpen] = [c.preOpen, c.open, c.closeRaw, c.afterClose, c.nightOpen].map(
		calendarWall
	);
	const at = `${now.date}T${pad(Math.floor(now.minutes / 60))}:${pad(now.minutes % 60)}`;
	if (
		nightOpen &&
		preOpen &&
		nightOpen < preOpen &&
		nightOpen.slice(0, 10) === previousDate(preOpen.slice(0, 10)) &&
		at >= nightOpen &&
		at < preOpen
	) {
		return 'night';
	}
	if (c.isBusinessDay === false) return 'closed';
	if (
		preOpen &&
		open &&
		close &&
		afterClose &&
		preOpen <= open &&
		open <= close &&
		close <= afterClose
	) {
		if (at >= preOpen && at < open) return 'pre';
		if (at >= open && at < close) return 'regular';
		if (at >= close && at < afterClose) return 'post';
		const day = open.slice(0, 10);
		// Before the day's pre-market — that morning, or the evening before,
		// once the calendar has rolled to the next day — or after its close.
		if (at < preOpen && (now.date === day || now.date === previousDate(day))) return 'closed';
		if (at >= afterClose && now.date === afterClose.slice(0, 10)) return 'closed';
	}
	return sessionFromCalendar(c);
}

/** `YYYY-MM-DD` the day before, by the calendar alone. */
function previousDate(date: string): string {
	const [y, m, d] = date.split('-').map(Number);
	const t = new Date(Date.UTC(y, m - 1, d - 1));
	return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/**
 * The session the top bar names: the session now, not the session the tape's
 * prices were read in (`ApiOverview.session`).
 *
 * Outside the regular session the price store captures the close once and
 * rests until the next morning's window (`nextDue` in `priceStore.ts`), so its
 * rows still say `post` at 09:12 the next day and all weekend — true of how
 * those prices were measured, false of the moment. The calendar is asked
 * first (`sessionAt`). Without it, the store's `regular` alone is believed,
 * because in the session the store sweeps every 20 seconds and its answer is
 * current; its other answers can be a night old, and give nothing — the bar
 * then falls back to Nasdaq's own word, or claims nothing (`sessionWord`).
 */
export function sessionNow(
	calendar: TapeSession | undefined,
	stored: TapeSession | undefined
): TapeSession | undefined {
	return calendar ?? (stored === 'regular' ? 'regular' : undefined);
}

/**
 * Whether the regular session is on, for the readers that fold the live price
 * in while it is: the tape's own session where it has one (read from the batch
 * quote, whose words have not changed), else Nasdaq's word for it.
 */
export function isRegularSession(status: string | undefined, session: TapeSession | undefined): boolean {
	return (session ?? sessionOf(status)) === 'regular';
}

/**
 * True for the sessions whose moves run from the last close rather than over a
 * day — the Night Session's among them, so every reader that treats `post` as
 * outside the session treats `night` the same.
 */
export const isExtended = (session: TapeSession | undefined): boolean =>
	session === 'pre' || session === 'post' || session === 'night';

/**
 * The session most of the rows were measured in.
 *
 * Not simply the first row's: the server caches its quote batches separately,
 * so for a few minutes either side of the open or the close a snapshot holds
 * batches from both sessions. The caption describes the tape, and the tape is
 * whatever most of it says.
 */
export function prevailing(sessions: (TapeSession | undefined)[]): TapeSession | undefined {
	const counts = new Map<TapeSession, number>();
	for (const s of sessions) if (s) counts.set(s, (counts.get(s) ?? 0) + 1);

	let best: TapeSession | undefined;
	for (const [s, n] of counts) if (best === undefined || n > counts.get(best)!) best = s;
	return best;
}

/**
 * A short tag for a view's eyebrow, or nothing during the session itself —
 * when a move is a day's move, which is what every caption already assumes.
 */
export function sessionTag(session: TapeSession | undefined): string | undefined {
	if (session === 'pre') return 'Pre-market';
	if (session === 'post') return 'After hours';
	if (session === 'night') return 'Overnight';
	if (session === 'closed') return 'Market closed';
	return undefined;
}

/**
 * What the moves are, as the end of a caption that begins "colour by".
 *
 * Outside the session a name that has not traded since the close is drawn
 * flat, and the caption says so: forty or fifty grey tiles at six in the
 * morning are names nobody has traded yet, not names that traded flat.
 */
export function moveBasis(session: TapeSession | undefined): string {
	if (isExtended(session)) {
		return 'the move since the last close, flat where nothing has traded since';
	}
	if (session === 'closed') return "the last session's move";
	return "today's move";
}

/* ---- The map: the last regular session, at every hour -------------------- */

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * `2026-10-20` -> `Tue Oct 20`. Split rather than parsed, as `monthDay` is,
 * and the weekday taken in UTC so it is the date's own and not the reader's.
 */
export function sessionDay(isoDate: string): string | undefined {
	const [y, m, d] = isoDate.split('-').map(Number);
	if (!y || !m || !d || m < 1 || m > 12) return undefined;
	return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${monthDay(isoDate)}`;
}

/**
 * The map's tag: which session its colours are, or nothing during the
 * session, when they are today's and every caption already assumes so.
 *
 * The map shows the last regular session's move at every hour, so outside the
 * session the tag names that session's close — "Tue Oct 20 close" — rather
 * than the session the clock is in. "Pre-market" over a map coloured by
 * yesterday would describe a figure that is not on it.
 */
export function closeTag(session: TapeSession | undefined, lastSession: string | undefined): string | undefined {
	if (session === 'regular') return undefined;
	const day = lastSession && sessionDay(lastSession);
	if (day) return `${day} close`;
	return session ? 'Last close' : undefined;
}

/** The map's colours, as the end of a caption that begins "colour by". */
export function closeBasis(session: TapeSession | undefined, lastSession: string | undefined): string {
	if (session === 'regular') return "today's move";
	const day = lastSession && sessionDay(lastSession);
	return day ? `the ${day} session's move` : "the last session's move";
}
