/**
 * When the accounts store's "confirmed" copy is checked against Identity
 * Platform, and which way it may move.
 *
 * `/api/me`, the confirm banner and the owner's Plus preview read
 * `emailVerified` from the store, not from Identity Platform (#328): a round
 * trip on every read to learn a fact that changes once in an account's life.
 * The copy is written when our own `/account/action` page applies the code.
 * A link opened anywhere else — Google's hosted action page, which is where
 * every mail lands while the project's action URL is its default — confirms
 * the address in Identity Platform and leaves the copy `false` for good.
 *
 * So a stored `false` is asked about: on sign-in, and on reads of the account
 * at most once a minute per account, so an unconfirmed account cannot turn
 * every `/api/me` into a call to Google. A stored `true` is never asked about
 * and costs nothing.
 *
 * ## Only toward true
 *
 * The repair writes `true` over `false` and nothing else. A lookup that says
 * `false`, says nothing, or fails leaves the copy as it was: an address stops
 * being confirmed only when it changes, and that is `syncEmail`'s job, from the
 * change link's own answer.
 */

/** At most one lookup a minute per account on the read paths. */
export const VERIFIED_LOOKUP_MS = 60_000;

/**
 * Whether to ask Identity Platform now: only for a stored `false`, and — when
 * `throttled` — only if the last lookup for this account is a window old.
 */
export function lookupDue(
	storedVerified: boolean,
	lastAt: number | undefined,
	now: number,
	throttled: boolean,
	windowMs: number = VERIFIED_LOOKUP_MS
): boolean {
	if (storedVerified) return false;
	if (!throttled || lastAt === undefined) return true;
	return now - lastAt >= windowMs || now < lastAt;
}

/**
 * Whether the lookup's answer repairs the copy: the store says `false`, and
 * Identity Platform says `true` **for the address the store holds**. A
 * different address is a change made somewhere other than our action page —
 * its confirmation is the new address's, not the stored one's, and moving
 * the address is `syncEmail`'s job. No answer (no such account) repairs
 * nothing.
 */
export function repairsTo(
	stored: { email: string; emailVerified: boolean },
	provider: { email: string; emailVerified: boolean } | undefined
): boolean {
	if (stored.emailVerified || !provider || provider.emailVerified !== true) return false;
	return provider.email.trim().toLowerCase() === stored.email.trim().toLowerCase();
}
