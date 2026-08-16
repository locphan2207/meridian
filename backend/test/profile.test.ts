/**
 * The account screen: renaming, changing the login, changing the password, and
 * deleting the whole thing.
 *
 * The theme running through these is *which writes re-ask for the password*.
 * A session says this browser was signed in at some point; it does not say who
 * is at the keyboard now. Anything that changes a credential asks again.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ACCOUNT, Client, signedUp, testApp } from './helpers.ts';

describe('profile', () => {
	it('renames without asking for a password', async () => {
		const client = new Client(testApp());
		await signedUp(client);

		const { status, body } = await client.patch('/api/profile', { fullName: '  Ada  King  ' });
		assert.equal(status, 200);
		assert.equal(body.user.fullName, 'Ada King', 'whitespace is collapsed');
		assert.equal(body.user.initials, 'AK', 'initials follow the name rather than being stored');
	});

	it('refuses an email change without the current password', async () => {
		const client = new Client(testApp());
		await signedUp(client);

		const naked = await client.patch('/api/profile', { email: 'ada@analytical.engine' });
		assert.equal(naked.status, 422);
		assert.equal(naked.body.field, 'currentPassword');

		const wrong = await client.patch('/api/profile', {
			email: 'ada@analytical.engine',
			currentPassword: 'not-the-password-1'
		});
		assert.equal(wrong.status, 401);

		assert.equal((await client.get('/api/me')).body.user.email, ACCOUNT.email);
	});

	it('changes the email, and the new one is what signs in afterwards', async () => {
		const app = testApp();
		const client = new Client(app);
		await signedUp(client);

		const changed = await client.patch('/api/profile', {
			email: 'ada@analytical.engine',
			currentPassword: ACCOUNT.password
		});
		assert.equal(changed.status, 200);
		assert.equal(changed.body.user.email, 'ada@analytical.engine');

		const old = await new Client(app).post('/api/auth/login', {
			email: ACCOUNT.email,
			password: ACCOUNT.password
		});
		assert.equal(old.status, 401);

		const fresh = await new Client(app).post('/api/auth/login', {
			email: 'ada@analytical.engine',
			password: ACCOUNT.password
		});
		assert.equal(fresh.status, 200);
	});

	it('refuses an email another account already holds', async () => {
		const app = testApp();
		const ada = new Client(app);
		await signedUp(ada);
		const grace = new Client(app);
		await signedUp(grace, { email: 'grace@desk.com' });

		const clash = await grace.patch('/api/profile', {
			email: ACCOUNT.email,
			currentPassword: ACCOUNT.password
		});
		assert.equal(clash.status, 409);
		assert.equal(clash.body.code, 'email_taken');
	});

	it('says so when a patch changes nothing', async () => {
		const client = new Client(testApp());
		await signedUp(client);

		const empty = await client.patch('/api/profile', {});
		assert.equal(empty.status, 400);
		assert.equal(empty.body.code, 'nothing_to_change');
	});
});

describe('password', () => {
	it('changes the password and ends the other sessions but not this one', async () => {
		const app = testApp();
		const desk = new Client(app, { userAgent: 'desk' });
		await signedUp(desk);

		const laptop = new Client(app, { userAgent: 'laptop' });
		await laptop.post('/api/auth/login', { email: ACCOUNT.email, password: ACCOUNT.password });

		const changed = await desk.put('/api/password', {
			currentPassword: ACCOUNT.password,
			newPassword: 'difference2engine'
		});
		assert.equal(changed.status, 204);

		assert.equal((await desk.get('/api/me')).status, 200, 'the screen you were on survives');
		assert.equal((await laptop.get('/api/me')).status, 401, 'everywhere else does not');

		const stale = await new Client(app).post('/api/auth/login', {
			email: ACCOUNT.email,
			password: ACCOUNT.password
		});
		assert.equal(stale.status, 401);

		const fresh = await new Client(app).post('/api/auth/login', {
			email: ACCOUNT.email,
			password: 'difference2engine'
		});
		assert.equal(fresh.status, 200);
	});

	it('can be asked to keep the other sessions', async () => {
		const app = testApp();
		const desk = new Client(app);
		await signedUp(desk);
		const laptop = new Client(app);
		await laptop.post('/api/auth/login', { email: ACCOUNT.email, password: ACCOUNT.password });

		await desk.put('/api/password', {
			currentPassword: ACCOUNT.password,
			newPassword: 'difference2engine',
			keepOtherSessions: true
		});

		assert.equal((await laptop.get('/api/me')).status, 200);
	});

	it('holds the new password to the same rule as signup, and refuses a no-op', async () => {
		const client = new Client(testApp());
		await signedUp(client);

		const weak = await client.put('/api/password', {
			currentPassword: ACCOUNT.password,
			newPassword: 'shortone1'
		});
		assert.equal(weak.status, 422);
		assert.equal(weak.body.field, 'newPassword');

		const same = await client.put('/api/password', {
			currentPassword: ACCOUNT.password,
			newPassword: ACCOUNT.password
		});
		assert.equal(same.status, 422);
		assert.equal(same.body.code, 'password_unchanged');
	});

	it('records when the password last changed', async () => {
		const client = new Client(testApp());
		const { body: before } = await signedUp(client);

		await client.put('/api/password', {
			currentPassword: ACCOUNT.password,
			newPassword: 'difference2engine'
		});

		const { body: after } = await client.get('/api/me');
		assert.ok(
			Date.parse(after.user.passwordChangedAt) >= Date.parse(before.user.passwordChangedAt)
		);
	});
});

describe('deleting the account', () => {
	it('takes the sessions, settings and watchlist with it', async () => {
		const app = testApp();
		const client = new Client(app);
		await signedUp(client);
		await client.post('/api/watchlist', { symbol: 'BRK.B' });

		const wrong = await client.delete('/api/account', { password: 'not-the-password-1' });
		assert.equal(wrong.status, 401);

		const gone = await client.delete('/api/account', { password: ACCOUNT.password });
		assert.equal(gone.status, 204);
		assert.equal((await client.get('/api/me')).status, 401);

		const rows = app.db
			.prepare('SELECT COUNT(*) AS n FROM watchlist_entries')
			.get() as { n: number };
		const sessions = app.db.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number };
		const settings = app.db.prepare('SELECT COUNT(*) AS n FROM user_settings').get() as {
			n: number;
		};
		assert.equal(rows.n, 0, 'the cascade only fires because foreign keys are on');
		assert.equal(sessions.n, 0);
		assert.equal(settings.n, 0);

		// The address is free again — a delete that left it taken would be a
		// hidden account rather than a deleted one.
		const reused = await new Client(app).post('/api/auth/signup', ACCOUNT);
		assert.equal(reused.status, 201);
	});
});
