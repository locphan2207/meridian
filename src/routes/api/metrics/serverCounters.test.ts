/**
 * Authoritative server-side metric counters and signed-in DAU (#536).
 *
 * Exercises the real SvelteKit route handlers and `hooks.server.ts` `handle`
 * against the in-memory accounts, billing, and metrics stores so every wire
 * contract, status code, exclusion rule, and failure path is verified offline.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Cookies } from '@sveltejs/kit';
import { metricsDayFor, SERVER_METRIC_EVENTS } from '$lib/domain/metrics';
import { encodeView, PREVIEW_COOKIE } from '$lib/domain/plusPreview';
import {
	dailyHash,
	flushMetrics,
	memoryMetricsStore,
	resetMetrics,
	resetMetricsConfig,
	setMetricsStore,
	type MetricsStore
} from '$lib/server/metrics';

vi.mock('$env/dynamic/private', () => ({ env: {} }));

// Stub live Nasdaq tape seed so sign-ups stay offline, matching `accounts.test.ts`.
vi.mock('$lib/server/tape', () => ({
	screenerUniverse: vi.fn(async (limit: number) =>
		['NVDA', 'AAPL', 'MSFT'].slice(0, limit).map((symbol) => ({
			symbol,
			name: symbol,
			px: 1,
			pct: 0,
			marketCap: 1,
			sector: '',
			industry: ''
		}))
	)
}));

const { setDrivers, accounts: accountDrivers } = await import('$lib/server/accounts/drivers');
const { memoryIdentity } = await import('$lib/server/accounts/identity-memory');
const { memoryStore } = await import('$lib/server/accounts/store-memory');
const { sessionCookieName } = await import('$lib/server/accounts/session');
const { resetThrottles } = await import('$lib/server/accounts/throttle');
const { resetVerifiedLookups } = await import('$lib/server/accounts');
const { setPayments } = await import('$lib/server/billing/drivers');
const { memoryPayments } = await import('$lib/server/billing/payments-memory');
const { resetBillingConfig } = await import('$lib/server/billing/config');
const { resetOfferConfig } = await import('$lib/server/billing/offer');
const { resetPlanMemo } = await import('$lib/server/billing/entitlements');
const { resetPosterToken } = await import('$lib/server/billing/poster');
const { resetPreview } = await import('$lib/server/billing/preview');

const { handle } = await import('../../../hooks.server');
const signupRoute = await import('../auth/signup/+server');
const signinRoute = await import('../auth/signin/+server');
const signoutRoute = await import('../auth/signout/+server');
const resetRoute = await import('../auth/reset/+server');
const meRoute = await import('../me/+server');
const notesSymbolRoute = await import('../me/notes/[symbol]/+server');
const notesIdRoute = await import('../me/notes/[symbol]/[id]/+server');
const listsRoute = await import('../me/lists/+server');
const listIdRoute = await import('../me/lists/[id]/+server');
const checkoutRoute = await import('../billing/checkout/+server');

const ENV_VARS = [
	'NODE_ENV',
	'SITE_URL',
	'METRICS_DRIVER',
	'METRICS_EXCLUDE_EMAILS',
	'PLUS_PREVIEW',
	'POSTER_TOKEN',
	'INGEST_TOKEN',
	'BILLING_DRIVER',
	'STRIPE_SECRET_KEY',
	'STRIPE_WEBHOOK_SECRET',
	'STRIPE_PRICE_PLUS_MONTHLY',
	'STRIPE_PRICE_PLUS_YEARLY',
	'LAUNCH_OFFER_ENDS',
	'GOOGLE_CLOUD_PROJECT',
	'GCLOUD_PROJECT'
] as const;

const POSTER_SECRET = 'poster-secret-token-0123456789abcdef0123456789';
const PASSWORD = 'analytical1engine';

let savedEnv: Record<string, string | undefined>;
let metrics: MetricsStore;

function makeCookies() {
	const jar = new Map<string, string>();
	const cookies = {
		get: (name: string) => jar.get(name),
		getAll: () => [...jar].map(([name, value]) => ({ name, value })),
		set: (name: string, value: string) => {
			jar.set(name, value);
		},
		delete: (name: string) => {
			jar.delete(name);
		},
		serialize: () => ''
	} as unknown as Cookies;
	return { cookies, jar };
}

function makeLocals(overrides: Partial<App.Locals> = {}): App.Locals {
	return {
		session: null,
		poster: false,
		preview: null,
		...overrides
	};
}

function jsonRequest(
	path: string,
	method: string,
	body?: unknown,
	headers: Record<string, string> = {}
): { request: Request; url: URL } {
	const url = new URL(`https://meridianstock.app${path}`);
	const init: RequestInit = {
		method,
		headers: {
			...(body !== undefined ? { 'content-type': 'application/json' } : {}),
			...headers
		},
		...(body !== undefined
			? { body: typeof body === 'string' ? body : JSON.stringify(body) }
			: {})
	};
	return { request: new Request(url, init), url };
}

interface EventOpts {
	path: string;
	method: string;
	body?: unknown;
	headers?: Record<string, string>;
	locals?: Partial<App.Locals>;
	cookies?: Cookies;
	params?: Record<string, string>;
	ip?: string;
}

function makeEvent<T>(opts: EventOpts): T {
	const { request, url } = jsonRequest(opts.path, opts.method, opts.body, opts.headers);
	const cookies = opts.cookies ?? makeCookies().cookies;
	return {
		request,
		url,
		cookies,
		locals: makeLocals(opts.locals),
		params: opts.params ?? {},
		getClientAddress: () => opts.ip ?? '203.0.113.10'
	} as unknown as T;
}

async function createAccount(email: string, fullName = 'Ada Lovelace', ip = '203.0.113.11') {
	const { cookies, jar } = makeCookies();
	const res = await signupRoute.POST(
		makeEvent({
			path: '/api/auth/signup',
			method: 'POST',
			body: { fullName, email, password: PASSWORD },
			cookies,
			ip
		})
	);
	expect(res.status).toBe(201);
	const data = (await res.json()) as { user: { uid: string; email: string }; lists: Array<{ id: string }> };
	const cookieVal = jar.get(sessionCookieName()) ?? '';
	const session = await accountDrivers().identity.verifySession(cookieVal, false);
	expect(session).not.toBeNull();
	return {
		uid: data.user.uid,
		email: data.user.email,
		defaultListId: data.lists[0].id,
		session: session!,
		cookies,
		jar
	};
}

async function currentDayDoc() {
	await flushMetrics();
	return metrics.getDay(metricsDayFor(Date.now()));
}

beforeEach(() => {
	savedEnv = Object.fromEntries(ENV_VARS.map((k) => [k, process.env[k]]));
	for (const k of ENV_VARS) delete process.env[k];
	process.env.INGEST_TOKEN = 'test-metrics-secret';
	process.env.SITE_URL = 'https://meridianstock.app';

	resetMetrics();
	resetMetricsConfig();
	metrics = memoryMetricsStore();
	setMetricsStore(metrics);

	setDrivers({ identity: memoryIdentity(), store: memoryStore() });
	resetThrottles();
	resetVerifiedLookups();

	resetBillingConfig();
	resetOfferConfig();
	resetPlanMemo();
	setPayments(undefined);
	resetPosterToken();
	resetPreview();
});

afterEach(() => {
	for (const [k, v] of Object.entries(savedEnv)) {
		if (v === undefined) delete process.env[k];
		else process.env[k] = v;
	}
	resetMetrics();
	resetMetricsConfig();
	setMetricsStore(null);
	setDrivers(undefined);
	resetThrottles();
	resetVerifiedLookups();
	resetBillingConfig();
	resetOfferConfig();
	resetPlanMemo();
	setPayments(undefined);
	resetPosterToken();
	resetPreview();
});

describe('Server-side metric counters — all 11 events on success', () => {
	it('increments every one of the 11 authoritative server counters on successful responses', async () => {
		// 1. auth.signup (POST /api/auth/signup -> 201)
		const user = await createAccount('reader@example.com');

		// 2. auth.signin (POST /api/auth/signin -> 200)
		const signinRes = await signinRoute.POST(
			makeEvent({
				path: '/api/auth/signin',
				method: 'POST',
				body: { email: 'reader@example.com', password: PASSWORD }
			})
		);
		expect(signinRes.status).toBe(200);

		// 3. auth.signout (POST /api/auth/signout -> 204 with session)
		const signoutRes = await signoutRoute.POST(
			makeEvent({
				path: '/api/auth/signout',
				method: 'POST',
				locals: { session: user.session }
			})
		);
		expect(signoutRes.status).toBe(204);

		// 4. auth.password_reset (POST /api/auth/reset -> 204)
		const resetRes = await resetRoute.POST(
			makeEvent({
				path: '/api/auth/reset',
				method: 'POST',
				body: { email: 'reader@example.com' }
			})
		);
		expect(resetRes.status).toBe(204);

		// 5. notes.create (POST /api/me/notes/[symbol] -> 201)
		const createNote1 = await notesSymbolRoute.POST(
			makeEvent({
				path: '/api/me/notes/AAPL',
				method: 'POST',
				params: { symbol: 'AAPL' },
				body: { text: 'Watching earnings', about: '2026-12-20' },
				locals: { session: user.session }
			})
		);
		expect(createNote1.status).toBe(201);
		const note1 = (await createNote1.json()) as { id: string };

		const createNote2 = await notesSymbolRoute.POST(
			makeEvent({
				path: '/api/me/notes/NVDA',
				method: 'POST',
				params: { symbol: 'NVDA' },
				body: { text: 'Data center demand', about: '2026-12-20' },
				locals: { session: user.session }
			})
		);
		expect(createNote2.status).toBe(201);

		// 6. notes.edit (PATCH /api/me/notes/[symbol]/[id] -> 200)
		const editNoteRes = await notesIdRoute.PATCH(
			makeEvent({
				path: `/api/me/notes/AAPL/${note1.id}`,
				method: 'PATCH',
				params: { symbol: 'AAPL', id: note1.id },
				body: { text: 'Updated thesis' },
				locals: { session: user.session }
			})
		);
		expect(editNoteRes.status).toBe(200);

		// 7. notes.delete (DELETE /api/me/notes/[symbol]/[id] -> 204 AND DELETE /api/me/notes/[symbol] -> 204)
		const deleteSingleRes = await notesIdRoute.DELETE(
			makeEvent({
				path: `/api/me/notes/AAPL/${note1.id}`,
				method: 'DELETE',
				params: { symbol: 'AAPL', id: note1.id },
				locals: { session: user.session }
			})
		);
		expect(deleteSingleRes.status).toBe(204);

		const deleteSymbolRes = await notesSymbolRoute.DELETE(
			makeEvent({
				path: '/api/me/notes/NVDA',
				method: 'DELETE',
				params: { symbol: 'NVDA' },
				locals: { session: user.session }
			})
		);
		expect(deleteSymbolRes.status).toBe(204);

		// 8. watchlist.list_create (POST /api/me/lists -> 201)
		const createListRes = await listsRoute.POST(
			makeEvent({
				path: '/api/me/lists',
				method: 'POST',
				body: { name: 'Semis', symbols: ['NVDA', 'AMD'] },
				locals: { session: user.session }
			})
		);
		expect(createListRes.status).toBe(201);
		const createdList = (await createListRes.json()) as { id: string };

		// 9. watchlist.list_delete (DELETE /api/me/lists/[id] -> 204)
		const deleteListRes = await listIdRoute.DELETE(
			makeEvent({
				path: `/api/me/lists/${createdList.id}`,
				method: 'DELETE',
				params: { id: createdList.id },
				locals: { session: user.session }
			})
		);
		expect(deleteListRes.status).toBe(204);

		// 10. billing.checkout_started (POST /api/billing/checkout -> 200)
		process.env.BILLING_DRIVER = 'memory';
		resetBillingConfig();
		setPayments(memoryPayments());

		const checkoutRes = await checkoutRoute.POST(
			makeEvent({
				path: '/api/billing/checkout',
				method: 'POST',
				body: { interval: 'month', returnTo: '/terminal/NVDA' },
				locals: { session: user.session }
			})
		);
		expect(checkoutRes.status).toBe(200);

		// 11. auth.account_deleted (DELETE /api/me -> 204)
		const deleteMeRes = await meRoute.DELETE(
			makeEvent({
				path: '/api/me',
				method: 'DELETE',
				locals: { session: user.session }
			})
		);
		expect(deleteMeRes.status).toBe(204);

		const doc = await currentDayDoc();
		expect(doc?.counts).toEqual({
			'auth.signup': 1,
			'auth.signin': 1,
			'auth.signout': 1,
			'auth.password_reset': 1,
			'auth.account_deleted': 1,
			'notes.create': 2,
			'notes.edit': 1,
			'notes.delete': 2,
			'watchlist.list_create': 1,
			'watchlist.list_delete': 1,
			'billing.checkout_started': 1
		});

		// Verify every event in SERVER_METRIC_EVENTS was exercised and counted
		for (const eventName of SERVER_METRIC_EVENTS) {
			expect(doc?.counts[eventName]).toBeGreaterThanOrEqual(1);
		}
	});
});

describe('Server-side metric counters — failures and no-ops do not increment', () => {
	it('does not increment any counter on 4xx/5xx failures or signed-out signout', async () => {
		const user = await createAccount('reader@example.com');
		// Clear the setup signup so we assert cleanly against zero counts below
		resetMetrics();
		metrics = memoryMetricsStore();
		setMetricsStore(metrics);

		// Duplicate signup -> 409; weak password -> 422; malformed JSON -> 400
		expect(
			(
				await signupRoute.POST(
					makeEvent({
						path: '/api/auth/signup',
						method: 'POST',
						body: { fullName: 'Ada', email: 'reader@example.com', password: PASSWORD }
					})
				)
			).status
		).toBe(409);
		expect(
			(
				await signupRoute.POST(
					makeEvent({
						path: '/api/auth/signup',
						method: 'POST',
						body: { fullName: 'Ada', email: 'other@example.com', password: 'short' }
					})
				)
			).status
		).toBe(422);
		expect(
			(
				await signupRoute.POST(
					makeEvent({
						path: '/api/auth/signup',
						method: 'POST',
						body: '{not-json',
						headers: { 'content-type': 'application/json' }
					})
				)
			).status
		).toBe(400);

		// Wrong password signin -> 401
		expect(
			(
				await signinRoute.POST(
					makeEvent({
						path: '/api/auth/signin',
						method: 'POST',
						body: { email: 'reader@example.com', password: 'wrongpassword99' }
					})
				)
			).status
		).toBe(401);

		// Signout with no session -> 204, MUST NOT increment auth.signout
		expect(
			(
				await signoutRoute.POST(
					makeEvent({
						path: '/api/auth/signout',
						method: 'POST',
						locals: { session: null }
					})
				)
			).status
		).toBe(204);

		// Password reset with invalid JSON -> 400
		expect(
			(
				await resetRoute.POST(
					makeEvent({
						path: '/api/auth/reset',
						method: 'POST',
						body: '{bad',
						headers: { 'content-type': 'application/json' }
					})
				)
			).status
		).toBe(400);

		// Account deletion signed out -> 401
		expect(
			(
				await meRoute.DELETE(
					makeEvent({
						path: '/api/me',
						method: 'DELETE',
						locals: { session: null }
					})
				)
			).status
		).toBe(401);

		// Notes failures: signed out 401, invalid symbol 404, blank text 422
		expect(
			(
				await notesSymbolRoute.POST(
					makeEvent({
						path: '/api/me/notes/AAPL',
						method: 'POST',
						params: { symbol: 'AAPL' },
						body: { text: 'Hello', about: '2026-12-20' },
						locals: { session: null }
					})
				)
			).status
		).toBe(401);
		expect(
			(
				await notesSymbolRoute.POST(
					makeEvent({
						path: '/api/me/notes/BAD SYMBOL!',
						method: 'POST',
						params: { symbol: 'BAD SYMBOL!' },
						body: { text: 'Hello', about: '2026-12-20' },
						locals: { session: user.session }
					})
				)
			).status
		).toBe(404);
		expect(
			(
				await notesSymbolRoute.POST(
					makeEvent({
						path: '/api/me/notes/AAPL',
						method: 'POST',
						params: { symbol: 'AAPL' },
						body: { text: '', about: '2026-12-20' },
						locals: { session: user.session }
					})
				)
			).status
		).toBe(422);

		// Edit/delete unknown note or empty symbol notes -> 404
		expect(
			(
				await notesIdRoute.PATCH(
					makeEvent({
						path: '/api/me/notes/AAPL/missing',
						method: 'PATCH',
						params: { symbol: 'AAPL', id: 'missing' },
						body: { text: 'Edit' },
						locals: { session: user.session }
					})
				)
			).status
		).toBe(404);
		expect(
			(
				await notesIdRoute.DELETE(
					makeEvent({
						path: '/api/me/notes/AAPL/missing',
						method: 'DELETE',
						params: { symbol: 'AAPL', id: 'missing' },
						locals: { session: user.session }
					})
				)
			).status
		).toBe(404);
		expect(
			(
				await notesSymbolRoute.DELETE(
					makeEvent({
						path: '/api/me/notes/AAPL',
						method: 'DELETE',
						params: { symbol: 'AAPL' },
						locals: { session: user.session }
					})
				)
			).status
		).toBe(404);

		// List failures: blank name -> 422, deleting last list -> 422, unknown id -> 404
		expect(
			(
				await listsRoute.POST(
					makeEvent({
						path: '/api/me/lists',
						method: 'POST',
						body: { name: '   ' },
						locals: { session: user.session }
					})
				)
			).status
		).toBe(422);
		expect(
			(
				await listIdRoute.DELETE(
					makeEvent({
						path: `/api/me/lists/${user.defaultListId}`,
						method: 'DELETE',
						params: { id: user.defaultListId },
						locals: { session: user.session }
					})
				)
			).status
		).toBe(422);
		expect(
			(
				await listIdRoute.DELETE(
					makeEvent({
						path: '/api/me/lists/does-not-exist',
						method: 'DELETE',
						params: { id: 'does-not-exist' },
						locals: { session: user.session }
					})
				)
			).status
		).toBe(404);

		// Checkout when billing is off -> 404
		expect(
			(
				await checkoutRoute.POST(
					makeEvent({
						path: '/api/billing/checkout',
						method: 'POST',
						body: { interval: 'month', returnTo: '/terminal/NVDA' },
						locals: { session: user.session }
					})
				)
			).status
		).toBe(404);

		// Checkout when billing is on: signed out -> 401, invalid interval -> 422, free notes -> 402
		process.env.BILLING_DRIVER = 'memory';
		resetBillingConfig();
		setPayments(memoryPayments());

		expect(
			(
				await checkoutRoute.POST(
					makeEvent({
						path: '/api/billing/checkout',
						method: 'POST',
						body: { interval: 'month', returnTo: '/terminal/NVDA' },
						locals: { session: null }
					})
				)
			).status
		).toBe(401);
		expect(
			(
				await checkoutRoute.POST(
					makeEvent({
						path: '/api/billing/checkout',
						method: 'POST',
						body: { interval: 'weekly', returnTo: '/terminal/NVDA' },
						locals: { session: user.session }
					})
				)
			).status
		).toBe(422);
		expect(
			(
				await notesSymbolRoute.POST(
					makeEvent({
						path: '/api/me/notes/AAPL',
						method: 'POST',
						params: { symbol: 'AAPL' },
						body: { text: 'Blocked by Plus gate', about: '2026-12-20' },
						locals: { session: user.session }
					})
				)
			).status
		).toBe(402);

		// 500 failure on signout everywhere when identity throws
		const currentDrivers = accountDrivers();
		setDrivers({
			...currentDrivers,
			identity: {
				...currentDrivers.identity,
				revokeSessions: async () => {
					throw new Error('identity outage');
				}
			}
		});
		const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			expect(
				(
					await signoutRoute.POST(
						makeEvent({
							path: '/api/auth/signout',
							method: 'POST',
							body: { everywhere: true },
							locals: { session: user.session }
						})
					)
				).status
			).toBe(500);
		} finally {
			errSpy.mockRestore();
		}

		expect(await currentDayDoc()).toBeNull();
	});
});

describe('hooks.server.ts — signed-in DAU and exclusions', () => {
	async function runHandle(opts: {
		path?: string;
		method?: string;
		headers?: Record<string, string>;
		cookies?: Cookies;
	}) {
		const url = new URL(`https://meridianstock.app${opts.path ?? '/api/health'}`);
		const request = new Request(url, {
			method: opts.method ?? 'GET',
			headers: opts.headers ?? {}
		});
		const cookies = opts.cookies ?? makeCookies().cookies;
		const event = {
			request,
			url,
			cookies,
			locals: makeLocals(),
			getClientAddress: () => '203.0.113.55'
		} as unknown as Parameters<typeof handle>[0]['event'];

		const res = await handle({
			event,
			resolve: async () => new Response('ok', { status: 200 })
		});
		return { res, locals: event.locals };
	}

	it('deduplicates repeated requests per uid via daily-salted hash and stores no raw PII', async () => {
		const alice = await createAccount('alice@example.com', 'Alice', '203.0.113.21');
		const bob = await createAccount('bob@example.com', 'Bob', '203.0.113.22');
		// Clear signup counters to isolate DAU
		resetMetrics();
		metrics = memoryMetricsStore();
		setMetricsStore(metrics);

		// Signed-out request does not record DAU
		await runHandle({ path: '/terminal/AAPL' });
		expect(await currentDayDoc()).toBeNull();

		// Three requests from Alice -> deduplicated to 1 user
		await runHandle({ path: '/terminal/AAPL', cookies: alice.cookies });
		await runHandle({ path: '/terminal/NVDA', cookies: alice.cookies });
		await runHandle({ path: '/api/me', cookies: alice.cookies });

		// Two requests from Bob -> total 2 unique users
		await runHandle({ path: '/terminal/MSFT', cookies: bob.cookies });
		await runHandle({ path: '/terminal/META', cookies: bob.cookies });

		const doc = await currentDayDoc();
		const day = metricsDayFor(Date.now());
		expect(doc?.uniqueUsers).toBe(2);
		expect(doc?.userHashes).toHaveLength(2);
		expect(doc?.userHashes).toEqual(
			expect.arrayContaining([dailyHash(day, alice.uid), dailyHash(day, bob.uid)])
		);

		// Raw UIDs and emails must never appear in the persisted document
		const serialized = JSON.stringify(doc);
		expect(serialized).not.toContain(alice.uid);
		expect(serialized).not.toContain(bob.uid);
		expect(serialized).not.toContain('alice@example.com');
		expect(serialized).not.toContain('bob@example.com');
	});

	it('excludes owner (PLUS_PREVIEW / METRICS_EXCLUDE_EMAILS, including visitor and free preview) and POSTER_TOKEN from DAU', async () => {
		process.env.PLUS_PREVIEW = 'owner@meridian.app';
		process.env.POSTER_TOKEN = POSTER_SECRET;
		resetMetricsConfig();
		resetPreview();
		resetPosterToken();

		const owner = await createAccount('owner@meridian.app', 'Owner', '203.0.113.30');
		const reader = await createAccount('reader@example.com', 'Reader', '203.0.113.31');
		// Mark owner email verified so PLUS_PREVIEW grants preview mode
		await accountDrivers().store.setEmail(owner.uid, { emailVerified: true });

		resetMetrics();
		metrics = memoryMetricsStore();
		setMetricsStore(metrics);

		// 1. Owner with PLUS_PREVIEW default (free) view -> preview is non-null, excluded
		const freeRes = await runHandle({ path: '/terminal/NVDA', cookies: owner.cookies });
		expect(freeRes.locals.preview?.view.as).toBe('free');
		expect(freeRes.locals.session).not.toBeNull();

		// 2. Owner in visitor preview mode -> session becomes null AND preview is non-null, excluded
		owner.jar.set(PREVIEW_COOKIE, encodeView({ as: 'visitor', offer: false }));
		const visitorRes = await runHandle({ path: '/terminal/NVDA', cookies: owner.cookies });
		expect(visitorRes.locals.preview?.view.as).toBe('visitor');
		expect(visitorRes.locals.session).toBeNull();

		// 3. Regular reader carrying POSTER_TOKEN -> excluded
		const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
		try {
			const posterRes = await runHandle({
				path: '/api/company/NVDA',
				cookies: reader.cookies,
				headers: { 'x-meridian-poster': POSTER_SECRET }
			});
			expect(posterRes.locals.poster).toBe(true);
		} finally {
			logSpy.mockRestore();
		}

		// 4. Explicit METRICS_EXCLUDE_EMAILS (even without PLUS_PREVIEW) -> excluded
		process.env.METRICS_EXCLUDE_EMAILS = 'qa@meridian.app';
		resetMetricsConfig();
		const qa = await createAccount('qa@meridian.app', 'QA', '203.0.113.32');
		await runHandle({ path: '/terminal/AAPL', cookies: qa.cookies });

		expect(await currentDayDoc()).toBeNull();
	});

	it('remains fail-safe when metricsConfig throws during handle and route calls', async () => {
		const reader = await createAccount('resilient@example.com', 'Resilient', '203.0.113.40');
		resetMetrics();

		// Misconfigure metrics so metricsConfig() throws synchronously
		process.env.METRICS_DRIVER = 'firestore';
		delete process.env.GOOGLE_CLOUD_PROJECT;
		delete process.env.GCLOUD_PROJECT;
		resetMetricsConfig();

		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		try {
			const { res } = await runHandle({ path: '/terminal/NVDA', cookies: reader.cookies });
			expect(res.status).toBe(200);

			const listRes = await listsRoute.POST(
				makeEvent({
					path: '/api/me/lists',
					method: 'POST',
					body: { name: 'Resilient List', symbols: ['AAPL'] },
					locals: { session: reader.session }
				})
			);
			expect(listRes.status).toBe(201);
			expect(warn).toHaveBeenCalled();
		} finally {
			warn.mockRestore();
		}
	});
});

describe('Server-side metric counters — owner and poster exclusion across all routes', () => {
	it('excludes owner (METRICS_EXCLUDE_EMAILS / PLUS_PREVIEW / preview modes) and POSTER_TOKEN from all 11 counters', async () => {
		process.env.PLUS_PREVIEW = 'owner@meridian.app';
		resetMetricsConfig();

		// Owner signs up, signs in, resets password, creates/edits/deletes notes, creates/deletes list, starts checkout, signs out, deletes account
		const owner = await createAccount('owner@meridian.app', 'Owner', '203.0.113.60');

		expect(
			(
				await signinRoute.POST(
					makeEvent({
						path: '/api/auth/signin',
						method: 'POST',
						body: { email: 'OWNER@meridian.app', password: PASSWORD }
					})
				)
			).status
		).toBe(200);

		expect(
			(
				await resetRoute.POST(
					makeEvent({
						path: '/api/auth/reset',
						method: 'POST',
						body: { email: '  owner@meridian.app ' }
					})
				)
			).status
		).toBe(204);

		const noteRes = await notesSymbolRoute.POST(
			makeEvent({
				path: '/api/me/notes/AAPL',
				method: 'POST',
				params: { symbol: 'AAPL' },
				body: { text: 'Owner note', about: '2026-12-20' },
				locals: { session: owner.session }
			})
		);
		expect(noteRes.status).toBe(201);
		const note = (await noteRes.json()) as { id: string };

		expect(
			(
				await notesIdRoute.PATCH(
					makeEvent({
						path: `/api/me/notes/AAPL/${note.id}`,
						method: 'PATCH',
						params: { symbol: 'AAPL', id: note.id },
						body: { text: 'Edited owner note' },
						locals: { session: owner.session }
					})
				)
			).status
		).toBe(200);

		expect(
			(
				await notesIdRoute.DELETE(
					makeEvent({
						path: `/api/me/notes/AAPL/${note.id}`,
						method: 'DELETE',
						params: { symbol: 'AAPL', id: note.id },
						locals: { session: owner.session }
					})
				)
			).status
		).toBe(204);

		expect(
			(
				await notesSymbolRoute.POST(
					makeEvent({
						path: '/api/me/notes/NVDA',
						method: 'POST',
						params: { symbol: 'NVDA' },
						body: { text: 'Owner NVDA note', about: '2026-12-20' },
						locals: { session: owner.session }
					})
				)
			).status
		).toBe(201);

		expect(
			(
				await notesSymbolRoute.DELETE(
					makeEvent({
						path: '/api/me/notes/NVDA',
						method: 'DELETE',
						params: { symbol: 'NVDA' },
						locals: { session: owner.session }
					})
				)
			).status
		).toBe(204);

		const listRes = await listsRoute.POST(
			makeEvent({
				path: '/api/me/lists',
				method: 'POST',
				body: { name: 'Owner list', symbols: ['AAPL'] },
				locals: { session: owner.session }
			})
		);
		expect(listRes.status).toBe(201);
		const list = (await listRes.json()) as { id: string };

		expect(
			(
				await listIdRoute.DELETE(
					makeEvent({
						path: `/api/me/lists/${list.id}`,
						method: 'DELETE',
						params: { id: list.id },
						locals: { session: owner.session }
					})
				)
			).status
		).toBe(204);

		process.env.BILLING_DRIVER = 'memory';
		resetBillingConfig();
		setPayments(memoryPayments());

		expect(
			(
				await checkoutRoute.POST(
					makeEvent({
						path: '/api/billing/checkout',
						method: 'POST',
						body: { interval: 'year', returnTo: '/terminal/AAPL' },
						locals: { session: owner.session }
					})
				)
			).status
		).toBe(200);

		expect(
			(
				await signoutRoute.POST(
					makeEvent({
						path: '/api/auth/signout',
						method: 'POST',
						locals: { session: owner.session }
					})
				)
			).status
		).toBe(204);

		expect(
			(
				await meRoute.DELETE(
					makeEvent({
						path: '/api/me',
						method: 'DELETE',
						locals: { session: owner.session }
					})
				)
			).status
		).toBe(204);

		// Also verify visitor-preview locals and poster locals exclude non-owner emails
		expect(
			(
				await resetRoute.POST(
					makeEvent({
						path: '/api/auth/reset',
						method: 'POST',
						body: { email: 'someone@example.com' },
						locals: {
							session: null,
							preview: { uid: 'owner-1', view: { as: 'visitor', offer: false } }
						}
					})
				)
			).status
		).toBe(204);

		expect(
			(
				await resetRoute.POST(
					makeEvent({
						path: '/api/auth/reset',
						method: 'POST',
						body: { email: 'someone@example.com' },
						locals: { poster: true }
					})
				)
			).status
		).toBe(204);

		expect(await currentDayDoc()).toBeNull();
	});
});
