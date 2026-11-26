/**
 * The headline price and the day's move, locked to the regular session, for a
 * name priced by one Nasdaq quote-page read.
 *
 * Most names are priced by the server's price store, whose `headline`
 * (`priceStore.ts`) makes the same lock. This is the other path: a name the
 * store does not hold yet — just promoted, or a fund outside the roster —
 * read once from Nasdaq's quote page while the store picks it up. No other price source.
 *
 * The lesson both paths keep is INTC's. On Saturday 31 October 2026 a delayed
 * quote answered INTC at 64.89 — Friday's last after-hours trade — beside a
 * previous close of 65.76, which was Friday's *regular* close: that feed rolls
 * over at 16:00 rather than at the next open. Taken as it came, the header read
 * `64.89 −0.87 (−1.32%) … PREV 65.76`, the after-hours move under the day's
 * label, and the session that had just closed — 92.07 to 65.76, −28.58% — was
 * nowhere on screen. An extended print is never the headline.
 *
 * So the headline is the regular session's at every hour, as the map's colours
 * are (`lastSession.ts`):
 *
 * - **During the session** it is the live quote against the previous close, as
 *   it always was.
 * - **Before the open, after the close, overnight, on weekends and holidays**
 *   it is the last regular close against the regular close before it. Both come
 *   from Nasdaq's quote page, which publishes the last session outright
 *   ("Closed at Oct 30, 2026 4:00 PM ET", $65.76, −26.31, −28.58%) — the
 *   source that states the fact, not the one that reports a trade since. The
 *   extended print stays beside it as its own line, measured from that same
 *   close (`extendedBasis.ts`).
 *
 * When the session cannot be read, or the last close cannot be established
 * outside it, the price is the last trade and the move is absent — a dash —
 * never an extended print under a label it does not fit.
 *
 * Pure: the session and the close are arguments, and so is the clock.
 */

import type { TapeSession } from './session';

/** The live quote: the last trade and the close it is measured from. */
export interface LivePrice {
	px: number;
	prevClose?: number;
}

/** The last completed regular session, as Nasdaq's quote page states it. */
export interface RegularClose {
	/** `YYYY-MM-DD`. */
	date: string;
	px: number;
	change: number;
	pct: number;
}

/** The headline: a price, and its move over the regular session it belongs to. */
export interface DayMove {
	px: number;
	/** Percent, against `prevClose`. Absent when that session cannot be established. */
	pct?: number;
	prevClose?: number;
	/** Whether `px` is the regular session's close rather than a live price. */
	closed: boolean;
}

const round = (n: number, places: number): number => {
	const f = 10 ** places;
	return Math.round(n * f) / f + 0;
};

const positive = (n: number | undefined): n is number =>
	typeof n === 'number' && Number.isFinite(n) && n > 0;

/**
 * The session to lock to when Nasdaq's market status could not be read: the
 * clock's regular hours on a weekday, and nothing otherwise.
 *
 * Only a fallback. It cannot see a holiday, so outside a weekday's regular
 * hours it answers nothing rather than a guess, and the move goes absent until
 * the status reads again. Inside them it answers `regular`, so a Nasdaq
 * status read that fails during the session does not take the move with it.
 */
export function clockSession(now: Date): TapeSession | undefined {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: 'America/New_York',
		weekday: 'short',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	}).formatToParts(now);
	const part = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
	if (part('weekday') === 'Sat' || part('weekday') === 'Sun') return undefined;
	const minutes = (Number(part('hour')) % 24) * 60 + Number(part('minute'));
	return minutes >= 9 * 60 + 30 && minutes < 16 * 60 ? 'regular' : undefined;
}

/**
 * The headline price and day move for one name.
 *
 * `session` is Nasdaq's word for now, as `sessionOf` reads it. `close` is the
 * last completed session, which Nasdaq's quote page carries only outside the
 * session — `undefined` during it, or when that read failed.
 */
export function dayMove(
	session: TapeSession | undefined,
	live: LivePrice,
	close: RegularClose | undefined
): DayMove {
	if (session === 'regular') {
		const prev = positive(live.prevClose) ? live.prevClose : undefined;
		return {
			px: live.px,
			pct: prev === undefined ? undefined : ((live.px - prev) / prev) * 100,
			prevClose: prev,
			closed: false
		};
	}

	if (session !== undefined && close && positive(close.px)) {
		const prev = round(close.px - close.change, 4);
		if (positive(prev)) return { px: close.px, pct: close.pct, prevClose: prev, closed: true };
	}

	// Outside the session, or not knowing whether it is, with no close to lock
	// to: the last trade is still a price, but no move can be put beside it.
	return { px: live.px, closed: false };
}
