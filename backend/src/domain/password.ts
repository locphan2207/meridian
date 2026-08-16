/**
 * Hashing and checking a password, with Node's own crypto and nothing else.
 *
 * **scrypt**, because it is in the standard library and it is memory-hard —
 * the property that makes a stolen table expensive to attack on the hardware
 * that is good at attacking tables. Argon2id would be the other reasonable
 * answer and is not available without a dependency; PBKDF2 is available and is
 * the weaker choice, being cheap to parallelise.
 *
 * ## The encoding
 *
 * `scrypt$N$r$p$salt$hash`, salt and hash base64. Self-describing on purpose:
 * the parameters travel with the hash, so raising the cost later is a matter of
 * writing new hashes with new parameters while old ones keep verifying against
 * the numbers they were made with. `needsRehash` is what notices, and sign-in
 * is where an old hash gets upgraded — the one moment the plaintext is legibly
 * in hand.
 *
 * ## Two things that are not optional
 *
 * **The comparison is constant-time.** `===` on two hashes leaks how many
 * leading bytes matched, through timing, which is enough to reconstruct the
 * target hash byte by byte.
 *
 * **Verification never throws for a wrong password.** A malformed stored hash,
 * an unknown algorithm, a wrong length — all of them return `false`. A thrown
 * exception on one path and a `false` on another is a distinguishable
 * behaviour, and every distinguishable behaviour on this function is an oracle.
 */

import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/**
 * Cost parameters. 2^15 is ~150ms and 32 MiB per hash on a modern core, which
 * is a rate limit in itself: it puts a ceiling on how fast anyone can guess,
 * including through this API.
 */
const N = 32_768;
const R = 8;
const P = 1;
const KEY_BYTES = 32;
const SALT_BYTES = 16;

/** scrypt needs 128 * N * r bytes; Node's default cap of 32 MiB is exactly at it. */
const MAXMEM = 192 * N * R;

function derive(password: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		scrypt(password.normalize('NFKC'), salt, KEY_BYTES, { N: n, r, p, maxmem: MAXMEM }, (err, key) =>
			err ? reject(err) : resolve(key)
		);
	});
}

export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(SALT_BYTES);
	const key = await derive(password, salt, N, R, P);
	return ['scrypt', N, R, P, salt.toString('base64'), key.toString('base64')].join('$');
}

/**
 * Whether `password` produced `stored`.
 *
 * The plaintext is normalised the same way it was at hashing (NFKC): a password
 * typed with a composed é on one keyboard and a decomposed one on another is
 * the same password to the person typing it, and would otherwise be two.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
	const parts = stored.split('$');
	if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

	const n = Number(parts[1]);
	const r = Number(parts[2]);
	const p = Number(parts[3]);
	if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
	// A stored hash claiming absurd parameters would otherwise be a way to make
	// this process allocate gigabytes on demand.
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

	if (actual.length !== expected.length) return false;
	return timingSafeEqual(actual, expected);
}

/** True when a stored hash was made with parameters weaker than today's. */
export function needsRehash(stored: string): boolean {
	const parts = stored.split('$');
	if (parts.length !== 6 || parts[0] !== 'scrypt') return true;
	return Number(parts[1]) < N || Number(parts[2]) < R || Number(parts[3]) < P;
}

/**
 * Burns roughly the time a real verification would.
 *
 * Called when the email does not exist. Without it, a sign-in attempt against
 * an unknown address returns in a millisecond and one against a real address
 * takes 150, which turns the login form into a membership oracle — anyone can
 * ask whether a given person has an account here.
 */
export async function fakeVerify(password: string): Promise<false> {
	await derive(password, DUMMY_SALT, N, R, P);
	return false;
}

const DUMMY_SALT = randomBytes(SALT_BYTES);
