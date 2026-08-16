/**
 * The rules, called directly.
 *
 * These are the same assertions the HTTP suites make through a request, at the
 * layer where a failure names the function rather than a status code. The split
 * is the one `src/lib/domain/` keeps upstairs: pure functions get unit tests,
 * and the route tests are free to be about routing.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	assertPasswordAllowed,
	initialsOf,
	MAX_NAME_LENGTH,
	normaliseEmail,
	normaliseName
} from './credentials.ts';

const refuses = (fn: () => unknown, code: string) => {
	assert.throws(fn, (error: any) => {
		assert.equal(error.code, code);
		return true;
	});
};

describe('normaliseEmail', () => {
	it('folds case for matching and keeps it for display', () => {
		const email = normaliseEmail('  Ada@Desk.com ');
		assert.equal(email.key, 'ada@desk.com');
		assert.equal(email.display, 'Ada@Desk.com');
	});

	it('does not strip dots — a.b@ and ab@ are two mailboxes almost everywhere', () => {
		assert.equal(normaliseEmail('a.b@desk.com').key, 'a.b@desk.com');
	});

	it('accepts the addresses people actually have', () => {
		for (const address of [
			'ada+trading@desk.com',
			'ada_lovelace@sub.desk.co.uk',
			"o'hara@desk.com".replace("'", ''),
			'a@b.co'
		]) {
			assert.equal(normaliseEmail(address).key, address.toLowerCase());
		}
	});

	it('refuses what is not an address', () => {
		for (const bad of ['', '   ', 'ada', 'ada@', '@desk.com', 'ada@desk', 'a b@desk.com', 42]) {
			assert.throws(() => normaliseEmail(bad), `${JSON.stringify(bad)} should be refused`);
		}
	});

	it('refuses one longer than a mail server would accept', () => {
		refuses(() => normaliseEmail(`${'a'.repeat(250)}@desk.com`), 'email_invalid');
	});
});

describe('normaliseName', () => {
	it('collapses whitespace', () => {
		assert.equal(normaliseName('  Ada   Byron\tKing '), 'Ada Byron King');
	});

	it('treats a newline as whitespace rather than as a refusal', () => {
		// A name pasted out of a document arrives with one. Collapsing it is the
		// friendlier answer *and* removes it from the string, which is what the
		// header-injection worry was about.
		assert.equal(normaliseName(`Ada${String.fromCharCode(10)}King`), 'Ada King');
	});

	it('refuses blank, over-long, and non-whitespace control characters', () => {
		refuses(() => normaliseName('  '), 'name_required');
		refuses(() => normaliseName('x'.repeat(MAX_NAME_LENGTH + 1)), 'name_too_long');
		refuses(() => normaliseName(`Ada${String.fromCharCode(0)}King`), 'name_invalid');
		refuses(() => normaliseName(`Ada${String.fromCharCode(127)}King`), 'name_invalid');
	});
});

describe('assertPasswordAllowed', () => {
	it('enforces exactly what the signup form promises', () => {
		assert.equal(assertPasswordAllowed('analytical1engine'), 'analytical1engine');
		assert.equal(assertPasswordAllowed('ten chars!!'), 'ten chars!!', 'a space is not a letter');

		refuses(() => assertPasswordAllowed('short1'), 'password_weak');
		refuses(() => assertPasswordAllowed('allletters'), 'password_weak');
		refuses(() => assertPasswordAllowed(''), 'password_required');
		refuses(() => assertPasswordAllowed('x'.repeat(201)), 'password_too_long');
	});

	it('counts non-Latin letters as letters', () => {
		// A rule written as `[^a-zA-Z]` would call every character here a
		// non-letter and wave a ten-character all-letter password through.
		refuses(() => assertPasswordAllowed('ααββγγδδεε'), 'password_weak');
		assert.equal(assertPasswordAllowed('ααββγγδδε1'), 'ααββγγδδε1');
	});
});

describe('initialsOf', () => {
	it('takes the first and last word', () => {
		assert.equal(initialsOf('Ada Lovelace'), 'AL');
		assert.equal(initialsOf('Ada Byron King'), 'AK');
	});

	it('handles a mononym and a name outside the BMP', () => {
		assert.equal(initialsOf('Prince'), 'P');
		assert.equal(initialsOf('𝒜da Lovelace'), '𝒜L'.toUpperCase());
	});
});
