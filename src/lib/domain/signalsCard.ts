import type { Check } from './checks';
import { MINUS, NONE } from './format';
import { readingTime } from './priceStamp';
import { SITE } from './shareCard';

/**
 * The Signals share card (#294): the eleven checks of one `Read` as a
 * 1600 × 900 image, readable at the 390px X draws it in a phone's feed.
 *
 * The card renders the page's `read.checks` and never runs the checks again,
 * as the Signals tab does not (`SignalsTab.svelte`), so a row's verdict and
 * figure are the tab's. What is here is only how the card words them in the
 * room a 32px row leaves: the line under the ticker, each check's figure in
 * its short form, and the address the card links to.
 */

/** The Signals tab's address for a name: `/terminal/AAPL/signals`, which selects the tab and opens the terminal. */
export function signalsUrl(symbol: string): string {
	return `${SITE}/terminal/${encodeURIComponent(symbol.toUpperCase())}/signals`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface SignalsLineInput {
	/** The company's name; left out when there is none. */
	name: string | undefined;
	/** How many checks the read ran: `read.checks.length`. */
	count: number;
	/** `close` for the last regular close, `live` in the session (`ApiSnapshot.basis`). */
	basis?: 'live' | 'close';
	/** For `close`, the session's date, `YYYY-MM-DD`. */
	closeDate?: string;
	/** When the price was read, epoch ms. */
	at?: number;
	now: number;
	timeZone?: string;
	locale?: string;
}

/**
 * The line under the ticker: "Apple Inc. · 11 checks on the Nov 13 close"
 * outside the session — the session's market date, not the reader's, as the
 * footer's stamp names it (`cardStamp`) — and "Apple Inc. · 11 checks as of
 * 2:32 PM PST" in it, the reading's time on the reader's clock. With neither
 * a date nor a time, the count alone: nothing guessed.
 */
export function signalsLine(input: SignalsLineInput): string {
	const { name, count, basis, closeDate, at, now, timeZone, locale } = input;
	const checks = `${count} ${count === 1 ? 'check' : 'checks'}`;
	let when = '';
	const m = closeDate ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(closeDate) : null;
	if (basis === 'close' && m && Number(m[2]) >= 1 && Number(m[2]) <= 12) {
		when = ` on the ${MONTHS[Number(m[2]) - 1]} ${Number(m[3])} close`;
	} else if (basis !== 'close' && at !== undefined && Number.isFinite(at)) {
		when = ` as of ${readingTime(at, now, { seconds: false, timeZone, locale })}`;
	}
	return [name?.trim() || undefined, `${checks}${when}`].filter(Boolean).join(' · ');
}

/**
 * A check's figure on the card: its own `value`, in a short form only where
 * the check's figure needs a word to be read without the tab's finding line,
 * which the card does not carry (#294):
 *
 * - Earnings, "+3.5%" → "Beat +3.5%" (a negative surprise "Miss −2.1%");
 * - Options, "0.90" → "P/C 0.90";
 * - Insiders, "0 buy · 0 sell" → "0 buys" — the buyers, the side the check
 *   counts as a finding;
 * - Retail, "56%" → "56% bull".
 *
 * Each reads only the figure the check printed, so the card cannot say
 * more than the tab; a figure in a shape these do not recognise is printed
 * as the check gave it. Absent is an em dash.
 */
export function cardFigure(check: Pick<Check, 'name' | 'verdict' | 'value'>): string {
	const { name, value } = check;
	if (check.verdict === 'ABSENT' || value === NONE || !value) return NONE;
	switch (name) {
		case 'Earnings': {
			if (value.startsWith('+')) return `Beat ${value}`;
			if (value.startsWith(MINUS)) return `Miss ${value}`;
			return value;
		}
		case 'Options positioning':
			return /^\d+(\.\d+)?$/.test(value) ? `P/C ${value}` : value;
		case 'Insider activity': {
			const m = /^(\d+) buy · \d+ sell$/.exec(value);
			if (!m) return value;
			return `${m[1]} ${m[1] === '1' ? 'buy' : 'buys'}`;
		}
		case 'Retail sentiment':
			return /^\d+%$/.test(value) ? `${value} bull` : value;
		default:
			return value;
	}
}
