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

export type TapeSession = 'regular' | 'pre' | 'post' | 'closed';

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
	// Its other new word, "Global Trading Session", is sent after the close and
	// says nothing about which session, so it stays unknown.
	if (/^u\.?s\.?\s+trading\s+session$/.test(s)) return 'regular';
	if (/^(market\s)?closed$/.test(s)) return 'closed';
	return undefined;
}

/**
 * The word the top bar prints for the session: Nasdaq's own when `sessionOf`
 * knows it ("Open", "Pre Market", "After Hours", "Closed"), else the short word
 * for the session the tape was measured in.
 *
 * The per-symbol quote began answering "U.S. Trading Session" in the regular
 * session and "Global Trading Session" outside it (8 December 2026) — words
 * that name no session and ran 13px past a 390px bar. Printed as sent they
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
	if (sessionOf(word) && !/trading session/i.test(word)) return word;
	return { regular: 'Open', pre: 'Pre Market', post: 'After Hours', closed: 'Closed' }[known];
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

/**
 * Whether the regular session is on, for the readers that fold the live price
 * in while it is: the tape's own session where it has one (read from the batch
 * quote, whose words have not changed), else Nasdaq's word for it.
 */
export function isRegularSession(status: string | undefined, session: TapeSession | undefined): boolean {
	return (session ?? sessionOf(status)) === 'regular';
}

/** True for the sessions whose moves run from the last close rather than over a day. */
export const isExtended = (session: TapeSession | undefined): boolean =>
	session === 'pre' || session === 'post';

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
