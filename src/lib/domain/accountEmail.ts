/**
 * The words of the email row's change flow and the confirm banner (#328;
 * design/account.md §4), with nothing to render them, so a test can hold them
 * to what the server actually knows.
 *
 * ## Never a date nobody recorded
 *
 * The banner says when a confirmation link was sent only when the account
 * store recorded one (`ApiUser.verifySentAt`). An account that never asked for
 * one is told a link can be sent, not that one was: "We sent a link" over a
 * mail that never left would send the reader to search an inbox for nothing.
 *
 * ## The change answer says nothing about the address
 *
 * `changeSentLine` is the same sentence whether the new address was free or
 * already had an account — the server answers 204 for both, and this line is
 * what the reader sees of that answer. "If that address can receive it" is the
 * honest hedge: a taken address receives nothing.
 */

import { readerClock } from './format';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** How often "Send again" may send: once a minute per account, as the server holds it. */
export const VERIFY_RESEND_MS = 60_000;

/** How long a change link lives, as Identity Platform's does: the "within 24 hours". */
export const CHANGE_LINK_HOURS = 24;

/** "Nov 27", on the reader's calendar; the year only when it is not this one. */
function sentDay(at: number, now: number, timeZone?: string): string {
	const sent = readerClock(at, timeZone).date;
	const today = readerClock(now, timeZone).date;
	const [y, m, d] = sent.split('-').map(Number);
	return `${MONTHS[m - 1]} ${d}${sent.slice(0, 4) === today.slice(0, 4) ? '' : `, ${y}`}`;
}

/**
 * The banner's middle sentence: "We sent a link to ada@desk.com on Nov 27."
 * when the store recorded a send, else "We can send a link to ada@desk.com."
 */
export function verifySentLine(
	email: string,
	sentAt: number | undefined,
	now: number = Date.now(),
	timeZone?: string
): string {
	if (sentAt === undefined || !Number.isFinite(sentAt)) return `We can send a link to ${email}.`;
	return `We sent a link to ${email} on ${sentDay(sentAt, now, timeZone)}.`;
}

/** Step two of the change, the same for a free address and a taken one. */
export function changeSentLine(current: string): string {
	return (
		'If that address can receive it, a link is on its way. ' +
		`Your email stays ${current} until the link is followed, within ${CHANGE_LINK_HOURS} hours.`
	);
}

/**
 * Whether "Send again" should be offered as pressable now, from the last send
 * this page made or the store's record. The server enforces the minute either
 * way (and answers 204 when it refuses); this only keeps the button honest.
 */
export function canResend(sentAt: number | undefined, now: number = Date.now()): boolean {
	return sentAt === undefined || now - sentAt >= VERIFY_RESEND_MS;
}
