import { describe, expect, it } from 'vitest';

import { parseSignatureHeader, signPayload, TOLERANCE_MS, verifySignature } from './signature';

/**
 * The webhook's entire authentication.
 *
 * `POST /api/billing/webhook` carries no session and no cookie — Stripe calls it
 * from its own servers — and the body it accepts says who is now a paying
 * customer. If this function can be fooled, granting yourself Meridian Plus is
 * one `curl`. So these tests are mostly attacks:
 *
 * - a body edited after signing
 * - a signature made with a secret we do not hold
 * - a genuine, valid, *old* capture, replayed
 * - headers shaped to slip past the parser
 *
 * The positive cases exist to stop the suite being satisfied by a verifier that
 * simply rejects everything, which is why `signPayload` is exported at all.
 */

const SECRET = 'whsec_test_ThIsIsNotARealSecret';
const NOW = Date.UTC(2026, 7, 16, 12, 0, 0);
const BODY = JSON.stringify({ id: 'evt_1', type: 'customer.subscription.updated' });

const verify = (over: Partial<Parameters<typeof verifySignature>[0]> = {}) =>
	verifySignature({ raw: BODY, header: signPayload(BODY, SECRET, NOW), secret: SECRET, now: NOW, ...over });

describe('parseSignatureHeader', () => {
	it('reads the timestamp and signature Stripe sends', () => {
		const parts = parseSignatureHeader('t=1690000000,v1=abc');
		expect(parts).toEqual({ timestamp: 1690000000000, signatures: ['abc'] });
	});

	/*
	 * More than one `v1` appears during a secret rotation. Dropping the extras
	 * would turn every key rotation into an outage.
	 */
	it('keeps every v1 on the header', () => {
		expect(parseSignatureHeader('t=1,v1=aa,v1=bb')?.signatures).toEqual(['aa', 'bb']);
	});

	/* `v0` is Stripe's test-mode scheme and is not the one this verifies. */
	it('ignores schemes other than v1', () => {
		expect(parseSignatureHeader('t=1,v0=aa')).toBeNull();
	});

	it('refuses anything missing a half', () => {
		expect(parseSignatureHeader('')).toBeNull();
		expect(parseSignatureHeader('v1=abc')).toBeNull();
		expect(parseSignatureHeader('t=1690000000')).toBeNull();
		expect(parseSignatureHeader('garbage')).toBeNull();
	});

	it('refuses a timestamp that is not one', () => {
		expect(parseSignatureHeader('t=nope,v1=abc')).toBeNull();
		expect(parseSignatureHeader('t=-1,v1=abc')).toBeNull();
		expect(parseSignatureHeader('t=0,v1=abc')).toBeNull();
	});
});

describe('verifySignature', () => {
	it('accepts what Stripe would have sent', () => {
		expect(verify()).toBeNull();
	});

	it('accepts when one of several rotated signatures matches', () => {
		const real = signPayload(BODY, SECRET, NOW).split('v1=')[1];
		expect(verify({ header: `t=${Math.floor(NOW / 1000)},v1=${'0'.repeat(64)},v1=${real}` })).toBeNull();
	});

	/* The attack this whole function exists to stop. */
	it('refuses a body edited after it was signed', () => {
		const tampered = JSON.stringify({ id: 'evt_1', type: 'customer.subscription.created' });
		expect(verify({ raw: tampered })).toBe('mismatch');
	});

	it('refuses a signature made with a different secret', () => {
		expect(verify({ header: signPayload(BODY, 'whsec_attacker', NOW) })).toBe('mismatch');
	});

	/*
	 * A capture of a genuine request stays valid forever without a timestamp
	 * check — anyone who ever saw one in a proxy log could replay it.
	 */
	it('refuses a valid signature that is too old', () => {
		expect(verify({ now: NOW + TOLERANCE_MS + 1000 })).toBe('stale');
	});

	/* Skew cuts both ways, and a forged timestamp need not be in the past. */
	it('refuses a valid signature stamped too far in the future', () => {
		expect(verify({ now: NOW - TOLERANCE_MS - 1000 })).toBe('stale');
	});

	it('accepts inside the tolerance window', () => {
		expect(verify({ now: NOW + TOLERANCE_MS - 1000 })).toBeNull();
		expect(verify({ now: NOW - TOLERANCE_MS + 1000 })).toBeNull();
	});

	it('refuses a header it cannot parse', () => {
		expect(verify({ header: '' })).toBe('malformed');
		expect(verify({ header: 'v1=abc' })).toBe('malformed');
	});

	/*
	 * A signature of the wrong length must not reach `timingSafeEqual`, which
	 * throws rather than returning false for mismatched buffers — and a throw
	 * here would become a 500 that Stripe retries forever.
	 */
	it('refuses a wrong-length signature without throwing', () => {
		expect(verify({ header: `t=${Math.floor(NOW / 1000)},v1=aa` })).toBe('mismatch');
	});

	/*
	 * The timestamp is part of the signed payload, so moving it invalidates the
	 * signature even when it stays inside the tolerance window. Without this, a
	 * captured body could be replayed indefinitely by re-stamping it.
	 */
	it('refuses a signature re-stamped with a fresher timestamp', () => {
		const fresh = Math.floor((NOW + 1000) / 1000);
		const digest = signPayload(BODY, SECRET, NOW).split('v1=')[1];
		expect(verify({ header: `t=${fresh},v1=${digest}` })).toBe('mismatch');
	});
});
