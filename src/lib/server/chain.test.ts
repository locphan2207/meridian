import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCache } from './cache';
import { optionChain } from './chain';
import { resetGates, UpstreamError } from './http';
import { failed } from './respond';

/*
 * `optionChain` against a fake `fetch`: what each of Cboe's answers becomes.
 * A refusal is thrown in Cboe's words and status — which the route answers as
 * a 502 (`respond.ts` `failed`), never the "no options" 404 — and is not held
 * as an absent chain.
 */

const CLOUDFLARE = readFileSync(
	new URL('../domain/fixtures/cboe/cloudflare-block.html', import.meta.url),
	'utf8'
);
const STORE_MISSING =
	'<?xml version="1.0" encoding="UTF-8"?>\n<Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>';

const CHAIN = {
	timestamp: '2026-11-19 21:15:00',
	data: {
		current_price: 230,
		prev_day_close: 228,
		iv30: 25.5,
		options: [
			{ option: 'AAPL991231C00230000', bid: 5, ask: 5.2, iv: 0.25, open_interest: 10, volume: 3 },
			{ option: 'AAPL991231P00230000', bid: 4, ask: 4.2, iv: 0.26, open_interest: 20, volume: 1 }
		]
	}
};

type Reply = { status: number; body: string; type: string };

function fakeFetch(reply: () => Reply) {
	const fn = vi.fn(async () => {
		const r = reply();
		return new Response(r.body, { status: r.status, headers: { 'content-type': r.type } });
	});
	vi.stubGlobal('fetch', fn);
	return fn;
}

const failure = (p: Promise<unknown>): Promise<UpstreamError> =>
	p.then(
		() => {
			throw new Error('answered');
		},
		(e: UpstreamError) => e
	);

beforeEach(() => {
	clearCache();
	resetGates();
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('optionChain: what Cboe answered', () => {
	it("is a failure in Cloudflare's words and status when the feed blocks us, answered as a 502, and is asked again next time", async () => {
		const f = fakeFetch(() => ({ status: 403, body: CLOUDFLARE, type: 'text/html; charset=UTF-8' }));

		const err = await failure(optionChain('AAPL'));
		expect(err).toBeInstanceOf(UpstreamError);
		expect(err.status).toBe(403);
		const res = failed(err);
		expect(res.status).toBe(502);
		expect(await res.json()).toMatchObject({ source: 'cboe/options', status: 403 });
		expect(err.source).toBe('cboe/options');
		expect(err.message).toBe(
			'cboe/options 403: CDN block page (Cloudflare, you have been blocked, Ray ID a5d64a99990f3151)'
		);

		// Not cached as an absent chain: the next read goes to Cboe again.
		await failure(optionChain('AAPL'));
		expect(f).toHaveBeenCalledTimes(2);
	});

	it("is none — the 404 — when the object store says the root's file is not there", async () => {
		fakeFetch(() => ({ status: 403, body: STORE_MISSING, type: 'application/xml' }));
		await expect(optionChain('ZZZQX')).resolves.toBeNull();
	});

	it('is a 502 when a 200 is not the shape the feed sends', async () => {
		fakeFetch(() => ({ status: 200, body: JSON.stringify({ result: {} }), type: 'application/json' }));
		const err = await failure(optionChain('AAPL'));
		expect(err.status).toBe(502);
		expect(err.message).toMatch(/^cboe\/options sent a body of a shape/);
	});

	it('is the chain when the feed answers one', async () => {
		fakeFetch(() => ({ status: 200, body: JSON.stringify(CHAIN), type: 'application/json' }));
		const view = await optionChain('AAPL');
		expect(view?.expiry).toBe('2099-12-31');
		expect(view?.rows).toHaveLength(1);
		expect(view?.rows[0]).toMatchObject({ strike: 230, callBid: 5, putAsk: 4.2, callOI: 10, putOI: 20 });
		expect(view?.iv30).toBeCloseTo(0.255);
	});
});
