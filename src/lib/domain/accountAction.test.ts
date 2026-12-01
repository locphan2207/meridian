import { describe, expect, it } from 'vitest';
import {
	actionCode,
	actionFailure,
	actionMode,
	actionWords,
	addressAfter,
	appliedMode,
	resetRedirect
} from './accountAction';

describe('actionMode', () => {
	it('reads the four modes Identity Platform sends', () => {
		for (const mode of ['resetPassword', 'verifyEmail', 'verifyAndChangeEmail', 'recoverEmail']) {
			expect(actionMode(mode)).toBe(mode);
		}
	});

	it('rejects anything else rather than defaulting to a reset', () => {
		for (const raw of [null, undefined, '', 'bogus', 'ResetPassword', 'signIn', 'revertSecondFactorAddition', 7]) {
			expect(actionMode(raw)).toBeNull();
		}
	});

	it('applies every mode but the reset, which keeps its own form', () => {
		expect(appliedMode('verifyEmail')).toBe('verifyEmail');
		expect(appliedMode('recoverEmail')).toBe('recoverEmail');
		expect(appliedMode('resetPassword')).toBeNull();
		expect(appliedMode('bogus')).toBeNull();
	});
});

describe('actionCode', () => {
	it('trims, and refuses an empty, a non-string or an oversized code', () => {
		expect(actionCode('  abc-123 ')).toBe('abc-123');
		expect(actionCode('')).toBeNull();
		expect(actionCode('   ')).toBeNull();
		expect(actionCode(42)).toBeNull();
		expect(actionCode('x'.repeat(513))).toBeNull();
	});
});

describe('the page’s words', () => {
	it('says what each applied mode did, with the address it now has', () => {
		expect(actionWords({ mode: 'verifyEmail', email: 'ada@desk.com' }).title).toBe('Email confirmed.');
		expect(actionWords({ mode: 'verifyAndChangeEmail', email: 'ada@analytical.engine' }).line).toBe(
			'Your email is now ada@analytical.engine.'
		);
		const undo = actionWords({ mode: 'recoverEmail', email: 'ada@desk.com' });
		expect(undo.line).toBe('Your email change was undone. Your email is ada@desk.com again.');
		expect(undo.nudge).toMatch(/password/);
	});

	it('only the undo nudges toward a new password', () => {
		expect(actionWords({ mode: 'verifyEmail' }).nudge).toBeUndefined();
		expect(actionWords({ mode: 'verifyAndChangeEmail' }).nudge).toBeUndefined();
	});

	it('never invents an address it was not told', () => {
		expect(actionWords({ mode: 'verifyEmail' }).line).toBeUndefined();
		expect(actionWords({ mode: 'verifyAndChangeEmail' }).line).toBe('Your email has changed.');
		expect(actionWords({ mode: 'recoverEmail' }).line).toBe('Your email change was undone.');
	});

	it('fails a change in the design’s words, and every failure says nothing changed', () => {
		expect(actionFailure('verifyAndChangeEmail')).toBe("That link can't be used. Your email is unchanged.");
		for (const mode of ['verifyEmail', 'verifyAndChangeEmail', 'recoverEmail'] as const) {
			expect(actionFailure(mode)).toMatch(/^That link can't be used\. /);
		}
	});
});

describe('addressAfter', () => {
	const reported = { email: 'ada@desk.com', newEmail: 'ada@analytical.engine' };

	it('is the new address for a change, and the reported one otherwise', () => {
		expect(addressAfter('verifyAndChangeEmail', reported)).toBe('ada@analytical.engine');
		expect(addressAfter('verifyEmail', reported)).toBe('ada@desk.com');
		expect(addressAfter('recoverEmail', reported)).toBe('ada@desk.com');
		expect(addressAfter('verifyAndChangeEmail', { email: 'ada@desk.com' })).toBeUndefined();
	});
});

describe('resetRedirect', () => {
	it('keeps the whole query and calls a mode-less link a reset', () => {
		const url = resetRedirect(new URLSearchParams('oobCode=abc&apiKey=k&lang=en'));
		const [path, query] = url.split('?');
		expect(path).toBe('/account/action');
		const params = new URLSearchParams(query);
		expect(params.get('mode')).toBe('resetPassword');
		expect(params.get('oobCode')).toBe('abc');
		expect(params.get('apiKey')).toBe('k');
		expect(params.get('lang')).toBe('en');
	});

	it('leaves a mode that is there alone, even one the action page will refuse', () => {
		expect(resetRedirect(new URLSearchParams('mode=verifyEmail&oobCode=x'))).toBe(
			'/account/action?mode=verifyEmail&oobCode=x'
		);
		expect(resetRedirect(new URLSearchParams('mode=bogus'))).toBe('/account/action?mode=bogus');
	});
});
