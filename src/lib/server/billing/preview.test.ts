/**
 * The owner's preview of Plus (`PLUS_PREVIEW`), against the in-memory drivers
 * with billing **off**, as production runs.
 *
 * What must hold: unset or unmatched changes nothing — the gate, the header,
 * the cookie, `/api/me`; a matched, verified account is answered as if
 * billing were on, through the same `access` and slices; and nothing about
 * the preview is ever written to the accounts store.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cookies } from '@sveltejs/kit';

vi.mock('$lib/server/tape', () => ({
	screenerUniverse: vi.fn(async () => [])
}));

const { setDrivers, accounts: drivers } = await import('$lib/server/accounts/drivers');
const { memoryIdentity } = await import('$lib/server/accounts/identity-memory');
const { memoryStore } = await import('$lib/server/accounts/store-memory');
const { sessionCookieName } = await import('$lib/server/accounts/session');
const { resetThrottles } = await import('$lib/server/accounts/throttle');
const accountOps = await import('$lib/server/accounts');
const { resetBillingConfig, billable } = await import('./config');
const { resetOfferConfig } = await import('./offer');
const { resetPlanMemo } = await import('./entitlements');
const { previewFor, resetPreview, markAfterAuth } = await import('./preview');
const { plusTerms } = await import('./terms');
const billing = await import('./index');
const { PREVIEW_COOKIE } = await import('$lib/domain/plusPreview');

import type { Session } from '$lib/server/accounts/ports';
import type { ApiPlusPreview } from '$lib/data/api';

const URL_ = new URL('https://meridian.example.com/api/me');

function jar(initial: Record<string, string> = {}) {
	const store = new Map<string, string>(Object.entries(initial));
	const writes: string[] = [];
	const cookies = {
		get: (name: string) => store.get(name),
		getAll: () => [...store].map(([name, value]) => ({ name, value })),
		set: (name: string, value: string) => {
			writes.push(`set ${name}`);
			store.set(name, value);
		},
		delete: (name: string) => {
			writes.push(`delete ${name}`);
			store.delete(name);
		},
		serialize: () => ''
	} as unknown as Cookies;
	return { cookies, store, writes };
}

async function signedUp(email: string, verified: boolean) {
	const { cookies, store } = jar();
	const account = await accountOps.signUp(
		{ fullName: 'Owner', email, password: 'analytical1engine' },
		{ cookies, ip: '198.51.100.7' }
	);
	if (verified) await drivers().store.setEmail(account.user.uid, { emailVerified: true });
	const session = (await drivers().identity.verifySession(store.get(sessionCookieName()) ?? '', false)) as Session;
	return { uid: account.user.uid, session };
}

/** What hooks.server.ts does with a request. */
async function request(session: Session | null, cookie?: string) {
	const c = jar(cookie === undefined ? {} : { [PREVIEW_COOKIE]: cookie });
	const preview = await previewFor(session, c.cookies, URL_);
	const effective =
		preview && session ? (preview.view.as === 'visitor' ? null : { ...session, preview: preview.view }) : session;
	return { locals: { session: effective, poster: false, preview } as App.Locals, ...c };
}

const view = (as: ApiPlusPreview['as'], extra: Partial<ApiPlusPreview> = {}): string =>
	[as, extra.trialEnd ? `t${extra.trialEnd}` : '', extra.offer ? `o${extra.offerUntil ?? ''}` : '']
		.filter(Boolean)
		.join('.');

beforeEach(() => {
	setDrivers({ identity: memoryIdentity(), store: memoryStore() });
	resetThrottles();
	resetPlanMemo();
	process.env.BILLING_DRIVER = 'off';
	delete process.env.LAUNCH_OFFER;
	delete process.env.PLUS_PREVIEW;
	resetBillingConfig();
	resetOfferConfig();
	resetPreview();
	accountOps.resetVerifiedLookups();
});

describe('unset changes nothing', () => {
	it('sets no cookie, gates nothing, keeps the header public, and /api/me says billable: false', async () => {
		const { session } = await signedUp('owner@example.com', true);
		const { locals, writes } = await request(session);

		expect(locals.preview).toBeNull();
		expect(writes).toEqual([]);
		expect(billable()).toBe(false);
		expect(await billing.access(locals, 'ownership')).toBe('whole');
		expect(billing.gatedCache(locals, { maxAge: 3600, swr: 21600 })).toEqual({ maxAge: 3600, swr: 21600, private: false });
		expect(await plusTerms(Date.now(), locals.preview?.view)).toEqual({ billable: false });

		const me = await accountOps.readAccount(locals.session);
		expect(me.entitlements).toMatchObject({ billable: false, plan: 'free', lists: 10 });
		expect(me.subscription).toBeUndefined();
	});

	it('an empty or blank switch is the same as unset', async () => {
		for (const raw of ['', '  ', ',']) {
			process.env.PLUS_PREVIEW = raw;
			resetPreview();
			const { session } = await signedUp(`owner${raw.length}@example.com`, true);
			expect((await request(session)).locals.preview).toBeNull();
		}
	});
});

describe('who matches', () => {
	beforeEach(() => {
		process.env.PLUS_PREVIEW = 'Owner@Example.com, lead@example.com';
		resetPreview();
	});

	it('a listed, verified account, in any case — and marks its browser Free', async () => {
		const { session } = await signedUp('OWNER@example.com', true);
		const { locals, store } = await request(session);
		expect(locals.preview?.view).toEqual({ as: 'free', offer: false });
		expect(store.get(PREVIEW_COOKIE)).toBe('free');
	});

	it('never an unverified one, even listed', async () => {
		const { session } = await signedUp('owner@example.com', false);
		const { locals, writes } = await request(session);
		expect(locals.preview).toBeNull();
		expect(writes).toEqual([]);
		expect(await billing.access(locals, 'ownership')).toBe('whole');
	});

	it('never an unlisted one — and a cookie it carries is deleted, and honours nothing', async () => {
		const { session } = await signedUp('reader@example.com', true);
		const { locals, writes } = await request(session, 'plus');
		expect(locals.preview).toBeNull();
		expect(writes).toEqual([`delete ${PREVIEW_COOKIE}`]);
		expect(billing.gatedCache(locals, { maxAge: 300 }).private).toBe(false);
	});

	it('never signed out', async () => {
		expect((await request(null, 'free')).locals.preview).toBeNull();
		expect((await request(null)).writes).toEqual([]);
	});

	it('after sign-in, marks only a listed, verified account', () => {
		const a = jar();
		markAfterAuth(a.cookies, URL_, { email: 'lead@example.com', emailVerified: true });
		expect(a.store.get(PREVIEW_COOKIE)).toBe('free');
		const b = jar();
		markAfterAuth(b.cookies, URL_, { email: 'lead@example.com', emailVerified: false });
		markAfterAuth(b.cookies, URL_, { email: 'reader@example.com', emailVerified: true });
		expect(b.writes).toEqual([]);
	});
});

describe('a preview account, billing off', () => {
	let session: Session;
	let uid: string;

	beforeEach(async () => {
		process.env.PLUS_PREVIEW = 'owner@example.com';
		resetPreview();
		({ session, uid } = await signedUp('owner@example.com', true));
	});

	it('Free: the slices, two lists, billable — private and no-store', async () => {
		const { locals } = await request(session, view('free'));
		expect(await billing.access(locals, 'ownership')).toBe('locked');
		await expect(billing.requireFeature(locals, 'earnings')).rejects.toMatchObject({ status: 402 });
		expect(billing.gatedCache(locals, { maxAge: 3600 })).toMatchObject({ private: true, store: false });

		const me = await accountOps.readAccount(locals.session);
		expect(me.entitlements).toMatchObject({ billable: true, plan: 'free', lists: 2, features: [] });
		expect(me.subscription).toBeUndefined();

		const terms = await plusTerms(Date.now(), locals.preview?.view);
		expect(terms).toEqual({
			billable: true,
			prices: { month: { amount: 200, currency: 'usd' }, year: { amount: 2000, currency: 'usd' } }
		});
	});

	it('Plus: everything whole, ten lists', async () => {
		const { locals } = await request(session, view('plus'));
		for (const feature of ['earnings', 'ownership', 'macro', 'congress'] as const) {
			expect(await billing.access(locals, feature)).toBe('whole');
		}
		const me = await accountOps.readAccount(locals.session);
		expect(me.entitlements).toMatchObject({ billable: true, plan: 'plus', lists: 10 });
		expect(me.subscription).toMatchObject({ status: 'active', cardOnFile: true });
	});

	it('Trial: trialing to the chosen day, no card', async () => {
		const { locals } = await request(session, view('trial', { trialEnd: '2026-12-15' }));
		const me = await accountOps.readAccount(locals.session);
		expect(me.subscription).toMatchObject({ status: 'trialing', cardOnFile: false });
		expect(new Date(me.subscription!.trialEnd!).toISOString().slice(0, 10)).toBe('2026-12-15');
		expect(await billing.access(locals, 'macro')).toBe('whole');
	});

	it('Past due still entitles', async () => {
		const { locals } = await request(session, view('past_due'));
		expect(await billing.access(locals, 'congress')).toBe('whole');
		expect((await accountOps.readAccount(locals.session)).subscription?.status).toBe('past_due');
	});

	it('Plus ended: lists 3–10 locked, the notes kept behind the lock, writes refused', async () => {
		const plusView = (await request(session, view('plus'))).locals;
		await accountOps.createList(plusView.session, { name: 'Three' });
		await accountOps.createList(plusView.session, { name: 'Four' });
		await accountOps.createList(plusView.session, { name: 'Five' });
		await accountOps.createNote(plusView.session, 'NVDA', { text: 'kept', about: '2026-12-01' });

		const { locals } = await request(session, view('ended'));
		const me = await accountOps.readAccount(locals.session);
		expect(me.lists.filter((list) => 'locked' in list && list.locked)).toHaveLength(2); // four lists, the first two open
		expect(me.subscription).toMatchObject({ status: 'canceled' });
		await expect(accountOps.readSymbolNotes(locals.session, 'NVDA')).rejects.toMatchObject({ status: 402 });
		expect(await accountOps.readNoteIndex(locals.session)).toEqual({ rows: [{ symbol: 'NVDA', count: 1 }], locked: 'notes' });
		await expect(accountOps.createNote(locals.session, 'NVDA', { text: 'no', about: '2026-12-01' })).rejects.toMatchObject({ status: 402 });
	});

	it('Visitor: no session, locked, the offer as chosen', async () => {
		const { locals } = await request(session, view('visitor', { offer: true, offerUntil: '2099-12-31' }));
		expect(locals.session).toBeNull();
		expect(locals.preview).not.toBeNull();
		expect(await billing.access(locals, 'ownership')).toBe('locked');
		await expect(accountOps.readAccount(locals.session)).rejects.toMatchObject({ status: 401 });
		expect((await plusTerms(Date.now(), locals.preview?.view)).offer).toEqual({ trialDays: 90, until: '2099-12-31' });
	});

	it('writes nothing about itself to the accounts store, in any state', async () => {
		const before = structuredClone(await drivers().store.read(uid));
		for (const as of ['free', 'plus', 'trial', 'past_due', 'ended', 'visitor'] as const) {
			const { locals } = await request(session, view(as, { offer: true }));
			if (locals.session) await accountOps.readAccount(locals.session);
			await billing.access(locals, 'earnings');
		}
		const after = await drivers().store.read(uid);
		expect(after?.subscription).toBeUndefined();
		expect(after?.trialOwedAt).toBeUndefined();
		expect(after?.trialUsedAt).toBeUndefined();
		expect({ ...after, lastSeenAt: 0 }).toEqual({ ...before, lastSeenAt: 0 });
	});

	it('the poster’s token path is untouched', async () => {
		const poster = { session: null, poster: true, preview: null } as App.Locals;
		expect(await billing.access(poster, 'earnings')).toBe('whole');
	});
});

describe('confirmed on Google\'s hosted page, not ours', () => {
	beforeEach(() => {
		process.env.PLUS_PREVIEW = 'owner@example.com';
		resetPreview();
	});

	it('is previewed once Identity Platform says confirmed, and the store copy is repaired', async () => {
		const { uid, session } = await signedUp('owner@example.com', false);
		expect((await request(session)).locals.preview).toBeNull();

		// The hosted page applies the code in Identity Platform only.
		const identity = drivers().identity as ReturnType<typeof memoryIdentity>;
		const quiet = vi.spyOn(console, 'info').mockImplementation(() => {});
		const code = identity.mintActionCode({ mode: 'verifyEmail', email: 'owner@example.com' })!;
		quiet.mockRestore();
		await identity.applyActionCode('verifyEmail', code);

		// Inside the minute since the last lookup: not yet.
		expect((await request(session)).locals.preview).toBeNull();

		accountOps.resetVerifiedLookups();
		const { locals } = await request(session);
		expect(locals.preview?.view).toEqual({ as: 'free', offer: false });
		expect((await drivers().store.read(uid))?.emailVerified).toBe(true);
	});

	it('a failed lookup is no preview, never a failed request', async () => {
		const { session } = await signedUp('owner@example.com', false);
		drivers().identity.lookupEmail = async () => {
			throw new Error('identitytoolkit unreachable');
		};
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect((await request(session)).locals.preview).toBeNull();
		warn.mockRestore();
	});
});
