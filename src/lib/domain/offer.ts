/**
 * The launch offer (#366; `design/plus.md` §5): new accounts get 3 months of
 * Plus free, with no card, while `LAUNCH_OFFER=on`.
 *
 * Everything here is pure — the switch, the sentences, the trial reminder and
 * the corner card's rule — so each decision is a Vitest case rather than a
 * click-through.
 *
 * ## The switch
 *
 * `LAUNCH_OFFER` unset or `off` is off; `on` (trimmed, any case) is on;
 * anything else — `true`, `1`, `yes` — is **logged and off**. The optional
 * `LAUNCH_OFFER_UNTIL` is the offer's last day, a New York calendar date,
 * inclusive; one that is not a real `YYYY-MM-DD` date turns the **whole offer
 * off**, never on with no end: a typo must not run it forever. Evaluated per
 * request against New York's date, so the offer ends at New York midnight
 * without a restart. Billing off, there is no offer whatever the switch says
 * (the server adds that condition; `offerTerms`).
 *
 * ## Where it shows
 *
 * Only through `ApiPlusTerms.offer`: the lock buttons, the sign-up box, the
 * plans page's line and the corner card all read that one field, never an
 * environment variable or a date of their own. Without `until`, no surface
 * says when the offer ends. There are no countdowns.
 *
 * ## The reminder
 *
 * In-app only (no mail: `design/account.md`). From seven days before a
 * no-card trial's `trialEnd`, the account notice and Account › Plan & billing
 * say when it ends and what keeping it costs, at Stripe's own prices. The
 * notice can be dismissed once a day — the reader's day.
 *
 * ## The corner card
 *
 * Bottom-right, non-modal, once per browser: signed out, while the offer
 * runs, after the visitor opens a **second** distinct stock in this browser —
 * by an open in this page's life, so never as a page loads — and never while
 * a lock card is on screen. Once it has been shown, dismissed or followed to
 * a sign-up, it is not shown again in this browser.
 */

import type { ApiPlusTerms, ApiPrice, ApiSubscription } from '$lib/data/api';
import { TRIAL_DAYS } from './billing';
import { easternDate } from './extendedBasis';
import { readerClock } from './format';
import { billingState } from './plan';
import { longDate } from './plusPlans';
import { formatPrice } from './upgrade';

const DAY_MS = 86_400_000;

/* ---- The switch ------------------------------------------------------------ */

export interface OfferEnv {
	LAUNCH_OFFER?: string;
	LAUNCH_OFFER_UNTIL?: string;
}

export interface OfferConfig {
	on: boolean;
	/** The last day, New York, inclusive. Absent: no end date. */
	until?: string;
	/** Why a value set was not honoured — the server logs it once. */
	problem?: string;
}

/** A real calendar date in `YYYY-MM-DD`, or `undefined`. */
export function calendarDate(raw: string): string | undefined {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
	if (!m) return undefined;
	const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
	const at = new Date(Date.UTC(y, mo - 1, d));
	if (at.getUTCFullYear() !== y || at.getUTCMonth() !== mo - 1 || at.getUTCDate() !== d) return undefined;
	return raw;
}

/** The two variables, read. A value that does not parse is off, with the reason. */
export function parseOffer(env: OfferEnv): OfferConfig {
	const flag = (env.LAUNCH_OFFER ?? '').trim();
	const lower = flag.toLowerCase();
	if (flag === '' || lower === 'off') return { on: false };
	if (lower !== 'on') return { on: false, problem: `LAUNCH_OFFER=${flag} is neither on nor off; the offer is off` };

	const rawUntil = (env.LAUNCH_OFFER_UNTIL ?? '').trim();
	if (rawUntil === '') return { on: true };
	const until = calendarDate(rawUntil);
	if (!until) {
		return { on: false, problem: `LAUNCH_OFFER_UNTIL=${rawUntil} is not a YYYY-MM-DD date; the offer is off` };
	}
	return { on: true, until };
}

/** Whether a parsed offer runs at `now`: on, and New York's date on or before `until`. */
export function offerOn(config: OfferConfig, now: number | Date): boolean {
	if (!config.on) return false;
	if (!config.until) return true;
	return easternDate(new Date(now)) <= config.until;
}

/** Whether the launch offer runs, from the environment alone. */
export function offerRunning(env: OfferEnv, now: number | Date): boolean {
	return offerOn(parseOffer(env), now);
}

/** `ApiPlusTerms.offer`: present only while the offer runs and the deployment sells Plus. */
export function offerTerms(config: OfferConfig, billable: boolean, now: number | Date): ApiPlusTerms['offer'] {
	if (!billable || !offerOn(config, now)) return undefined;
	return { trialDays: TRIAL_DAYS, ...(config.until ? { until: config.until } : {}) };
}

/* ---- The sign-up box -------------------------------------------------------- */

/** An instant as a sentence's date on the reader's calendar: `March 9, 2027`. */
export function readerDay(ms: number, timeZone?: string): string | undefined {
	return longDate(readerClock(ms, timeZone).date);
}

export interface SignupOffer {
	title: string;
	text: string;
	/** The submit button's words while the offer runs. */
	button: string;
}

export const SIGNUP_OFFER_BUTTON = 'Create account — start free months';

/**
 * The box at the top of the sign-up form (screen 10), in #366's words. The
 * trial's end is today plus the trial on the reader's calendar — the account
 * page prints Stripe's own `trialEnd` afterwards. No `until`, no last
 * sentence.
 */
export function signupOffer(offer: NonNullable<ApiPlusTerms['offer']>, now: number, timeZone?: string): SignupOffer {
	const end = readerDay(now + offer.trialDays * DAY_MS, timeZone);
	const ends = offer.until ? longDate(offer.until) : undefined;
	const parts = ['No card.'];
	if (end) parts.push(`On ${end} you move to Free, unless you choose a plan.`);
	if (ends) parts.push(`Launch offer ends ${ends}.`);
	return { title: 'Your first 3 months of Plus are free', text: parts.join(' '), button: SIGNUP_OFFER_BUTTON };
}

/* ---- The reminder ----------------------------------------------------------- */

/** How many days before a trial's end the reminder starts. */
export const REMINDER_DAYS = 7;

/**
 * The trial's end, when the reminder is due: a trial (not cancelled, not
 * past due — `billingState`), no card on file, a known `trialEnd` still
 * ahead and at most seven days away. Otherwise `undefined`.
 */
export function trialReminder(
	sub: Pick<ApiSubscription, 'status' | 'cancelAtPeriodEnd' | 'cardOnFile' | 'trialEnd'> | undefined | null,
	now: number
): number | undefined {
	if (!sub || billingState(sub) !== 'trial' || sub.cardOnFile) return undefined;
	const end = sub.trialEnd;
	if (end === undefined || end <= now) return undefined;
	return end - now <= REMINDER_DAYS * DAY_MS ? end : undefined;
}

/**
 * "Your free Plus ends on March 9, 2027. Keep it for $2 a month or $20 a year."
 * The prices are Stripe's (`terms.prices`); without them the second sentence
 * is left out rather than typed.
 */
export function reminderText(trialEnd: number, prices: ApiPlusTerms['prices'], timeZone?: string): string | undefined {
	const day = readerDay(trialEnd, timeZone);
	if (!day) return undefined;
	const first = `Your free Plus ends on ${day}.`;
	if (!prices) return first;
	return `${first} Keep it for ${price(prices.month)} a month or ${price(prices.year)} a year.`;
}

function price(p: ApiPrice): string {
	return formatPrice(p);
}

export const REMINDER_KEY = 'meridian:trial-reminder-dismissed';

/** What a dismissal stores: the reader's date it was dismissed on. */
export function dismissalStamp(now: number, timeZone?: string): string {
	return readerClock(now, timeZone).date;
}

/** Whether the notice was dismissed today, on the reader's calendar; tomorrow it is due again. */
export function dismissedToday(stored: string | null | undefined, now: number, timeZone?: string): boolean {
	return !!stored && stored === dismissalStamp(now, timeZone);
}

/* ---- The corner card -------------------------------------------------------- */

export const CORNER_KEY = 'meridian:offer-corner';

/** What the browser remembers: the stocks it has opened (two are enough), and whether the card is done. */
export interface CornerMemory {
	opened: string[];
	/** Shown, dismissed or followed to a sign-up: never again in this browser. */
	done?: 'shown' | 'dismissed' | 'signed-up';
}

/** The stored memory, read leniently: anything malformed is a browser that has opened nothing. */
export function readCorner(raw: string | null | undefined): CornerMemory {
	if (!raw) return { opened: [] };
	try {
		const v = JSON.parse(raw) as unknown;
		if (!v || typeof v !== 'object') return { opened: [] };
		const { opened, done } = v as { opened?: unknown; done?: unknown };
		const list = Array.isArray(opened) ? opened.filter((s): s is string => typeof s === 'string').slice(0, 2) : [];
		const ok = done === 'shown' || done === 'dismissed' || done === 'signed-up';
		return ok ? { opened: list, done } : { opened: list };
	} catch {
		return { opened: [] };
	}
}

/** The memory after `symbol` is opened: distinct, and no more than two kept. */
export function noteOpened(memory: CornerMemory, symbol: string): CornerMemory {
	if (memory.opened.includes(symbol) || memory.opened.length >= 2) return memory;
	return { ...memory, opened: [...memory.opened, symbol] };
}

export interface CornerInputs {
	/** The session has settled signed out — never while it is still being asked. */
	signedOut: boolean;
	/** `terms.offer` is present. */
	offer: boolean;
	/** Distinct stocks this browser has opened, as remembered. */
	opened: number;
	/** Stocks opened since this page loaded — the one it loaded on does not count. */
	openedSinceLoad: number;
	done: CornerMemory['done'];
	/** A lock card is on screen. */
	lockOnScreen: boolean;
	/**
	 * The card was first shown in this page's life and not closed since. It
	 * then stays (out of the way while a lock is on screen) until closed, a
	 * sign-up or a reload, though `done` already reads `shown`.
	 */
	shownHere?: boolean;
}

/** Whether the corner card is drawn now. */
export function cornerCardDue(i: CornerInputs): boolean {
	if (!i.signedOut || !i.offer || i.lockOnScreen) return false;
	if (i.shownHere) return true;
	return i.done === undefined && i.opened >= 2 && i.openedSinceLoad >= 1;
}
