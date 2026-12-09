/**
 * The upgrade sheet and the return from Stripe, as words and decisions (#364;
 * `design/plus.md` §4, canvas screens 2, 3 and 9).
 *
 * Everything the sheet, the welcome page and the closed-checkout toast decide
 * that is not drawing is here, so it can be tested without a browser:
 *
 * - **What was tried.** The sheet names the lock that was pressed — "Earnings
 *   is part of Plus", and with a name open, "You opened NVDA's Earnings tab:
 *   …" — and lists the other five things Plus opens. Opened from the plans
 *   page rather than a lock, it names all six.
 * - **The prices are Stripe's.** `ApiPlusTerms.prices` is read from Stripe's
 *   own price objects (#358); nothing here holds a figure. "Two months free"
 *   is computed from the two prices, so a price change cannot leave the label
 *   saying something the prices do not. Without prices there is no figure on
 *   screen and no button that names one.
 * - **Where the reader comes back to.** `returnTo` is the page the sheet opened
 *   on. The drawer's tab is view state, not a route (`terminal.tab`), and the
 *   server keeps `returnTo` to the app's own routes (`returnPath` in
 *   `billing.ts`), which name only the tabs that have one — Earnings and
 *   Signals. So the path carries the tab where a route exists, and the tab
 *   itself is kept in the browser for the round trip (`PendingReturn`), which
 *   is what puts a reader back on Ownership or Notes too.
 * - **Nothing grants on `success_url`.** The welcome page asks `/api/me` until
 *   the subscription the signed webhook wrote entitles (`planOf`), and after a
 *   minute says Stripe has not confirmed yet while it keeps asking.
 */

import type { ApiPrice, ApiSubscription, PlusFeature } from '$lib/data/api';
import { PLUS_FEATURES } from '$lib/data/api';
import { DEFAULT_RETURN, isBillingInterval, planOf, returnPath, type BillingInterval } from './billing';

/** Why the sheet was opened: the feature whose lock was pressed, or the plans in general. */
export type SheetIntent = PlusFeature | 'plans';

/* ---- What was tried ------------------------------------------------------ */

/** A feature's name in a heading: "{name} is part of Plus". */
export const FEATURE_NAMES: Record<PlusFeature, string> = {
	earnings: 'Earnings',
	ownership: 'Ownership',
	macro: 'Macro',
	congress: 'Congress',
	notes: 'Notes',
	lists: 'Ten watchlists'
};

/** A feature as a line in "Plus also opens" (canvas screen 2). */
export const FEATURE_ITEMS: Record<PlusFeature, string> = {
	earnings: 'Earnings',
	ownership: 'Ownership',
	macro: 'Macro',
	congress: 'Congress',
	notes: 'Notes on every name',
	lists: 'Ten watchlists'
};

/** What the drawer tab holding a feature is called, for "You opened NVDA's … tab". */
const FEATURE_TABS: Partial<Record<PlusFeature, string>> = {
	earnings: 'Earnings',
	ownership: 'Ownership',
	notes: 'Notes'
};

/** What the feature shows, after the colon. */
const FEATURE_LINES: Record<PlusFeature, string> = {
	earnings: 'how the tape took its last four prints, and its filed income statement.',
	ownership: 'the whole 13F register and its changes, the insider counters and every Form 4.',
	macro: "the Committee's meetings, its median path, the releases, the curve, EFFR and SOFR.",
	congress: "every window of House trades, each member's page and the holdings they filed.",
	notes: 'up to 100 notes a name, each kept with the price it was written at.',
	lists: 'Free keeps two watchlists; Plus keeps ten, fifty names each.'
};

export interface SheetWords {
	heading: string;
	line: string;
}

/**
 * The sheet's heading and line for what was pressed. A drawer tab names the
 * open symbol ("You opened NVDA's Earnings tab: …"); the rest name the view.
 */
export function sheetWords(intent: SheetIntent, symbol?: string): SheetWords {
	if (intent === 'plans') {
		return {
			heading: 'Meridian Plus',
			line: 'Six things on top of everything Meridian already shows, for one price.'
		};
	}
	const heading = intent === 'lists' ? 'Ten watchlists are part of Plus' : `${FEATURE_NAMES[intent]} is part of Plus`;
	const tab = FEATURE_TABS[intent];
	if (tab && symbol) return { heading, line: `You opened ${symbol}'s ${tab} tab: ${FEATURE_LINES[intent]}` };
	if (intent === 'lists') return { heading, line: FEATURE_LINES.lists };
	return { heading, line: `${FEATURE_NAMES[intent]}: ${FEATURE_LINES[intent]}` };
}

/** "Plus also opens": the five that were not pressed, or all six from the plans page. */
export function alsoOpens(intent: SheetIntent): string[] {
	return PLUS_FEATURES.filter((f) => f !== intent).map((f) => FEATURE_ITEMS[f]);
}

/** The phone sheet's one line in place of the list: "Along with Ownership, Macro, Congress, Notes and ten watchlists." */
export function alsoSentence(intent: SheetIntent): string {
	const names = PLUS_FEATURES.filter((f) => f !== intent).map((f) =>
		f === 'lists' ? 'ten watchlists' : FEATURE_NAMES[f]
	);
	const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
	return intent === 'plans' ? `${list}.` : `Along with ${list}.`;
}

/* ---- The prices ---------------------------------------------------------- */

/** "$2", "$20", "$2.50" — whole amounts without cents, in the price's own currency. */
export function formatPrice(price: ApiPrice): string {
	const currency = price.currency.toUpperCase();
	try {
		// Stripe's minor units: cents for USD, whole yen for JPY — the currency says how many places.
		const digits = new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions()
			.maximumFractionDigits ?? 2;
		const major = price.amount / 10 ** digits;
		return new Intl.NumberFormat('en-US', {
			style: 'currency',
			currency,
			minimumFractionDigits: Number.isInteger(major) ? 0 : digits,
			maximumFractionDigits: digits
		}).format(major);
	} catch {
		// A currency code Intl does not know: the figure and the code, never a guess at a symbol.
		const major = price.amount / 100;
		return `${major.toFixed(Number.isInteger(major) ? 0 : 2)} ${currency}`;
	}
}

const COUNT_WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven'];

/**
 * "Two months free": how many whole months a year at the yearly price saves
 * against twelve at the monthly, from the two prices. Nothing when the
 * currencies differ, the year saves less than a month, or the saving is not a
 * whole number of months — the label is only ever a sum someone can check.
 */
export function yearlySaving(prices: { month: ApiPrice; year: ApiPrice }): string | undefined {
	const { month, year } = prices;
	if (month.currency.toLowerCase() !== year.currency.toLowerCase() || month.amount <= 0) return undefined;
	// Whole months only: a saving of a month and a half is not "One month free",
	// and is left unsaid rather than rounded.
	const months = (12 * month.amount - year.amount) / month.amount;
	if (!Number.isInteger(months) || months < 1 || months > 11) return undefined;
	return `${COUNT_WORDS[months]} month${months === 1 ? '' : 's'} free`;
}

/** "$2 / mo", "$20 / yr" — the radio's figure. */
export function perPeriod(price: ApiPrice, interval: BillingInterval): string {
	return `${formatPrice(price)} / ${interval === 'month' ? 'mo' : 'yr'}`;
}

/** "Continue to Stripe — $2 a month"; without a price, the plain words. */
export function continueLabel(interval: BillingInterval, price: ApiPrice | undefined): string {
	return price ? `Continue to Stripe — ${formatPrice(price)} a ${interval}` : 'Continue to Stripe';
}

/** "You'll pay $2 a month on Stripe's checkout page." — hand-off A. */
export function handoffLine(interval: BillingInterval, price: ApiPrice | undefined): string {
	const what = price ? `${formatPrice(price)} a ${interval}` : `for Plus ${interval === 'month' ? 'monthly' : 'yearly'}`;
	return `You'll pay ${what} on Stripe's checkout page. Meridian never sees the card.`;
}

/* ---- Where the reader comes back to -------------------------------------- */

/** The drawer tabs that are routes (`routes/(app)/terminal/[symbol]/…`). */
const TAB_ROUTES = new Set(['earnings', 'signals']);

/**
 * The `returnTo` the sheet sends: the page it opened on, with the drawer's
 * tab as a path where the tab has a route. Reduced by the same `returnPath`
 * the server applies, so the client never sends a path the server rewrites.
 */
export function returnTarget(pathname: string, tab?: string): string {
	const base = returnPath(pathname);
	if (tab && TAB_ROUTES.has(tab) && /^\/terminal\/[^/]+$/.test(base)) return returnPath(`${base}/${tab}`);
	return base;
}

/**
 * The page a sheet or a lock was opened on, as `returnTarget` keeps it: on
 * the terminal, the open name and its drawer tab (the route may carry no
 * symbol); anywhere else, the path.
 */
export function returnFrom(pathname: string, symbol: string, tab?: string): string {
	const onTerminal = pathname === '/terminal' || pathname.startsWith('/terminal/');
	return onTerminal ? returnTarget(`/terminal/${symbol}`, tab) : returnTarget(pathname);
}

/**
 * Kept in `sessionStorage` while the reader is on Stripe's page, so the
 * return can reopen the tab the sheet was opened on — a tab without a route
 * (Ownership, Notes) included. Thirty minutes, then it is stale.
 */
export interface PendingReturn {
	path: string;
	tab?: string;
	at: number;
}

export const PENDING_RETURN_KEY = 'meridian.plusReturn';
const PENDING_TTL_MS = 30 * 60_000;

/** A stored pending return, if it is well-formed, fresh, and for `path`. */
export function pendingFor(raw: string | null, path: string, now: number): PendingReturn | undefined {
	if (!raw) return undefined;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return undefined;
	}
	if (!parsed || typeof parsed !== 'object') return undefined;
	const p = parsed as Record<string, unknown>;
	if (typeof p.path !== 'string' || typeof p.at !== 'number') return undefined;
	if (p.tab !== undefined && typeof p.tab !== 'string') return undefined;
	if (now - p.at > PENDING_TTL_MS || p.at > now) return undefined;
	if (stripTab(p.path) !== stripTab(path)) return undefined;
	return { path: p.path, tab: p.tab as string | undefined, at: p.at };
}

/** `/terminal/NVDA/earnings` and `/terminal/NVDA` are the same page for matching. */
function stripTab(path: string): string {
	const m = /^(\/terminal\/[^/]+)\/[^/]+$/.exec(path);
	return m ? m[1] : path;
}

/** The drawer's tabs as a reader names them. */
const TAB_LABELS: Record<string, string> = {
	overview: 'Overview',
	signals: 'Signals',
	news: 'News',
	chain: 'Option Chain',
	earnings: 'Earnings',
	ownership: 'Ownership',
	notes: 'Notes'
};

const VIEW_LABELS: Record<string, string> = {
	terminal: 'the terminal',
	macro: 'Macro',
	politicians: 'Congress',
	plus: 'the plans',
	account: 'your account',
	map: 'the map',
	screener: 'the screener'
};

/**
 * "NVDA · Earnings", "Macro", "Congress" — what "Back to …" names, from the
 * returned path and the tab kept for it.
 */
export function returnLabel(path: string, tab?: string): string {
	const segments = path.split('/').filter(Boolean);
	const [head, second, third] = segments;
	if (head === 'terminal' && second) {
		const t = third ?? tab;
		const label = t ? TAB_LABELS[t] : undefined;
		return label ? `${second} · ${label}` : second;
	}
	if (head === 'politicians' && second) return 'the member page';
	return VIEW_LABELS[head ?? ''] ?? VIEW_LABELS.terminal;
}

/* ---- Sign-up, then checkout ---------------------------------------------- */

export interface Continuation {
	interval: BillingInterval;
	returnTo: string;
}

/** `/signup?plus=month&return=…` — sign up, then checkout opens with the chosen period. */
export function accountHref(mode: 'signup' | 'signin', c: Continuation): string {
	const q = new URLSearchParams({ plus: c.interval, return: returnPath(c.returnTo) });
	return `/${mode}?${q}`;
}

/** The continuation a sign-up or sign-in page was opened with, if any. */
export function continuationOf(params: URLSearchParams): Continuation | undefined {
	const interval = params.get('plus');
	if (!isBillingInterval(interval)) return undefined;
	return { interval, returnTo: returnPath(params.get('return') ?? DEFAULT_RETURN) };
}

/* ---- The welcome page ---------------------------------------------------- */

/** C · waiting, D · confirmed, F · late (still asking). */
export type WelcomeState = 'waiting' | 'confirmed' | 'late';

/** After this long without the webhook, F. "About a minute" (#364). */
export const LATE_AFTER_MS = 60_000;
/** After this long the page stops asking; F stays, and a refresh asks again. */
export const GIVE_UP_AFTER_MS = 15 * 60_000;

export function welcomeState(subscription: ApiSubscription | undefined, elapsedMs: number): WelcomeState {
	if (planOf(subscription) === 'plus') return 'confirmed';
	return elapsedMs >= LATE_AFTER_MS ? 'late' : 'waiting';
}

/**
 * How long to wait before asking `/api/me` again: one second, then every two
 * (design §4), then — once Stripe is late — every ten, and nothing after
 * `GIVE_UP_AFTER_MS`. Bounded both ways: a webhook that lands is seen within
 * two seconds, and a tab left open overnight does not ask all night.
 */
export function nextPollDelay(attempt: number, elapsedMs: number): number | undefined {
	if (elapsedMs >= GIVE_UP_AFTER_MS) return undefined;
	if (attempt === 0) return 1_000;
	return elapsedMs >= LATE_AFTER_MS ? 10_000 : 2_000;
}

/**
 * "Renews on Jan 9, 2027." — from the subscription Stripe confirmed. A trial
 * names its end; a cancelled one names when it stops; no date, no sentence.
 */
export function renewalLine(subscription: ApiSubscription | undefined, locale?: string): string | undefined {
	if (!subscription) return undefined;
	const date = (ms: number) =>
		new Date(ms).toLocaleDateString(locale ?? 'en-US', { month: 'short', day: 'numeric', year: 'numeric' });
	if (subscription.status === 'trialing' && subscription.trialEnd) return `Your trial runs to ${date(subscription.trialEnd)}.`;
	if (!subscription.currentPeriodEnd) return undefined;
	return subscription.cancelAtPeriodEnd
		? `Plus runs to ${date(subscription.currentPeriodEnd)} and does not renew.`
		: `Renews on ${date(subscription.currentPeriodEnd)}.`;
}

/** The `return` a welcome URL carries, reduced to an app route. */
export function welcomeReturn(params: URLSearchParams): string {
	return returnPath(params.get('return') ?? DEFAULT_RETURN);
}

/* ---- The closed checkout ------------------------------------------------- */

export const CHECKOUT_CLOSED = 'Checkout closed. Nothing was charged.';

/** Whether a URL is the cancel_url's return, and the URL without the marker. */
export function closedCheckout(url: URL): URL | undefined {
	if (url.searchParams.get('checkout') !== 'closed') return undefined;
	const rest = new URL(url);
	rest.searchParams.delete('checkout');
	return rest;
}
