/**
 * Sign up, sign in, sign out, and the properties that are not visible in a
 * response body: that a wrong password and an unknown address are answered the
 * same way, that the cookie cannot be read by script, and that a page on
 * another origin cannot spend a session it can see.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ACCOUNT, Client, ORIGIN, signedUp, testApp } from './helpers.ts';
import { LOGIN_PER_EMAIL } from '../src/http/rate-limit.ts';

describe('signup', () => {
	it('creates an account, a session, and the starting watchlist in one response', async () => {
		const client = new Client(testApp());
		const { status, body, headers } = await signedUp(client);

		assert.equal(status, 201);
		assert.equal(body.user.email, ACCOUNT.email);
		assert.equal(body.user.initials, 'AL');
		assert.equal(body.settings.chartRange, '3M');
		assert.deepEqual(body.watchlist.symbols.slice(0, 3), ['NVDA', 'AAPL', 'MSFT']);

		const cookie = headers.getSetCookie()[0] ?? '';
		assert.match(cookie, /HttpOnly/);
		assert.match(cookie, /SameSite=Lax/);
		assert.doesNotMatch(cookie, /Max-Age/, 'no "keep me signed in" means a session cookie');
	});

	it('never returns a password or a hash', async () => {
		const client = new Client(testApp());
		const { body } = await signedUp(client);
		const serialised = JSON.stringify(body);

		assert.doesNotMatch(serialised, /password_hash|scrypt|\$/);
		assert.equal(serialised.includes(ACCOUNT.password), false);
	});

	it('sets Max-Age only when asked to be remembered', async () => {
		const client = new Client(testApp());
		const { headers } = await signedUp(client, { remember: true });
		assert.match(headers.getSetCookie()[0] ?? '', /Max-Age=2592000/);
	});

	it('enforces the rule the signup form states', async () => {
		const client = new Client(testApp());

		const short = await client.post('/api/auth/signup', { ...ACCOUNT, password: 'nine1char' });
		assert.equal(short.status, 422);
		assert.equal(short.body.code, 'password_weak');
		assert.equal(short.body.field, 'password');

		const letters = await client.post('/api/auth/signup', {
			...ACCOUNT,
			password: 'onlylettersinhere'
		});
		assert.equal(letters.status, 422, 'ten letters is not ten characters with a non-letter');
	});

	it('rejects a malformed email and a blank name, naming the field', async () => {
		const client = new Client(testApp());

		const email = await client.post('/api/auth/signup', { ...ACCOUNT, email: 'ada at desk' });
		assert.equal(email.status, 422);
		assert.equal(email.body.field, 'email');

		const name = await client.post('/api/auth/signup', { ...ACCOUNT, fullName: '   ' });
		assert.equal(name.status, 422);
		assert.equal(name.body.field, 'fullName');
	});

	it('treats the email case-insensitively but stores it as typed', async () => {
		const app = testApp();
		const first = await signedUp(new Client(app), { email: 'Ada@Desk.com' });
		assert.equal(first.body.user.email, 'Ada@Desk.com');

		const again = await new Client(app).post('/api/auth/signup', {
			...ACCOUNT,
			email: 'ADA@desk.COM'
		});
		assert.equal(again.status, 409);
		assert.equal(again.body.code, 'email_taken');

		const signin = await new Client(app).post('/api/auth/login', {
			email: 'aDa@DeSk.com',
			password: ACCOUNT.password
		});
		assert.equal(signin.status, 200);
	});
});

describe('login', () => {
	it('answers a wrong password and an unknown address identically', async () => {
		const app = testApp();
		await signedUp(new Client(app));

		const wrong = await new Client(app).post('/api/auth/login', {
			email: ACCOUNT.email,
			password: 'notthepassword1'
		});
		const unknown = await new Client(app).post('/api/auth/login', {
			email: 'nobody@desk.com',
			password: 'notthepassword1'
		});

		assert.equal(wrong.status, 401);
		assert.deepEqual(wrong.body, unknown.body);
		assert.equal(wrong.body.code, 'bad_credentials');
	});

	it('hands back the whole account, so a client hydrates in one call', async () => {
		const app = testApp();
		await signedUp(new Client(app));

		const client = new Client(app);
		const { status, body } = await client.post('/api/auth/login', {
			email: ACCOUNT.email,
			password: ACCOUNT.password
		});

		assert.equal(status, 200);
		assert.equal(body.user.fullName, ACCOUNT.fullName);
		assert.equal(body.watchlist.symbols.length, 8);
		assert.ok(client.cookie, 'the session cookie was set');
	});

	it('locks out after enough attempts against one address, then forgives a success', async () => {
		const app = testApp();
		await signedUp(new Client(app));

		const attacker = new Client(app, { ip: '203.0.113.9' });
		let last = { status: 0, body: {} as any };
		for (let i = 0; i < LOGIN_PER_EMAIL.limit + 1; i++) {
			last = await attacker.post('/api/auth/login', {
				email: ACCOUNT.email,
				password: `wrong-guess-${i}`
			});
		}

		assert.equal(last.status, 429);
		assert.equal(last.body.code, 'rate_limited');

		// The per-address bucket is spent, so even the right password waits. That
		// is the point: an attacker cannot spray one account from many machines.
		const blocked = await new Client(app, { ip: '192.0.2.55' }).post('/api/auth/login', {
			email: ACCOUNT.email,
			password: ACCOUNT.password
		});
		assert.equal(blocked.status, 429);
		assert.ok(Number(blocked.headers.get('retry-after')) > 0);
	});
});

describe('sessions', () => {
	it('signs out one browser without touching the other', async () => {
		const app = testApp();
		const desk = new Client(app, { userAgent: 'desk' });
		await signedUp(desk);

		const laptop = new Client(app, { userAgent: 'laptop' });
		await laptop.post('/api/auth/login', { email: ACCOUNT.email, password: ACCOUNT.password });

		assert.equal((await desk.post('/api/auth/logout')).status, 204);
		assert.equal((await desk.get('/api/me')).status, 401);
		assert.equal((await laptop.get('/api/me')).status, 200);
	});

	it('lists where you are signed in and marks the current one', async () => {
		const app = testApp();
		const desk = new Client(app, { userAgent: 'desk' });
		await signedUp(desk);

		const laptop = new Client(app, { userAgent: 'laptop' });
		await laptop.post('/api/auth/login', { email: ACCOUNT.email, password: ACCOUNT.password });

		const { body } = await desk.get('/api/auth/sessions');
		assert.equal(body.sessions.length, 2);
		assert.equal(body.sessions.filter((s: any) => s.current).length, 1);
		assert.equal(body.sessions.find((s: any) => s.current).userAgent, 'desk');
	});

	it('revokes another session by id, and only your own', async () => {
		const app = testApp();
		const desk = new Client(app, { userAgent: 'desk' });
		await signedUp(desk);

		const laptop = new Client(app, { userAgent: 'laptop' });
		await laptop.post('/api/auth/login', { email: ACCOUNT.email, password: ACCOUNT.password });

		const { body } = await desk.get('/api/auth/sessions');
		const other = body.sessions.find((s: any) => !s.current);

		assert.equal((await desk.delete(`/api/auth/sessions/${other.id}`)).status, 204);
		assert.equal((await laptop.get('/api/me')).status, 401);
		assert.equal((await desk.get('/api/me')).status, 200);

		// Someone else's session id is a 404, not a 403 — an id that exists
		// elsewhere should not be distinguishable from one that does not exist.
		const stranger = new Client(app);
		await signedUp(stranger, { email: 'grace@desk.com' });
		const strangerSessions = await stranger.get('/api/auth/sessions');
		const mine = await desk.get('/api/auth/sessions');
		const theirs = strangerSessions.body.sessions[0].id;
		assert.equal((await desk.delete(`/api/auth/sessions/${theirs}`)).status, 404);
		assert.equal(mine.body.sessions.length, 1);
	});

	it('signs out everywhere', async () => {
		const app = testApp();
		const desk = new Client(app);
		await signedUp(desk);
		const laptop = new Client(app);
		await laptop.post('/api/auth/login', { email: ACCOUNT.email, password: ACCOUNT.password });

		assert.equal((await desk.post('/api/auth/logout-all')).status, 204);
		assert.equal((await desk.get('/api/me')).status, 401);
		assert.equal((await laptop.get('/api/me')).status, 401);
	});
});

describe('the boundary around a cookie', () => {
	it('refuses a cookie-authenticated write from an origin it does not know', async () => {
		const app = testApp();
		const client = new Client(app);
		await signedUp(client);

		const evil = await client.patch('/api/profile', { fullName: 'Someone Else' }, {
			origin: 'https://not-meridian.example'
		});

		assert.equal(evil.status, 403);
		assert.equal(evil.body.code, 'bad_origin');
		assert.equal((await client.get('/api/me')).body.user.fullName, ACCOUNT.fullName);
	});

	it('answers a preflight for the app and refuses one for anyone else', async () => {
		const app = testApp();

		const allowed = await app.handle(
			new Request('http://localhost:5175/api/me', {
				method: 'OPTIONS',
				headers: { origin: ORIGIN }
			})
		);
		assert.equal(allowed.status, 204);
		assert.equal(allowed.headers.get('access-control-allow-origin'), ORIGIN);
		assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true');

		const refused = await app.handle(
			new Request('http://localhost:5175/api/me', {
				method: 'OPTIONS',
				headers: { origin: 'https://not-meridian.example' }
			})
		);
		assert.equal(refused.status, 403);
		assert.equal(refused.headers.get('access-control-allow-origin'), null);
	});

	it('accepts a bearer token with no origin at all, which is what a CLI has', async () => {
		const app = testApp();
		const browser = new Client(app);
		await signedUp(browser);
		const token = browser.cookie as string;

		const cli = new Client(app, { origin: null });
		const reply = await cli.patch('/api/profile', { fullName: 'Ada King' }, {
			authorization: `Bearer ${token}`
		});

		assert.equal(reply.status, 200);
		assert.equal(reply.body.user.fullName, 'Ada King');
	});

	it('rejects a body that is not JSON, so a cross-site form post cannot reach a route', async () => {
		const app = testApp();
		const reply = await app.handle(
			new Request('http://localhost:5175/api/auth/login', {
				method: 'POST',
				headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGIN },
				body: 'email=ada@desk.com&password=analytical1engine'
			})
		);
		assert.equal(reply.status, 400);
		assert.equal(((await reply.json()) as any).code, 'unsupported_media_type');
	});
});

describe('routing', () => {
	it('separates a wrong method from a missing route', async () => {
		const app = testApp();
		const client = new Client(app);

		const wrongMethod = await client.post('/api/me', {});
		assert.equal(wrongMethod.status, 405);
		assert.match(wrongMethod.headers.get('allow') ?? '', /GET/);

		const missing = await client.get('/api/nothing-here');
		assert.equal(missing.status, 404);
	});

	it('never lets an account response be cached', async () => {
		const app = testApp();
		const client = new Client(app);
		const { headers } = await signedUp(client);
		assert.equal(headers.get('cache-control'), 'no-store');
	});
});
