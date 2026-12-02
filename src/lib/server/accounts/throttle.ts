/**
 * The rate limit that replaces the one this architecture switches off.
 *
 * Because Identity Platform is called from our server, every attempt reaches
 * Google from that server's one egress address. Its per-IP abuse heuristics see
 * one client making all of the requests in the world, which is the same as
 * seeing none. So the counting has to happen here, before the call.
 *
 * ## Two keys per attempt
 *
 * Limiting by address alone stops one machine guessing many passwords and does
 * nothing about many machines guessing one password — which is the shape that
 * actually breaks accounts. So a sign-in spends two buckets: one for the
 * address it came from, and one for the *email being tried*. The second is what
 * makes a distributed spray against a single account run out.
 *
 * ## What this is not
 *
 * It is a `Map` in one process, and a release restarts the process and the
 * counters with it. The deployment is one server, so today that is the whole
 * story — but it is not a secret either: the honest description is "this
 * raises the cost of guessing, and Identity Platform's own lockout is still
 * behind it". If there are ever several servers, each would enforce its own
 * copy, and the fix is a shared store — Memorystore or a Firestore counter —
 * not a bigger map.
 */

export interface Limit {
	limit: number;
	windowMs: number;
}

const MINUTE = 60_000;

/** Generous enough for a shared office, tight enough to make a script slow. */
export const SIGNIN_PER_IP: Limit = { limit: 30, windowMs: 15 * MINUTE };
export const SIGNIN_PER_EMAIL: Limit = { limit: 10, windowMs: 15 * MINUTE };
export const SIGNUP_PER_IP: Limit = { limit: 10, windowMs: 60 * MINUTE };
/** Password reset is a mail send to someone else's inbox — cheaper to abuse. */
export const RESET_PER_EMAIL: Limit = { limit: 5, windowMs: 60 * MINUTE };
/** "Send again" on the confirm banner: once a minute per account (#328). */
export const VERIFY_PER_ACCOUNT: Limit = { limit: 1, windowMs: MINUTE };
/** Change-email links an account may send to other addresses, an hour (#328). */
export const EMAIL_CHANGE_PER_ACCOUNT: Limit = { limit: 5, windowMs: 60 * MINUTE };

interface Window {
	count: number;
	resetAt: number;
}

const windows = new Map<string, Window>();

/** Thrown by `throttle`; the route turns it into a 429 with `Retry-After`. */
export class Throttled extends Error {
	retryAfterSeconds: number;

	constructor(retryAfterSeconds: number) {
		super('Too many attempts — wait a moment and try again');
		this.name = 'Throttled';
		this.retryAfterSeconds = retryAfterSeconds;
	}
}

/**
 * Counts one attempt against `key`.
 *
 * Fixed windows rather than a token bucket: the failure mode of a fixed window
 * is that twice the limit can pass across a boundary, which for a login form
 * is uninteresting, and it costs one integer per key instead of two.
 */
export function throttle(key: string, limit: Limit, now = Date.now()): void {
	const existing = windows.get(key);

	if (!existing || existing.resetAt <= now) {
		windows.set(key, { count: 1, resetAt: now + limit.windowMs });
		sweep(now);
		return;
	}

	existing.count++;
	if (existing.count > limit.limit) {
		throw new Throttled(Math.max(1, Math.ceil((existing.resetAt - now) / 1000)));
	}
}

/**
 * Forgets a key after a success.
 *
 * Someone who mistyped four times and then got it right should not be one
 * attempt away from a lockout they earned before signing in correctly.
 */
export function forget(key: string): void {
	windows.delete(key);
}

/**
 * Drops expired windows, amortised into `throttle`.
 *
 * A `setInterval` would keep the event loop alive and make the container slower
 * to shut down than the memory it saves is worth. The map only grows while
 * traffic does, and every entry it holds is at most one window old.
 */
function sweep(now: number): void {
	if (windows.size < 512) return;
	for (const [key, window] of windows) {
		if (window.resetAt <= now) windows.delete(key);
	}
}

/** Test seam — a suite should not inherit another suite's counters. */
export function resetThrottles(): void {
	windows.clear();
}
