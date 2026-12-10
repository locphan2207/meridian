/**
 * The owner's preview of Meridian Plus without Stripe, as pure functions.
 *
 * Production has no Stripe keys, so billing is off: nothing is gated and every
 * Plus screen is hidden from everyone. The owner asked to see Plus working there
 * before setting Stripe up, as an **owner-only preview** (December 2026):
 *
 * - `PLUS_PREVIEW` names the accounts, as a comma-separated list of email
 *   addresses. A signed-in session matches only when its account's address is
 *   listed (case-insensitively) **and verified** — an address anyone can sign
 *   up with is not an owner until its mail has been opened.
 * - A matched session is answered as if billing were on, in the state its
 *   reader picked from the "View as" control: Free, Plus, a trial, past due,
 *   Plus ended, or a signed-out visitor — with the launch offer on or off.
 * - Unset, empty or unmatched, **nothing changes** for anyone: no cookie, no
 *   header, no field (`parsePreviewList('')` is empty, and an empty list
 *   matches nobody).
 *
 * The state lives in a cookie of the reader's own browser (`PREVIEW_COOKIE`),
 * never in the accounts store: `previewSubscription` builds the record a state
 * stands for on every request, and nothing writes it anywhere. Turning the
 * preview off leaves the account exactly as it was.
 *
 * The cookie is readable by the page, deliberately: it carries no secret — the
 * server honours it only beside a matched session — and its presence is how
 * the browser knows to read the gated routes past its own HTTP cache.
 */

import type { ApiPlusPreview, PreviewAs } from '$lib/data/api';
import { PREVIEW_STATES } from '$lib/data/api';
import { planOf, type SubscriptionRecord } from './billing';
import type { OfferConfig } from './offer';

/** The browser's cookie holding the chosen state. Its value is `encodeView`'s. */
export const PREVIEW_COOKIE = 'plus-preview';

/** What a preview account sees before choosing: its stored plan, which is Free. */
export const DEFAULT_VIEW: ApiPlusPreview = { as: 'free', offer: false };

const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/* ---- The switch -------------------------------------------------------------- */

export interface PreviewList {
	/** Lower-cased addresses, deduplicated, in the order given. */
	emails: string[];
	/** How many entries were not an address and were dropped. */
	rejected: number;
}

/** One `local@domain` with no space, comma or second `@`. Deliverability is not checked. */
const EMAIL = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;

/**
 * `PLUS_PREVIEW`, parsed. Unset or blank is an empty list, which matches
 * nobody. Entries are trimmed and lower-cased; an entry that is not an address
 * is dropped and counted, so the startup line can say so without echoing it.
 */
export function parsePreviewList(raw: string | undefined): PreviewList {
	const emails: string[] = [];
	let rejected = 0;
	for (const part of (raw ?? '').split(',')) {
		const entry = part.trim().toLowerCase();
		if (!entry) continue;
		if (!EMAIL.test(entry)) {
			rejected += 1;
			continue;
		}
		if (!emails.includes(entry)) emails.push(entry);
	}
	return { emails, rejected };
}

/** Whether an address is listed at all — the cheap first test, before any store read. */
export function listed(list: PreviewList, email: string | undefined): boolean {
	return !!email && list.emails.includes(email.trim().toLowerCase());
}

/** Whether an account is a preview account: listed, and its address verified. */
export function previewMatches(list: PreviewList, account: { email: string; emailVerified: boolean }): boolean {
	return account.emailVerified === true && listed(list, account.email);
}

/** The startup line: how many addresses, never which. `undefined` when the switch is unset. */
export function previewLogLine(list: PreviewList): string | undefined {
	if (!list.emails.length && !list.rejected) return undefined;
	const count = `${list.emails.length} address${list.emails.length === 1 ? '' : 'es'}`;
	const dropped = list.rejected ? `; ${list.rejected} entr${list.rejected === 1 ? 'y is' : 'ies are'} not an address and ignored` : '';
	return `PLUS_PREVIEW: Meridian Plus is previewed, without Stripe, for ${count}${dropped}`;
}

/* ---- The chosen state ------------------------------------------------------------ */

export function isPreviewAs(value: unknown): value is PreviewAs {
	return typeof value === 'string' && (PREVIEW_STATES as readonly string[]).includes(value);
}

/** A real calendar date in `YYYY-MM-DD`, or `undefined`. */
function dateOf(value: unknown): string | undefined {
	if (typeof value !== 'string' || !DATE.test(value)) return undefined;
	const parsed = new Date(`${value}T00:00:00Z`);
	return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : undefined;
}

/**
 * A state as the cookie holds it: the state, then `t` and the trial's last
 * day, then `o` and the offer's last day (or `o` alone for no end date), each
 * after a dot — `trial.t2026-12-15.o2026-12-31`. Cookie-safe as it stands.
 */
export function encodeView(view: ApiPlusPreview): string {
	const parts: string[] = [view.as];
	if (view.trialEnd) parts.push(`t${view.trialEnd}`);
	if (view.offer) parts.push(`o${view.offerUntil ?? ''}`);
	return parts.join('.');
}

/** The cookie's value read back; anything not exactly `encodeView`'s shape is `DEFAULT_VIEW`. */
export function decodeView(raw: string | undefined): ApiPlusPreview {
	if (!raw) return { ...DEFAULT_VIEW };
	const [as, ...rest] = raw.split('.');
	if (!isPreviewAs(as) || rest.length > 2) return { ...DEFAULT_VIEW };
	const view: ApiPlusPreview = { as, offer: false };
	for (const part of rest) {
		if (part.startsWith('t') && !view.trialEnd) {
			const day = dateOf(part.slice(1));
			if (!day) return { ...DEFAULT_VIEW };
			view.trialEnd = day;
		} else if (part.startsWith('o') && !view.offer) {
			view.offer = true;
			if (part.length > 1) {
				const day = dateOf(part.slice(1));
				if (!day) return { ...DEFAULT_VIEW };
				view.offerUntil = day;
			}
		} else {
			return { ...DEFAULT_VIEW };
		}
	}
	return view;
}

/**
 * A state from a request body, or `null` naming nothing — the route answers
 * a 422. Strict, like every other write: an unknown state or a date that is
 * not a date is refused rather than defaulted.
 */
export function viewFromBody(body: unknown): ApiPlusPreview | null {
	if (!body || typeof body !== 'object') return null;
	const b = body as Record<string, unknown>;
	if (!isPreviewAs(b.as)) return null;
	if (b.offer !== undefined && typeof b.offer !== 'boolean') return null;
	const view: ApiPlusPreview = { as: b.as, offer: b.offer === true };
	if (b.trialEnd !== undefined) {
		const day = dateOf(b.trialEnd);
		if (!day) return null;
		view.trialEnd = day;
	}
	if (b.offerUntil !== undefined) {
		const day = dateOf(b.offerUntil);
		if (!day || !view.offer) return null;
		view.offerUntil = day;
	}
	return view;
}

/* ---- What a state stands for -------------------------------------------------- */

/** A date's instant for a subscription field: noon UTC, the same calendar day across the Americas and Europe. */
function dayInstant(day: string): number {
	return Date.parse(`${day}T12:00:00Z`);
}

/** The preview's stand-in customer. Never sent anywhere; `subscriptionFor` drops it. */
const PREVIEW_CUSTOMER = 'cus_preview';

/**
 * The subscription a state stands for, built on every request and never
 * stored — what `entitlementsFor` and `subscriptionFor` read in place of the
 * account's own. `undefined` for Free and Visitor (no subscription).
 *
 * - **Plus**: active, monthly, renewing in thirty days, a card on file.
 * - **Trial**: trialing to `trialEnd` (else the launch trial's ninety days),
 *   no card — the state the seven-day reminder reads.
 * - **Past due**: a renewal failed; still entitled (`planOf`).
 * - **Plus ended**: canceled yesterday; Free, with lists 3–10 and the notes
 *   kept behind the lock.
 */
export function previewSubscription(view: ApiPlusPreview, now: number): SubscriptionRecord | undefined {
	const base = { customerId: PREVIEW_CUSTOMER, cancelAtPeriodEnd: false, updatedAt: now };
	switch (view.as) {
		case 'plus':
			return { ...base, status: 'active', interval: 'month', currentPeriodEnd: now + 30 * DAY_MS, cardOnFile: true };
		case 'trial': {
			const end = view.trialEnd ? dayInstant(view.trialEnd) : now + 90 * DAY_MS;
			return { ...base, status: 'trialing', interval: 'month', trialEnd: end, currentPeriodEnd: end, cardOnFile: false };
		}
		case 'past_due':
			return { ...base, status: 'past_due', interval: 'month', currentPeriodEnd: now + 28 * DAY_MS, cardOnFile: true };
		case 'ended':
			return { ...base, status: 'canceled', interval: 'month', endedAt: now - DAY_MS, cardOnFile: true };
		case 'free':
		case 'visitor':
			return undefined;
	}
}

/** The plan a state stands for — `planOf` over its subscription, so the two cannot disagree. */
export function previewPlan(view: ApiPlusPreview, now: number) {
	return planOf(previewSubscription(view, now));
}

/** The launch offer a state carries, as `offer.ts`'s parsed switch. */
export function previewOffer(view: ApiPlusPreview): OfferConfig {
	return view.offer ? { on: true, ...(view.offerUntil ? { until: view.offerUntil } : {}) } : { on: false };
}

/** The control's words for each state, in the order it lists them. */
export const PREVIEW_LABELS: Record<PreviewAs, string> = {
	free: 'Free',
	plus: 'Plus',
	trial: 'Trial',
	past_due: 'Past due',
	ended: 'Plus ended',
	visitor: 'Visitor'
};
