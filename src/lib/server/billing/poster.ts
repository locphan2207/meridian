/**
 * The X poster's token (`design/plus.md` §3).
 *
 * `scripts/post/run.mjs` reads `/api/income` and `/api/earnings` itself and
 * opens the Earnings tab in a signed-out headless browser to copy the Flow
 * card — both Plus while billing is on. It has no account and no Stripe
 * record; it carries `POSTER_TOKEN` in the `x-meridian-poster` header instead,
 * and `hooks.server.ts` turns that into `locals.poster` once per request, so a
 * route can no more forget it than it can forget the session.
 *
 * - **GET and HEAD only.** A token on a write entitles nothing.
 * - **Constant time.** Both sides are hashed with SHA-256 first, so the
 *   comparison is of two equal-length digests whatever length was sent.
 * - **Thirty-two characters or more.** A shorter `POSTER_TOKEN` is logged
 *   once and treated as unset — reject, don't default.
 * - **The four market features only.** `access()` grants it `earnings`,
 *   `ownership`, `macro` and `congress`, never `notes` or `lists`, and every
 *   answer it unlocks is `private` (all gated routes are while billing is on).
 * - One log line a request it entitles, with the path and never the token.
 */

import { createHash, timingSafeEqual } from 'node:crypto';

export const POSTER_HEADER = 'x-meridian-poster';
export const POSTER_TOKEN_MIN = 32;

let resolved: Buffer | null | undefined;

const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();

/** The configured token's digest, or `null` when unset or too short. Read once. */
function tokenDigest(): Buffer | null {
	if (resolved !== undefined) return resolved;
	const raw = process.env.POSTER_TOKEN?.trim() ?? '';
	if (raw && raw.length < POSTER_TOKEN_MIN) {
		console.warn(
			`[meridian] POSTER_TOKEN is ${raw.length} characters, under ${POSTER_TOKEN_MIN} — treated as unset`
		);
	}
	resolved = raw.length >= POSTER_TOKEN_MIN ? digest(raw) : null;
	return resolved;
}

/** Whether a usable token is configured. Called at start so a short one is logged then. */
export function posterTokenConfigured(): boolean {
	return tokenDigest() !== null;
}

/** Whether this request carries the poster's token, on a read. */
export function posterAllowed(request: Request): boolean {
	if (request.method !== 'GET' && request.method !== 'HEAD') return false;
	const sent = request.headers.get(POSTER_HEADER);
	if (!sent) return false;
	const expected = tokenDigest();
	if (!expected) return false;
	return timingSafeEqual(digest(sent), expected);
}

/** Test seam: forgets the resolved token so a suite can vary the environment. */
export function resetPosterToken(): void {
	resolved = undefined;
}
