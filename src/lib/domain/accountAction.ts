/**
 * The email action link: which mode, what the page says, where `/reset` goes.
 *
 * Identity Platform links every account mail — reset, confirm, change, undo —
 * to **one** action URL per project, and tells them apart only by `mode` on the
 * query (design/account.md §9). The page at `/account/action` dispatches on it,
 * and this module is that dispatch with nothing to render it, so it can be
 * called from a test:
 *
 * - `actionMode` reads the query's `mode`, and a value that is not one of the
 *   four is `null` — the page's 404. Reject, don't default: a confirmation code
 *   handed to the reset form fails in a way that tells the reader nothing.
 * - `actionWords` is what the page says once a code has been applied, and
 *   `actionFailure` what it says when one could not be. The server answers its
 *   400 in the second's words, so the page renders the server's sentence and
 *   the two cannot drift.
 * - `resetRedirect` is where an old `/reset` link lands. `/reset` was the
 *   action URL before this page, and its mails were all resets, so a `/reset`
 *   link with no `mode` is a reset. That inference lives on the redirect only:
 *   `/account/action` with no `mode` is a 404 like any other unknown one.
 *
 * ## No failure says whose address it is
 *
 * A change-email link fails the same way whether the code was used, expired,
 * forged or the new address has since been taken by another account. The last
 * one is the reason: an answer that said "taken" would make the change form a
 * way to ask whether an address has an account (CLAUDE.md, Accounts).
 */

import { ACTION_MODES } from '$lib/data/api';
import type { ApiActionMode, ApiActionResult, ApiAppliedMode } from '$lib/data/api';

/** Longer than any code Identity Platform mints, short enough to bound a body. */
export const ACTION_CODE_MAX = 512;

/** The query's `mode`, or `null` for anything that is not one of the four. */
export function actionMode(raw: unknown): ApiActionMode | null {
	return typeof raw === 'string' && (ACTION_MODES as readonly string[]).includes(raw)
		? (raw as ApiActionMode)
		: null;
}

/** A mode `POST /api/auth/action` applies — every mode but the reset. */
export function appliedMode(raw: unknown): ApiAppliedMode | null {
	const mode = actionMode(raw);
	return mode && mode !== 'resetPassword' ? mode : null;
}

/** The link's code, trimmed, or `null` when there is none worth sending. */
export function actionCode(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const code = raw.trim();
	return code && code.length <= ACTION_CODE_MAX ? code : null;
}

/** The page's heading while a code is applied, and after one fails. */
export function actionTitle(mode: ApiActionMode): string {
	switch (mode) {
		case 'resetPassword':
			return 'Choose a new password';
		case 'verifyEmail':
			return 'Confirm your email';
		case 'verifyAndChangeEmail':
			return 'Change your email';
		case 'recoverEmail':
			return 'Undo an email change';
	}
}

/**
 * What the page says when a code could not be applied.
 *
 * One sentence per mode, the same for every cause (see the module note). It
 * says what is still true, because that is what a reader holding a dead link
 * needs: nothing changed.
 */
export function actionFailure(mode: ApiAppliedMode): string {
	switch (mode) {
		case 'verifyEmail':
			return "That link can't be used. Your email is not confirmed yet.";
		case 'verifyAndChangeEmail':
			return "That link can't be used. Your email is unchanged.";
		case 'recoverEmail':
			return "That link can't be used. Your email was not changed back.";
	}
}

export interface ActionWords {
	title: string;
	line?: string;
	/** Only the undo: someone else may have changed the address. */
	nudge?: string;
}

/** What the page says once a code has been applied. */
export function actionWords(result: ApiActionResult): ActionWords {
	const { email } = result;
	switch (result.mode) {
		case 'verifyEmail':
			return email
				? { title: 'Email confirmed.', line: `Mail from Meridian, a reset included, goes to ${email}.` }
				: { title: 'Email confirmed.' };
		case 'verifyAndChangeEmail':
			return {
				title: 'Email changed.',
				line: email ? `Your email is now ${email}.` : 'Your email has changed.'
			};
		case 'recoverEmail':
			return {
				title: 'Change undone.',
				line: email
					? `Your email change was undone. Your email is ${email} again.`
					: 'Your email change was undone.',
				nudge: 'If you did not ask for that change, someone may know your password. Change it now.'
			};
	}
}

/**
 * The address the account has after a code is applied, from what the identity
 * provider reported about the code.
 *
 * A change-email code names the old address as `email` and the new one as
 * `newEmail`; an undo names the address it restores as `email`. So the change
 * is the one mode whose answer is `newEmail`.
 */
export function addressAfter(
	mode: ApiAppliedMode,
	reported: { email?: string; newEmail?: string }
): string | undefined {
	return mode === 'verifyAndChangeEmail' ? reported.newEmail : reported.email;
}

/**
 * Where `/reset` sends its query: `/account/action`, the whole query kept.
 *
 * A link with no `mode` predates the action page and was a reset mail's, so
 * it gets `mode=resetPassword`. A link that names a mode keeps it, whatever it
 * is, and the action page decides.
 */
export function resetRedirect(query: URLSearchParams): string {
	const next = new URLSearchParams(query);
	if (!next.has('mode')) next.set('mode', 'resetPassword');
	return `/account/action?${next}`;
}
