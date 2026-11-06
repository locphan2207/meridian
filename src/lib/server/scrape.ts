/**
 * The daily scrape: every target in `scrape/targets.json`, read every
 * morning, its results replacing the previous run's (`domain/scrape.ts` has
 * the documents).
 *
 * ## When it runs
 *
 * The server schedules itself (owner, 6 November 2026: "run daily, every
 * morning", on the free tier, whose three Cloud Scheduler jobs are already
 * spent). `start()`, from `hooks.server.ts` `init` beside the price store,
 * checks on start and then each minute whether a run is due — 06:20 New York
 * time or later, and the newest stored run dated before today (`runDue`) —
 * which is both the daily run and the catch-up after a restart or a deploy.
 * `POST /api/ingest/scrape` starts the same run by hand. Either way it is one
 * run at a time (`startScrape`), in the background: a run over every listing
 * is about ninety minutes at a page a second, longer than any request should
 * be held open. No timer under Vitest; `SCRAPE_SCHEDULE=off` disables it.
 *
 * The URLs come from the checked-in file alone — validated whole at startup,
 * a malformed file refusing to start — and from the price store's roster for
 * a `listings` template. No request names one. It still reads URLs nobody
 * here controls, so every rule below holds on every request.
 *
 * ## Only public addresses, checked where the socket connects
 *
 * `http:` and `https:` on ports 80 and 443 only (`domain/scrape.ts`). The
 * host is resolved here, every answer must be public unicast
 * (`domain/address.ts`) — so not loopback, RFC 1918, link-local and the
 * metadata server at 169.254.169.254, CGNAT, ULA, unspecified — and the
 * connection is made to the address that was checked, through the socket's
 * own `lookup`, so DNS answering differently a moment later (rebinding) has
 * nothing to change. Redirects are followed by hand, at most five, and each
 * hop is checked again from the start, robots.txt included. The metadata
 * server holds the VM's service-account token and `INGEST_TOKEN`; a target
 * file is reviewed, but a target's *redirect* is not.
 *
 * ## Honest, and polite
 *
 * The User-Agent is `MeridianScraper/1.0 (+https://meridianstock.app)` and
 * nothing else; no Cookie, no Referer, no header a browser would send to pass
 * as one. The host's robots.txt is read (held an hour) and obeyed for
 * `MeridianScraper`, else `*`. Each host has a gate of its own — not shared
 * with Nasdaq's or any other upstream's — of two requests in flight and one
 * start a second, and a 403 or 429 closes it for a minute, doubling, so a
 * refusal is not asked again at once. Fifteen seconds a request, two
 * megabytes a body.
 *
 * **Blocked is recorded, not fought.** A 401, 403, 429 or 503, or a page that
 * is a bot challenge (Cloudflare's "Just a moment…", Akamai's "Access
 * Denied", a CAPTCHA form), is stored as `blocked by <host>`, and twenty
 * blocked pages in a row stop that target's run, with the reason on its
 * header. There is no browser impersonation, no TLS fingerprint borrowing, no
 * headless browser, no CAPTCHA solving, no cookie or token dance and no second
 * address to ask from — not as an option and not as a plan. A site that does
 * not want this client gets its wish.
 *
 * ## Settled, not chained
 *
 * Each page is its own result: a block, a 404 or a timeout stores that page's
 * error, never empty fields, and the others carry on; each target runs apart
 * from the others. A roster that cannot be read writes nothing for its
 * target, so the previous run stays whole. No body is logged; a target logs a
 * line every 500 pages and one at its end.
 */

import { lookup as dnsLookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import zlib from 'node:zlib';
import { isInternalName, isPublicAddress } from '$lib/domain/address';
import {
	ALLOW_ALL,
	DISALLOW_ALL,
	parseRobots,
	robotsAllows,
	ROBOTS_MAX_BYTES,
	type Robots
} from '$lib/domain/robots';
import {
	BLOCKED_STATUSES,
	expandTemplate,
	extractJsonFields,
	fitsAPart,
	isChallenge,
	isTemplate,
	listingSymbols,
	PartPacker,
	parseTarget,
	parseTargets,
	runDate,
	runDue,
	SCRAPE_AGENT_TOKEN,
	SCRAPE_USER_AGENT,
	BLOCK_STREAK_LIMIT,
	type FieldRule,
	type FieldValue,
	type ScrapeFailure,
	type ScrapeFormat,
	type ScrapeHeader,
	type ScrapePart,
	type ScrapeResult,
	type ScrapeTarget
} from '$lib/domain/scrape';
import targetsFile from '../../../scrape/targets.json';
import { cached } from './cache';
import { BadSelector, extractFields } from './extract';
import { Gate, GateClosed } from './gate';
import { scrapeRunsHistory } from './history/drivers';
import type { ScrapeRunsHistory } from './history/ports';
import * as nasdaq from './sources/nasdaq';

/* ---- Errors ------------------------------------------------------------- */

/** A target that did not produce fields: what went wrong, and who said so. */
export class ScrapeError extends Error {
	constructor(
		/** The HTTP status this would be: decides the stored `kind`. */
		readonly status: number,
		/** Who said no: the host, `robots.txt`, `address`. */
		readonly source: string,
		message: string,
		/** What the host itself answered, where it answered. */
		readonly upstreamStatus?: number
	) {
		super(message);
		this.name = 'ScrapeError';
	}
}

/* ---- The wire ----------------------------------------------------------- */

export const SCRAPE_TIMEOUT_MS = 15_000;
export const SCRAPE_MAX_BYTES = 2 * 1024 * 1024;
export const MAX_REDIRECTS = 5;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

/** One resolved, checked address. */
export interface Pinned {
	address: string;
	family: 4 | 6;
}

/** One GET to a checked address: no redirect following, no retries. */
export interface RawResponse {
	status: number;
	headers: Record<string, string | undefined>;
	body: Buffer;
	/** Whether the body was cut at the limit (only when `truncate` was asked for). */
	truncated: boolean;
}

export interface Transport {
	resolve(hostname: string): Promise<{ address: string; family: number }[]>;
	get(
		url: URL,
		pinned: Pinned,
		headers: Record<string, string>,
		limits: { maxBytes: number; truncate: boolean; timeoutMs: number }
	): Promise<RawResponse>;
}

/** Resolves a hostname and refuses it unless every address is public. */
export async function resolvePublic(url: URL, transport: Transport): Promise<Pinned> {
	const hostname = url.hostname.replace(/^\[|\]$/g, '');
	if (isInternalName(hostname)) {
		throw new ScrapeError(403, 'address', `refused: ${hostname} is an internal name`);
	}
	let answers: { address: string; family: number }[];
	if (isIP(hostname)) {
		answers = [{ address: hostname, family: isIP(hostname) }];
	} else {
		try {
			answers = await transport.resolve(hostname);
		} catch (e) {
			const code = (e as { code?: string }).code;
			if (code === 'ENOTFOUND' || code === 'ENODATA') {
				throw new ScrapeError(404, hostname, `${hostname} does not resolve`);
			}
			throw new ScrapeError(502, hostname, `${hostname} could not be resolved (${code ?? 'error'})`);
		}
	}
	if (answers.length === 0) throw new ScrapeError(404, hostname, `${hostname} does not resolve`);
	// One inward answer refuses the name: which answer a connection would use
	// is not ours to predict, and a name that points partly inward is not one
	// we want to be talking to.
	const inward = answers.find((a) => !isPublicAddress(a.address));
	if (inward) {
		throw new ScrapeError(
			403,
			'address',
			hostname === inward.address
				? `refused: ${hostname} is not a public address`
				: `refused: ${hostname} resolves to ${inward.address}, which is not a public address`
		);
	}
	const first = answers[0];
	return { address: first.address, family: first.family === 6 ? 6 : 4 };
}

/**
 * The real transport: `node:http`/`node:https`, connecting to `pinned`
 * whatever the hostname would resolve to now. TLS still verifies the
 * certificate against the hostname, since SNI and the check use the URL's
 * host. A fresh socket every time (`agent: false`), so a pooled one cannot
 * carry a connection from somewhere else.
 */
export const nodeTransport: Transport = {
	resolve: (hostname) => dnsLookup(hostname, { all: true, verbatim: true }),
	get(url, pinned, headers, limits) {
		const lookup: LookupFunction = (_host, options, callback) => {
			if (options.all) callback(null, [{ address: pinned.address, family: pinned.family }]);
			else callback(null, pinned.address, pinned.family);
		};
		const client = url.protocol === 'https:' ? https : http;
		return new Promise<RawResponse>((resolve, reject) => {
			let settled = false;
			const fail = (e: Error) => {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				reject(e);
			};
			const req = client.request(url, { method: 'GET', headers, lookup, agent: false }, (res) => {
				const encoding = String(res.headers['content-encoding'] ?? '').toLowerCase();
				const stream =
					encoding === 'gzip' || encoding === 'x-gzip'
						? res.pipe(zlib.createGunzip())
						: encoding === 'deflate'
							? res.pipe(zlib.createInflate())
							: encoding === 'br'
								? res.pipe(zlib.createBrotliDecompress())
								: res;
				const chunks: Buffer[] = [];
				let size = 0;
				let truncated = false;
				const done = () => {
					if (settled) return;
					settled = true;
					clearTimeout(timer);
					const flat: Record<string, string | undefined> = {};
					for (const [k, v] of Object.entries(res.headers)) flat[k] = Array.isArray(v) ? v.join(', ') : v;
					resolve({ status: res.statusCode ?? 0, headers: flat, body: Buffer.concat(chunks), truncated });
				};
				stream.on('data', (chunk: Buffer) => {
					if (settled) return;
					// Counted decoded, so a compressed body cannot get a larger one past the cap.
					size += chunk.byteLength;
					if (size > limits.maxBytes) {
						if (limits.truncate) {
							chunks.push(chunk.subarray(0, chunk.byteLength - (size - limits.maxBytes)));
							truncated = true;
							done();
						} else {
							fail(new ScrapeError(413, url.hostname, `${url.hostname} sent more than ${limits.maxBytes} bytes`));
						}
						req.destroy();
						return;
					}
					chunks.push(chunk);
				});
				stream.on('end', done);
				stream.on('error', (e) => fail(e));
				res.on('error', (e) => fail(e));
			});
			const timer = setTimeout(() => {
				fail(new ScrapeError(504, url.hostname, `${url.hostname} did not answer within ${limits.timeoutMs / 1000}s`));
				req.destroy();
			}, limits.timeoutMs);
			req.on('error', (e) => fail(e));
			req.end();
		});
	}
};

/* ---- Per-host gates ----------------------------------------------------- */

/**
 * Two in flight, one start a second, and a minute's cool-down after a 403 or
 * 429 — doubling to ten while the refusals continue. Keyed by hostname; held
 * for the life of the process, and few, since only an owner can add one.
 */
const gates = new Map<string, Gate>();
let pace = 1;

function gateFor(hostname: string): Gate {
	let gate = gates.get(hostname);
	if (!gate) {
		gate = new Gate({
			concurrency: 2,
			ratePerSecond: pace,
			burst: 1,
			refusals: [403, 429],
			cooldownMs: 60_000,
			maxCooldownMs: 10 * 60_000
		});
		gates.set(hostname, gate);
	}
	return gate;
}

/** Forgets every host's gate, and sets the pace new ones get. Tests only. */
export function resetScrapeGates(ratePerSecond = 1): void {
	gates.clear();
	pace = ratePerSecond;
}

/** One GET to `url`, checked and gated. No redirect is followed here. */
async function getOnce(
	url: URL,
	headers: Record<string, string>,
	transport: Transport,
	limits: { maxBytes: number; truncate: boolean }
): Promise<RawResponse> {
	const pinned = await resolvePublic(url, transport);
	const gate = gateFor(url.hostname);
	try {
		return await gate.run(async () => {
			let res: RawResponse;
			try {
				res = await transport.get(url, pinned, { ...headers, 'User-Agent': SCRAPE_USER_AGENT }, {
					...limits,
					timeoutMs: SCRAPE_TIMEOUT_MS
				});
			} catch (e) {
				if (e instanceof ScrapeError) throw e;
				const code = (e as { code?: string }).code;
				throw new ScrapeError(502, url.hostname, `${url.hostname} unreachable (${code ?? (e as Error).message})`);
			}
			gate.observe(res.status, `${url.hostname} answered ${res.status}`);
			return res;
		});
	} catch (e) {
		if (e instanceof GateClosed) {
			const left = Math.max(1, Math.ceil((e.refusal.until - Date.now()) / 1000));
			throw new ScrapeError(
				502,
				url.hostname,
				`blocked by ${url.hostname}: not sent, it refused this client moments ago (${e.refusal.status}); asking again in ${left}s`,
				e.refusal.status
			);
		}
		throw e;
	}
}

/* ---- robots.txt --------------------------------------------------------- */

const ROBOTS_TTL = 60 * 60_000;
/** An unreadable robots.txt means "disallow everything" for a shorter while. */
const ROBOTS_UNREACHABLE_TTL = 10 * 60_000;

interface RobotsRead {
	robots: Robots;
	/** Why the file is not what it says, when it could not be read. */
	unreadable?: string;
}

/**
 * The host's robots.txt, held an hour. RFC 9309 §2.3.1: a 2xx is the rules; a
 * 4xx (a missing file, or one the host will not show) is no rules; a 5xx, a
 * 429, a timeout or no answer is "disallow everything", held ten minutes. Its
 * own redirects are followed, five at most, each checked as a page's would
 * be; a challenge page served in place of it counts as no file.
 */
export function robotsFor(origin: URL, transport: Transport = nodeTransport): Promise<RobotsRead> {
	return cached<RobotsRead>(
		`scrape:robots:${origin.origin}`,
		{ ttl: (r) => (r.unreadable ? ROBOTS_UNREACHABLE_TTL : ROBOTS_TTL) },
		async () => {
			let url = new URL('/robots.txt', origin);
			for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
				let res: RawResponse;
				try {
					res = await getOnce(url, { Accept: 'text/plain, */*;q=0.5' }, transport, {
						maxBytes: ROBOTS_MAX_BYTES,
						truncate: true
					});
				} catch (e) {
					// A refused address stays a refusal, and a name that does not resolve
					// is no such host; anything else is an unreachable file.
					if (e instanceof ScrapeError && (e.source === 'address' || e.status === 404)) throw e;
					return { robots: DISALLOW_ALL, unreadable: e instanceof Error ? e.message : 'no answer' };
				}
				if (REDIRECTS.has(res.status) && res.headers.location) {
					const next = parseTarget(res.headers.location, url);
					if (!next.ok) return { robots: DISALLOW_ALL, unreadable: `its redirect is unusable: ${next.reason}` };
					url = next.value;
					continue;
				}
				if (res.status >= 200 && res.status < 300) {
					const text = res.body.toString('utf8');
					if (isChallenge(res.headers['content-type'], text)) return { robots: ALLOW_ALL };
					return { robots: parseRobots(text) };
				}
				if (res.status === 429 || res.status >= 500) {
					return { robots: DISALLOW_ALL, unreadable: `it answered ${res.status}` };
				}
				return { robots: ALLOW_ALL };
			}
			return { robots: DISALLOW_ALL, unreadable: 'it redirected more than five times' };
		}
	);
}

async function obeyRobots(url: URL, transport: Transport): Promise<void> {
	const { robots, unreadable } = await robotsFor(url, transport);
	if (robotsAllows(robots, SCRAPE_AGENT_TOKEN, url.pathname + url.search)) return;
	throw new ScrapeError(
		403,
		'robots.txt',
		unreadable
			? `robots.txt at ${url.host} could not be read (${unreadable}); RFC 9309 reads that as disallowing everything`
			: `robots.txt at ${url.host} disallows ${url.pathname}${url.search} for ${SCRAPE_AGENT_TOKEN}`
	);
}


/* ---- The targets ------------------------------------------------------ */

/**
 * `scrape/targets.json`, validated whole. Throws on a malformed file, which
 * `hooks.server.ts` calls at startup so a bad list stops the release rather
 * than a target silently going unread.
 */
export function loadTargets(raw: unknown = targetsFile): ScrapeTarget[] {
	const parsed = parseTargets(raw);
	if (!parsed.ok) throw new Error(`scrape/targets.json is malformed: ${parsed.reason}`);
	return parsed.value;
}

/* ---- One page ----------------------------------------------------------- */

const KIND_OF: Record<number, ScrapeFailure['kind']> = {
	404: 'not-found',
	413: 'too-large',
	504: 'timeout'
};

export interface Page {
	/** The target's id. */
	id: string;
	symbol?: string;
	url: string;
	fields: Record<string, FieldRule>;
	format?: ScrapeFormat;
}

/** Reads one page and answers its result — never throws. */
export async function scrapePage(
	page: Page,
	transport: Transport = nodeTransport,
	now: () => Date = () => new Date()
): Promise<ScrapeResult> {
	let url = new URL(page.url);
	let res: RawResponse | undefined;
	/** The last URL that answered: where `res` came from. */
	let answered = url;
	const base = () => ({
		id: page.id,
		...(page.symbol ? { symbol: page.symbol } : {}),
		url: page.url,
		fetchedAt: now().toISOString()
	});
	try {
		const headers: Record<string, string> = {
			Accept:
				page.format === 'json'
					? 'application/json'
					: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
			'Accept-Encoding': 'gzip, deflate, br'
		};

		for (let hop = 0; ; hop++) {
			await obeyRobots(url, transport);
			res = await getOnce(url, headers, transport, { maxBytes: SCRAPE_MAX_BYTES, truncate: false });
			answered = url;
			if (!REDIRECTS.has(res.status) || !res.headers.location) break;
			if (hop >= MAX_REDIRECTS) {
				throw new ScrapeError(502, url.hostname, `${url.hostname} redirected more than ${MAX_REDIRECTS} times`, res.status);
			}
			const next = parseTarget(res.headers.location, url);
			if (!next.ok) {
				throw new ScrapeError(502, url.hostname, `${url.hostname} redirected somewhere unusable: ${next.reason}`, res.status);
			}
			url = next.value;
		}

		const host = url.hostname;
		const contentType = res.headers['content-type'];
		const text = decode(res.body, contentType);

		if (BLOCKED_STATUSES.has(res.status) || isChallenge(contentType, text)) {
			throw new ScrapeError(502, host, `blocked by ${host}`, res.status);
		}
		if (res.status === 404 || res.status === 410) {
			throw new ScrapeError(404, host, `${host} has no page at ${url.pathname}`, res.status);
		}
		if (res.status < 200 || res.status >= 300) {
			throw new ScrapeError(502, host, `${host} answered ${res.status}`, res.status);
		}

		let fields: Record<string, FieldValue>;
		if (page.format === 'json') {
			let body: unknown;
			try {
				body = JSON.parse(text);
			} catch {
				throw new ScrapeError(502, host, `${host} sent a body that is not JSON`, res.status);
			}
			fields = extractJsonFields(body, page.fields);
		} else {
			try {
				fields = extractFields(text, page.fields);
			} catch (e) {
				if (e instanceof BadSelector) throw new ScrapeError(400, 'scrape', e.message, res.status);
				throw e;
			}
		}

		const result: ScrapeResult = { ...base(), finalUrl: url.href, status: res.status, fields };
		if (!fitsAPart(result)) {
			throw new ScrapeError(413, 'scrape', `the fields are too large for one stored part`, res.status);
		}
		return result;
	} catch (e) {
		const err =
			e instanceof ScrapeError ? e : new ScrapeError(500, 'scrape', e instanceof Error ? e.message : 'unexpected error');
		const kind: ScrapeFailure['kind'] =
			err.source === 'robots.txt'
				? 'robots'
				: err.source === 'address'
					? 'refused'
					: err.message.startsWith('blocked by ')
						? 'blocked'
						: (KIND_OF[err.status] ?? 'failed');
		return {
			...base(),
			...(res ? { finalUrl: answered.href, status: res.status } : {}),
			error: { message: err.message, source: err.source, kind }
		};
	}
}

/* ---- One target --------------------------------------------------------- */

export interface ScrapeDeps {
	transport: Transport;
	store: ScrapeRunsHistory;
	/** The common-stock roster, Nasdaq spelling, for `listings`. */
	listings: () => Promise<string[]>;
	now: () => Date;
	log: (line: string) => void;
}

const liveDeps = (): ScrapeDeps => ({
	transport: nodeTransport,
	store: scrapeRunsHistory(),
	listings: async () => (await nasdaq.universe()).map((r) => r.symbol),
	now: () => new Date(),
	log: (line) => console.log(line)
});

/** What one target's run came to: its header, or why nothing was written. */
export type TargetReport = ScrapeHeader | { targetId: string; error: string };

/** Pages a template target has in flight at once: the host gate's own cap. */
const IN_FLIGHT = 2;
const PROGRESS_EVERY = 500;

/**
 * Runs one target: every page it expands to, two at a time under the host's
 * gate, packed into parts written as they fill; then the header, then the
 * deletion of parts a longer earlier run left. Stops asking after
 * `BLOCK_STREAK_LIMIT` blocked pages in a row.
 */
export async function runTarget(target: ScrapeTarget, deps: ScrapeDeps): Promise<TargetReport> {
	const started = deps.now();
	const startedAt = started.toISOString();
	const date = runDate(started);

	let pages: Page[];
	if (isTemplate(target)) {
		let symbols: string[];
		try {
			symbols = target.symbols === 'listings' ? listingSymbols(await deps.listings()) : target.symbols;
		} catch (e) {
			const error = `the roster could not be read: ${e instanceof Error ? e.message : String(e)}; nothing was written`;
			deps.log(`[scrape] ${target.id} ${error}`);
			return { targetId: target.id, error };
		}
		if (symbols.length === 0) {
			const error = 'the roster was empty; nothing was written';
			deps.log(`[scrape] ${target.id} ${error}`);
			return { targetId: target.id, error };
		}
		pages = symbols.map((symbol) => ({
			id: target.id,
			symbol,
			url: expandTemplate(target, symbol),
			fields: target.fields,
			format: target.format
		}));
	} else {
		pages = [{ id: target.id, url: target.url, fields: target.fields, format: target.format }];
	}

	const packer = new PartPacker(target.id, date, startedAt);
	const counts = { ok: 0, blocked: 0, failed: 0 };
	let streak = 0;
	let stopped: string | undefined;
	let next = 0;
	let done = 0;
	let writes = Promise.resolve();
	const write = (part: ScrapePart | undefined) => {
		if (part) writes = writes.then(() => deps.store.putPart(part));
	};

	const worker = async () => {
		while (!stopped && next < pages.length) {
			const page = pages[next++];
			const result = await scrapePage(page, deps.transport, deps.now);
			if (result.error?.kind === 'blocked') {
				counts.blocked++;
				streak++;
				if (streak > BLOCK_STREAK_LIMIT && !stopped) {
					stopped = `${new URL(page.url).hostname} blocked ${streak} pages in a row; the run stopped asking after ${done + 1} of ${pages.length}`;
				}
			} else {
				streak = 0;
				if (result.error) counts.failed++;
				else counts.ok++;
			}
			write(packer.add(result));
			done++;
			if (pages.length > 1 && done % PROGRESS_EVERY === 0) {
				deps.log(`[scrape] ${target.id} ${done}/${pages.length} ok=${counts.ok} blocked=${counts.blocked} failed=${counts.failed}`);
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(IN_FLIGHT, pages.length) }, worker));
	write(packer.flush());
	await writes;

	const header: ScrapeHeader = {
		targetId: target.id,
		runDate: date,
		startedAt,
		finishedAt: deps.now().toISOString(),
		parts: packer.parts,
		pages: done,
		...counts,
		...(stopped ? { stopped } : {})
	};
	await deps.store.putHeader(header);
	await deps.store.deletePartsFrom(target.id, packer.parts);

	const ms = Date.parse(header.finishedAt) - started.getTime();
	deps.log(
		`[scrape] ${target.id} done ${done}/${pages.length} ok=${counts.ok} blocked=${counts.blocked} failed=${counts.failed} ` +
			`parts=${packer.parts} ${ms}ms${stopped ? ` — stopped: ${stopped}` : ''}`
	);
	return header;
}

/* ---- The run ------------------------------------------------------------ */

/** What a run came to, for the log. */
export interface ScrapeReport {
	runDate: string;
	startedAt: string;
	finishedAt: string;
	targets: TargetReport[];
	durable: boolean;
}

/**
 * Runs every target, each settled apart and all at once — they share a
 * host's gate where they share a host. The plain function both the schedule
 * and the route call (through `startScrape`, which keeps it to one at a
 * time); it awaits the whole run.
 */
export async function runScrape(
	options: { targets?: ScrapeTarget[] } & Partial<ScrapeDeps> = {}
): Promise<ScrapeReport> {
	const deps: ScrapeDeps = { ...liveDeps(), ...stripUndefined(options) };
	const targets = options.targets ?? loadTargets();
	const started = deps.now();
	const settled = await Promise.allSettled(targets.map((t) => runTarget(t, deps)));
	const reports = settled.map((s, i): TargetReport => {
		if (s.status === 'fulfilled') return s.value;
		const error = `the store refused a write: ${s.reason instanceof Error ? s.reason.message : String(s.reason)}`;
		deps.log(`[scrape] ${targets[i].id} ${error}`);
		return { targetId: targets[i].id, error };
	});
	return {
		runDate: runDate(started),
		startedAt: started.toISOString(),
		finishedAt: deps.now().toISOString(),
		targets: reports,
		durable: deps.store.durable
	};
}

function stripUndefined<T extends object>(o: T): Partial<T> {
	return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/* ---- One at a time, and the schedule ----------------------------------- */

let running: { startedAt: string; done: Promise<ScrapeReport> } | undefined;

/**
 * Starts a run in the background unless one is going, and answers which: the
 * run it started, or `null` when one was already running. The schedule and
 * `POST /api/ingest/scrape` both come through here, so they never overlap.
 */
export function startScrape(run: () => Promise<ScrapeReport> = () => runScrape()): { startedAt: string } | null {
	if (running) return null;
	const startedAt = new Date().toISOString();
	const done = run()
		.catch((e) => {
			console.error('[scrape] the run failed', e);
			throw e;
		})
		.finally(() => {
			running = undefined;
		});
	done.catch(() => {});
	running = { startedAt, done };
	return { startedAt };
}

/** The run in progress, if there is one. */
export function current(): { startedAt: string; done: Promise<ScrapeReport> } | undefined {
	return running;
}

/**
 * The newest complete run's date: the oldest `runDate` among the targets'
 * headers, so a target never yet run (no header) makes a run due. A store
 * that does not answer counts as "not due": a database outage should not turn
 * into a run every minute.
 */
async function lastRunDate(store: ScrapeRunsHistory, targets: ScrapeTarget[]): Promise<string | undefined | null> {
	try {
		const dates = await Promise.all(targets.map(async (t) => (await store.header(t.id))?.runDate));
		if (dates.some((d) => d === undefined)) return undefined;
		return (dates as string[]).sort()[0];
	} catch (e) {
		console.warn('[scrape] the schedule could not read the last run', e);
		return null;
	}
}

/** One look at the clock: starts a run when one is due. Exported for tests. */
export async function tick(
	now: Date = new Date(),
	store: ScrapeRunsHistory = scrapeRunsHistory(),
	targets: ScrapeTarget[] = loadTargets(),
	start: () => unknown = () => startScrape()
): Promise<boolean> {
	if (running) return false;
	const last = await lastRunDate(store, targets);
	if (last === null || !runDue(now, last)) return false;
	start();
	return true;
}

const TICK_MS = 60_000;
let timer: ReturnType<typeof setInterval> | undefined;

/**
 * Whether this process schedules the run. `SCRAPE_SCHEDULE=on` or `off` says
 * so outright; unset, it is on in production only. A fresh clone's
 * `npm run dev` — and `check:ui`, which starts one — would otherwise begin a
 * ninety-minute read of every finviz page on its first request after 06:20,
 * from a developer's address. Anything else is logged and read as unset.
 */
export function scheduleWanted(env: Record<string, string | undefined> = process.env, warn = console.warn): boolean {
	const setting = (env.SCRAPE_SCHEDULE ?? '').trim().toLowerCase();
	if (setting === 'on') return true;
	if (setting === 'off') return false;
	if (setting) warn(`[scrape] SCRAPE_SCHEDULE=${setting} is not "on" or "off"; read as unset`);
	return env.NODE_ENV === 'production';
}

/**
 * The daily schedule, from `hooks.server.ts` `init`: a look at the clock now
 * and every minute after. Never under Vitest; otherwise as `scheduleWanted`
 * says. With it off, `POST /api/ingest/scrape` is the only way to run.
 */
export function start(): void {
	if (timer || process.env.VITEST) return;
	if (!scheduleWanted()) {
		console.info('[scrape] no daily schedule in this process (SCRAPE_SCHEDULE); POST /api/ingest/scrape runs it by hand');
		return;
	}
	const look = () => void tick().catch((e) => console.warn('[scrape] the schedule failed a tick', e));
	look();
	timer = setInterval(look, TICK_MS);
	timer.unref?.();
}

/** The body as text, in the charset its `Content-Type` names, else UTF-8. */
function decode(body: Buffer, contentType: string | undefined): string {
	const charset = contentType?.match(/charset=["']?([^;"'\s]+)/i)?.[1];
	if (charset) {
		try {
			return new TextDecoder(charset).decode(body);
		} catch {
			// An unknown label: read it as UTF-8 rather than fail the page.
		}
	}
	return new TextDecoder('utf-8').decode(body);
}
