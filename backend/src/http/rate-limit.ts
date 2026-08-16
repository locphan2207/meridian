/**
 * A fixed-window limiter over an in-process map.
 *
 * It guards the three routes where an unlimited number of attempts is the
 * attack — sign-in, sign-up, and the password change that reads the current
 * password — and nothing else. Reading your own watchlist is not something to
 * ration.
 *
 * ## Why two keys per attempt
 *
 * Limiting by address alone stops one machine guessing many passwords and does
 * nothing about many machines guessing one password, which is the shape that
 * actually breaks accounts. So login spends two buckets: one for the address
 * and one for the *email being tried*. The second is what makes a distributed
 * spray against a single account run out.
 *
 * ## What this is not
 *
 * It is per-process and in-memory, so two instances behind a load balancer each
 * enforce their own copy of the limit, and a restart forgives everyone. Both
 * are acceptable for a service whose deployment is one container; neither is
 * acceptable silently, hence this paragraph. The fix, if there are ever two
 * instances, is a shared store — not a bigger map.
 */

import { HttpError } from './respond.ts';

interface Window {
	count: number;
	/** When the window closes, epoch ms. */
	resetAt: number;
}

export interface Limit {
	limit: number;
	windowMs: number;
}

export const LOGIN_PER_IP: Limit = { limit: 30, windowMs: 15 * 60_000 };
export const LOGIN_PER_EMAIL: Limit = { limit: 10, windowMs: 15 * 60_000 };
export const SIGNUP_PER_IP: Limit = { limit: 10, windowMs: 60 * 60_000 };
export const PASSWORD_PER_USER: Limit = { limit: 10, windowMs: 15 * 60_000 };

export class RateLimiter {
	#windows = new Map<string, Window>();
	/** Injectable so tests can move time without waiting fifteen minutes. */
	#now: () => number;

	constructor(now: () => number = Date.now) {
		this.#now = now;
	}

	/**
	 * Counts one attempt against `key`, throwing 429 once the window is spent.
	 *
	 * The throw carries `Retry-After` in seconds, because a client that backs off
	 * for the right interval is the difference between a limiter that protects
	 * the service and one that turns a burst into a retry storm.
	 */
	check(key: string, limit: Limit): void {
		const now = this.#now();
		const existing = this.#windows.get(key);

		if (!existing || existing.resetAt <= now) {
			this.#windows.set(key, { count: 1, resetAt: now + limit.windowMs });
			this.#sweep(now);
			return;
		}

		existing.count++;
		if (existing.count > limit.limit) {
			const seconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
			throw new HttpError(429, 'Too many attempts — wait a moment and try again', {
				code: 'rate_limited',
				headers: { 'Retry-After': String(seconds) }
			});
		}
	}

	/** Forgets a key. Called after a *successful* sign-in, so a correct password
	 * does not leave the person one typo away from a lockout they earned before
	 * getting it right. */
	forget(key: string): void {
		this.#windows.delete(key);
	}

	/**
	 * Drops expired windows.
	 *
	 * Amortised into `check` rather than run on a timer: a `setInterval` here
	 * would keep the event loop alive and make the process harder to shut down
	 * cleanly than the memory it saves is worth. The map only grows while traffic
	 * does, and every entry it holds is one window old at most.
	 */
	#sweep(now: number): void {
		if (this.#windows.size < 512) return;
		for (const [key, window] of this.#windows) {
			if (window.resetAt <= now) this.#windows.delete(key);
		}
	}
}
