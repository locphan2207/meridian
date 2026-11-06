/**
 * The daily scrape: every target in `scrape/targets.json`, fetched once a day
 * and stored as one document, `scrapeRuns/{YYYY-MM-DD}`.
 *
 * Cloud Scheduler calls `POST /api/ingest/scrape` at 06:20 New York time
 * (`deploy/collect-scrape.sh`) with `INGEST_TOKEN`, as it calls the other
 * collectors. The URLs come from the checked-in file alone — validated
 * whole at startup, a malformed file refusing to start — so no request can
 * point this server anywhere. It still reads URLs nobody here controls, so
 * every rule below holds on every request.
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
 * `MeridianScraper`, else `*`. Each host has a gate of its own: two requests
 * in flight and one start a second, and a 403 or 429 closes it for a minute,
 * doubling, so a refusal is not asked again at once. Fifteen seconds a
 * request, two megabytes a body.
 *
 * **Blocked is recorded, not fought.** A 401, 403, 429 or 503, or a page that
 * is a bot challenge (Cloudflare's "Just a moment…", Akamai's "Access
 * Denied", a CAPTCHA form), is stored as `blocked by <host>`. There is no
 * browser impersonation, no TLS fingerprint borrowing, no headless browser,
 * no CAPTCHA solving, no cookie or token dance and no second address to ask
 * from — not as an option and not as a plan. A site that does not want this
 * client gets its wish.
 *
 * ## Settled, not chained
 *
 * Each target is read on its own and its failure is its own result: a block,
 * a 404 or a timeout stores that target's error, never empty fields, and the
 * others carry on. No body is logged; one line a target says the host, the
 * status, the bytes and the milliseconds.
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
	extractJsonFields,
	isChallenge,
	parseTarget,
	parseTargets,
	perTargetBudget,
	runDate,
	runExpiry,
	SCRAPE_AGENT_TOKEN,
	SCRAPE_USER_AGENT,
	type FieldValue,
	type ScrapeResult,
	type ScrapeRun,
	type ScrapeTarget
} from '$lib/domain/scrape';
import targetsFile from '../../../scrape/targets.json';
import { cached } from './cache';
import { BadSelector, extractFields } from './extract';
import { Gate, GateClosed } from './gate';
import { scrapeRunsHistory } from './history/drivers';
import type { ScrapeRunsHistory } from './history/ports';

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

/* ---- One target --------------------------------------------------------- */

export interface ScrapeLog {
	id: string;
	host: string;
	status: number;
	bytes: number;
	ms: number;
}

const KIND_OF: Record<number, NonNullable<ScrapeResult['error']>['kind']> = {
	404: 'not-found',
	413: 'too-large',
	504: 'timeout'
};

/**
 * Reads one target and answers its result — never throws. `budget` is the
 * most its fields may be, serialised; over it, the result is an error rather
 * than a document that would push the day past Firestore's ceiling.
 */
export async function scrapeTarget(
	target: ScrapeTarget,
	budget: number,
	transport: Transport = nodeTransport,
	log: (line: ScrapeLog) => void = defaultLog,
	now: () => Date = () => new Date()
): Promise<ScrapeResult> {
	const started = Date.now();
	let url = new URL(target.url);
	let res: RawResponse | undefined;
	/** The last URL that answered: where `res` came from. */
	let answered = url;
	const base = () => ({ id: target.id, url: target.url, fetchedAt: now().toISOString() });
	try {
		const headers: Record<string, string> = {
			Accept:
				target.format === 'json'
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
		if (target.format === 'json') {
			let body: unknown;
			try {
				body = JSON.parse(text);
			} catch {
				throw new ScrapeError(502, host, `${host} sent a body that is not JSON`, res.status);
			}
			fields = extractJsonFields(body, target.fields);
		} else {
			try {
				fields = extractFields(text, target.fields);
			} catch (e) {
				if (e instanceof BadSelector) throw new ScrapeError(400, 'scrape', e.message, res.status);
				throw e;
			}
		}

		const size = Buffer.byteLength(JSON.stringify(fields));
		if (size > budget) {
			throw new ScrapeError(413, 'scrape', `fields are ${size} bytes, over this target's share of ${budget}`, res.status);
		}
		return { ...base(), finalUrl: url.href, status: res.status, fields };
	} catch (e) {
		const err =
			e instanceof ScrapeError ? e : new ScrapeError(500, 'scrape', e instanceof Error ? e.message : 'unexpected error');
		const kind =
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
	} finally {
		log({
			id: target.id,
			host: (res ? answered : url).hostname,
			status: res?.status ?? 0,
			bytes: res?.body.byteLength ?? 0,
			ms: Date.now() - started
		});
	}
}

function defaultLog({ id, host, status, bytes, ms }: ScrapeLog): void {
	console.log(`[scrape] ${id} ${host} ${status || '-'} ${bytes}B ${ms}ms`);
}

/* ---- The run ------------------------------------------------------------ */

/** What `POST /api/ingest/scrape` answers: the run in counts, for the scheduler's log. */
export interface ScrapeReport {
	date: string;
	targets: number;
	ok: number;
	failed: Record<string, string>;
	durable: boolean;
	ms: number;
}

/**
 * Reads every target, settled independently, and writes the day's document,
 * replacing an earlier run of the same New York day. Targets on different
 * hosts run at once; on one host, the gate spaces them a second apart.
 */
export async function runScrape(
	options: {
		targets?: ScrapeTarget[];
		store?: ScrapeRunsHistory;
		transport?: Transport;
		log?: (line: ScrapeLog) => void;
		now?: () => Date;
	} = {}
): Promise<ScrapeReport> {
	const now = options.now ?? (() => new Date());
	const targets = options.targets ?? loadTargets();
	const store = options.store ?? scrapeRunsHistory();
	const started = now();
	const budget = perTargetBudget(targets.length);

	const results = await Promise.all(
		targets.map((t) => scrapeTarget(t, budget, options.transport, options.log, now))
	);

	const date = runDate(started);
	const run: ScrapeRun = {
		date,
		startedAt: started.toISOString(),
		finishedAt: now().toISOString(),
		results,
		expireAt: runExpiry(date)
	};
	await store.put(run);

	const failed: Record<string, string> = {};
	for (const r of results) if (r.error) failed[r.id] = r.error.message;
	return {
		date,
		targets: targets.length,
		ok: results.length - Object.keys(failed).length,
		failed,
		durable: store.durable,
		ms: Date.parse(run.finishedAt) - started.getTime()
	};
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
