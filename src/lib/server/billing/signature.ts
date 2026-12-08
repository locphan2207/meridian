/**
 * Stripe's webhook signature, verified.
 *
 * This function is the entire authentication of `POST /api/billing/webhook`. The
 * endpoint is public — it has to be, Stripe calls it from its own servers with
 * no session and no cookie — and the body it accepts says who is now a paying
 * customer. Without this check, granting yourself Meridian Plus is one `curl`.
 *
 * ## The scheme
 *
 * Stripe sends `Stripe-Signature: t=1690000000,v1=<hex>,v1=<hex>`. The signed
 * payload is the timestamp, a literal `.`, and **the raw request body**. The
 * signature is HMAC-SHA256 of that under the endpoint's secret.
 *
 * Three things are easy to get wrong and all three are load-bearing:
 *
 * 1. **The body must be the bytes Stripe sent.** `JSON.parse` then
 *    `JSON.stringify` re-orders nothing but does re-encode: unicode escapes,
 *    number formatting and whitespace all move, and the HMAC then fails. The
 *    route reads `request.text()` before anything else touches it.
 *
 * 2. **The comparison must be timing-safe.** A byte-at-a-time `===` leaks how
 *    much of a guessed signature was right, which is enough to forge one given
 *    patience. `timingSafeEqual` over equal-length buffers is the fix, and the
 *    length check has to happen first because it throws otherwise.
 *
 * 3. **The timestamp must be checked.** A signature stays valid forever without
 *    it, so anyone who ever observed one valid request body — a proxy log, a
 *    misconfigured mirror — could replay it. Five minutes is Stripe's own
 *    default tolerance and is plenty for a retry.
 *
 * There may be **more than one `v1`** during a secret rotation, and any of them
 * matching is a pass. Dropping that would turn every key rotation into an
 * outage.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

/** Stripe's own default, and the window a replayed body stays useful in. */
export const TOLERANCE_MS = 300_000;

export interface SignatureParts {
	/** The `t` field, in epoch **milliseconds**. */
	timestamp: number;
	/** Every `v1` signature on the header, in order. */
	signatures: string[];
}

/**
 * Splits the header.
 *
 * Returns `null` rather than throwing for anything malformed, so the caller has
 * one failure path for "this did not come from Stripe" instead of two.
 */
export function parseSignatureHeader(header: string): SignatureParts | null {
	if (!header) return null;

	let timestamp: number | undefined;
	const signatures: string[] = [];

	for (const part of header.split(',')) {
		const eq = part.indexOf('=');
		if (eq < 0) continue;

		const key = part.slice(0, eq).trim();
		const value = part.slice(eq + 1).trim();

		if (key === 't') {
			const seconds = Number(value);
			// Stripe sends whole seconds. Anything non-finite, negative or
			// fractional is not a timestamp we should be reasoning about.
			if (!Number.isFinite(seconds) || seconds <= 0) return null;
			timestamp = seconds * 1000;
		} else if (key === 'v1' && value) {
			signatures.push(value);
		}
	}

	if (timestamp === undefined || signatures.length === 0) return null;
	return { timestamp, signatures };
}

/** Constant-time compare of two hex strings of the same length. */
function matches(expected: string, candidate: string): boolean {
	// `timingSafeEqual` throws on a length mismatch, and a wrong-length signature
	// is a mismatch we can report without timing concerns — the length of a hex
	// SHA-256 digest is not a secret.
	if (expected.length !== candidate.length) return false;

	try {
		return timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(candidate, 'utf8'));
	} catch {
		return false;
	}
}

export type SignatureFailure = 'malformed' | 'stale' | 'mismatch';

/**
 * Verifies a webhook. `null` on success, otherwise why it failed.
 *
 * The reason is returned rather than logged here so the route can decide what to
 * say — and it deliberately says the same 400 to the caller for all three, since
 * an endpoint that explains *how* a forgery was detected is an oracle for
 * building a better one.
 */
export function verifySignature(input: {
	raw: string;
	header: string;
	secret: string;
	now: number;
	toleranceMs?: number;
}): SignatureFailure | null {
	const parts = parseSignatureHeader(input.header);
	if (!parts) return 'malformed';

	const tolerance = input.toleranceMs ?? TOLERANCE_MS;
	// Absolute, so a body stamped far in the *future* is refused too — clock skew
	// cuts both ways and a forged timestamp is not obliged to be in the past.
	if (Math.abs(input.now - parts.timestamp) > tolerance) return 'stale';

	const expected = createHmac('sha256', input.secret)
		.update(`${Math.floor(parts.timestamp / 1000)}.${input.raw}`, 'utf8')
		.digest('hex');

	// Every candidate is compared even after one matches: returning early on the
	// first hit reintroduces a timing difference between "matched on the first
	// signature" and "matched on the second", which is exactly what the
	// constant-time compare above exists to remove.
	let ok = false;
	for (const candidate of parts.signatures) {
		if (matches(expected, candidate)) ok = true;
	}

	return ok ? null : 'mismatch';
}

/**
 * The signature Stripe would send for a body — for tests and for the memory
 * driver.
 *
 * Exported deliberately. A verifier with no way to produce a valid input can
 * only ever be tested against rejections, and "rejects everything" passes that
 * suite perfectly.
 */
export function signPayload(raw: string, secret: string, at: number): string {
	const seconds = Math.floor(at / 1000);
	const digest = createHmac('sha256', secret).update(`${seconds}.${raw}`, 'utf8').digest('hex');
	return `t=${seconds},v1=${digest}`;
}
