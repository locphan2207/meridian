/**
 * Preferences: the defaults a new account gets, what a partial write does, and
 * the values the server refuses.
 *
 * The last one is the point of the suite. A settings API that accepted anything
 * and clamped it would hand the terminal a range chip it cannot render, and the
 * failure would surface three screens away from the request that caused it.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Client, signedUp, testApp } from './helpers.ts';
import { DEFAULT_SETTINGS, MAX_REFRESH_SECONDS } from '../src/domain/settings.ts';

describe('settings', () => {
	it('starts on the app’s own initial state, so signing up changes nothing', async () => {
		const client = new Client(testApp());
		await signedUp(client);

		const { status, body } = await client.get('/api/settings');
		assert.equal(status, 200);
		assert.equal(body.defaultView, DEFAULT_SETTINGS.defaultView);
		assert.equal(body.chartRange, '3M');
		assert.equal(body.drawerTab, 'overview');
		assert.equal(body.showGreeks, true);
		assert.equal(body.refreshSeconds, 20);
		assert.equal(body.defaultSymbol, undefined, 'absent means no symbol is pinned');
	});

	it('changes one key and leaves the rest alone', async () => {
		const client = new Client(testApp());
		await signedUp(client);

		const { status, body } = await client.patch('/api/settings', { chartRange: '1Y' });
		assert.equal(status, 200);
		assert.equal(body.chartRange, '1Y');
		assert.equal(body.drawerTab, 'overview');
		assert.equal(body.refreshSeconds, 20);
	});

	it('pins and unpins the default symbol', async () => {
		const client = new Client(testApp());
		await signedUp(client);

		const pinned = await client.patch('/api/settings', { defaultSymbol: 'brk.b' });
		assert.equal(pinned.body.defaultSymbol, 'BRK.B');

		const cleared = await client.patch('/api/settings', { defaultSymbol: null });
		assert.equal(cleared.body.defaultSymbol, undefined, 'null is how a patch says "there is none"');
	});

	it('refuses a value the terminal could not render, naming the field', async () => {
		const client = new Client(testApp());
		await signedUp(client);

		const cases: [Record<string, unknown>, string][] = [
			[{ chartRange: '2W' }, 'chartRange'],
			[{ defaultView: 'dashboard' }, 'defaultView'],
			[{ drawerTab: 'greeks' }, 'drawerTab'],
			[{ showGreeks: 'yes' }, 'showGreeks'],
			[{ refreshSeconds: 2 }, 'refreshSeconds'],
			[{ refreshSeconds: MAX_REFRESH_SECONDS + 1 }, 'refreshSeconds'],
			[{ refreshSeconds: 20.5 }, 'refreshSeconds'],
			[{ defaultSymbol: 'not a ticker' }, 'defaultSymbol']
		];

		for (const [patch, field] of cases) {
			const reply = await client.patch('/api/settings', patch);
			assert.equal(reply.status, 422, `${JSON.stringify(patch)} should be refused`);
			assert.equal(reply.body.field, field);
		}

		// Nothing partial was written by any of the above.
		const { body } = await client.get('/api/settings');
		assert.equal(body.chartRange, '3M');
		assert.equal(body.refreshSeconds, 20);
	});

	it('persists across sessions and rides along in the account snapshot', async () => {
		const app = testApp();
		const desk = new Client(app);
		await signedUp(desk);
		await desk.patch('/api/settings', { defaultView: 'screener', refreshSeconds: 60 });
		await desk.post('/api/auth/logout');

		const laptop = new Client(app);
		const { body } = await laptop.post('/api/auth/login', {
			email: 'ada@desk.com',
			password: 'analytical1engine'
		});
		assert.equal(body.settings.defaultView, 'screener');
		assert.equal(body.settings.refreshSeconds, 60);
	});

	it('is private to its owner', async () => {
		const app = testApp();
		const ada = new Client(app);
		await signedUp(ada);
		await ada.patch('/api/settings', { defaultView: 'map' });

		const grace = new Client(app);
		await signedUp(grace, { email: 'grace@desk.com' });
		assert.equal((await grace.get('/api/settings')).body.defaultView, 'terminal');
	});
});
