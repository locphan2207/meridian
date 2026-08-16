/**
 * The one suite that opens a socket.
 *
 * Everything else calls `app.handle` directly, which covers routing, statuses
 * and bodies but not the adapter in `main.ts` — and the adapter is where the
 * subtle failures live: a `Set-Cookie` joined into one header, a body read
 * without a cap, a `HEAD` that writes bytes. Those are invisible to an
 * in-process test and obvious to a browser.
 *
 * `PORT=0` asks the OS for a free port rather than picking one and hoping,
 * which is what lets this run anywhere without a fixture port to coordinate.
 */

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { startServer, type RunningServer } from '../src/main.ts';
import { ACCOUNT, ORIGIN } from './helpers.ts';

describe('over a real socket', () => {
	let server: RunningServer;
	let base: string;

	before(async () => {
		server = await startServer(
			loadConfig({
				databasePath: ':memory:',
				port: 0,
				host: '127.0.0.1',
				allowedOrigins: [ORIGIN],
				cookieSecure: false
			})
		);
		base = `http://127.0.0.1:${server.port}`;
	});

	after(async () => {
		await server.close();
	});

	it('answers a health check', async () => {
		const response = await fetch(`${base}/api/health`);
		assert.equal(response.status, 200);
		assert.deepEqual(await response.json(), { ok: true });
	});

	it('sets one Set-Cookie header, not a comma-joined pair', async () => {
		const response = await fetch(`${base}/api/auth/signup`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', origin: ORIGIN },
			body: JSON.stringify({ ...ACCOUNT, remember: true })
		});

		assert.equal(response.status, 201);
		const cookies = response.headers.getSetCookie();
		assert.equal(cookies.length, 1);
		assert.match(cookies[0] as string, /^meridian_session=[\w-]+;/);
		assert.equal(response.headers.get('access-control-allow-origin'), ORIGIN);
	});

	it('carries a session through the cookie, the way a browser would', async () => {
		const signup = await fetch(`${base}/api/auth/signup`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', origin: ORIGIN },
			body: JSON.stringify({ ...ACCOUNT, email: 'grace@desk.com' })
		});
		const cookie = (signup.headers.getSetCookie()[0] as string).split(';')[0] as string;

		const me = await fetch(`${base}/api/me`, { headers: { cookie, origin: ORIGIN } });
		assert.equal(me.status, 200);
		assert.equal(((await me.json()) as any).user.email, 'grace@desk.com');
	});

	it('serves HEAD with headers and no body', async () => {
		const response = await fetch(`${base}/api/health`, { method: 'HEAD' });
		assert.equal(response.status, 200);
		assert.equal(await response.text(), '');
	});

	it('refuses a body larger than the cap instead of buffering it', async () => {
		// 128 KiB of well-formed JSON against a 64 KiB cap. The socket is
		// destroyed mid-read, so `fetch` may report either a 400 or a transport
		// failure — what matters is that the process does not swallow it whole.
		const huge = JSON.stringify({ ...ACCOUNT, fullName: 'x'.repeat(128 * 1024) });

		const status = await fetch(`${base}/api/auth/signup`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', origin: ORIGIN },
			body: huge
		}).then(
			(response) => response.status,
			() => 'refused'
		);

		assert.ok(status === 400 || status === 'refused', `unexpected ${status}`);
	});

	it('shuts down without leaving the loop alive', async () => {
		// `close()` resolving at all is the assertion: an un-unref'd sweep timer
		// or a lingering keep-alive socket would hang here rather than fail.
		const other = await startServer(
			loadConfig({ databasePath: ':memory:', port: 0, host: '127.0.0.1' })
		);
		await fetch(`http://127.0.0.1:${other.port}/api/health`);
		await other.close();

		await assert.rejects(fetch(`http://127.0.0.1:${other.port}/api/health`));
	});
});
