/**
 * The personal watchlist over HTTP.
 *
 * The cases that matter are the ones where two clients could disagree about
 * what happened: a duplicate add, a remove of something already gone, a reorder
 * racing an add. Every route answers with the whole list, so each test asserts
 * on what came back rather than re-reading.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ACCOUNT, Client, signedUp, testApp } from './helpers.ts';
import { DEFAULT_WATCHLIST, MAX_WATCHLIST } from '../src/domain/symbols.ts';

describe('watchlist', () => {
	it('starts on the same eight names the signed-out rail shows', async () => {
		const client = new Client(testApp());
		await signedUp(client);

		const { status, body } = await client.get('/api/watchlist');
		assert.equal(status, 200);
		assert.deepEqual(body.symbols, DEFAULT_WATCHLIST);
		assert.ok(body.updatedAt);
	});

	it('appends at the end and answers with the whole list', async () => {
		const client = new Client(testApp());
		await signedUp(client);

		const { status, body } = await client.post('/api/watchlist', { symbol: 'brk.b' });
		assert.equal(status, 201);
		assert.equal(body.symbols.at(-1), 'BRK.B', 'normalised, and appended rather than inserted');
		assert.equal(body.symbols.length, DEFAULT_WATCHLIST.length + 1);
	});

	it('refuses a duplicate rather than silently succeeding', async () => {
		const client = new Client(testApp());
		await signedUp(client);

		const again = await client.post('/api/watchlist', { symbol: 'NVDA' });
		assert.equal(again.status, 409);
		assert.equal(again.body.code, 'symbol_listed');
	});

	it('refuses anything that is not a ticker', async () => {
		const client = new Client(testApp());
		await signedUp(client);

		for (const symbol of ['', 'TOOLONGSYM', 'A B', '../etc/passwd', 'NVDA;DROP', 42, null]) {
			const reply = await client.post('/api/watchlist', { symbol });
			assert.equal(reply.status, 422, `${JSON.stringify(symbol)} should be refused`);
			assert.equal(reply.body.code, 'symbol_invalid');
		}
	});

	it('removes a symbol, and says so when it was not there', async () => {
		const client = new Client(testApp());
		await signedUp(client);

		const removed = await client.delete('/api/watchlist/TSLA');
		assert.equal(removed.status, 200);
		assert.equal(removed.body.symbols.includes('TSLA'), false);

		const missing = await client.delete('/api/watchlist/TSLA');
		assert.equal(missing.status, 404);
	});

	it('replaces the list wholesale, which is how a reorder and a clear both work', async () => {
		const client = new Client(testApp());
		await signedUp(client);

		const reordered = await client.put('/api/watchlist', { symbols: ['SPY', 'AAPL', 'NVDA'] });
		assert.equal(reordered.status, 200);
		assert.deepEqual(reordered.body.symbols, ['SPY', 'AAPL', 'NVDA']);

		const cleared = await client.put('/api/watchlist', { symbols: [] });
		assert.deepEqual(cleared.body.symbols, []);
		assert.equal(cleared.body.updatedAt, undefined, 'an empty list has no changed-at');
	});

	it('deduplicates a replacement, keeping the first position', async () => {
		const client = new Client(testApp());
		await signedUp(client);

		const { body } = await client.put('/api/watchlist', {
			symbols: ['NVDA', 'AAPL', 'nvda', 'AAPL']
		});
		assert.deepEqual(body.symbols, ['NVDA', 'AAPL']);
	});

	it('caps the list', async () => {
		const client = new Client(testApp());
		await signedUp(client);

		// A pool of well-formed tickers: AA, AB, … enough to overrun the cap.
		const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
		const pool: string[] = [];
		for (const a of letters) for (const b of letters) pool.push(a + b);

		const full = await client.put('/api/watchlist', { symbols: pool.slice(0, MAX_WATCHLIST) });
		assert.equal(full.body.symbols.length, MAX_WATCHLIST);

		const oneMore = await client.post('/api/watchlist', { symbol: 'ZZZZZ' });
		assert.equal(oneMore.status, 422);
		assert.equal(oneMore.body.code, 'watchlist_full');

		const tooMany = await client.put('/api/watchlist', { symbols: pool.slice(0, MAX_WATCHLIST + 1) });
		assert.equal(tooMany.status, 422);
	});

	it('is private to its owner', async () => {
		const app = testApp();
		const ada = new Client(app);
		await signedUp(ada);
		await ada.put('/api/watchlist', { symbols: ['NVDA'] });

		const grace = new Client(app);
		await signedUp(grace, { email: 'grace@desk.com' });

		assert.deepEqual((await grace.get('/api/watchlist')).body.symbols, DEFAULT_WATCHLIST);
		await grace.delete('/api/watchlist/NVDA');
		assert.deepEqual((await ada.get('/api/watchlist')).body.symbols, ['NVDA']);
	});

	it('needs a session at all', async () => {
		const app = testApp();
		await signedUp(new Client(app));

		const stranger = new Client(app);
		assert.equal((await stranger.get('/api/watchlist')).status, 401);
		assert.equal((await stranger.post('/api/watchlist', { symbol: 'NVDA' })).status, 401);
	});

	it('survives a sign-out and a sign-in on another browser', async () => {
		const app = testApp();
		const desk = new Client(app);
		await signedUp(desk);
		await desk.put('/api/watchlist', { symbols: ['BRK.B', 'SPY'] });
		await desk.post('/api/auth/logout');

		const laptop = new Client(app);
		const { body } = await laptop.post('/api/auth/login', {
			email: ACCOUNT.email,
			password: ACCOUNT.password
		});
		assert.deepEqual(body.watchlist.symbols, ['BRK.B', 'SPY']);
	});
});
