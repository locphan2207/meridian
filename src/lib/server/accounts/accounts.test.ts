/**
 * The account operations, against the in-memory drivers.
 *
 * No network, no cloud project, no port — the operations take a cookie jar and
 * a caller, so the whole flow (sign up, read, patch, replace a list, delete)
 * runs in the same process as the pure tests and finishes in about a second.
 * That is the entire reason `ports.ts` exists.
 *
 * The properties under test are mostly the ones that are *not* visible in a
 * response body: that a wrong password and an unknown address are answered
 * identically, that a session cookie is `httpOnly`, that one account cannot
 * reach another's list, and that deleting takes the data with it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cookies } from '@sveltejs/kit';

// The tape is what a new account's watchlist is seeded from, and it is a live
// upstream read. Stubbed so the suite stays offline; `seedSymbols` swallowing a
// failure is covered by the case where this rejects.
vi.mock('$lib/server/tape', () => ({
	screenerUniverse: vi.fn(async (limit: number) =>
		['NVDA', 'AAPL', 'MSFT', 'AMZN', 'META', 'AVGO', 'TSLA', 'BRK.B']
			.slice(0, limit)
			.map((symbol) => ({ symbol, name: symbol, px: 1, pct: 0, marketCap: 1, sector: '', industry: '' }))
	)
}));

const { setDrivers } = await import('./drivers');
const { AccountError } = await import('./ports');
const { memoryIdentity } = await import('./identity-memory');
const { memoryStore } = await import('./store-memory');
const { sessionCookieName } = await import('./session');
const { resetThrottles, SIGNIN_PER_EMAIL } = await import('./throttle');
const accounts = await import('./index');
const tape = await import('$lib/server/tape');
const { InvalidInput, LIST_ID, PLUS_LISTS, MAX_WATCHLIST } = await import('$lib/domain/account');
const { resetBillingConfig } = await import('$lib/server/billing/config');
import {
	isLockedList,
	isLocked,
	type ApiList,
	type ApiLockedList,
	type ApiNoteIndexAnswer,
	type ApiSymbolNotes
} from '$lib/data/api';

const notesOf = (answer: ApiSymbolNotes) => answer.notes;
const rowsOf = (answer: ApiNoteIndexAnswer) => {
	if (isLocked(answer)) throw new Error('a locked index where the whole was expected');
	return answer.rows;
};
/** An open list's symbols; `undefined` for a missing or locked one. */
const symbolsOf = (list: ApiList | ApiLockedList | undefined) => (list && !isLockedList(list) ? list.symbols : undefined);
const { accounts: drivers } = await import('./drivers');

/** A cookie jar with the two behaviours the operations use: set and delete. */
function jar() {
	const store = new Map<string, string>();
	const cookies = {
		get: (name: string) => store.get(name),
		getAll: () => [...store].map(([name, value]) => ({ name, value })),
		set: (name: string, value: string) => store.set(name, value),
		delete: (name: string) => store.delete(name),
		serialize: () => ''
	} as unknown as Cookies;

	return { cookies, store };
}

const ACCOUNT = { fullName: 'Ada Lovelace', email: 'ada@desk.com', password: 'analytical1engine' };

function caller(ip = '198.51.100.7') {
	const { cookies, store } = jar();
	return { caller: { cookies, ip }, cookies, store };
}

/** The session a cookie jar currently holds, as the hooks would resolve it. */
async function sessionOf(store: Map<string, string>) {
	const raw = store.get(sessionCookieName());
	if (!raw) return null;
	return drivers().identity.verifySession(raw, false);
}

beforeEach(() => {
	// A fresh pair per test: two suites in one process must not share accounts.
	setDrivers({ identity: memoryIdentity(), store: memoryStore() });
	resetThrottles();
	accounts.resetVerifiedLookups();
});

describe('signing up', () => {
	it('creates the account, seeds the rail from the live tape, and signs in', async () => {
		const ada = caller();
		const account = await accounts.signUp({ ...ACCOUNT, remember: true }, ada.caller);

		expect(account.user.email).toBe(ACCOUNT.email);
		expect(account.user.displayName).toBe('Ada Lovelace');
		expect(account.user.initials).toBe('AL');
		expect(account.prefs.chartRange).toBe('3M');
		// The eight largest names on the tape, not eight names typed into a
		// constant — the whole point of seeding from `screenerUniverse`.
		expect(symbolsOf(account.lists[0])).toEqual([
			'NVDA',
			'AAPL',
			'MSFT',
			'AMZN',
			'META',
			'AVGO',
			'TSLA',
			'BRK.B'
		]);
		expect(ada.store.get(sessionCookieName())).toBeTruthy();
	});

	it('needs no name: absent stays absent, initials come from the address', async () => {
		for (const fullName of [undefined, '', '   ']) {
			resetThrottles();
			setDrivers({ identity: memoryIdentity(), store: memoryStore() });
			const account = await accounts.signUp({ ...ACCOUNT, fullName }, caller().caller);
			expect(account.user.displayName).toBeUndefined();
			expect(account.user.initials).toBe('A');
		}
	});

	it('starts from the browser’s list when the sign-up brings one', async () => {
		const account = await accounts.signUp(
			{ ...ACCOUNT, watchlist: ['TSLA', 'JPM', 'BRK.B'] },
			caller().caller
		);
		expect(symbolsOf(account.lists[0])).toEqual(['TSLA', 'JPM', 'BRK.B']);
	});

	it('drops what is not a ticker from the browser’s list, and caps it', async () => {
		const letters = 'ABCDEFGHIJ';
		const many = [...letters].flatMap((a) => [...letters].map((b) => a + b));
		const account = await accounts.signUp(
			{ ...ACCOUNT, watchlist: ['not a ticker', 'tsla', 7, 'TSLA', ...many] },
			caller().caller
		);
		const symbols = symbolsOf(account.lists[0]) ?? [];
		expect(symbols.length).toBe(MAX_WATCHLIST);
		expect(symbols.slice(0, 3)).toEqual(['TSLA', 'AA', 'AB']);
	});

	it('falls back to the tape for an empty or junk browser list', async () => {
		const empty = await accounts.signUp({ ...ACCOUNT, watchlist: [] }, caller().caller);
		expect(symbolsOf(empty.lists[0])).toHaveLength(8);
		expect(symbolsOf(empty.lists[0])?.[0]).toBe('NVDA');

		const junk = await accounts.signUp(
			{ ...ACCOUNT, email: 'grace@desk.com', watchlist: ['$$$', null] },
			caller().caller
		);
		expect(symbolsOf(junk.lists[0])?.[0]).toBe('NVDA');
	});

	it('starts empty, and still signs up, when the tape read fails', async () => {
		vi.mocked(tape.screenerUniverse).mockRejectedValueOnce(new Error('Nasdaq is slow'));
		const ada = caller();
		const account = await accounts.signUp({ ...ACCOUNT }, ada.caller);
		expect(symbolsOf(account.lists[0]) ?? []).toEqual([]);
		expect(ada.store.get(sessionCookieName())).toBeTruthy();
	});

	it('does not read the tape when the browser’s list seeds the account', async () => {
		vi.mocked(tape.screenerUniverse).mockClear();
		await accounts.signUp({ ...ACCOUNT, watchlist: ['AMD'] }, caller().caller);
		expect(tape.screenerUniverse).not.toHaveBeenCalled();
	});

	it('never puts a credential in the response', async () => {
		const ada = caller();
		const account = await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const serialised = JSON.stringify(account);

		expect(serialised).not.toContain(ACCOUNT.password);
		// `passwordUpdatedAt` is a time, the one key allowed to name the password.
		expect(typeof account.user.passwordUpdatedAt).toBe('number');
		expect(serialised.replace('"passwordUpdatedAt"', '')).not.toMatch(
			/scrypt|idToken|refreshToken|password/i
		);
	});

	it('holds the password to the rule the form states', async () => {
		const ada = caller();
		await expect(
			accounts.signUp({ ...ACCOUNT, password: 'onlylettersinhere' }, ada.caller)
		).rejects.toMatchObject({ code: 'password_weak', field: 'password' });
	});

	it('refuses an address that already has an account', async () => {
		await accounts.signUp({ ...ACCOUNT }, caller().caller);
		await expect(
			accounts.signUp({ ...ACCOUNT, email: 'ADA@Desk.com' }, caller().caller)
		).rejects.toMatchObject({ code: 'email_taken', status: 409 });
	});
});

describe('signing in', () => {
	it('answers a wrong password and an unknown address identically', async () => {
		await accounts.signUp({ ...ACCOUNT }, caller().caller);

		const wrong = await accounts
			.signIn({ email: ACCOUNT.email, password: 'notthepassword1' }, caller('203.0.113.1').caller)
			.catch((e) => e);
		const unknown = await accounts
			.signIn({ email: 'nobody@desk.com', password: 'notthepassword1' }, caller('203.0.113.2').caller)
			.catch((e) => e);

		expect(wrong.status).toBe(401);
		expect(wrong.code).toBe('bad_credentials');
		expect(unknown.message).toBe(wrong.message);
		expect(unknown.code).toBe(wrong.code);
	});

	it('hands back the whole account, so the shell hydrates in one call', async () => {
		await accounts.signUp({ ...ACCOUNT }, caller().caller);

		const laptop = caller('192.0.2.10');
		const account = await accounts.signIn(
			{ email: 'ADA@desk.com', password: ACCOUNT.password },
			laptop.caller
		);

		expect(account.user.email).toBe(ACCOUNT.email);
		expect(symbolsOf(account.lists[0])?.length).toBe(8);
		expect(laptop.store.get(sessionCookieName())).toBeTruthy();
	});

	it('locks out after enough attempts against one address, then forgives a success', async () => {
		await accounts.signUp({ ...ACCOUNT }, caller().caller);

		let last: unknown;
		for (let i = 0; i <= SIGNIN_PER_EMAIL.limit; i++) {
			last = await accounts
				.signIn({ email: ACCOUNT.email, password: `wrong-guess-${i}` }, caller('203.0.113.9').caller)
				.catch((e) => e);
		}
		expect((last as { name?: string }).name).toBe('Throttled');

		// The per-address bucket is spent, so even a different machine with the
		// right password waits. That is the point — a spray cannot be spread.
		const elsewhere = await accounts
			.signIn({ email: ACCOUNT.email, password: ACCOUNT.password }, caller('198.51.100.99').caller)
			.catch((e) => e);
		expect((elsewhere as { name?: string }).name).toBe('Throttled');
	});
});

describe('the account', () => {
	it('needs a session', async () => {
		await expect(accounts.readAccount(null)).rejects.toMatchObject({
			status: 401,
			code: 'unauthenticated'
		});
	});

	it('reads back what was stored', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);

		const account = await accounts.readAccount(await sessionOf(ada.store));
		expect(account.user.email).toBe(ACCOUNT.email);
		expect(account.prefs.showMean20).toBe(true);
	});

	it("answers with this session's sign-in time, not the account's creation", async () => {
		const ada = caller();
		const before = Date.now();
		const signedUp = await accounts.signUp({ ...ACCOUNT }, ada.caller);
		expect(signedUp.user.authAt).toBeGreaterThanOrEqual(before);

		const session = await sessionOf(ada.store);
		const read = await accounts.readAccount(session);
		expect(read.user.authAt).toBe(session!.authAt);
		const patched = await accounts.patchAccount(session, { displayName: 'Ada' });
		expect(patched.user.authAt).toBe(session!.authAt);

		const later = caller('198.51.100.8');
		const signedIn = await accounts.signIn({ email: ACCOUNT.email, password: ACCOUNT.password }, later.caller);
		const second = await sessionOf(later.store);
		expect(signedIn.user.authAt).toBeGreaterThanOrEqual(second!.authAt);
	});

	it('patches a name and a preference, and answers with the settled state', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const session = await sessionOf(ada.store);

		const renamed = await accounts.patchAccount(session, { displayName: '  Ada  King  ' });
		expect(renamed.user.displayName).toBe('Ada King');
		expect(renamed.user.initials).toBe('AK');

		const tuned = await accounts.patchAccount(session, { prefs: { chartRange: '1Y' } });
		expect(tuned.prefs.chartRange).toBe('1Y');
		expect(tuned.prefs.drawerTab).toBe('overview');
		expect(tuned.user.displayName).toBe('Ada King');
	});

	it('refuses a preference the terminal could not render', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const session = await sessionOf(ada.store);

		await expect(
			accounts.patchAccount(session, { prefs: { chartRange: '2W' as never } })
		).rejects.toMatchObject({ field: 'chartRange' });

		// Nothing partial was written.
		expect((await accounts.readAccount(session)).prefs.chartRange).toBe('3M');
	});

	it('says so when a patch changes nothing', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		await expect(
			accounts.patchAccount(await sessionOf(ada.store), {})
		).rejects.toMatchObject({ code: 'nothing_to_change' });
	});
});

describe('the watchlist', () => {
	it('replaces wholesale, and takes an empty list', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const session = await sessionOf(ada.store);

		const reordered = await accounts.putList(session, 'watchlist', {
			symbols: ['spy', 'AAPL', 'nvda']
		});
		expect(reordered.symbols).toEqual(['SPY', 'AAPL', 'NVDA']);

		const cleared = await accounts.putList(session, 'watchlist', { symbols: [] });
		expect(cleared.symbols).toEqual([]);
	});

	it('refuses a malformed ticker and an unknown list', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const session = await sessionOf(ada.store);

		await expect(
			accounts.putList(session, 'watchlist', { symbols: ['NVDA', '../etc/passwd'] })
		).rejects.toMatchObject({ code: 'symbol_invalid' });

		await expect(
			accounts.putList(session, 'someone-elses-list', { symbols: [] })
		).rejects.toMatchObject({ status: 404 });
	});

	it('is private to its owner', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const adaSession = await sessionOf(ada.store);
		await accounts.putList(adaSession, 'watchlist', { symbols: ['NVDA'] });

		const grace = caller('192.0.2.44');
		await accounts.signUp({ ...ACCOUNT, email: 'grace@desk.com' }, grace.caller);
		const graceSession = await sessionOf(grace.store);

		await accounts.putList(graceSession, 'watchlist', { symbols: ['TSLA'] });

		expect(symbolsOf((await accounts.readAccount(adaSession)).lists[0])).toEqual(['NVDA']);
		expect(symbolsOf((await accounts.readAccount(graceSession)).lists[0])).toEqual(['TSLA']);
	});

	it('survives a sign-out and a sign-in on another browser', async () => {
		const desk = caller();
		await accounts.signUp({ ...ACCOUNT }, desk.caller);
		await accounts.putList(await sessionOf(desk.store), 'watchlist', { symbols: ['BRK.B', 'SPY'] });
		await accounts.signOut(desk.caller, await sessionOf(desk.store), false);

		expect(desk.store.get(sessionCookieName())).toBeUndefined();

		const laptop = caller('192.0.2.77');
		const account = await accounts.signIn(
			{ email: ACCOUNT.email, password: ACCOUNT.password },
			laptop.caller
		);
		expect(symbolsOf(account.lists[0])).toEqual(['BRK.B', 'SPY']);
	});
});

describe('two watchlists (#317)', () => {
	it('creates a list with a server-set id, up to the cap and no further', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const session = await sessionOf(ada.store);

		const semis = await accounts.createList(session, {
			name: '  Semis ',
			id: 'chosen-by-client',
			symbols: ['nvda', 'AMD']
		} as never);
		expect(semis.name).toBe('Semis');
		expect(semis.id).not.toBe('chosen-by-client');
		expect(semis.id).toMatch(LIST_ID);
		expect(semis.symbols).toEqual(['NVDA', 'AMD']);

		const lists = (await accounts.readAccount(session)).lists;
		expect(lists.map((l) => l.id)).toEqual(['watchlist', semis.id]);

		// Billing off, nothing is gated: the cap is Plus's ten.
		for (let n = 3; n <= PLUS_LISTS; n++) await accounts.createList(session, { name: `List ${n}` });
		expect((await accounts.readAccount(session)).lists).toHaveLength(PLUS_LISTS);

		await expect(accounts.createList(session, { name: 'Eleventh' })).rejects.toMatchObject({
			code: 'lists_full',
			field: 'lists'
		});
	});

	it('refuses a blank or overlong name as a 422 naming the field', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const session = await sessionOf(ada.store);

		for (const name of [undefined, '   ', 'x'.repeat(41)]) {
			const failed = await accounts.createList(session, { name }).catch((e) => e);
			expect(failed).toBeInstanceOf(InvalidInput);
			expect(failed).toMatchObject({ field: 'name' });
			expect(accounts.accountFailure(failed).status).toBe(422);
		}
	});

	it('renames through the list write, keeping its symbols in the same PUT', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const session = await sessionOf(ada.store);

		const renamed = await accounts.putList(session, 'watchlist', {
			name: 'Core',
			symbols: ['SPY']
		});
		expect(renamed).toMatchObject({ id: 'watchlist', name: 'Core', symbols: ['SPY'] });

		// Absent name keeps it; a blank one is refused.
		expect((await accounts.putList(session, 'watchlist', { symbols: [] })).name).toBe('Core');
		await expect(
			accounts.putList(session, 'watchlist', { name: ' ', symbols: [] })
		).rejects.toMatchObject({ code: 'list_name_required', field: 'name' });
	});

	it('deletes a list, never the last one, and 404s one the account lacks', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const session = await sessionOf(ada.store);
		const semis = await accounts.createList(session, { name: 'Semis' });

		await expect(accounts.deleteList(session, 'nope')).rejects.toMatchObject({ status: 404 });

		await accounts.deleteList(session, 'watchlist');
		expect((await accounts.readAccount(session)).lists.map((l) => l.id)).toEqual([semis.id]);

		const last = await accounts.deleteList(session, semis.id).catch((e) => e);
		expect(last).toMatchObject({ code: 'list_last', field: 'id' });
		expect(accounts.accountFailure(last).status).toBe(422);

		// A deleted list cannot be written back into existence by a late PUT.
		await expect(
			accounts.putList(session, 'watchlist', { symbols: ['SPY'] })
		).rejects.toMatchObject({ status: 404 });
	});

	it('keeps prefs.activeList, and lets null forget it', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const session = await sessionOf(ada.store);
		const semis = await accounts.createList(session, { name: 'Semis' });

		const set = await accounts.patchAccount(session, { prefs: { activeList: semis.id } });
		expect(set.prefs.activeList).toBe(semis.id);

		await expect(
			accounts.patchAccount(session, { prefs: { activeList: '../x' } })
		).rejects.toMatchObject({ code: 'pref_invalid', field: 'activeList' });

		const cleared = await accounts.patchAccount(session, { prefs: { activeList: null } });
		expect(cleared.prefs.activeList).toBeUndefined();
	});

	it('is private to its owner', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const semis = await accounts.createList(await sessionOf(ada.store), { name: 'Semis' });

		const grace = caller('192.0.2.44');
		await accounts.signUp({ ...ACCOUNT, email: 'grace@desk.com' }, grace.caller);
		const graceSession = await sessionOf(grace.store);

		await expect(accounts.deleteList(graceSession, semis.id)).rejects.toMatchObject({ status: 404 });
		await expect(
			accounts.putList(graceSession, semis.id, { symbols: [] })
		).rejects.toMatchObject({ status: 404 });
	});

	it('needs a session', async () => {
		await expect(accounts.createList(null, { name: 'Semis' })).rejects.toMatchObject({ status: 401 });
		await expect(accounts.deleteList(null, 'watchlist')).rejects.toMatchObject({ status: 401 });
	});
});

describe('sessions', () => {
	it('signs out one browser without touching the other', async () => {
		const desk = caller();
		await accounts.signUp({ ...ACCOUNT }, desk.caller);
		const laptop = caller('192.0.2.55');
		await accounts.signIn({ email: ACCOUNT.email, password: ACCOUNT.password }, laptop.caller);

		await accounts.signOut(desk.caller, await sessionOf(desk.store), false);

		expect(await sessionOf(desk.store)).toBeNull();
		expect(await sessionOf(laptop.store)).not.toBeNull();
	});

	it('signs out everywhere when asked', async () => {
		const desk = caller();
		await accounts.signUp({ ...ACCOUNT }, desk.caller);
		const laptop = caller('192.0.2.56');
		await accounts.signIn({ email: ACCOUNT.email, password: ACCOUNT.password }, laptop.caller);

		await accounts.signOut(desk.caller, await sessionOf(desk.store), true);

		expect(await sessionOf(laptop.store)).toBeNull();
	});
});

describe('deleting the account', () => {
	it('takes the data and the credential with it, and frees the address', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const session = await sessionOf(ada.store);

		await accounts.deleteAccount(ada.caller, session);

		expect(ada.store.get(sessionCookieName())).toBeUndefined();
		await expect(accounts.readAccount(session)).rejects.toMatchObject({ status: 401 });

		const signIn = await accounts
			.signIn({ email: ACCOUNT.email, password: ACCOUNT.password }, caller('192.0.2.90').caller)
			.catch((e) => e);
		expect(signIn.code).toBe('bad_credentials');

		// A delete that left the address taken would be a hidden account rather
		// than a deleted one.
		const reused = await accounts.signUp({ ...ACCOUNT }, caller('192.0.2.91').caller);
		expect(reused.user.email).toBe(ACCOUNT.email);
	});
});

describe('password reset', () => {
	it('says nothing about whether the address exists', async () => {
		await accounts.signUp({ ...ACCOUNT }, caller().caller);

		// Both resolve, and neither returns anything to tell them apart.
		await expect(
			accounts.requestPasswordReset({ email: ACCOUNT.email }, caller('192.0.2.1').caller)
		).resolves.toBeUndefined();
		await expect(
			accounts.requestPasswordReset({ email: 'nobody@desk.com' }, caller('192.0.2.2').caller)
		).resolves.toBeUndefined();
	});

	/** The code from the link the memory driver logs in place of a mail. */
	async function resetCode(): Promise<string> {
		const log = vi.spyOn(console, 'info').mockImplementation(() => {});
		await accounts.requestPasswordReset({ email: ACCOUNT.email }, caller('192.0.2.3').caller);
		const line = String(log.mock.calls.at(-1)?.[0] ?? '');
		log.mockRestore();
		return /oobCode=([\w-]+)/.exec(line)?.[1] ?? '';
	}

	it('holds the new password to the rule the form states, and keeps the link usable', async () => {
		await accounts.signUp({ ...ACCOUNT }, caller().caller);
		const code = await resetCode();

		await expect(
			accounts.confirmPasswordReset({ code, password: 'onlylettersinhere' }, caller().caller)
		).rejects.toMatchObject({ code: 'password_weak', field: 'password' });

		// The refusal happened before the code was spent.
		await expect(
			accounts.confirmPasswordReset({ code, password: 'new-engine-2' }, caller().caller)
		).resolves.toBeUndefined();
	});

	it('changes the password, ends the old sessions, and spends the link', async () => {
		const before = caller();
		await accounts.signUp({ ...ACCOUNT }, before.caller);
		const code = await resetCode();

		await accounts.confirmPasswordReset({ code, password: 'new-engine-2' }, caller().caller);

		expect(await sessionOf(before.store)).toBeNull();
		await expect(
			accounts.signIn({ email: ACCOUNT.email, password: ACCOUNT.password }, caller().caller)
		).rejects.toMatchObject({ status: 401 });
		await expect(
			accounts.signIn({ email: ACCOUNT.email, password: 'new-engine-2' }, caller().caller)
		).resolves.toBeDefined();

		await expect(
			accounts.confirmPasswordReset({ code, password: 'another-one-3' }, caller().caller)
		).rejects.toMatchObject({ status: 400, code: 'reset_link_invalid' });
	});

	it('refuses a link it never sent', async () => {
		await expect(
			accounts.confirmPasswordReset({ code: 'made-up', password: 'new-engine-2' }, caller().caller)
		).rejects.toMatchObject({ status: 400, code: 'reset_link_invalid' });
	});
});

describe('the email action link (#324)', () => {
	/** The memory driver stands in for the mail Identity Platform would send. */
	function mint(request: Parameters<ReturnType<typeof memoryIdentity>['mintActionCode']>[0]) {
		const identity = drivers().identity as ReturnType<typeof memoryIdentity>;
		const log = vi.spyOn(console, 'info').mockImplementation(() => {});
		const code = identity.mintActionCode(request);
		log.mockRestore();
		return code ?? '';
	}

	const apply = (mode: unknown, oobCode: unknown, ip = '203.0.113.9') =>
		accounts.applyActionCode({ mode, oobCode }, caller(ip).caller);

	it('confirms an email, once', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const code = mint({ mode: 'verifyEmail', email: ACCOUNT.email });

		await expect(apply('verifyEmail', code)).resolves.toEqual({ mode: 'verifyEmail', email: ACCOUNT.email });
		expect((await sessionOf(ada.store))?.email).toBe(ACCOUNT.email);

		await expect(apply('verifyEmail', code)).rejects.toMatchObject({
			status: 400,
			code: 'action_link_invalid',
			message: "That link can't be used. Your email is not confirmed yet."
		});
	});

	it('changes the email, and the new address signs in', async () => {
		await accounts.signUp({ ...ACCOUNT }, caller().caller);
		const code = mint({ mode: 'verifyAndChangeEmail', email: ACCOUNT.email, to: 'ada@analytical.engine' });

		await expect(apply('verifyAndChangeEmail', code)).resolves.toEqual({
			mode: 'verifyAndChangeEmail',
			email: 'ada@analytical.engine'
		});
		await expect(
			accounts.signIn({ email: 'ada@analytical.engine', password: ACCOUNT.password }, caller().caller)
		).resolves.toBeDefined();
		await expect(
			accounts.signIn({ email: ACCOUNT.email, password: ACCOUNT.password }, caller().caller)
		).rejects.toMatchObject({ status: 401 });
	});

	it('undoes a change, back to the old address', async () => {
		await accounts.signUp({ ...ACCOUNT }, caller().caller);
		const change = mint({ mode: 'verifyAndChangeEmail', email: ACCOUNT.email, to: 'mallory@desk.com' });
		await apply('verifyAndChangeEmail', change);
		const undo = mint({ mode: 'recoverEmail', email: 'mallory@desk.com', to: ACCOUNT.email });

		await expect(apply('recoverEmail', undo)).resolves.toEqual({ mode: 'recoverEmail', email: ACCOUNT.email });
		await expect(
			accounts.signIn({ email: ACCOUNT.email, password: ACCOUNT.password }, caller().caller)
		).resolves.toBeDefined();
	});

	it('fails a change to a taken address exactly as it fails a made-up code', async () => {
		await accounts.signUp({ ...ACCOUNT }, caller().caller);
		await accounts.signUp({ ...ACCOUNT, email: 'babbage@desk.com' }, caller('192.0.2.50').caller);
		const taken = mint({ mode: 'verifyAndChangeEmail', email: ACCOUNT.email, to: 'babbage@desk.com' });

		const a = await apply('verifyAndChangeEmail', taken).catch((e) => e);
		const b = await apply('verifyAndChangeEmail', 'made-up').catch((e) => e);
		expect([a.status, a.code, a.message]).toEqual([b.status, b.code, b.message]);
		expect(a.message).toBe("That link can't be used. Your email is unchanged.");
	});

	it('refuses a code used under another mode, and a reset code', async () => {
		await accounts.signUp({ ...ACCOUNT }, caller().caller);
		const confirm = mint({ mode: 'verifyEmail', email: ACCOUNT.email });
		await expect(apply('recoverEmail', confirm)).rejects.toMatchObject({ status: 400 });
		// Not spent by the wrong mode.
		await expect(apply('verifyEmail', confirm)).resolves.toMatchObject({ mode: 'verifyEmail' });
	});

	it('answers an unknown or missing mode, and the reset, with a 404', async () => {
		for (const mode of ['bogus', undefined, 'resetPassword']) {
			await expect(apply(mode, 'whatever')).rejects.toMatchObject({ status: 404, code: 'action_unknown' });
		}
	});

	it('answers a missing code with the failure line', async () => {
		await expect(apply('verifyEmail', '')).rejects.toMatchObject({ status: 400, code: 'action_link_invalid' });
	});

	it('is throttled like the other signed-out routes', async () => {
		const ip = '198.51.100.99';
		for (let i = 0; i < 10; i++) await apply('verifyEmail', 'nope', ip).catch(() => {});
		await expect(apply('verifyEmail', 'nope', ip)).rejects.toMatchObject({ name: 'Throttled' });
	});
});

const emailRoute = await import('../../../routes/api/me/email/+server');
const verifyRoute = await import('../../../routes/api/me/email/verify/+server');
const actionRoute = await import('../../../routes/api/auth/action/+server');
const meRoute = await import('../../../routes/api/me/+server');

describe('confirm and change the email (#328)', () => {

	/** The mails the memory driver "sent": its console lines, with each link's code. */
	function outbox() {
		const lines: string[] = [];
		const spy = vi.spyOn(console, 'info').mockImplementation((line: string) => void lines.push(line));
		return {
			lines,
			codes: () => lines.map((line) => /oobCode=([\w-]+)/.exec(line)?.[1] ?? ''),
			restore: () => spy.mockRestore()
		};
	}

	/** A request event, as the hooks would hand a route one. */
	function event(
		session: Awaited<ReturnType<typeof sessionOf>>,
		body?: unknown,
		ip = '198.51.100.7'
	) {
		const { cookies } = jar();
		return {
			request: new Request('http://localhost/api', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body ?? {})
			}),
			locals: { session },
			cookies,
			getClientAddress: () => ip
		} as never;
	}

	async function signedUp(email = ACCOUNT.email, ip = '198.51.100.7') {
		const who = caller(ip);
		await accounts.signUp({ ...ACCOUNT, email }, who.caller);
		return (await sessionOf(who.store))!;
	}

	async function answer(response: Response) {
		return { status: response.status, body: await response.text() };
	}

	const me = async (session: Awaited<ReturnType<typeof sessionOf>>) =>
		(await (await meRoute.GET(event(session) as never)).json()).user;

	it('answers a taken and a free address identically, and mails only the free one', async () => {
		const ada = await signedUp();
		await signedUp('babbage@desk.com', '192.0.2.50');
		const mail = outbox();

		const taken = await answer(await emailRoute.POST(event(ada, { email: 'babbage@desk.com' })));
		const free = await answer(await emailRoute.POST(event(ada, { email: 'ada@analytical.engine' })));
		mail.restore();

		expect(taken).toEqual({ status: 204, body: '' });
		expect(free).toEqual(taken);
		expect(mail.lines).toHaveLength(1);
		expect(mail.lines[0]).toContain('verifyAndChangeEmail mail for ada@analytical.engine');
	});

	it('refuses a malformed address with a 422, before anything is sent', async () => {
		const ada = await signedUp();
		const mail = outbox();
		const response = await emailRoute.POST(event(ada, { email: 'not an address' }));
		mail.restore();
		expect(response.status).toBe(422);
		expect(await response.json()).toMatchObject({ field: 'email', code: 'email_invalid' });
		expect(mail.lines).toHaveLength(0);
	});

	it('needs no password inside ten minutes of signing in', async () => {
		const ada = await signedUp();
		const mail = outbox();
		const response = await emailRoute.POST(event(ada, { email: 'ada@analytical.engine' }));
		mail.restore();
		expect(response.status).toBe(204);
		expect(mail.lines).toHaveLength(1);
	});

	it('asks for the current password after ten minutes, and a wrong one is the sign-in 401', async () => {
		const fresh = await signedUp();
		const stale = { ...fresh, authAt: fresh.authAt - 11 * 60_000 };
		const mail = outbox();

		const none = await emailRoute.POST(event(stale, { email: 'ada@analytical.engine' }));
		const wrong = await emailRoute.POST(
			event(stale, { email: 'ada@analytical.engine', current: 'not the password1' })
		);
		expect(mail.lines).toHaveLength(0);
		const right = await emailRoute.POST(
			event(stale, { email: 'ada@analytical.engine', current: ACCOUNT.password })
		);
		mail.restore();

		for (const refused of [none, wrong]) {
			expect(refused.status).toBe(401);
			expect(await refused.json()).toMatchObject({
				error: 'Email or password is incorrect',
				code: 'bad_credentials',
				field: 'current'
			});
		}
		expect(right.status).toBe(204);
		expect(mail.lines).toHaveLength(1);
	});

	it('counts wrong current passwords against the sign-in throttle', async () => {
		const fresh = await signedUp();
		const stale = { ...fresh, authAt: fresh.authAt - 11 * 60_000 };
		const statuses: number[] = [];
		for (let i = 0; i < SIGNIN_PER_EMAIL.limit + 1; i++) {
			const response = await emailRoute.POST(
				event(stale, { email: 'ada@analytical.engine', current: 'wrong guess 1' }, `203.0.113.${i}`)
			);
			statuses.push(response.status);
		}
		expect(statuses.slice(0, -1).every((s) => s === 401)).toBe(true);
		expect(statuses.at(-1)).toBe(429);
	});

	it('is signed-in only', async () => {
		expect((await emailRoute.POST(event(null, { email: 'a@b.co' }))).status).toBe(401);
		expect((await verifyRoute.POST(event(null))).status).toBe(401);
	});

	it('sends the confirmation at most once a minute, and answers 204 either way', async () => {
		const ada = await signedUp();
		const mail = outbox();
		const first = await answer(await verifyRoute.POST(event(ada)));
		const second = await answer(await verifyRoute.POST(event(ada)));
		mail.restore();

		expect(first).toEqual({ status: 204, body: '' });
		expect(second).toEqual(first);
		expect(mail.lines).toHaveLength(1);
		expect(mail.lines[0]).toContain(`verifyEmail mail for ${ACCOUNT.email}`);
	});

	it('records when it sent, and /api/me says so; an account that never asked has no date', async () => {
		const ada = await signedUp();
		expect((await me(ada)).verifySentAt).toBeUndefined();

		const before = Date.now();
		const mail = outbox();
		await verifyRoute.POST(event(ada));
		mail.restore();
		expect((await me(ada)).verifySentAt).toBeGreaterThanOrEqual(before);
	});

	it('shows the address confirmed on /api/me once the confirmation link is followed', async () => {
		const ada = await signedUp();
		const mail = outbox();
		await verifyRoute.POST(event(ada));
		mail.restore();

		const applied = await actionRoute.POST(
			event(null, { mode: 'verifyEmail', oobCode: mail.codes()[0] }, '203.0.113.200')
		);
		expect(applied.status).toBe(200);
		expect(await me(ada)).toMatchObject({ email: ACCOUNT.email, emailVerified: true });
	});

	it('shows the new address, confirmed, on /api/me once the change link is followed', async () => {
		const ada = await signedUp();
		const mail = outbox();
		await emailRoute.POST(event(ada, { email: 'ada@analytical.engine' }));
		mail.restore();

		// Unchanged until the link is followed.
		expect(await me(ada)).toMatchObject({ email: ACCOUNT.email, emailVerified: false });

		const applied = await actionRoute.POST(
			event(null, { mode: 'verifyAndChangeEmail', oobCode: mail.codes()[0] }, '203.0.113.201')
		);
		expect(await applied.json()).toEqual({ mode: 'verifyAndChangeEmail', email: 'ada@analytical.engine' });
		expect(await me(ada)).toMatchObject({ email: 'ada@analytical.engine', emailVerified: true });

		// And a change asked for now starts from the new address.
		const again = outbox();
		await emailRoute.POST(event(ada, { email: 'ada@desk.com' }));
		again.restore();
		expect(again.lines[0]).toContain('verifyAndChangeEmail mail for ada@desk.com');
	});

	it('sends nothing for an address that is already confirmed, and still answers 204', async () => {
		const ada = await signedUp();
		const mail = outbox();
		await verifyRoute.POST(event(ada));
		await actionRoute.POST(event(null, { mode: 'verifyEmail', oobCode: mail.codes()[0] }, '203.0.113.202'));
		mail.lines.length = 0;
		resetThrottles();
		const response = await verifyRoute.POST(event(ada));
		mail.restore();
		expect(response.status).toBe(204);
		expect(mail.lines).toHaveLength(0);
	});
});

describe('confirm and change the email: our own failures keep their status (#328)', () => {
	function event(session: Awaited<ReturnType<typeof sessionOf>>, body: unknown) {
		return {
			request: new Request('http://localhost/api', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body)
			}),
			locals: { session },
			cookies: jar().cookies,
			getClientAddress: () => '198.51.100.7'
		} as never;
	}

	async function signedUpWith(fail: Error) {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const identity = drivers().identity;
		identity.sendVerification = async () => {
			throw fail;
		};
		identity.requestEmailChange = async () => {
			throw fail;
		};
		return (await sessionOf(ada.store))!;
	}

	it('answers a failed token signing as a 502, never a 204', async () => {
		const unsigned = new AccountError(502, 'Email is unavailable — Permission iam.serviceAccounts.signBlob denied', 'identity_unreachable');
		const ada = await signedUpWith(unsigned);

		for (const response of [
			await verifyRoute.POST(event(ada, {})),
			await emailRoute.POST(event(ada, { email: 'ada@analytical.engine' }))
		]) {
			expect(response.status).toBe(502);
			expect(await response.json()).toMatchObject({
				status: 502,
				code: 'identity_unreachable',
				error: expect.stringContaining('signBlob denied')
			});
		}
	});

	it('keeps Identity Platform’s 429 and an outage’s status', async () => {
		const busy = await signedUpWith(new AccountError(429, 'Too many attempts — wait a moment', 'rate_limited'));
		expect((await emailRoute.POST(event(busy, { email: 'ada@analytical.engine' }))).status).toBe(429);

		setDrivers({ identity: memoryIdentity(), store: memoryStore() });
		const down = await signedUpWith(new AccountError(503, 'Sign-in timed out — try again', 'identity_unreachable'));
		expect((await verifyRoute.POST(event(down, {}))).status).toBe(503);
	});

	it('answers an unexpected throw as a 500, never a 204', async () => {
		const ada = await signedUpWith(new Error('socket hang up'));
		expect((await verifyRoute.POST(event(ada, {}))).status).toBe(500);
		expect((await emailRoute.POST(event(ada, { email: 'ada@analytical.engine' }))).status).toBe(500);
	});
});

describe('changing the password, signed in (#327)', () => {
	const NEXT = 'difference-engine-2';
	let skew = 0;

	beforeEach(() => {
		// The identity's clock, so a session can be signed in "eleven minutes
		// ago" while the operation reads the real one.
		skew = 0;
		setDrivers({ identity: memoryIdentity(() => Date.now() - skew), store: memoryStore() });
	});

	/** Ada, signed in on this browser `ageMs` ago, with the session the hooks would resolve. */
	async function signedIn(ageMs = 0, ip = '198.51.100.20', remember = true) {
		const desk = caller(ip);
		skew = ageMs;
		await accounts.signUp({ ...ACCOUNT, remember }, desk.caller);
		skew = 0;
		return { ...desk, session: await revoked(desk.store) };
	}

	/** The session a cookie jar holds, verified as a write would: with `checkRevoked`. */
	async function revoked(store: Map<string, string>) {
		const raw = store.get(sessionCookieName());
		return raw ? drivers().identity.verifySession(raw, true) : null;
	}

	it('needs no current password inside ten minutes', async () => {
		const ada = await signedIn(9 * 60_000);
		await expect(accounts.changePassword({ next: NEXT }, ada.caller, ada.session)).resolves.toBeUndefined();
		await expect(
			accounts.signIn({ email: ACCOUNT.email, password: NEXT }, caller('192.0.2.60').caller)
		).resolves.toBeDefined();
	});

	it('asks for it once the sign-in is over ten minutes old, with the sign-in failure’s words', async () => {
		const ada = await signedIn(11 * 60_000);

		const missing = await accounts.changePassword({ next: NEXT }, ada.caller, ada.session).catch((e) => e);
		expect(missing).toMatchObject({ status: 401, code: 'bad_credentials', field: 'current' });
		expect(missing.message).toBe('Email or password is incorrect');

		const wrong = await accounts
			.changePassword({ current: 'not-the-password-1', next: NEXT }, ada.caller, ada.session)
			.catch((e) => e);
		expect(wrong).toMatchObject({ status: 401, code: 'bad_credentials', field: 'current' });
		expect(wrong.message).toBe(missing.message);

		// Neither changed anything.
		await expect(
			accounts.signIn({ email: ACCOUNT.email, password: ACCOUNT.password }, caller('192.0.2.61').caller)
		).resolves.toBeDefined();

		await expect(
			accounts.changePassword({ current: ACCOUNT.password, next: NEXT }, ada.caller, ada.session)
		).resolves.toBeUndefined();
	});

	it('holds the new password to the rule, naming the field', async () => {
		const ada = await signedIn();
		for (const next of ['short-1', 'onlylettersinhere', '', undefined]) {
			await expect(accounts.changePassword({ next }, ada.caller, ada.session)).rejects.toMatchObject({
				field: 'next'
			});
		}
		const weak = await accounts.changePassword({ next: 'onlylettersinhere' }, ada.caller, ada.session).catch((e) => e);
		expect(weak).toMatchObject({ code: 'password_weak', field: 'next' });
		const response = accounts.accountFailure(weak);
		expect(response.status).toBe(422);

		// The old password still works: a refusal changes nothing.
		await expect(
			accounts.signIn({ email: ACCOUNT.email, password: ACCOUNT.password }, caller('192.0.2.62').caller)
		).resolves.toBeDefined();
	});

	it('checks the current password before the rule when re-auth is due', async () => {
		const ada = await signedIn(11 * 60_000);
		await expect(
			accounts.changePassword({ current: 'wrong-guess-1', next: 'weak' }, ada.caller, ada.session)
		).rejects.toMatchObject({ status: 401, field: 'current' });
	});

	it('signs out every other session and keeps this one', async () => {
		const ada = await signedIn();
		const laptop = caller('192.0.2.63');
		await accounts.signIn({ email: ACCOUNT.email, password: ACCOUNT.password }, laptop.caller);
		expect(await revoked(laptop.store)).not.toBeNull();
		const before = ada.store.get(sessionCookieName());

		await accounts.changePassword({ next: NEXT }, ada.caller, ada.session);

		// The other browser's cookie fails the write path's check, and the read path's.
		expect(await revoked(laptop.store)).toBeNull();
		expect(await sessionOf(laptop.store)).toBeNull();

		// This browser holds a new cookie, and it passes `checkRevoked`.
		const after = ada.store.get(sessionCookieName());
		expect(after).toBeDefined();
		expect(after).not.toBe(before);
		const kept = await revoked(ada.store);
		expect(kept?.uid).toBe(ada.session?.uid);

		// The old password is gone; the new one signs in.
		await expect(
			accounts.signIn({ email: ACCOUNT.email, password: ACCOUNT.password }, caller('192.0.2.64').caller)
		).rejects.toMatchObject({ status: 401 });
		await expect(
			accounts.signIn({ email: ACCOUNT.email, password: NEXT }, caller('192.0.2.65').caller)
		).resolves.toBeDefined();
	});

	it('keeps this browser’s "Keep me signed in" choice', async () => {
		const kept = await signedIn(0, '198.51.100.21', true);
		await accounts.changePassword({ next: NEXT }, kept.caller, kept.session);
		const long = await revoked(kept.store);
		expect(long!.expiresAt! - long!.authAt).toBeGreaterThan(86_400_000);

		setDrivers({ identity: memoryIdentity(), store: memoryStore() });
		const brief = await signedIn(0, '198.51.100.22', false);
		await accounts.changePassword({ next: NEXT }, brief.caller, brief.session);
		const short = await revoked(brief.store);
		// A day, give or take the millisecond between the sign-in and the mint.
		expect(short!.expiresAt! - short!.authAt).toBeLessThan(86_400_000 + 60_000);
	});

	it('throttles the current password as a sign-in is, by address and by email', async () => {
		const ada = await signedIn(11 * 60_000);
		let last: unknown;
		for (let i = 0; i <= SIGNIN_PER_EMAIL.limit; i++) {
			last = await accounts
				.changePassword({ current: `wrong-guess-${i}`, next: NEXT }, ada.caller, ada.session)
				.catch((e) => e);
		}
		const response = accounts.accountFailure(last);
		expect(response.status).toBe(429);
		expect((await response.json()).error).toBe('Too many attempts — wait a moment and try again');

		// The same budget a sign-in for the address spends, from anywhere.
		await expect(
			accounts.signIn({ email: ACCOUNT.email, password: ACCOUNT.password }, caller('192.0.2.66').caller)
		).rejects.toMatchObject({ name: 'Throttled' });
	});

	it('needs a session', async () => {
		await expect(accounts.changePassword({ next: NEXT }, caller().caller, null)).rejects.toMatchObject({
			status: 401
		});
	});

	it('reports when the password was set, and the session’s own end', async () => {
		const ada = await signedIn();
		const first = await accounts.readAccount(ada.session);
		expect(first.user.passwordUpdatedAt).toBeDefined();
		expect(Math.abs(first.user.passwordUpdatedAt! - first.user.createdAt)).toBeLessThan(60_000);
		expect(first.user.sessionEndsAt).toBe(ada.session!.expiresAt);

		const at = Date.now();
		await accounts.changePassword({ next: NEXT }, ada.caller, ada.session);
		const second = await accounts.readAccount(await revoked(ada.store));
		expect(second.user.passwordUpdatedAt).toBeGreaterThanOrEqual(at);
	});
});

describe('notes (#314)', () => {
	const NOTE = { text: 'Breaking out of the base #bullish', about: '2026-11-27', price: 355.58, basis: 'close' };

	async function signedUp(ip = '198.51.100.7', email = ACCOUNT.email) {
		const who = caller(ip);
		await accounts.signUp({ ...ACCOUNT, email }, who.caller);
		return sessionOf(who.store);
	}

	it('needs a session for every route, before looking at anything else', async () => {
		const unauthenticated = { status: 401, code: 'unauthenticated' };
		await expect(accounts.readNoteIndex(null)).rejects.toMatchObject(unauthenticated);
		await expect(accounts.readSymbolNotes(null, '../x')).rejects.toMatchObject(unauthenticated);
		await expect(accounts.createNote(null, 'AAPL', NOTE)).rejects.toMatchObject(unauthenticated);
		await expect(accounts.editNote(null, 'AAPL', 'x', { text: 'a' })).rejects.toMatchObject(unauthenticated);
		await expect(accounts.deleteNote(null, 'AAPL', 'x')).rejects.toMatchObject(unauthenticated);
	});

	it('creates a note with the id and time the server set, and lists newest first', async () => {
		const session = await signedUp();
		const before = Date.now();
		const first = await accounts.createNote(session, 'aapl', NOTE);
		expect(first).toMatchObject({ ...NOTE });
		expect(first.id).toBeTruthy();
		expect(first.writtenAt).toBeGreaterThanOrEqual(before);
		expect(first.editedAt).toBeUndefined();

		await new Promise((r) => setTimeout(r, 2));
		const second = await accounts.createNote(session, 'AAPL', { text: 'Too rich here', about: '2026-11-28' });
		// Absent means absent: no price, basis or meridian key was sent, so none is stored.
		expect(Object.keys(second).sort()).toEqual(['about', 'id', 'text', 'writtenAt']);

		const read = await accounts.readSymbolNotes(session, 'aapl');
		expect(read.symbol).toBe('AAPL');
		expect(notesOf(read).map((n) => n.id)).toEqual([second.id, first.id]);

		await new Promise((r) => setTimeout(r, 2));
		await accounts.createNote(session, 'NVDA', { text: 'Watching', about: '2026-11-28' });
		const index = await accounts.readNoteIndex(session);
		expect(rowsOf(index).map((r) => [r.symbol, r.count])).toEqual([
			['NVDA', 1],
			['AAPL', 2]
		]);
		expect(rowsOf(index)[1]?.latest.id).toBe(second.id);
	});

	it('answers an empty list for a name with no notes', async () => {
		const session = await signedUp();
		expect(await accounts.readSymbolNotes(session, 'MSFT')).toEqual({ symbol: 'MSFT', notes: [] });
		expect(await accounts.readNoteIndex(session)).toEqual({ rows: [] });
	});

	it('refuses a body domain/notes.ts refuses, naming the field', async () => {
		const session = await signedUp();
		await expect(accounts.createNote(session, 'AAPL', { ...NOTE, text: '' })).rejects.toMatchObject({ field: 'text' });
		await expect(accounts.createNote(session, 'AAPL', { ...NOTE, about: '2999-01-01' })).rejects.toMatchObject({
			field: 'about'
		});
		await expect(accounts.createNote(session, 'AAPL', { ...NOTE, writtenAt: 1 })).rejects.toMatchObject({
			field: 'writtenAt'
		});
		expect(notesOf(await accounts.readSymbolNotes(session, 'AAPL'))).toEqual([]);
	});

	it('edits the text only, sets editedAt, and keeps the note in its place', async () => {
		const session = await signedUp();
		const older = await accounts.createNote(session, 'AAPL', NOTE);
		await new Promise((r) => setTimeout(r, 2));
		const newer = await accounts.createNote(session, 'AAPL', { text: 'Later', about: '2026-11-28' });

		const edited = await accounts.editNote(session, 'AAPL', older.id, { text: 'Changed my mind #bearish' });
		expect(edited).toEqual({ ...older, text: 'Changed my mind #bearish', editedAt: edited.editedAt });
		expect(edited.editedAt).toBeGreaterThanOrEqual(older.writtenAt);

		const notes = notesOf(await accounts.readSymbolNotes(session, 'AAPL'));
		expect(notes.map((n) => n.id)).toEqual([newer.id, older.id]);
		expect(notes[1]?.text).toBe('Changed my mind #bearish');
	});

	it('refuses an edit to anything but the text with a 422 naming the field', async () => {
		const session = await signedUp();
		const note = await accounts.createNote(session, 'AAPL', NOTE);
		for (const field of ['price', 'about', 'basis', 'meridian', 'writtenAt', 'id']) {
			const failure = await accounts.editNote(session, 'AAPL', note.id, { text: 'x', [field]: 1 }).catch((e) => e);
			expect(accountsFailureStatus(failure)).toBe(422);
			expect(failure.field).toBe(field);
		}
		expect(notesOf(await accounts.readSymbolNotes(session, 'AAPL'))[0]).toEqual(note);
	});

	it('deletes a note, and a name’s last note takes the name out of the index', async () => {
		const session = await signedUp();
		const one = await accounts.createNote(session, 'AAPL', NOTE);
		const two = await accounts.createNote(session, 'AAPL', { text: 'Second', about: '2026-11-28' });

		await accounts.deleteNote(session, 'AAPL', one.id);
		expect(notesOf(await accounts.readSymbolNotes(session, 'AAPL')).map((n) => n.id)).toEqual([two.id]);
		expect(rowsOf(await accounts.readNoteIndex(session))[0]?.count).toBe(1);

		await accounts.deleteNote(session, 'AAPL', two.id);
		expect(await accounts.readNoteIndex(session)).toEqual({ rows: [] });
		await expect(accounts.deleteNote(session, 'AAPL', two.id)).rejects.toMatchObject({ status: 404 });
	});

	it('holds a name to 100 notes; the 101st is a 422 and another name is unaffected', async () => {
		const session = await signedUp();
		for (let i = 0; i < 100; i++) await accounts.createNote(session, 'AAPL', { text: `n${i}`, about: '2026-11-28' });

		const full = await accounts.createNote(session, 'AAPL', { text: 'one more', about: '2026-11-28' }).catch((e) => e);
		expect(accountsFailureStatus(full)).toBe(422);
		expect(full.code).toBe('notes_full');
		expect(notesOf(await accounts.readSymbolNotes(session, 'AAPL'))).toHaveLength(100);

		await accounts.createNote(session, 'NVDA', { text: 'fine', about: '2026-11-28' });
		const notes = notesOf(await accounts.readSymbolNotes(session, 'AAPL'));
		await accounts.deleteNote(session, 'AAPL', notes[0]!.id);
		await accounts.createNote(session, 'AAPL', { text: 'room again', about: '2026-11-28' });
	});

	it('answers 404 for a malformed symbol and an unknown note id', async () => {
		const session = await signedUp();
		const note = await accounts.createNote(session, 'AAPL', NOTE);
		const notFound = { status: 404 };

		for (const bad of ['', '../etc', 'TOOLONGSYM', 'A B', 'BRK.BBB']) {
			await expect(accounts.readSymbolNotes(session, bad)).rejects.toMatchObject(notFound);
			await expect(accounts.createNote(session, bad, NOTE)).rejects.toMatchObject(notFound);
			await expect(accounts.editNote(session, bad, note.id, { text: 'x' })).rejects.toMatchObject(notFound);
			await expect(accounts.deleteNote(session, bad, note.id)).rejects.toMatchObject(notFound);
		}
		await expect(accounts.editNote(session, 'AAPL', 'nope', { text: 'x' })).rejects.toMatchObject({
			status: 404,
			code: 'note_not_found'
		});
		await expect(accounts.deleteNote(session, 'AAPL', 'nope')).rejects.toMatchObject({ status: 404 });
		// A real id on another name is not that name's note.
		await expect(accounts.deleteNote(session, 'NVDA', note.id)).rejects.toMatchObject({ status: 404 });
	});

	it('is private to its owner', async () => {
		const ada = await signedUp();
		const note = await accounts.createNote(ada, 'AAPL', NOTE);
		const grace = await signedUp('192.0.2.44', 'grace@desk.com');

		expect(notesOf(await accounts.readSymbolNotes(grace, 'AAPL'))).toEqual([]);
		expect(rowsOf(await accounts.readNoteIndex(grace))).toEqual([]);
		await expect(accounts.deleteNote(grace, 'AAPL', note.id)).rejects.toMatchObject({ status: 404 });
		await expect(accounts.editNote(grace, 'AAPL', note.id, { text: 'mine' })).rejects.toMatchObject({ status: 404 });
		expect(notesOf(await accounts.readSymbolNotes(ada, 'AAPL'))).toEqual([note]);
	});

	it('goes with the account when it is deleted', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const session = await sessionOf(ada.store);
		await accounts.createNote(session, 'AAPL', NOTE);

		await accounts.deleteAccount(ada.caller, session);

		const again = await signedUp('192.0.2.91');
		expect(rowsOf(await accounts.readNoteIndex(again))).toEqual([]);
		// And the store itself holds nothing under the deleted uid.
		expect(await drivers().store.listNoteSymbols(session!.uid)).toEqual([]);
		expect(await drivers().store.readNotes(session!.uid, 'AAPL')).toEqual([]);
	});

	it('answers every failure as the account layer’s private JSON', async () => {
		const response = accounts.accountFailure(
			await accounts.createNote(await signedUp(), 'AAPL', { text: 'x' }).catch((e) => e)
		);
		expect(response.status).toBe(422);
		expect(response.headers.get('cache-control')).toBe('no-store, private');
		expect(await response.json()).toMatchObject({ field: 'about' });
	});
});

/** The status a thrown failure becomes, through the one place the routes turn it into a response. */
function accountsFailureStatus(e: unknown): number {
	return accounts.accountFailure(e).status;
}

describe('download your data (#326)', () => {
	it('needs a session, and the route answers 401 without one', async () => {
		await expect(accounts.exportAccount(null)).rejects.toMatchObject({
			status: 401,
			code: 'unauthenticated'
		});

		const { GET } = await import('../../../routes/api/me/export/+server');
		const response = await GET({ locals: { session: null } } as never);
		expect(response.status).toBe(401);
		expect(response.headers.get('Cache-Control')).toBe('no-store, private');
		expect(response.headers.get('Content-Disposition')).toBeNull();
	});

	it('is the account in the wire’s own shapes, and no notes yet', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT, watchlist: ['MSFT', 'AAPL'] }, ada.caller);
		const session = await sessionOf(ada.store);
		await accounts.patchAccount(session, { prefs: { chartRange: '1Y' } });

		const before = Date.now();
		const { data, fileName } = await accounts.exportAccount(session);
		const read = await accounts.readAccount(session);

		expect(Object.keys(data).sort()).toEqual(['exportedAt', 'lists', 'notes', 'prefs', 'user']);
		expect(data.exportedAt).toBeGreaterThanOrEqual(before);
		// `/api/me` also says when this session ends and when the password was
		// set (#327); those describe the session, not the data, and stay out.
		const { sessionEndsAt, passwordUpdatedAt, ...stored } = read.user;
		void sessionEndsAt;
		void passwordUpdatedAt;
		expect(data.user).toEqual(stored);
		expect(data.prefs).toEqual(read.prefs);
		expect(data.prefs.chartRange).toBe('1Y');
		expect(data.lists).toEqual(read.lists);
		expect(data.lists[0].symbols).toEqual(['MSFT', 'AAPL']);
		expect(data.notes).toEqual([]);
		expect(fileName).toMatch(/^meridian-account-\d{4}-\d{2}-\d{2}\.json$/);

		// Nothing that is not the reader's own: no entitlements, no credential.
		const text = JSON.stringify(data);
		expect(text).not.toContain(ACCOUNT.password);
		expect(text).not.toContain('entitlements');
	});

	it('carries every note, by name, each name newest first (#314)', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const session = await sessionOf(ada.store);
		const first = await accounts.createNote(session, 'AAPL', {
			text: 'Breaking out #bullish',
			about: '2026-11-27',
			price: 355.58,
			basis: 'close'
		});
		await new Promise((r) => setTimeout(r, 2));
		const second = await accounts.createNote(session, 'AAPL', { text: 'Too rich', about: '2026-11-28' });
		await new Promise((r) => setTimeout(r, 2));
		const nvda = await accounts.createNote(session, 'NVDA', { text: 'Watching', about: '2026-11-28' });

		const { data } = await accounts.exportAccount(session);
		expect(data.notes).toEqual([
			{ symbol: 'NVDA', notes: [nvda] },
			{ symbol: 'AAPL', notes: [second, first] }
		]);
	});

	it('exports no displayName for an account without one, never ""', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT, fullName: '' }, ada.caller);

		const { data } = await accounts.exportAccount(await sessionOf(ada.store));
		expect(data.user).not.toHaveProperty('displayName');
		expect(data.user.initials).toBe('A');
	});

	it('is served private, no-store, as an attachment', async () => {
		const ada = caller();
		await accounts.signUp({ ...ACCOUNT }, ada.caller);
		const { GET } = await import('../../../routes/api/me/export/+server');
		const response = await GET({ locals: { session: await sessionOf(ada.store) } } as never);

		expect(response.status).toBe(200);
		expect(response.headers.get('Cache-Control')).toBe('no-store, private');
		expect(response.headers.get('Content-Disposition')).toMatch(
			/^attachment; filename="meridian-account-\d{4}-\d{2}-\d{2}\.json"$/
		);
		const body = await response.json();
		expect(body.user.email).toBe(ACCOUNT.email);
	});
});

/* ---- Plus: lists and notes, kept but locked (#357) ----------------------- */

describe('Plus gates on lists and notes (#357)', () => {
	const NOTE = { text: 'Kept for later #bullish', about: '2026-12-01' };

	beforeEach(() => {
		process.env.BILLING_DRIVER = 'memory';
		resetBillingConfig();
	});

	afterEach(() => {
		delete process.env.BILLING_DRIVER;
		resetBillingConfig();
	});

	async function signedUp() {
		const who = caller();
		const account = await accounts.signUp({ ...ACCOUNT, watchlist: ['NVDA'] }, who.caller);
		return { session: (await sessionOf(who.store))!, uid: account.user.uid };
	}

	const subscribe = (uid: string, status: 'active' | 'canceled', at: number) =>
		drivers().store.putSubscription(uid, { customerId: 'cus_test', status, cancelAtPeriodEnd: false, cardOnFile: false, updatedAt: at });

	/** Plus, then three more lists and a note, then Plus ends. */
	async function lapsedWithFiveLists() {
		const { session, uid } = await signedUp();
		await subscribe(uid, 'active', 1);
		const made = [];
		for (const name of ['Semis', 'Banks', 'Dividend', 'Energy']) {
			made.push(await accounts.createList(session, { name, symbols: ['XOM'] }));
		}
		await accounts.createNote(session, 'NVDA', NOTE);
		await accounts.patchAccount(session, { prefs: { activeList: made[2].id } });
		await subscribe(uid, 'canceled', 2);
		return { session, uid, made };
	}

	it('refuses a third list on Free with a 402 in the repo’s shape', async () => {
		const { session } = await signedUp();
		await accounts.createList(session, { name: 'Semis' });
		const refused = await accounts.createList(session, { name: 'Third' }).catch((e) => e);
		const response = accounts.accountFailure(refused);
		expect(response.status).toBe(402);
		expect(await response.json()).toEqual({
			error: 'Free keeps two watchlists — Plus keeps ten',
			source: 'plus',
			status: 402,
			code: 'payment_required'
		});
	});

	it('lets Plus keep ten, and answers the eleventh with the 422 it always did', async () => {
		const { session, uid } = await signedUp();
		await subscribe(uid, 'active', 1);
		for (let n = 2; n <= PLUS_LISTS; n++) await accounts.createList(session, { name: `List ${n}` });
		await expect(accounts.createList(session, { name: 'Eleventh' })).rejects.toMatchObject({ code: 'lists_full' });
	});

	it('keeps lists 3–10 after Plus ends: listed with name and count, symbols withheld', async () => {
		const { session, made } = await lapsedWithFiveLists();
		const read = await accounts.readAccount(session);
		expect(read.entitlements).toMatchObject({ plan: 'free', lists: 2, features: [] });
		expect(read.lists.map((l) => isLockedList(l))).toEqual([false, false, true, true, true]);
		const locked = read.lists[2] as ApiLockedList;
		expect(locked).toEqual({ id: made[1].id, name: 'Banks', count: 1, updatedAt: expect.any(Number), locked: true });
		expect('symbols' in locked).toBe(false);
		// The remembered list is locked; it is not rewritten, so renewing returns to it.
		expect(read.prefs.activeList).toBe(made[2].id);
	});

	it('refuses a write to a locked list and allows deleting it, which opens the next', async () => {
		const { session, made } = await lapsedWithFiveLists();
		const refused = await accounts.putList(session, made[1].id, { symbols: ['AAPL'] }).catch((e) => e);
		expect(accounts.accountFailure(refused).status).toBe(402);
		// An open list still writes.
		await expect(accounts.putList(session, made[0].id, { symbols: ['AAPL'] })).resolves.toMatchObject({ symbols: ['AAPL'] });

		await accounts.deleteList(session, made[0].id);
		const read = await accounts.readAccount(session);
		expect(read.lists.map((l) => [l.id, isLockedList(l)])).toEqual([
			['watchlist', false],
			[made[1].id, false],
			[made[2].id, true],
			[made[3].id, true]
		]);
	});

	it('refuses a name’s notes, answers the index as counts alone, and refuses writes, never deleting', async () => {
		const { session } = await lapsedWithFiveLists();
		const read = await accounts.readSymbolNotes(session, 'NVDA').catch((e) => e);
		expect(accounts.accountFailure(read).status).toBe(402);
		const index = await accounts.readNoteIndex(session);
		expect(index).toEqual({ rows: [{ symbol: 'NVDA', count: 1 }], locked: 'notes' });

		// Checked before validation, so the 402 is what is said even for a body that would fail.
		const post = await accounts.createNote(session, 'NVDA', {}).catch((e) => e);
		expect(accounts.accountFailure(post).status).toBe(402);
		const id = (await accounts.exportAccount(session)).data.notes[0].notes[0].id;
		const patch = await accounts.editNote(session, 'NVDA', id, { text: 'edited' }).catch((e) => e);
		expect(accounts.accountFailure(patch).status).toBe(402);

		// Still there: the download holds it, as it always does.
		expect((await accounts.exportAccount(session)).data.notes[0].notes[0].text).toBe('Kept for later #bullish');
	});

	it('deletes a kept name’s notes whatever the plan, and 404s a name with none', async () => {
		const { session } = await lapsedWithFiveLists();
		await accounts.deleteSymbolNotes(session, 'NVDA');
		expect(await accounts.readNoteIndex(session)).toEqual({ rows: [], locked: 'notes' });
		expect((await accounts.exportAccount(session)).data.notes).toEqual([]);
		const again = await accounts.deleteSymbolNotes(session, 'NVDA').catch((e) => e);
		expect(accounts.accountFailure(again).status).toBe(404);
	});

	it('deletes a kept note by id whatever the plan', async () => {
		const { session } = await lapsedWithFiveLists();
		const id = (await accounts.exportAccount(session)).data.notes[0].notes[0].id;
		await accounts.deleteNote(session, 'NVDA', id);
		expect(await accounts.readNoteIndex(session)).toEqual({ rows: [], locked: 'notes' });
	});

	it('still answers 401 signed out and 404 for a malformed symbol before the 402', async () => {
		await expect(accounts.createNote(null, 'NVDA', NOTE)).rejects.toMatchObject({ status: 401 });
		const { session } = await signedUp();
		await expect(accounts.createNote(session, '../x', NOTE)).rejects.toMatchObject({ status: 404 });
	});

	it('downloads every list’s symbols and every note’s text, locked or not', async () => {
		const { session, made } = await lapsedWithFiveLists();
		const { data } = await accounts.exportAccount(session);
		expect(data.lists.map((l) => l.id)).toEqual(['watchlist', ...made.map((m) => m.id)]);
		expect(data.lists.every((l) => Array.isArray(l.symbols))).toBe(true);
		expect(data.lists[4].symbols).toEqual(['XOM']);
		expect(data.notes[0].notes[0].text).toBe('Kept for later #bullish');
	});
});

describe('a confirmation applied somewhere other than our action page', () => {
	/**
	 * What Google's hosted action page does: applies the code in Identity
	 * Platform and nothing else — the port's `applyActionCode`, never the
	 * operation's, so the store's copy is left `false`.
	 */
	async function confirmedOnHostedPage(uid: string) {
		const identity = drivers().identity as ReturnType<typeof memoryIdentity>;
		const record = await identity.lookupEmail(uid);
		const spy = vi.spyOn(console, 'info').mockImplementation(() => {});
		const code = identity.mintActionCode({ mode: 'verifyEmail', email: record!.email })!;
		spy.mockRestore();
		await identity.applyActionCode('verifyEmail', code);
	}

	async function signedUp() {
		const who = caller();
		const account = await accounts.signUp({ ...ACCOUNT }, who.caller);
		return { uid: account.user.uid, session: (await sessionOf(who.store))! };
	}

	it('is repaired by the next /api/me: the store copy flips to true', async () => {
		const { uid, session } = await signedUp();
		await confirmedOnHostedPage(uid);
		expect((await drivers().store.read(uid))?.emailVerified).toBe(false);

		expect((await accounts.readAccount(session)).user.emailVerified).toBe(true);
		expect((await drivers().store.read(uid))?.emailVerified).toBe(true);
	});

	it('is repaired on sign-in, with no minute to wait', async () => {
		const { uid, session } = await signedUp();
		// A read inside the minute has just looked, and found nothing yet.
		expect((await accounts.readAccount(session)).user.emailVerified).toBe(false);
		await confirmedOnHostedPage(uid);

		const signedIn = await accounts.signIn(ACCOUNT, caller('198.51.100.8').caller);
		expect(signedIn.user.emailVerified).toBe(true);
		expect((await drivers().store.read(uid))?.emailVerified).toBe(true);
	});

	it('asks at most once a minute on /api/me, and never for a confirmed account', async () => {
		const { uid, session } = await signedUp();
		const lookup = vi.spyOn(drivers().identity, 'lookupEmail');

		await accounts.readAccount(session);
		await accounts.readAccount(session);
		expect(lookup).toHaveBeenCalledTimes(1);

		// Confirmed inside the minute: the read waits for the next lookup.
		await confirmedOnHostedPage(uid);
		expect((await accounts.readAccount(session)).user.emailVerified).toBe(false);

		vi.useFakeTimers({ now: Date.now() + 60_000, toFake: ['Date'] });
		try {
			expect((await accounts.readAccount(session)).user.emailVerified).toBe(true);
			expect(lookup).toHaveBeenCalledTimes(3);

			await accounts.readAccount(session);
			await accounts.signIn(ACCOUNT, caller('198.51.100.9').caller);
			expect(lookup).toHaveBeenCalledTimes(3);
		} finally {
			vi.useRealTimers();
		}
	});

	it('a failed lookup is logged and the stored copy answers', async () => {
		const { uid, session } = await signedUp();
		await confirmedOnHostedPage(uid);
		drivers().identity.lookupEmail = async () => {
			throw new Error('identitytoolkit unreachable');
		};
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

		expect((await accounts.readAccount(session)).user.emailVerified).toBe(false);
		expect((await accounts.signIn(ACCOUNT, caller('198.51.100.10').caller)).user.emailVerified).toBe(false);
		expect(warn).toHaveBeenCalled();
		expect(warn.mock.calls.flat().join(' ')).not.toContain(ACCOUNT.email);
		warn.mockRestore();
		expect((await drivers().store.read(uid))?.emailVerified).toBe(false);
	});

	it('never writes false over a stored true', async () => {
		const { uid, session } = await signedUp();
		await drivers().store.setEmail(uid, { emailVerified: true });
		const lookup = vi.spyOn(drivers().identity, 'lookupEmail');

		expect((await accounts.readAccount(session)).user.emailVerified).toBe(true);
		expect(lookup).not.toHaveBeenCalled();
		expect((await drivers().store.read(uid))?.emailVerified).toBe(true);
	});

	it('a different address confirmed in Identity Platform does not confirm the stored one', async () => {
		const { uid, session } = await signedUp();
		drivers().identity.lookupEmail = async () => ({ email: 'ada@analytical.engine', emailVerified: true });

		expect((await accounts.readAccount(session)).user).toMatchObject({ email: ACCOUNT.email, emailVerified: false });
		expect((await drivers().store.read(uid))?.emailVerified).toBe(false);
	});
});
