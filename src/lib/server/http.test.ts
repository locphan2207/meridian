import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCache } from './cache';
import { resetGates, TooLarge, upstream, upstreamTagged, UpstreamError } from './http';
import { describeBody } from './refusal';
import * as nasdaq from './sources/nasdaq';

/*
 * `upstream` against a fake `fetch`. The block cannot be reproduced from a
 * development machine — Nasdaq answers it — so the cool-down is proved here,
 * against the body Akamai sends a refused address.
 */

const BLOCK_PAGE = `<HTML><HEAD>
<TITLE>Access Denied</TITLE>
</HEAD><BODY>
<H1>Access Denied</H1>

You don't have permission to access "http&#58;&#47;&#47;api&#46;nasdaq&#46;com&#47;api&#47;quote&#47;AAPL&#47;chart&#63;" on this server.<P>
Reference&#32;&#35;18&#46;eb18d017&#46;1792651428&#46;527cbd4c
<P>https&#58;&#47;&#47;errors&#46;edgesuite&#46;net&#47;18&#46;eb18d017&#46;1792651428&#46;527cbd4c</P>
</BODY>
</HTML>`;

/** The page as Akamai's template renders it in a browser, entities decoded. */
const BLOCK_PAGE_PLAIN = `<HTML><HEAD><TITLE>Access Denied</TITLE></HEAD><BODY><H1>Access Denied</H1>
You don't have permission to access "http://api.nasdaq.com/api/quote/AAPL/chart?" on this server.<P>
Reference #18.eb18d017.1792651428.527cbd4c
<P>https://errors.edgesuite.net/18.eb18d017.1792651428.527cbd4c</P></BODY></HTML>`;

const NASDAQ = 'https://api.nasdaq.com/api/quote/AAPL/chart?assetclass=stocks';

type Reply = { status: number; body: string; type?: string } | 'hang';

/** A `fetch` that answers from a script and records what it was asked. */
function fakeFetch(reply: (url: string, n: number) => Reply) {
	const calls: { url: string; headers: Record<string, string> }[] = [];
	let out = 0;
	let peak = 0;
	const fn = vi.fn(async (url: string, init?: RequestInit) => {
		calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
		out++;
		peak = Math.max(peak, out);
		try {
			await new Promise((r) => setTimeout(r, 5));
			const r = reply(url, calls.length);
			if (r === 'hang') throw Object.assign(new Error('aborted'), { name: 'AbortError' });
			return new Response(r.body, {
				status: r.status,
				headers: { 'content-type': r.type ?? 'application/json; charset=utf-8' }
			});
		} finally {
			out--;
		}
	});
	vi.stubGlobal('fetch', fn);
	return { calls, peak: () => peak };
}

/** What a read that must fail failed with. */
const rejection = (p: Promise<unknown>): Promise<UpstreamError> =>
	p.then(
		() => {
			throw new Error('answered');
		},
		(e: UpstreamError) => e
	);

beforeEach(() => {
	resetGates();
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('describeBody', () => {
	it('names the CDN block page and its reference, entity-encoded or not', () => {
		for (const page of [BLOCK_PAGE, BLOCK_PAGE_PLAIN]) {
			expect(describeBody('text/html', page)).toBe(
				'CDN block page (Access Denied, reference #18.eb18d017.1792651428.527cbd4c)'
			);
		}
	});

	it("reads Nasdaq's own JSON envelope as Nasdaq's", () => {
		const body = JSON.stringify({
			data: null,
			message: null,
			status: { rCode: 403, bCodeMessage: [{ code: 1, errorMessage: 'Forbidden' }] }
		});
		expect(describeBody('application/json', body)).toBe('JSON (rCode 403: Forbidden)');
	});

	it("names Cloudflare's block page and its Ray ID", () => {
		const page = readFileSync(new URL('../domain/fixtures/cloudflare-block.html', import.meta.url), 'utf8');
		expect(describeBody('text/html; charset=UTF-8', page)).toBe(
			'CDN block page (Cloudflare, you have been blocked, Ray ID a5d64a99990f3151)'
		);
	});

	it("reads an object store's XML error as its code and message", () => {
		const body =
			'<?xml version="1.0" encoding="UTF-8"?>\n<Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>';
		expect(describeBody('application/xml', body)).toBe('XML (AccessDenied: Access Denied)');
	});

	it('says what anything else was, without guessing', () => {
		expect(describeBody('text/plain', 'nope')).toBe('text/plain body, 4 bytes');
		expect(describeBody(null, '')).toBe('untyped body, 0 bytes');
	});
});

describe('upstream: a refusal from Nasdaq', () => {
	it('keeps its status and says it was the block page', async () => {
		fakeFetch(() => ({ status: 403, body: BLOCK_PAGE, type: 'text/html' }));
		const err = await rejection(upstream(NASDAQ, { source: 'nasdaq/chart' }));

		expect(err).toBeInstanceOf(UpstreamError);
		expect(err.status).toBe(403);
		expect(err.source).toBe('nasdaq/chart');
		expect(err.message).toBe(
			'nasdaq/chart 403: CDN block page (Access Denied, reference #18.eb18d017.1792651428.527cbd4c)'
		);
		expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('CDN block page'));
	});

	it('is not retried, and stops every request to the host for the cool-down', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const f = fakeFetch(() => ({ status: 403, body: BLOCK_PAGE_PLAIN, type: 'text/html' }));

		await expect(upstream(NASDAQ, { source: 'nasdaq/chart' })).rejects.toThrow('403');
		expect(f.calls).toHaveLength(1);

		// Twenty more reads, of other paths on the same host: none is sent.
		const other = (i: number) =>
			upstream(`https://api.nasdaq.com/api/quote/S${i}/historical`, { source: 'nasdaq/historical' });
		const errs = await Promise.all(Array.from({ length: 20 }, (_, i) => rejection(other(i))));
		expect(f.calls).toHaveLength(1);
		for (const e of errs) {
			expect(e).toBeInstanceOf(UpstreamError);
			expect(e.status).toBe(403);
			expect(e.source).toBe('nasdaq/historical');
			expect(e.message).toMatch(
				/^nasdaq\/historical not sent: nasdaq\/chart 403: CDN block page .*; asking again in 30s$/
			);
		}

		// Another host is not affected.
		await upstream('https://feed.example.com/quotes/AAPL.json', {
			source: 'feed'
		}).catch(() => {});
		expect(f.calls).toHaveLength(2);

		// After the window, one request is sent again.
		vi.advanceTimersByTime(30_000);
		await expect(other(0)).rejects.toThrow('403');
		expect(f.calls).toHaveLength(3);
	});

	it('on a 429 as well, which is otherwise retried', async () => {
		const f = fakeFetch(() => ({ status: 429, body: '{"message":"Too Many Requests"}' }));
		const err = await rejection(upstream(NASDAQ, { source: 'nasdaq/chart' }));
		expect(err.status).toBe(429);
		expect(err.message).toBe('nasdaq/chart 429: JSON (Too Many Requests)');
		expect(f.calls).toHaveLength(1);
	});

	it('answers again once the host does', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		let blocked = true;
		const f = fakeFetch(() =>
			blocked ? { status: 403, body: BLOCK_PAGE_PLAIN, type: 'text/html' } : { status: 200, body: '{"data":1}' }
		);
		await upstream(NASDAQ, { source: 'nasdaq/chart' }).catch(() => {});

		blocked = false;
		vi.advanceTimersByTime(30_000);
		await expect(upstream<{ data: number }>(NASDAQ, { source: 'nasdaq/chart' })).resolves.toEqual({
			data: 1
		});
		// Probing is over: a burst goes out at the full cap again.
		await Promise.all(Array.from({ length: 12 }, () => upstream(NASDAQ, { source: 'nasdaq/chart' })));
		expect(f.calls).toHaveLength(14);
		expect(f.peak()).toBe(8);
	});

	it('leaves a host that does not refuse alone: a 403 there is just a 403', async () => {
		const f = fakeFetch(() => ({ status: 403, body: 'no', type: 'text/plain' }));
		const feed = 'https://feed.example.com/options/AAPL.json';
		await expect(upstream(feed, { source: 'feed' })).rejects.toThrow('feed 403');
		await expect(upstream(feed, { source: 'feed' })).rejects.toThrow('feed 403');
		expect(f.calls).toHaveLength(2);
	});

	it('isolates /extended-trading: a 403 there cools down extended-trading without closing chart or info', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		const EXT = 'https://api.nasdaq.com/api/quote/AAPL/extended-trading?assetclass=stocks&markettype=post&time=0';
		const EXT2 = 'https://api.nasdaq.com/api/quote/NVDA/extended-trading?assetclass=stocks&markettype=post&time=0';
		const INFO = 'https://api.nasdaq.com/api/quote/AAPL/info?assetclass=stocks';
		const f = fakeFetch((url) =>
			url.includes('/extended-trading')
				? { status: 403, body: BLOCK_PAGE_PLAIN, type: 'text/html' }
				: { status: 200, body: '{"data":{"ok":true}}' }
		);

		// First extended-trading read hits 403 and closes only its isolated gate.
		await expect(upstream(EXT, { source: 'nasdaq/extended-trading' })).rejects.toThrow('403');
		expect(f.calls).toHaveLength(1);

		// A second extended-trading read during cool-down is stopped without sending.
		const second = await rejection(upstream(EXT2, { source: 'nasdaq/extended-trading' }));
		expect(second.status).toBe(403);
		expect(second.message).toMatch(/^nasdaq\/extended-trading not sent: .*asking again in 30s$/);
		expect(f.calls).toHaveLength(1);

		// Other api.nasdaq.com endpoints (chart, info) are unaffected and answer 200.
		await expect(upstream(NASDAQ, { source: 'nasdaq/chart' })).resolves.toEqual({ data: { ok: true } });
		await expect(upstream(INFO, { source: 'nasdaq/info' })).resolves.toEqual({ data: { ok: true } });
		expect(f.calls).toHaveLength(3);
	});
});

describe('upstream: the concurrency cap', () => {
	it('puts no more than eight requests on Nasdaq at once, however many are asked for', async () => {
		const f = fakeFetch(() => ({ status: 200, body: '{"data":null}' }));
		await Promise.all(
			Array.from({ length: 20 }, (_, i) =>
				upstream(`https://api.nasdaq.com/api/quote/S${i}/info`, { source: 'nasdaq/info' })
			)
		);
		expect(f.calls).toHaveLength(20);
		expect(f.peak()).toBe(8);
	});

	it('paces Nasdaq to ten starts a second past a burst of ten', async () => {
		const f = fakeFetch(() => ({ status: 200, body: '{}' }));
		const started = Date.now();
		await Promise.all(
			Array.from({ length: 15 }, (_, i) =>
				upstream(`https://api.nasdaq.com/api/x/${i}`, { source: 'nasdaq' })
			)
		);
		expect(f.calls).toHaveLength(15);
		// Ten at once, then five more a tenth of a second apart.
		expect(Date.now() - started).toBeGreaterThanOrEqual(450);
	});

	it('caps each host on its own', async () => {
		const f = fakeFetch(() => ({ status: 200, body: '{}' }));
		await Promise.all([
			...Array.from({ length: 20 }, (_, i) =>
				upstream(`https://api.nasdaq.com/api/x/${i}`, { source: 'nasdaq' })
			),
			...Array.from({ length: 20 }, (_, i) =>
				upstream(`https://feed.example.com/x/${i}`, { source: 'feed' })
			)
		]);
		expect(f.peak()).toBe(8 + 8);
	});

	it("sends nasdaq.com's own Origin and Referer to its API, and to nothing else", async () => {
		const f = fakeFetch(() => ({ status: 200, body: '{}' }));
		await upstream(NASDAQ, { source: 'nasdaq/chart' });
		await upstream('https://feed.example.com/x', { source: 'feed' });
		expect(f.calls[0].headers).toMatchObject({
			Origin: 'https://www.nasdaq.com',
			Referer: 'https://www.nasdaq.com/'
		});
		expect(f.calls[0].headers['User-Agent']).toMatch(/Chrome\/156\./);
		expect(f.calls[1].headers.Origin).toBeUndefined();
	});
});

describe('upstream: a 200 that is not JSON', () => {
	it('says what it was', async () => {
		fakeFetch(() => ({ status: 200, body: BLOCK_PAGE_PLAIN, type: 'text/html' }));
		const err = await rejection(upstream(NASDAQ, { source: 'nasdaq/chart' }));
		expect(err.status).toBe(502);
		expect(err.message).toBe(
			'nasdaq/chart sent a non-JSON body: CDN block page (Access Denied, reference #18.eb18d017.1792651428.527cbd4c)'
		);
	});
});

describe('nasdaq: a refusal is not cached as absence', () => {
	it('does not hold a refused class probe as "no such listing"', async () => {
		clearCache();

		let blocked = true;
		vi.useFakeTimers({ toFake: ['Date'] });
		fakeFetch(() =>
			blocked
				? { status: 403, body: BLOCK_PAGE, type: 'text/html' }
				: { status: 200, body: '{"data":{"symbol":"JPM"}}' }
		);

		const err = await rejection(nasdaq.assetClass('JPM'));
		expect(err.status).toBe(403);

		blocked = false;
		vi.advanceTimersByTime(30_000);
		await expect(nasdaq.assetClass('JPM')).resolves.toBe('stocks');
	});

	it('throws when every read behind analyst targets failed, rather than "no coverage"', async () => {
		clearCache();
		fakeFetch(() => ({ status: 403, body: BLOCK_PAGE, type: 'text/html' }));

		const err = await rejection(nasdaq.targets('JPM'));
		expect(err.status).toBe(403);
		expect(err.message).toContain('CDN block page');
	});
});

describe('upstream: a body over maxBytes', () => {
	const SEC = 'https://www.sec.gov/Archives/edgar/data/1/2/x_htm.xml';

	it('reads a body under the cap, as text', async () => {
		fakeFetch(() => ({ status: 200, body: '<xbrl/>', type: 'application/xml' }));
		await expect(upstream<string>(SEC, { source: 'sec', accept: 'text', maxBytes: 100 })).resolves.toBe('<xbrl/>');
	});

	it('stops where a body without a declared length crosses the cap, and does not ask again', async () => {
		const { calls } = fakeFetch(() => ({ status: 200, body: 'x'.repeat(5000), type: 'application/xml' }));
		const e = await upstream<string>(SEC, { source: 'sec', accept: 'text', maxBytes: 1000 }).catch((e) => e);
		expect(e).toBeInstanceOf(TooLarge);
		expect(e).not.toBeInstanceOf(UpstreamError);
		expect(e.limit).toBe(1000);
		expect(e.bytes).toBeGreaterThan(1000);
		expect(calls).toHaveLength(1);
	});

	it('refuses a declared length over the cap before reading a byte', async () => {
		let pulled = 0;
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => {
				const body = new ReadableStream({
					pull(c) {
						pulled++;
						c.enqueue(new Uint8Array(10));
					}
				});
				return new Response(body, { status: 200, headers: { 'content-length': '31000000' } });
			})
		);
		const e = await upstream<string>(SEC, { source: 'sec', accept: 'text', maxBytes: 20_000_000 }).catch((e) => e);
		expect(e).toBeInstanceOf(TooLarge);
		expect(e.bytes).toBe(31_000_000);
		expect(pulled).toBeLessThanOrEqual(1);
	});
});

describe('upstreamTagged: a conditional GET', () => {
	const INDEX = 'https://disclosures-clerk.house.gov/public_disc/financial-pdfs/2026FD.zip';

	function etagFetch(current: string) {
		const sent: (string | undefined)[] = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (_url: string, init?: RequestInit) => {
				const tag = (init?.headers as Record<string, string>)['If-None-Match'];
				sent.push(tag);
				if (tag === current) return new Response(null, { status: 304, headers: { etag: current } });
				return new Response('zip bytes', { status: 200, headers: { etag: current } });
			})
		);
		return sent;
	}

	it('answers the body and its ETag, then "not modified" when the tag still holds', async () => {
		const sent = etagFetch('"df2c9ca36e68dd1:0"');
		const first = await upstreamTagged<string>(INDEX, { source: 'house-clerk', accept: 'text' });
		expect(first).toEqual({ notModified: false, body: 'zip bytes', etag: '"df2c9ca36e68dd1:0"' });
		const again = await upstreamTagged<string>(INDEX, {
			source: 'house-clerk',
			accept: 'text',
			etag: '"df2c9ca36e68dd1:0"'
		});
		expect(again).toEqual({ notModified: true });
		expect(sent).toEqual([undefined, '"df2c9ca36e68dd1:0"']);
	});

	it('sends Last-Modified back as If-Modified-Since, which the Clerk honours where it ignores the tag', async () => {
		const stamp = 'Fri, 30 Oct 2026 13:00:29 GMT';
		const sent: (string | undefined)[] = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (_url: string, init?: RequestInit) => {
				const since = (init?.headers as Record<string, string>)['If-Modified-Since'];
				sent.push(since);
				if (since === stamp) return new Response(null, { status: 304 });
				return new Response('zip bytes', { status: 200, headers: { 'last-modified': stamp } });
			})
		);
		const first = await upstreamTagged<string>(INDEX, { source: 'house-clerk', accept: 'text' });
		expect(first).toEqual({ notModified: false, body: 'zip bytes', lastModified: stamp });
		const again = await upstreamTagged<string>(INDEX, { source: 'house-clerk', accept: 'text', modifiedSince: stamp });
		expect(again).toEqual({ notModified: true });
		expect(sent).toEqual([undefined, stamp]);
	});

	it('reads the new body when the tag is stale', async () => {
		etagFetch('"new"');
		const answer = await upstreamTagged<string>(INDEX, { source: 'house-clerk', accept: 'text', etag: '"old"' });
		expect(answer).toEqual({ notModified: false, body: 'zip bytes', etag: '"new"' });
	});
});

describe('upstream: the House Clerk gate', () => {
	const PDF = (i: number) => `https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/2026/2003${i}.pdf`;

	it('puts no more than two requests on the Clerk at once', async () => {
		const f = fakeFetch(() => ({ status: 200, body: 'pdf', type: 'application/pdf' }));
		await Promise.all(Array.from({ length: 6 }, (_, i) => upstream(PDF(i), { source: 'house-clerk', accept: 'text' })));
		expect(f.calls).toHaveLength(6);
		expect(f.peak()).toBe(2);
	});

	it('cools down on a 403, keeps its status, and sends nothing more', async () => {
		const f = fakeFetch(() => ({ status: 403, body: 'Forbidden', type: 'text/html' }));
		const e = await rejection(upstream(PDF(1), { source: 'house-clerk', accept: 'text' }));
		expect(e.status).toBe(403);
		const next = await rejection(upstream(PDF(2), { source: 'house-clerk', accept: 'text' }));
		expect(next.status).toBe(403);
		expect(next.message).toMatch(/not sent/);
		expect(f.calls).toHaveLength(1);
	});
});
