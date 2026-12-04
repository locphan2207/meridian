/**
 * X's redirect, held for the runner that is waiting for it
 * (`routes/api/x/callback/`, `scripts/post/x-approve.mjs`).
 *
 * The approval that lets Meridian post is an OAuth 2.0 redirect to a callback,
 * and the code it carries must be traded for tokens within thirty seconds by
 * whoever holds the client secret and the PKCE verifier. Those live only on
 * the GitHub runner of the **Approve X** workflow, which cannot receive a
 * redirect; the site can, and the X keys stay off it. So the site keeps
 * what X sent — a code, or an error — under the request's `state` for two
 * minutes, and the runner, polling every second, takes it once.
 *
 * The state is the capability: the runner makes it from 32 random bytes, and
 * nothing answers without it. What it unlocks is a code that is useless
 * without the secret and the verifier, which never leave the runner — at
 * worst someone who learned a state could take the code first, and the
 * approval would have to be run again.
 *
 * At most `MAX_HELD` approvals are held, the oldest dropped first, so nobody
 * can make the server hold more than a few hundred bytes by calling the
 * callback with invented states. Pure: the time is an argument.
 */

/** Two minutes: the runner polls every second, and X's code is dead after thirty. */
export const HOLD_MS = 120_000;
export const MAX_HELD = 20;

/** 16 to 96 random bytes in base64url: at least 128 bits, the runner's are 256. */
const STATE = /^[A-Za-z0-9_-]{22,128}$/;
const CODE = /^[\x21-\x7e]{1,512}$/;

export function isState(s: string | null | undefined): s is string {
	return typeof s === 'string' && STATE.test(s);
}

/** What X sent back: a code to trade, or its refusal in its own words. */
export type Approval = { code: string } | { error: string };

/**
 * The redirect's query as an approval, or undefined when it is not one: no
 * state of the right shape, or neither a usable code nor an error.
 */
export function readRedirect(q: URLSearchParams): { state: string; approval: Approval } | undefined {
	const state = q.get('state');
	if (!isState(state)) return undefined;
	const error = q.get('error')?.trim();
	if (error) {
		const description = q.get('error_description')?.trim();
		const words = description ? `${error}: ${description}` : error;
		return { state, approval: { error: words.slice(0, 300) } };
	}
	const code = q.get('code');
	if (code && CODE.test(code)) return { state, approval: { code } };
	return undefined;
}

interface Held {
	approval: Approval;
	at: number;
}

export class ApprovalBox {
	private held = new Map<string, Held>();

	/** Keeps the first answer for a state; a reload of X's redirect changes nothing. */
	put(state: string, approval: Approval, now: number): void {
		this.expire(now);
		if (this.held.has(state)) return;
		this.held.set(state, { approval, at: now });
		while (this.held.size > MAX_HELD) this.held.delete(this.held.keys().next().value!);
	}

	/** The answer for a state, once: it is forgotten as it is handed over. */
	take(state: string, now: number): Approval | undefined {
		this.expire(now);
		const h = this.held.get(state);
		if (!h) return undefined;
		this.held.delete(state);
		return h.approval;
	}

	get size(): number {
		return this.held.size;
	}

	private expire(now: number): void {
		for (const [state, h] of this.held) {
			if (now - h.at < HOLD_MS) break; // insertion order is age order
			this.held.delete(state);
		}
	}
}
