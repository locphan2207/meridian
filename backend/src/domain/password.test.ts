/**
 * The hashing, including the properties that are easy to get wrong silently.
 *
 * A password module that "works" is one where the happy path round-trips.
 * These are the other cases: a garbage hash must not throw, a tampered hash
 * must not verify, and two identical passwords must not produce identical
 * stored values.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fakeVerify, hashPassword, needsRehash, verifyPassword } from './password.ts';

describe('hashPassword', () => {
	it('round-trips, and refuses anything else', async () => {
		const stored = await hashPassword('analytical1engine');
		assert.equal(await verifyPassword('analytical1engine', stored), true);
		assert.equal(await verifyPassword('analytical1engin', stored), false);
		assert.equal(await verifyPassword('', stored), false);
	});

	it('salts, so the same password twice is two different rows', async () => {
		const a = await hashPassword('analytical1engine');
		const b = await hashPassword('analytical1engine');
		assert.notEqual(a, b);
		assert.equal(await verifyPassword('analytical1engine', b), true);
	});

	it('records its parameters, so the cost can be raised later', async () => {
		const stored = await hashPassword('analytical1engine');
		const [algorithm, n, r, p] = stored.split('$');
		assert.equal(algorithm, 'scrypt');
		assert.ok(Number(n) >= 32_768);
		assert.equal(needsRehash(stored), false);
		assert.equal(needsRehash(`scrypt$1024$${r}$${p}$c2FsdA==$aGFzaA==`), true);
		assert.equal(needsRehash('not-a-hash'), true, 'an unknown format is upgraded on sight');
	});

	it('normalises the plaintext, so one password is not two', async () => {
		// The same é, composed (U+00E9) and decomposed (e + U+0301). Two
		// keyboards, one password — and two different byte strings.
		const composed = 'caf\u00e9passw0rd';
		const decomposed = 'cafe\u0301passw0rd';
		assert.notEqual(composed, decomposed);
		const stored = await hashPassword(composed);
		assert.equal(await verifyPassword(decomposed, stored), true);
	});
});

describe('verifyPassword', () => {
	it('returns false rather than throwing for a malformed stored value', async () => {
		for (const stored of [
			'',
			'plaintext',
			'scrypt$16384$8$1$onlyfourparts',
			'bcrypt$16384$8$1$c2FsdA==$aGFzaA==',
			'scrypt$notanumber$8$1$c2FsdA==$aGFzaA==',
			'scrypt$16384$8$1$$',
			// Absurd parameters would be a way to make this process allocate
			// gigabytes on demand if they were honoured.
			'scrypt$1073741824$8$1$c2FsdA==$aGFzaA=='
		]) {
			assert.equal(await verifyPassword('analytical1engine', stored), false, stored);
		}
	});

	it('rejects a hash whose salt was tampered with', async () => {
		const stored = await hashPassword('analytical1engine');
		const parts = stored.split('$');
		parts[4] = Buffer.from('a different salt').toString('base64');
		assert.equal(await verifyPassword('analytical1engine', parts.join('$')), false);
	});
});

describe('fakeVerify', () => {
	it('costs about what a real verification costs', async () => {
		const stored = await hashPassword('analytical1engine');

		const realStart = process.hrtime.bigint();
		await verifyPassword('wrong-guess-here', stored);
		const real = Number(process.hrtime.bigint() - realStart);

		const fakeStart = process.hrtime.bigint();
		assert.equal(await fakeVerify('wrong-guess-here'), false);
		const fake = Number(process.hrtime.bigint() - fakeStart);

		// A loose bound on purpose: the assertion is "the same order of
		// magnitude", which is what closes the timing oracle. Anything tighter
		// would be a flaky test about a shared CPU.
		assert.ok(fake > real / 4, `fake ${fake}ns should be comparable to real ${real}ns`);
	});
});
