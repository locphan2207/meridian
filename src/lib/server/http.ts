/**
 * The one place an upstream request is made.
 *
 * Everything the sources share lives here: the browser-shaped headers these
 * endpoints expect, a timeout (a hung socket must not hold a request handler
 * open indefinitely), one retry for the failures that are worth retrying, and
 * an error type that carries enough to explain itself in the UI.
 *
 * ## On the headers
 *
 * Nasdaq serves these paths to its own front end, and in
 * particular returns an empty body to a request with no `User-Agent`. Sending
 * a normal browser's headers is what makes the response parse rather than a
 * disguise — we are asking for the same public JSON their own pages ask for.
 * So the browser is a current one, and a request to `api.nasdaq.com` carries
 * the `Origin` and `Referer` nasdaq.com's own pages send it.
 *
 * ## One gate per host
 *
 * Every request passes a `Gate` (`./gate.ts`) for its host: a cap on how many
 * are out at once and, for Nasdaq, a pace of ten starts a second and a
 * cool-down after a `403` or `429`, during which nothing is sent and every
 * caller fails at once with the refusal's status and words. Production reaches
 * every upstream from one address, and Nasdaq's CDN refuses an address that
 * bursts and keeps refusing one that keeps asking. The SEC's two hosts share
 * one gate at five a second, half its published limit. Wikidata's query
 * service has a gate of its own, Commons' two hosts share another, and
 * English Wikipedia, read for the profile's summary, has a third. The House
 * Clerk, read for congressional trade filings, has a fourth.
 */

import { Gate, GateClosed } from './gate';
import { BODY_SAMPLE, describeBody } from './refusal';

export class UpstreamError extends Error {
	constructor(
		readonly source: string,
		readonly status: number,
		message: string,
		/**
		 * The start of what the host sent with a status it was not asked for,
		 * when one came back — so a caller that must tell "no such file" from
		 * "refused" (`server/refusal.ts`) reads the answer, not the number.
		 */
		readonly answer?: { contentType: string | null; body: string }
	) {
		super(message);
		this.name = 'UpstreamError';
	}
}

const UA =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36';

/** What nasdaq.com's own pages send with every request to its API. */
const NASDAQ_PAGE = { Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' };

/**
 * Per-host admission, sized against a measured session. Unpaced, a cold
 * screener page put ~320 reads on Nasdaq in its first minute at up to 28 a
 * second, and the batch quote's refresh 26–39 in a single second. Ten starts a
 * second, ten back to back, makes the page a half-minute queue and the refresh
 * a four-second one; eight in flight leaves room for the batch reads that hang
 * to their twelve-second timeout. The cool-down starts at thirty seconds and
 * doubles to five minutes while the refusals continue; the blocks seen in
 * production lasted about ten. Every other host gets a cap alone.
 */
const NASDAQ = { concurrency: 8, ratePerSecond: 10, burst: 10, refusals: [403, 429] };
/**
 * The SEC publishes its limit — ten requests a second per agent, across all of
 * its hosts — and answers an agent over it with a 403 and a ten-minute block.
 * So www.sec.gov and data.sec.gov share one gate, paced at half the limit, and
 * the cool-down starts at a minute and doubles to the block's ten.
 */
const SEC = {
	concurrency: 4,
	ratePerSecond: 5,
	burst: 5,
	refusals: [403, 429],
	cooldownMs: 60_000,
	maxCooldownMs: 10 * 60_000
};
/**
 * Wikidata's query service allows five concurrent queries an address and a
 * minute of query time a minute, and answers past either with a 429. Two in
 * flight and one start a second keep the company profile well inside both.
 * Wikimedia Commons, where the logos are, has the same owner and the same
 * rule about bursts, so commons and upload share a second gate of the same
 * shape — which is also what stops one logo's redirect and its file from
 * counting as two clients. English Wikipedia, where the profile's summary
 * comes from, is a third host of the same owner under the same rule — and
 * the one whose 429 has actually been seen, from a shared address, on a page
 * its cache did not hold — so it gets a third gate of that shape.
 */
const WIKIMEDIA = {
	concurrency: 2,
	ratePerSecond: 1,
	burst: 3,
	refusals: [403, 429],
	cooldownMs: 60_000,
	maxCooldownMs: 10 * 60_000
};
/**
 * The House Clerk's disclosure site publishes no limit; 1,057 requests in
 * sequence met no throttling (`design/politicians.md`, section 2). Two in
 * flight and two starts a second keep it that way, and a 403 or 429 starts
 * the same cool-down as Nasdaq's — thirty seconds, doubling to five minutes.
 */
const HOUSE_CLERK = { concurrency: 2, ratePerSecond: 2, burst: 2, refusals: [403, 429] };
const GATES: Record<string, () => Gate> = {
	'api.nasdaq.com': () => new Gate(NASDAQ),
	// Nasdaq's `/extended-trading` endpoint can answer 403 from its CDN while
	// `/info`, `/chart` and `/historical` on the same host answer 200. Giving
	// it its own gate keeps its cool-down (30s..300s) from aborting the rest
	// of `api.nasdaq.com`, while still stopping bursts against the refused path.
	'api.nasdaq.com:extended-trading': () => new Gate({ ...NASDAQ, concurrency: 2 }),
	'www.nasdaq.com': () => new Gate({ ...NASDAQ, concurrency: 4 }),
	sec: () => new Gate(SEC),
	'query.wikidata.org': () => new Gate(WIKIMEDIA),
	wikimedia: () => new Gate(WIKIMEDIA),
	'en.wikipedia.org': () => new Gate(WIKIMEDIA),
	'disclosures-clerk.house.gov': () => new Gate(HOUSE_CLERK)
};
/** Hosts that share one gate, because their owner counts them as one. */
const SHARED: Record<string, string> = {
	'www.sec.gov': 'sec',
	'data.sec.gov': 'sec',
	'commons.wikimedia.org': 'wikimedia',
	'upload.wikimedia.org': 'wikimedia'
};
const DEFAULT_CONCURRENCY = 8;

const gates = new Map<string, Gate>();

function gateKey(url: string): string {
	const u = new URL(url);
	if (u.host === 'api.nasdaq.com' && /\/extended-trading$/.test(u.pathname)) {
		return 'api.nasdaq.com:extended-trading';
	}
	return SHARED[u.host] ?? u.host;
}

export function gateFor(url: string): Gate {
	const key = gateKey(url);
	let gate = gates.get(key);
	if (!gate) {
		gate = GATES[key]?.() ?? new Gate({ concurrency: DEFAULT_CONCURRENCY });
		gates.set(key, gate);
	}
	return gate;
}

/** Forgets every gate's state. Tests only. */
export function resetGates(): void {
	gates.clear();
}

const DEFAULT_TIMEOUT_MS = 12_000;

/** Statuses worth a second attempt: transient by nature, not a wrong request. */
const RETRYABLE = new Set([408, 425, 429, 500, 502, 503, 504]);

interface FetchOptions {
	source: string;
	timeoutMs?: number;
	/** Extra headers. `Referer` is the usual one — CNN requires it. */
	headers?: Record<string, string>;
	/**
	 * Response type. `text` for the RSS feeds, `binary` for State Street's
	 * spreadsheets, `json` everywhere else.
	 */
	accept?: 'json' | 'text' | 'binary';
	/**
	 * The most a body may be, in bytes as decoded. A larger one is not read:
	 * the request is aborted and `TooLarge` thrown, which is an answer about
	 * the document rather than a failure of the host, so it is never retried.
	 */
	maxBytes?: number;
	/**
	 * An `ETag` from an earlier answer, sent as `If-None-Match`. Only
	 * `upstreamTagged` takes it, since only it can say "not modified".
	 */
	etag?: string;
	/**
	 * A `Last-Modified` from an earlier answer, sent as `If-Modified-Since`.
	 * Beside `etag` because a host may honour one and not the other: the
	 * House Clerk's server answers `304` to `If-Modified-Since` and a full
	 * body to `If-None-Match` (measured 1 November 2026).
	 */
	modifiedSince?: string;
	/**
	 * Sent as a form `POST` instead of a `GET`. For a query too long for a
	 * URL — Wikidata's service answers 431 to one over about 8 KB — and only
	 * for reads the host documents as answering the same either way.
	 */
	form?: Record<string, string>;
}

/** What `upstreamTagged` answers: the body and its `ETag`, or that nothing changed. */
export type Tagged<T> = { notModified: false; body: T; etag?: string; lastModified?: string } | { notModified: true };

/** A body over `maxBytes`. Not an `UpstreamError`: the host answered, the answer is too big to read. */
export class TooLarge extends Error {
	constructor(
		readonly source: string,
		/** What the host declared, or what had arrived when reading stopped. */
		readonly bytes: number,
		readonly limit: number
	) {
		super(`${source} body over ${limit} bytes`);
		this.name = 'TooLarge';
	}
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function once(url: string, options: FetchOptions, controller: AbortController): Promise<Response> {
	const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

	try {
		return await fetch(url, {
			signal: controller.signal,
			...(options.form ? { method: 'POST', body: new URLSearchParams(options.form) } : {}),
			headers: {
				'User-Agent': UA,
				Accept:
					options.accept === 'json' || options.accept === undefined
						? 'application/json, text/plain, */*'
						: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
				'Accept-Language': 'en-US,en;q=0.9',
				...(new URL(url).host === 'api.nasdaq.com' ? NASDAQ_PAGE : {}),
				...(options.etag ? { 'If-None-Match': options.etag } : {}),
				...(options.modifiedSince ? { 'If-Modified-Since': options.modifiedSince } : {}),
				...(options.form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
				...options.headers
			}
		});
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Fetches and parses, retrying once on a transient failure — through the
 * host's gate, so a refusal is never retried and, during a cool-down, nothing
 * is sent at all.
 *
 * An aborted request surfaces as a 504 rather than the raw `AbortError`,
 * because from a caller's side a timeout *is* a gateway timeout and the DOM
 * exception name would be meaningless in a status chip's tooltip.
 */
export async function upstream<T>(url: string, options: Omit<FetchOptions, 'etag' | 'modifiedSince'>): Promise<T> {
	const answer = await upstreamTagged<T>(url, options);
	// Without an `etag` nothing was conditional, so a 304 cannot have come back as one.
	if (answer.notModified) throw new UpstreamError(options.source, 304, `${options.source} 304`);
	return answer.body;
}

/**
 * `upstream`, plus the response's `ETag` and `Last-Modified` — and, when
 * `options.etag` or `options.modifiedSince` is given, a conditional GET: a `304` answers `{ notModified: true }` rather than an
 * error. The House Clerk's yearly index is the reader: a run that finds
 * nothing new costs one request and no body.
 */
export async function upstreamTagged<T>(url: string, options: FetchOptions): Promise<Tagged<T>> {
	const gate = gateFor(url);
	let lastError: UpstreamError | undefined;

	for (let attempt = 0; attempt < 2; attempt++) {
		if (attempt) await sleep(400);

		let read: { res: Response; body: string | Buffer };
		try {
			// The body is read inside the slot: a request holds its place until
			// the host has finished sending, which is what the cap is counting.
			read = await gate.run(async () => {
				const controller = new AbortController();
				const res = await once(url, options, controller);
				if (gate.refuses(res.status)) {
					const body = describeBody(res.headers.get('content-type'), await res.text());
					const words = `${options.source} ${res.status}: ${body}`;
					gate.observe(res.status, words);
					throw new UpstreamError(options.source, res.status, words);
				}
				gate.observe(res.status, `${options.source} ${res.status}`);
				// A failure's body is kept, a sample of it: it says who answered.
				if (!res.ok) return { res, body: (await res.text()).slice(0, BODY_SAMPLE) };
				if (options.maxBytes !== undefined) {
					const body = await capped(res, options, controller);
					return { res, body: options.accept === 'binary' ? body : body.toString('utf8') };
				}
				return {
					res,
					body: options.accept === 'binary' ? Buffer.from(await res.arrayBuffer()) : await res.text()
				};
			});
		} catch (e) {
			// Not sent, because the host refused this server moments ago.
			if (e instanceof GateClosed) throw closed(options.source, e);
			// The host answered with more than the caller will read: asking again gets the same.
			if (e instanceof TooLarge) throw e;
			// The refusal itself. Never retried: asking again is what prolongs it.
			if (e instanceof UpstreamError) {
				console.warn(`[upstream] ${e.message}${cooling(gate)}`);
				throw e;
			}
			const aborted = e instanceof Error && e.name === 'AbortError';
			lastError = new UpstreamError(
				options.source,
				aborted ? 504 : 0,
				aborted ? `${options.source} timed out` : `${options.source} unreachable`
			);
			continue;
		}

		const { res, body } = read;
		if (res.status === 304 && (options.etag || options.modifiedSince)) return { notModified: true };
		const tagged = (b: T): Tagged<T> => ({
			notModified: false,
			body: b,
			etag: res.headers.get('etag') ?? undefined,
			lastModified: res.headers.get('last-modified') ?? undefined
		});
		if (!res.ok) {
			const contentType = res.headers.get('content-type');
			const sample = body as string;
			lastError = new UpstreamError(
				options.source,
				res.status,
				sample
					? `${options.source} ${res.status}: ${describeBody(contentType, sample)}`
					: `${options.source} ${res.status}`,
				{ contentType, body: sample }
			);
			if (RETRYABLE.has(res.status)) continue;
			throw lastError;
		}

		if (options.accept === 'text' || options.accept === 'binary') return tagged(body as T);

		try {
			return tagged(JSON.parse(body as string) as T);
		} catch {
			// A 200 that isn't JSON means we were served a challenge or an
			// interstitial. Retrying is worth one attempt; it often is transient.
			lastError = new UpstreamError(
				options.source,
				502,
				`${options.source} sent a non-JSON body: ` +
					describeBody(res.headers.get('content-type'), body as string)
			);
			continue;
		}
	}

	throw lastError ?? new UpstreamError(options.source, 0, `${options.source} failed`);
}

/**
 * Reads a body up to `limit` bytes, and aborts the request past it.
 *
 * A declared `Content-Length` over the limit stops it before a byte is read —
 * when the body is not compressed, since otherwise that header counts the
 * compressed bytes and the limit is on what is held in memory. Either way the
 * count while reading is of decoded bytes, so a lying or absent header cannot
 * get a larger body past it. The read has the request's timeout again, of
 * its own: a body this size is most of the request's time.
 */
async function capped(res: Response, options: FetchOptions, controller: AbortController): Promise<Buffer> {
	const limit = options.maxBytes!;
	const source = options.source;
	const declared = Number(res.headers.get('content-length'));
	if (!res.headers.get('content-encoding') && Number.isFinite(declared) && declared > limit) {
		controller.abort();
		throw new TooLarge(source, declared, limit);
	}
	if (!res.body) return Buffer.alloc(0);
	const chunks: Uint8Array[] = [];
	let size = 0;
	const reader = res.body.getReader();
	const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > limit) {
				controller.abort();
				await reader.cancel().catch(() => {});
				throw new TooLarge(source, size, limit);
			}
			chunks.push(value);
		}
	} finally {
		clearTimeout(timer);
	}
	return Buffer.concat(chunks, size);
}

/** ` — cooling down for 30s`, when a cool-down is in force. */
function cooling(gate: Gate): string {
	const r = gate.refusal();
	return r ? ` — cooling down for ${Math.ceil((r.until - Date.now()) / 1000)}s` : '';
}

/**
 * A request the gate did not send, as the refusal that closed it: the same
 * status, the upstream's words, and how long until it is asked again.
 */
function closed(source: string, e: GateClosed): UpstreamError {
	const left = Math.max(1, Math.ceil((e.refusal.until - Date.now()) / 1000));
	return new UpstreamError(
		source,
		e.refusal.status,
		`${source} not sent: ${e.refusal.message}; asking again in ${left}s`
	);
}

/* ---- Parsing helpers ----------------------------------------------------
 *
 * Nasdaq returns display strings rather than numbers — `"$311.00"`,
 * `"0.524%"`, `"4,538,789,980,000"`, `"N/A"`. Every source module needs the
 * same coercion, and it needs to distinguish "absent" from "zero", so these
 * return `undefined` rather than `0` for anything unparseable.
 * --------------------------------------------------------------------- */

/** `"$4,538.98"` -> `4538.98`. `"N/A"`, `""`, `null` -> `undefined`. */
export function money(value: unknown): number | undefined {
	if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
	if (typeof value !== 'string') return undefined;

	const cleaned = value.replace(/[$,%\s,]/g, '').replace(/[()]/g, '');
	if (!cleaned || /^(n\/?a|--|—|null)$/i.test(cleaned)) return undefined;

	// Accounting negatives: "(1.23)" is -1.23.
	const negative = /^\(.*\)$/.test(value.trim());
	const n = Number(cleaned);
	if (!Number.isFinite(n)) return undefined;
	return negative ? -n : n;
}

/** Same coercion, but for values that must be positive to mean anything. */
export function positive(value: unknown): number | undefined {
	const n = money(value);
	return n !== undefined && n > 0 ? n : undefined;
}

/** `"07/15/2026"` or `"Aug 10, 2026"` -> `"2026-07-15"`. */
export function isoDate(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined;
	const text = value.trim();
	if (!text || /^n\/?a$/i.test(text)) return undefined;

	const slash = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
	if (slash) {
		const [, m, d, y] = slash;
		return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
	}

	if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;

	const parsed = Date.parse(text);
	if (Number.isNaN(parsed)) return undefined;
	// Formatted back through UTC parts: `Date.parse('Aug 10, 2026')` is local
	// midnight, and `toISOString` on that renders the previous day east of UTC.
	const d = new Date(parsed);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
