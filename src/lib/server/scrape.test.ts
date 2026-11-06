import { readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import zlib from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { headerId, partId, type PageTarget, type ScrapeHeader, type ScrapePart } from '$lib/domain/scrape';
import { clearCache } from './cache';
import { memoryScrapeRuns } from './history/scrape-memory';
import {
	current,
	loadTargets,
	nodeTransport,
	resetScrapeGates,
	runScrape,
	runTarget,
	scheduleWanted,
	scrapePage,
	ScrapeError,
	startScrape,
	tick,
	type RawResponse,
	type ScrapeDeps,
	type ScrapeReport,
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
const target = (url: string, extra: Partial<PageTarget> = {}): PageTarget => ({
	id: 't',
	url,
	fields: { title: { selector: 'h1' } },
	...extra
});
const quiet = () => {};
const run = (t: PageTarget, transport: Transport) => scrapePage(t, transport);

beforeEach(() => {
	clearCache();
	resetScrapeGates(1000);
});

describe('scrapePage', () => {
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

	it('records fields too large for a stored part as an error, not a truncation', async () => {
		const { transport } = web(PUBLIC, { 'https://example.com/': { text: `<h1>${'x'.repeat(950_000)}</h1>` } });
		const r = await run(target('https://example.com/'), transport);
		expect(r.error?.kind).toBe('too-large');
		expect(r.fields).toBeUndefined();
	});

	it('records an unknown host as not-found', async () => {
		const { transport } = web(PUBLIC, {});
		expect((await run(target('https://nowhere.example/'), transport)).error?.kind).toBe('not-found');
	});
});

const SNAPSHOT = readFileSync(new URL('./fixtures/finviz/rivn-snapshot.html', import.meta.url), 'utf8');
const FINVIZ = { 'finviz.com': ['104.18.8.210'] };
const finvizTarget = (symbols: 'listings' | string[]) => ({
	id: 'finviz-short',
	urlTemplate: 'https://finviz.com/stock?t={symbol}',
	symbols,
	classSeparator: '-' as const,
	fields: { shortFloat: { label: 'Short Float' }, dividend: { label: 'Dividend TTM' } }
});

function deps(transport: Transport, extra: Partial<ScrapeDeps> = {}) {
	const store = memoryScrapeRuns();
	const lines: string[] = [];
	return {
		store,
		lines,
		deps: {
			transport,
			store,
			listings: async () => ['RIVN', 'BRK/B'],
			now: () => new Date('2026-11-09T11:20:00Z'),
			log: (l: string) => lines.push(l),
			...extra
		} satisfies ScrapeDeps
	};
}

describe('runTarget', () => {
	it('expands listings in finviz’s spelling, reads labels, and writes parts then the header', async () => {
		const { transport, seen } = web(FINVIZ, {
			'https://finviz.com/stock?t=RIVN': { text: SNAPSHOT },
			'https://finviz.com/stock?t=BRK-B': { text: SNAPSHOT }
		});
		const { store, deps: d, lines } = deps(transport);
		const header = (await runTarget(finvizTarget('listings'), d)) as ScrapeHeader;
		expect(seen.map((s) => s.url).filter((u) => !u.endsWith('robots.txt')).sort()).toEqual([
			'https://finviz.com/stock?t=BRK-B',
			'https://finviz.com/stock?t=RIVN'
		]);
		expect(header).toMatchObject({ targetId: 'finviz-short', runDate: '2026-11-09', parts: 1, pages: 2, ok: 2, blocked: 0, failed: 0 });
		const part = store.docs.get(partId('finviz-short', 0)) as ScrapePart;
		expect(part.startedAt).toBe(header.startedAt);
		const rivn = part.results.find((r) => r.symbol === 'RIVN')!;
		expect(rivn.fields).toEqual({ shortFloat: '17.26%', dividend: null });
		expect(part.results.find((r) => r.symbol === 'BRK/B')!.url).toBe('https://finviz.com/stock?t=BRK-B');
		expect(store.docs.get(headerId('finviz-short'))).toEqual(header);
		expect(lines.at(-1)).toMatch(/finviz-short done 2\/2 ok=2 blocked=0 failed=0 parts=1/);
	});

	it('deletes the parts a longer earlier run left', async () => {
		const { transport } = web(FINVIZ, { 'https://finviz.com/stock?t=RIVN': { text: SNAPSHOT } });
		const { store, deps: d } = deps(transport);
		for (const n of [0, 1, 2]) await store.putPart({ targetId: 'finviz-short', part: n, runDate: 'old', startedAt: 'old', results: [] });
		await store.putPart({ targetId: 'other', part: 3, runDate: 'old', startedAt: 'old', results: [] });
		await runTarget(finvizTarget(['RIVN']), d);
		expect([...store.docs.keys()].sort()).toEqual(['finviz-short-latest', 'finviz-short-latest-0', 'other-latest-3']);
	});

	it('stops asking after twenty blocked pages in a row, and says why', async () => {
		const symbols = Array.from({ length: 40 }, (_, i) => `S${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`);
		const { transport, seen } = web(FINVIZ, Object.fromEntries(symbols.map((s) => [`https://finviz.com/stock?t=${s}`, { status: 503 }])));
		const { deps: d } = deps(transport);
		const header = (await runTarget(finvizTarget(symbols), d)) as ScrapeHeader;
		expect(header.blocked).toBeGreaterThan(20);
		expect(header.pages).toBeLessThan(40);
		expect(header.stopped).toMatch(/finviz\.com blocked 21 pages in a row/);
		expect(seen.filter((s) => !s.url.endsWith('robots.txt')).length).toBeLessThan(24);
	});

	it('resets the streak on an answered page', async () => {
		const symbols = ['AA', 'AB', 'AC'];
		const { transport } = web(FINVIZ, {
			'https://finviz.com/stock?t=AA': { status: 503 },
			'https://finviz.com/stock?t=AB': { text: SNAPSHOT },
			'https://finviz.com/stock?t=AC': { status: 503 }
		});
		const header = (await runTarget(finvizTarget(symbols), deps(transport).deps)) as ScrapeHeader;
		expect(header).toMatchObject({ pages: 3, ok: 1, blocked: 2 });
		expect(header.stopped).toBeUndefined();
	});

	it('writes nothing when the roster cannot be read, so the last run stays whole', async () => {
		const { transport } = web(FINVIZ, {});
		const { store, deps: d } = deps(transport, {
			listings: async () => {
				throw new Error('Nasdaq 403');
			}
		});
		await store.putHeader({ targetId: 'finviz-short', runDate: '2026-11-08', startedAt: 's', finishedAt: 'f', parts: 1, pages: 1, ok: 1, blocked: 0, failed: 0 });
		const report = await runTarget(finvizTarget('listings'), d);
		expect(report).toMatchObject({ targetId: 'finviz-short', error: expect.stringMatching(/roster could not be read: Nasdaq 403/) });
		expect((await store.header('finviz-short'))!.runDate).toBe('2026-11-08');
	});
});

describe('runScrape', () => {
	it('settles every target apart', async () => {
		const { transport } = web(
			{ ...PUBLIC, ...FINVIZ },
			{ 'https://example.com/': { text: '<h1>Example Domain</h1>' }, 'https://other.com/': { status: 403 } }
		);
		const { store, deps: d } = deps(transport);
		const report = await runScrape({
			...d,
			targets: [
				target('https://example.com/', { id: 'good' }),
				target('https://other.com/', { id: 'blocked' }),
				target('http://127.0.0.1/', { id: 'inward' })
			]
		});
		expect(report.runDate).toBe('2026-11-09');
		expect(report.targets.map((t) => ('error' in t ? 'error' : `${t.ok}/${t.blocked}/${t.failed}`))).toEqual(['1/0/0', '0/1/0', '0/0/1']);
		const inward = store.docs.get(partId('inward', 0)) as ScrapePart;
		expect(inward.results[0].error?.kind).toBe('refused');
		expect((store.docs.get(partId('good', 0)) as ScrapePart).results[0].fields).toEqual({ title: 'Example Domain' });
	});
});

describe('startScrape', () => {
	it('runs one at a time', async () => {
		let finish!: (r: ScrapeReport) => void;
		const run = () => new Promise<ScrapeReport>((r) => (finish = r));
		expect(startScrape(run)).not.toBeNull();
		expect(startScrape(run)).toBeNull();
		const running = current()!;
		finish({ runDate: 'd', startedAt: 's', finishedAt: 'f', targets: [], durable: false });
		await running.done;
		expect(current()).toBeUndefined();
		expect(startScrape(async () => ({ runDate: 'd', startedAt: 's', finishedAt: 'f', targets: [], durable: false }))).not.toBeNull();
		await current()!.done;
	});
});

describe('tick', () => {
	const targets = [target('https://example.com/', { id: 'a' }), target('https://example.com/b', { id: 'b' })];
	const header = (targetId: string, runDate: string): ScrapeHeader => ({
		targetId, runDate, startedAt: 's', finishedAt: 'f', parts: 1, pages: 1, ok: 1, blocked: 0, failed: 0
	});

	it('starts a run after 06:20 when a target has never run', async () => {
		const store = memoryScrapeRuns();
		await store.putHeader(header('a', '2026-11-09'));
		let started = 0;
		expect(await tick(new Date('2026-11-09T11:25:00Z'), store, targets, () => started++)).toBe(true);
		expect(started).toBe(1);
	});

	it('does not run twice a day, nor before 06:20', async () => {
		const store = memoryScrapeRuns();
		await store.putHeader(header('a', '2026-11-09'));
		await store.putHeader(header('b', '2026-11-09'));
		let started = 0;
		expect(await tick(new Date('2026-11-09T20:00:00Z'), store, targets, () => started++)).toBe(false);
		await store.putHeader(header('b', '2026-11-08'));
		expect(await tick(new Date('2026-11-09T11:00:00Z'), store, targets, () => started++)).toBe(false);
		expect(await tick(new Date('2026-11-09T11:21:00Z'), store, targets, () => started++)).toBe(true);
		expect(started).toBe(1);
	});

	it('does not run when the store cannot say', async () => {
		const store = { ...memoryScrapeRuns(), header: async () => { throw new Error('down'); } };
		expect(await tick(new Date('2026-11-09T12:00:00Z'), store, targets, () => {})).toBe(false);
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

describe('scheduleWanted', () => {
	const quiet = () => {};
	it('is on in production and off elsewhere when unset', () => {
		expect(scheduleWanted({ NODE_ENV: 'production' }, quiet)).toBe(true);
		expect(scheduleWanted({ NODE_ENV: 'development' }, quiet)).toBe(false);
		expect(scheduleWanted({}, quiet)).toBe(false);
	});
	it('follows SCRAPE_SCHEDULE either way', () => {
		expect(scheduleWanted({ NODE_ENV: 'production', SCRAPE_SCHEDULE: 'off' }, quiet)).toBe(false);
		expect(scheduleWanted({ NODE_ENV: 'development', SCRAPE_SCHEDULE: ' ON ' }, quiet)).toBe(true);
	});
	it('reads anything else as unset, and says so', () => {
		const said: string[] = [];
		expect(scheduleWanted({ NODE_ENV: 'production', SCRAPE_SCHEDULE: 'nope' }, (m) => said.push(m))).toBe(true);
		expect(said[0]).toMatch(/SCRAPE_SCHEDULE=nope/);
	});
});
