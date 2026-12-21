/**
 * Which Plus features a reader may reach, as the chrome draws it, and which
 * button a lock card offers them (#359; `design/plus.md` §1, "Two readers,
 * two jobs").
 *
 * **This is presentation, never the gate.** The server refuses or trims in
 * `routes/api/` (`access`, `requireFeature`); a panel draws from its own
 * response — `preview`, a `402`, or the whole — and never from this. What
 * reads `plusFeatures` is the chrome that has no response of its own to read:
 * the PLUS chips beside the nav items and drawer tabs, and the phone bar's
 * dots. A chip that is wrong costs a reader a misleading mark, not data.
 *
 * - **Signed in**, the account's own `entitlements.features`: empty on Free
 *   while billing is on, all six while it is off or on Plus.
 * - **Signed out**, `[]` when the deployment is billable, else every feature
 *   — so a build that sells nothing draws no chip anywhere, and production
 *   shows none until the owner turns billing on.
 * - **Not yet known** — the session or the terms still loading — every
 *   feature: a chip that flashes in and out on every load in a build that
 *   sells nothing is worse than one that arrives a beat late in a build that
 *   does.
 *
 * The button (the issue's three states). The card takes the state, never the
 * session, so the three can be drawn side by side on the showcase:
 *
 * - `unlock` — signed in on Free: **Upgrade to Plus**, which opens the
 *   upgrade sheet.
 * - `trial` — signed out while the launch offer runs (`terms.offer`
 *   present): **Start 3 months free**, with the offer's line under it. It
 *   leads to sign-up and back (`trialHref`); the server starts the trial
 *   on the new account (#366).
 * - `join` — signed out with no offer: **Get Meridian Plus**, the upgrade
 *   sheet's signed-out path. Plus needs an account (owner, 8 December 2026),
 *   so the sheet asks for one first; the button says what the reader is
 *   after, not that step.
 */

import { PLUS_FEATURES, type ApiPlusTerms, type PlusFeature } from '$lib/data/api';

export interface FeatureInputs {
	/** Has the session settled — signed in or out, as opposed to still asking. */
	settled: boolean;
	signedIn: boolean;
	/** The account's `entitlements.features`, when signed in. */
	accountFeatures?: readonly PlusFeature[];
	/** `GET /api/plus`, once it has answered. */
	terms?: Pick<ApiPlusTerms, 'billable'>;
}

/** The features the chrome treats as open to this reader. */
export function plusFeatures(i: FeatureInputs): PlusFeature[] {
	if (!i.settled) return [...PLUS_FEATURES];
	if (i.signedIn) return i.accountFeatures ? [...i.accountFeatures] : [...PLUS_FEATURES];
	if (!i.terms) return [...PLUS_FEATURES];
	return i.terms.billable ? [] : [...PLUS_FEATURES];
}

/** Whether a PLUS chip (or the phone bar's dot) marks this feature. */
export function marked(features: readonly PlusFeature[], feature: PlusFeature | undefined): boolean {
	return feature !== undefined && !features.includes(feature);
}

export type LockAction = 'unlock' | 'trial' | 'join';

/** Which button a lock card offers. */
export function lockAction(signedIn: boolean, terms: Pick<ApiPlusTerms, 'offer'> | undefined): LockAction {
	if (signedIn) return 'unlock';
	return terms?.offer ? 'trial' : 'join';
}

export interface LockButton {
	label: string;
	/**
	 * The line under the buttons — the launch offer's alone, named inside its
	 * own sentence rather than by a label above it in the accent, which marks
	 * what can be pressed (#426).
	 */
	note?: string;
}

/**
 * The words on each button. The offer's line is the canvas's, to the
 * character; it names three months because `trialDays` is 90 by type.
 */
export const LOCK_BUTTONS: Record<LockAction, LockButton> = {
	unlock: { label: 'Upgrade to Plus' },
	trial: {
		label: 'Start 3 months free',
		note: 'Launch offer: new accounts get 3 months of Plus free. No card — it ends by itself.'
	},
	join: { label: 'Get Meridian Plus' }
};

/** "What's in Plus" — the plans page, #363's. */
export const PLANS_HREF = '/plus';
/**
 * Where `trial` leads: sign-up, which draws the offer's box while
 * `terms.offer` runs and whose account the server starts the trial on
 * (#366). The plans page links here bare; a lock passes its own page.
 */
export const TRIAL_HREF = '/signup';

/**
 * `trial`'s link from a lock: sign-up, then back to the page and tab the
 * lock was on (`returnTarget` in `upgrade.ts`), now open on the trial.
 */
export function trialHref(returnTo?: string): string {
	return returnTo ? `${TRIAL_HREF}?next=${encodeURIComponent(returnTo)}` : TRIAL_HREF;
}
