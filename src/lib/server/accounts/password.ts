/**
 * scrypt, for the development driver only.
 *
 * The whole point of driving Identity Platform server-side is that Google owns
 * password hashing, credential-stuffing defences, reset mail and MFA — a large
 * amount of security-critical surface the design deliberately declined to
 * write. This file exists so that the *in-memory* driver, which a clone of this
 * repository runs on, is not the one place in the codebase that stores a
 * plaintext password because it is "only for development".
 *
 * It is small on purpose, and nothing outside `identity-memory.ts` imports it.
 *
 * ## The two properties that are not optional even here
 *
 * **The comparison is constant-time.** `===` on two hashes leaks how many
 * leading bytes matched, and that is enough to reconstruct one.
 *
 * **Verification never throws.** A malformed stored value, an unknown
 * algorithm, a wrong length — all return `false`. Throwing on one path and
 * returning on another is a distinguishable behaviour, and every
 * distinguishable behaviour here is an oracle.
 */

import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/** ~150ms and 32 MiB per hash: a rate limit in itself, including through us. */
const N = 32_768;
const R = 8;
const P = 1;
const KEY_BYTES = 32;
const SALT_BYTES = 16;
/** scrypt needs 128 · N · r bytes, and Node's default cap sits exactly on it. */
const MAXMEM = 192 * N * R;

function derive(password: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		scrypt(
			password.normalize('NFKC'),
			salt,
			KEY_BYTES,
			{ N: n, r, p, maxmem: MAXMEM },
			(err, key) => (err ? reject(err) : resolve(key))
		);
	});
}

/** `scrypt$N$r$p$salt$hash` — self-describing, so the cost can be raised later. */
export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(SALT_BYTES);
	const key = await derive(password, salt, N, R, P);
	return ['scrypt', N, R, P, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
	const parts = stored.split('$');
	if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

	const n = Number(parts[1]);
	const r = Number(parts[2]);
	const p = Number(parts[3]);
	if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
	// Absurd parameters in a stored value would otherwise be a way to make this
	// process allocate gigabytes on demand.
	if (n < 1024 || n > 1 << 20 || r < 1 || r > 32 || p < 1 || p > 16) return false;

	let salt: Buffer;
	let expected: Buffer;
	try {
		salt = Buffer.from(parts[4] as string, 'base64');
		expected = Buffer.from(parts[5] as string, 'base64');
	} catch {
		return false;
	}
	if (!salt.length || !expected.length) return false;

	let actual: Buffer;
	try {
		actual = await derive(password, salt, n, r, p);
	} catch {
		return false;
	}

	return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const DUMMY_SALT = randomBytes(SALT_BYTES);

/**
 * Burns roughly what a real verification burns.
 *
 * Called when the address has no account. Without it, a sign-in against an
 * unknown address returns in a millisecond and one against a real address takes
 * 150 — which turns the form into a membership oracle regardless of how careful
 * the sentence above it is.
 */
export async function fakeVerify(password: string): Promise<false> {
	await derive(password, DUMMY_SALT, N, R, P);
	return false;
}
