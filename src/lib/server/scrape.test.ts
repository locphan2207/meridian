import http from 'node:http';
import type { AddressInfo } from 'node:net';
import zlib from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ScrapeTarget } from '$lib/domain/scrape';
import { clearCache } from './cache';
import { memoryScrapeRuns } from './history/scrape-memory';
import {
	loadTargets,
	nodeTransport,
	resetScrapeGates,
	runScrape,
	scrapeTarget,
	ScrapeError,
	type RawResponse,
	type Transport
} from './scrape';

/** A fake web: hostname -> addresses, and URL -> response. Records every request. */
function web(
	dns: Record<string, string[]>,
	pages: Record<string, Partial<RawResponse> & { text?: string } | (() => never)>
) {
	const seen: { url: string; address: string; headers: Record<string, string> }[] = [];
	const transport: Transport = {
		async resolve(hostname) {
			const a = dns[hostname];
			if (!a) throw Object.assign(new Error('nope'), { code: 'ENOTFOUND' });
			return a.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
		},
		async get(url, pinned, headers) {
			seen.push({ url: url.href, address: pinned.address, headers });
			const page = pages[url.href];
			if (typeof page === 'function') return page();
			if (!page) return { status: 404, headers: {}, body: Buffer.alloc(0), truncated: false };
			return {
				status: page.status ?? 200,
				headers: { 'content-type': 'text/html', ...page.headers },
				body: page.body ?? Buffer.from(page.text ?? ''),
				truncated: false
			};
		}
	};
	return { transport, seen };
}

const PUBLIC = { 'example.com': ['93.184.215.14'], 'other.com': ['104.20.23.154'] };
const target = (url: string, extra: Partial<ScrapeTarget> = {}): ScrapeTarget => ({
	id: 't',
	url,
	fields: { title: { selector: 'h1' } },
	...extra
});
const quiet = () => {};
const run = (t: ScrapeTarget, transport: Transport) => scrapeTarget(t, 100_000, transport, quiet);

beforeEach(() => {
	clearCache();
	resetScrapeGates(1000);
});

describe('scrapeTarget', () => {
	it('reads the fields, with the fixed User-Agent and no other identity', async () => {
		const { transport, seen } = web(PUBLIC, {
			'https://example.com/': { text: '<h1>Example Domain</h1>' }
		});
		const r = await run(target('https://example.com/'), transport);
		expect(r).toMatchObject({ id: 't', status: 200, finalUrl: 'https://example.com/', fields: { title: 'Example Domain' } });
		expect(r.error).toBeUndefined();
		const page = seen.find((s) => s.url === 'https://example.com/')!;
		expect(page.headers['User-Agent']).toBe('MeridianScraper/1.0 (+https://meridianstock.app)');
		expect(Object.keys(page.headers).sort()).toEqual(['Accept', 'Accept-Encoding', 'User-Agent']);
		expect(page.address).toBe('93.184.215.14');
	});

	it('reads JSON by path', async () => {
		const { transport } = web(PUBLIC, {
			'https://example.com/a.json': { text: '{"a":{"b":[1,2]}}', headers: { 'content-type': 'application/json' } }
		});
		const r = await run(target('https://example.com/a.json', { format: 'json', fields: { b: { selector: 'a.b', all: true } } }), transport);
		expect(r.fields).toEqual({ b: ['1', '2'] });
	});

	it.each([
		['loopback', 'http://127.0.0.1/', {}],
		['the metadata server', 'http://169.254.169.254/', {}],
		['the metadata name', 'http://metadata.google.internal/', {}],
		['localhost', 'http://localhost/', {}],
		['a name that resolves to 10.x', 'https://inward.example/', { 'inward.example': ['10.1.2.3'] }],
		['a name with one inward answer', 'https://mixed.example/', { 'mixed.example': ['93.184.215.14', '192.168.0.1'] }],
		['IPv6 loopback', 'http://[::1]/', {}]
	])('refuses %s without sending anything', async (_, url, dns) => {
		const { transport, seen } = web({ ...PUBLIC, ...dns }, {});
		const r = await run(target(url), transport);
		expect(r.error?.kind).toBe('refused');
		expect(r.fields).toBeUndefined();
		expect(seen).toHaveLength(0);
	});

	it('refuses a redirect to a private address, after following a public one', async () => {
		const { transport, seen } = web(
			{ ...PUBLIC, 'evil.example': ['10.0.0.5'] },
			{
				'https://example.com/go': { status: 302, headers: { location: 'https://other.com/next' } },
				'https://other.com/next': { status: 301, headers: { location: 'http://evil.example/admin' } }
			}
		);
		const r = await run(target('https://example.com/go'), transport);
		expect(r.error).toMatchObject({ kind: 'refused', source: 'address' });
		expect(seen.some((s) => s.url.includes('evil.example'))).toBe(false);
	});

	it('refuses a redirect to a non-default port', async () => {
		const { transport } = web(PUBLIC, {
			'https://example.com/go': { status: 302, headers: { location: 'http://example.com:8080/' } }
		});
		expect((await run(target('https://example.com/go'), transport)).error?.message).toMatch(/port/);
	});

	it('stops after five redirects', async () => {
		const pages: Record<string, Partial<RawResponse>> = {};
		for (let i = 0; i < 7; i++) pages[`https://example.com/${i}`] = { status: 302, headers: { location: `/${i + 1}` } };
		const { transport } = web(PUBLIC, pages);
		expect((await run(target('https://example.com/0'), transport)).error?.message).toMatch(/more than 5/);
	});

	it('obeys robots.txt, for its own token over *', async () => {
		const { transport, seen } = web(PUBLIC, {
			'https://example.com/robots.txt': {
				text: 'User-agent: *\nDisallow: /\n\nUser-agent: MeridianScraper\nDisallow: /private\n',
				headers: { 'content-type': 'text/plain' }
			},
			'https://example.com/public': { text: '<h1>ok</h1>' }
		});
		expect((await run(target('https://example.com/public'), transport)).fields).toEqual({ title: 'ok' });
		const denied = await run(target('https://example.com/private/x'), transport);
		expect(denied.error).toMatchObject({ kind: 'robots', source: 'robots.txt' });
		expect(seen.some((s) => s.url.includes('/private'))).toBe(false);
		// Held: one robots.txt read for both.
		expect(seen.filter((s) => s.url.endsWith('/robots.txt'))).toHaveLength(1);
	});

	it('reads an unreachable robots.txt as disallowing everything', async () => {
		const { transport } = web(PUBLIC, {
			'https://example.com/robots.txt': { status: 500 },
			'https://example.com/': { text: '<h1>x</h1>' }
		});
		expect((await run(target('https://example.com/'), transport)).error?.kind).toBe('robots');
	});

	it('reads a 404 robots.txt as no rules', async () => {
		const { transport } = web(PUBLIC, { 'https://example.com/': { text: '<h1>x</h1>' } });
		expect((await run(target('https://example.com/'), transport)).fields).toEqual({ title: 'x' });
	});

	it.each([401, 403, 429, 503])('records a %i as blocked, once', async (status) => {
		const { transport, seen } = web(PUBLIC, { 'https://example.com/': { status } });
		const r = await run(target('https://example.com/'), transport);
		expect(r.error).toMatchObject({ kind: 'blocked', message: 'blocked by example.com', source: 'example.com' });
		expect(r.status).toBe(status);
		expect(r.fields).toBeUndefined();
		expect(seen.filter((s) => s.url === 'https://example.com/')).toHaveLength(1);
	});

	it('records a challenge page served with a 200 as blocked', async () => {
		const { transport } = web(PUBLIC, {
			'https://example.com/': { text: '<html><head><title>Just a moment...</title></head></html>' }
		});
		expect((await run(target('https://example.com/'), transport)).error?.kind).toBe('blocked');
	});

	it('does not ask again during a refusal’s cool-down', async () => {
		const { transport, seen } = web(PUBLIC, { 'https://example.com/a': { status: 429 } });
		await run(target('https://example.com/a'), transport);
		const second = await run(target('https://example.com/b'), transport);
		expect(second.error?.kind).toBe('blocked');
		expect(seen.some((s) => s.url === 'https://example.com/b')).toBe(false);
	});

	it('records a 404 as not-found and a 500 as failed', async () => {
		const { transport } = web(PUBLIC, { 'https://example.com/err': { status: 500 } });
		expect((await run(target('https://example.com/gone'), transport)).error?.kind).toBe('not-found');
		expect((await run(target('https://example.com/err'), transport)).error?.kind).toBe('failed');
	});

	it('records a timeout and an oversized body by kind', async () => {
		const { transport } = web(PUBLIC, {
			'https://example.com/slow': () => {
				throw new ScrapeError(504, 'example.com', 'example.com did not answer within 15s');
			},
			'https://example.com/big': () => {
				throw new ScrapeError(413, 'example.com', 'example.com sent more than 2097152 bytes');
			}
		});
		expect((await run(target('https://example.com/slow'), transport)).error?.kind).toBe('timeout');
		expect((await run(target('https://example.com/big'), transport)).error?.kind).toBe('too-large');
	});

	it('records fields over the target’s share as an error, not a truncation', async () => {
		const { transport } = web(PUBLIC, { 'https://example.com/': { text: `<h1>${'x'.repeat(500)}</h1>` } });
		const r = await scrapeTarget(target('https://example.com/'), 100, transport, quiet);
		expect(r.error?.kind).toBe('too-large');
		expect(r.fields).toBeUndefined();
	});

	it('records an unknown host as not-found', async () => {
		const { transport } = web(PUBLIC, {});
		expect((await run(target('https://nowhere.example/'), transport)).error?.kind).toBe('not-found');
	});
});

describe('runScrape', () => {
	it('settles every target apart and writes the day, replacing an earlier run', async () => {
		const { transport } = web(PUBLIC, {
			'https://example.com/': { text: '<h1>Example Domain</h1>' },
			'https://other.com/': { status: 403 }
		});
		const store = memoryScrapeRuns();
		const targets = [
			target('https://example.com/', { id: 'good' }),
			target('https://other.com/', { id: 'blocked' }),
			target('http://127.0.0.1:80/', { id: 'inward' })
		];
		const at = new Date('2026-11-06T11:20:00Z');
		const report = await runScrape({ targets, store, transport, log: quiet, now: () => at });
		expect(report).toMatchObject({ date: '2026-11-06', targets: 3, ok: 1, durable: false });
		expect(Object.keys(report.failed).sort()).toEqual(['blocked', 'inward']);

		const day = store.runs.get('2026-11-06')!;
		expect(day.results.map((r) => r.id)).toEqual(['good', 'blocked', 'inward']);
		expect(day.results[0].fields).toEqual({ title: 'Example Domain' });
		expect(day.expireAt).toBe(Date.parse('2027-02-04T00:00:00Z'));

		clearCache();
		await runScrape({ targets: targets.slice(0, 1), store, transport, log: quiet, now: () => at });
		expect(store.runs.get('2026-11-06')!.results).toHaveLength(1);
	});
});

describe('loadTargets', () => {
	it('loads the checked-in file', () => expect(loadTargets().length).toBeGreaterThan(0));
	it('throws on a malformed file rather than skipping the entry', () =>
		expect(() => loadTargets([{ id: 'ok', url: 'https://example.com/', fields: { t: { selector: 'h1' } } }, { id: 'x' }])).toThrow(
			/malformed: target 1/
		));
});

describe('nodeTransport', () => {
	let server: http.Server;
	let port = 0;
	beforeAll(async () => {
		server = http.createServer((req, res) => {
			if (req.url === '/gz') {
				res.writeHead(200, { 'content-encoding': 'gzip', 'content-type': 'text/html' });
				res.end(zlib.gzipSync(`<h1>${req.headers['user-agent']}</h1>`));
			} else if (req.url === '/big') {
				res.writeHead(200);
				res.end('x'.repeat(5000));
			} else if (req.url === '/hang') {
				// Never answers.
			} else {
				res.end(`host=${req.headers.host}`);
			}
		});
		await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
		port = (server.address() as AddressInfo).port;
	});
	afterAll(() => {
		server.closeAllConnections();
		server.close();
	});

	const pinned = { address: '127.0.0.1', family: 4 as const };
	const limits = { maxBytes: 1000, truncate: false, timeoutMs: 2000 };

	it('connects to the pinned address, whatever the name would resolve to', async () => {
		// `pinned.invalid` resolves nowhere; reaching the server proves the socket used the pin.
		const r = await nodeTransport.get(new URL(`http://pinned.invalid:${port}/`), pinned, {}, limits);
		expect(r.body.toString()).toBe(`host=pinned.invalid:${port}`);
	});

	it('decompresses, and sends the headers it is given', async () => {
		const r = await nodeTransport.get(new URL(`http://x.invalid:${port}/gz`), pinned, { 'User-Agent': 'MeridianScraper/1.0' }, limits);
		expect(r.body.toString()).toBe('<h1>MeridianScraper/1.0</h1>');
	});

	it('stops at the cap, or truncates when asked', async () => {
		await expect(nodeTransport.get(new URL(`http://x.invalid:${port}/big`), pinned, {}, limits)).rejects.toMatchObject({ status: 413 });
		const r = await nodeTransport.get(new URL(`http://x.invalid:${port}/big`), pinned, {}, { ...limits, truncate: true });
		expect(r.body.byteLength).toBe(1000);
		expect(r.truncated).toBe(true);
	});

	it('times out as a 504', async () => {
		await expect(
			nodeTransport.get(new URL(`http://x.invalid:${port}/hang`), pinned, {}, { ...limits, timeoutMs: 200 })
		).rejects.toMatchObject({ status: 504 });
	});
});

describe('a refused redirect', () => {
	it('keeps the last URL that answered as finalUrl', async () => {
		const { transport } = web(PUBLIC, {
			'https://example.com/go': { status: 302, headers: { location: 'http://169.254.169.254/' } }
		});
		const r = await run(target('https://example.com/go'), transport);
		expect(r).toMatchObject({ finalUrl: 'https://example.com/go', status: 302, error: { kind: 'refused' } });
	});
});
