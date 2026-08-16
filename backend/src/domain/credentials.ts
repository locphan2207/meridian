/**
 * What counts as a name, an email and a password.
 *
 * Pure functions over strings — no database, no request — so the rules can be
 * unit tested by calling them, which is the same split `src/lib/domain/` keeps
 * one directory up.
 *
 * ## The password rule is the design's rule
 *
 * The signup form renders "At least 10 characters, one of them not a letter"
 * under the field, and `auth.svelte.ts` turns that hint green at ten
 * characters. The server enforces exactly that and not a byte more. A server
 * that quietly wanted a symbol as well would reject a password the form had
 * just marked as acceptable, and the person filling it in would have no way to
 * find out what was actually wrong.
 *
 * There is no maximum-strength theatre here either: no forced character
 * classes, no expiry, no "not similar to your email". Length is the property
 * that matters, and the rest mostly pushes people toward `Password1!`.
 */

import { unprocessable } from '../http/respond.ts';

export const MIN_PASSWORD_LENGTH = 10;
/** scrypt hashes whatever it is given, so the cap is about work, not storage. */
export const MAX_PASSWORD_LENGTH = 200;
export const MAX_NAME_LENGTH = 80;
/** The longest an address can be and still be deliverable, per RFC 5321. */
export const MAX_EMAIL_LENGTH = 254;

/**
 * Deliberately not the RFC 5322 grammar.
 *
 * That grammar admits quoted strings, comments and nested parentheses, and the
 * regex people copy for it is famously unreadable and still wrong. This asks
 * the only question worth asking of a typed address — is there a local part, an
 * `@`, and a dotted domain — and leaves the rest to the fact that nothing here
 * sends mail.
 */
const EMAIL =
	/^[^\s@,;:<>"'()[\]\\]{1,64}@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

export interface Email {
	/** Lowercased. The unique key, and what a sign-in matches against. */
	key: string;
	/** As typed, for display. */
	display: string;
}

/**
 * C0 controls and DEL.
 *
 * Written as a scan rather than a character class because a literal control
 * character in a regex source is invisible in every editor and diff it passes
 * through — including the one reviewing this file.
 */
function hasControlCharacter(text: string): boolean {
	for (const char of text) {
		const code = char.codePointAt(0) ?? 0;
		if (code < 0x20 || code === 0x7f) return true;
	}
	return false;
}

export function normaliseEmail(raw: unknown): Email {
	if (typeof raw !== 'string') {
		throw unprocessable('Enter your email address', { code: 'email_required', field: 'email' });
	}

	const display = raw.trim();
	if (!display) {
		throw unprocessable('Enter your email address', { code: 'email_required', field: 'email' });
	}
	if (display.length > MAX_EMAIL_LENGTH || !EMAIL.test(display)) {
		throw unprocessable('That does not look like an email address', {
			code: 'email_invalid',
			field: 'email'
		});
	}

	// Only the case is folded. Gmail treats `a.b@` and `ab@` as one mailbox and
	// most providers do not, so stripping dots would merge two accounts that the
	// rest of the world considers separate people.
	return { key: display.toLowerCase(), display };
}

export function normaliseName(raw: unknown): string {
	if (typeof raw !== 'string') {
		throw unprocessable('Enter your name', { code: 'name_required', field: 'fullName' });
	}

	// Collapse runs of whitespace: a name pasted out of a spreadsheet arrives
	// with a tab in it more often than you would think.
	const name = raw.replace(/\s+/g, ' ').trim();

	if (!name) {
		throw unprocessable('Enter your name', { code: 'name_required', field: 'fullName' });
	}
	if (name.length > MAX_NAME_LENGTH) {
		throw unprocessable(`Names are limited to ${MAX_NAME_LENGTH} characters`, {
			code: 'name_too_long',
			field: 'fullName'
		});
	}
	if (hasControlCharacter(name)) {
		throw unprocessable('That name contains characters we cannot store', {
			code: 'name_invalid',
			field: 'fullName'
		});
	}

	return name;
}

/** Throws unless the password meets the rule the signup form states. */
export function assertPasswordAllowed(raw: unknown, field = 'password'): string {
	if (typeof raw !== 'string' || !raw) {
		throw unprocessable('Enter a password', { code: 'password_required', field });
	}
	if (raw.length > MAX_PASSWORD_LENGTH) {
		throw unprocessable(`Passwords are limited to ${MAX_PASSWORD_LENGTH} characters`, {
			code: 'password_too_long',
			field
		});
	}
	if (raw.length < MIN_PASSWORD_LENGTH || !/[^\p{L}]/u.test(raw)) {
		throw unprocessable('Use at least 10 characters, one of them not a letter', {
			code: 'password_weak',
			field
		});
	}
	return raw;
}

/**
 * Two letters for the rail's avatar: `Ada Lovelace` -> `AL`.
 *
 * Derived rather than stored, so it cannot drift out of step with the name. The
 * first character of the whole string is the fallback, which is what makes it
 * work for a mononym, a name in a script with no case, or an address someone
 * typed into the name field.
 */
export function initialsOf(name: string): string {
	const words = name.split(' ').filter(Boolean);
	const first = words[0];
	if (!first) return '?';

	const last = words.length > 1 ? words[words.length - 1] : undefined;
	// `[...word]` iterates code points, so an initial outside the BMP survives
	// instead of being cut in half.
	const head = [...first][0] ?? '';
	const tail = last ? ([...last][0] ?? '') : '';
	return (head + tail).toUpperCase();
}
