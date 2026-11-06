/**
 * The daily scrape: the targets it reads, the document a run leaves, and how
 * it reads what a host sent back.
 *
 * Once a day (`deploy/collect-scrape.sh`, 06:20 New York time) Cloud
 * Scheduler calls `POST /api/ingest/scrape`, which fetches every target in
 * `scrape/targets.json` — a list checked into the repository and reviewed like
 * code — and stores one document for the day. Nothing a caller sends
 * chooses a URL: the list is the only place one comes from. Nothing reads a
 * run back yet (the owner's choice, 6 November 2026).
 *
 * It is a polite, honest scraper. It says who it is (`SCRAPE_USER_AGENT`,
 * fixed), obeys robots.txt, and treats a page that refuses it as refused: a
 * 401, 403, 429 or 503, or a page that is a bot challenge rather than the
 * document, is stored as **blocked** and never retried around. Nothing here,
 * or anywhere the scraper calls, imitates a browser — no borrowed User-Agent
 * or header set, no cookie or token dance, no other address to ask from.
 *
 * Pure: the file's validation, the challenge test, the JSON-path read, the
 * run's date and expiry.
 */

import { easternDate } from './extendedBasis';

export const SCRAPE_USER_AGENT = 'MeridianScraper/1.0 (+https://meridianstock.app)';
/** The product token robots.txt groups are matched against. */
export const SCRAPE_AGENT_TOKEN = 'MeridianScraper';

/**
 * `html` (the default): each field's `selector` is a CSS selector over the
 * page. `json`: the body is parsed as JSON and each `selector` is a dotted
 * path into it (`data.rows.0.price`; `all` reads an array).
 */
export type ScrapeFormat = 'html' | 'json';

export interface FieldRule {
	selector: string;
	/** HTML only: the attribute to read instead of the element's text. */
	attr?: string;
	/** Every match, rather than the first. */
	all?: boolean;
}

export interface ScrapeTarget {
	/** A slug, unique in the file: the key a result is stored under. */
	id: string;
	url: string;
	fields: Record<string, FieldRule>;
	format?: ScrapeFormat;
}

/** What one field read: text, every match's text, or nothing matched. */
export type FieldValue = string | string[] | null;

/** One target's outcome in a run. Exactly one of `fields` and `error`. */
export interface ScrapeResult {
	id: string;
	url: string;
	/** Where the last redirect landed; absent when no answer came. */
	finalUrl?: string;
	/** The host's status; absent when it never answered (refused, unreachable, timed out). */
	status?: number;
	/** When the read finished, ISO. */
	fetchedAt: string;
	fields?: Record<string, FieldValue>;
	error?: {
		message: string;
		/** Who said no: the host, `robots.txt`, `address`, `scrape`. */
		source: string;
		/** The kind, so a reader can count without parsing prose. */
		kind: 'blocked' | 'robots' | 'refused' | 'not-found' | 'timeout' | 'too-large' | 'failed';
	};
}

/** `scrapeRuns/{YYYY-MM-DD}`: one run day, New York date. */
export interface ScrapeRun {
	date: string;
	/** When the run started and finished, ISO. */
	startedAt: string;
	finishedAt: string;
	results: ScrapeResult[];
	/** Epoch ms; Firestore's TTL deletes the document after it. */
	expireAt: number;
}

export const MAX_TARGETS = 100;
export const MAX_FIELDS = 50;
/** Days a run is kept. */
export const SCRAPE_RETENTION_DAYS = 90;
/**
 * The most a run's results may be, serialised. Firestore's ceiling is 1 MiB a
 * document; each target gets an equal share of this, and one whose fields are
 * over its share stores an error instead, so one large page cannot cost every
 * other target its day.
 */
export const RUN_BUDGET_BYTES = 900_000;

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const ATTR_NAME = /^[A-Za-z_:][A-Za-z0-9_:.-]{0,63}$/;

export type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string };
const no = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

/**
 * Validates the whole targets file. Rejects rather than skips: one malformed
 * entry, an unknown key or a repeated `id` fails the file, with the reason —
 * a list that silently drops an entry is a target that silently stops being
 * read.
 */
export function parseTargets(raw: unknown): Parsed<ScrapeTarget[]> {
	if (!Array.isArray(raw)) return no('the targets file must be a JSON array');
	if (raw.length > MAX_TARGETS) return no(`at most ${MAX_TARGETS} targets`);
	const seen = new Set<string>();
	const targets: ScrapeTarget[] = [];
	for (const [i, entry] of raw.entries()) {
		const t = parseOne(entry);
		if (!t.ok) return no(`target ${i}: ${t.reason}`);
		if (seen.has(t.value.id)) return no(`target ${i}: id "${t.value.id}" is used twice`);
		seen.add(t.value.id);
		targets.push(t.value);
	}
	return { ok: true, value: targets };
}

function parseOne(raw: unknown): Parsed<ScrapeTarget> {
	if (!isObject(raw)) return no('must be an object of { id, url, fields, format? }');
	for (const key of Object.keys(raw)) {
		if (!['id', 'url', 'fields', 'format'].includes(key)) return no(`unknown key "${key}"`);
	}
	if (typeof raw.id !== 'string' || raw.id.length > 64 || !ID.test(raw.id)) {
		return no('id must be a lower-case slug (letters, digits and single hyphens), at most 64 characters');
	}
	const url = parseTarget(raw.url);
	if (!url.ok) return no(url.reason);

	let format: ScrapeFormat | undefined;
	if (raw.format !== undefined) {
		if (raw.format !== 'html' && raw.format !== 'json') return no('format must be "html" or "json"');
		format = raw.format;
	}

	if (!isObject(raw.fields)) return no('fields must be an object of { selector, attr?, all? }');
	const names = Object.keys(raw.fields);
	if (names.length === 0) return no('fields is empty');
	if (names.length > MAX_FIELDS) return no(`at most ${MAX_FIELDS} fields`);
	const fields: Record<string, FieldRule> = {};
	for (const name of names) {
		if (!FIELD_NAME.test(name)) return no(`field name "${name}" must be letters, digits, _ or -`);
		const rule = parseField(name, raw.fields[name], format ?? 'html');
		if (!rule.ok) return rule;
		fields[name] = rule.value;
	}

	return { ok: true, value: { id: raw.id, url: url.value.href, fields, ...(format ? { format } : {}) } };
}

function parseField(name: string, raw: unknown, format: ScrapeFormat): Parsed<FieldRule> {
	if (!isObject(raw)) return no(`field "${name}" must be an object of { selector, attr?, all? }`);
	for (const key of Object.keys(raw)) {
		if (!['selector', 'attr', 'all'].includes(key)) return no(`field "${name}": unknown key "${key}"`);
	}
	if (typeof raw.selector !== 'string' || !raw.selector.trim() || raw.selector.length > 512) {
		return no(`field "${name}": selector must be a non-empty string of at most 512 characters`);
	}
	if (format === 'json' && !JSON_PATH.test(raw.selector)) {
		return no(`field "${name}": a json selector is a dotted path, like data.rows.0.price`);
	}
	if (raw.attr !== undefined) {
		if (format === 'json') return no(`field "${name}": attr applies to html only`);
		if (typeof raw.attr !== 'string' || !ATTR_NAME.test(raw.attr)) return no(`field "${name}": attr must be an attribute name`);
	}
	if (raw.all !== undefined && typeof raw.all !== 'boolean') return no(`field "${name}": all must be a boolean`);
	return {
		ok: true,
		value: {
			selector: raw.selector,
			...(raw.attr !== undefined ? { attr: raw.attr as string } : {}),
			...(raw.all !== undefined ? { all: raw.all as boolean } : {})
		}
	};
}

/**
 * A URL the scraper may be pointed at: absolute, `http:` or `https:`, on the
 * scheme's default port, with no `user:pass@`. Also what each redirect's
 * `Location` is checked against, relative to the URL that sent it. Whether
 * its host may be connected to is the server's question, since only DNS can
 * answer it.
 */
export function parseTarget(raw: unknown, base?: URL): Parsed<URL> {
	if (typeof raw !== 'string' || !raw.trim()) return no('url must be a string');
	if (raw.length > 2048) return no('url is longer than 2048 characters');
	let url: URL;
	try {
		url = base ? new URL(raw, base) : new URL(raw);
	} catch {
		return no('url is not an absolute URL');
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') return no('url must be http: or https:');
	// The URL parser drops a port equal to the scheme's default, so any port
	// left is a non-default one — 8080, or 443 on http:.
	if (url.port !== '') return no('url must use port 80 (http) or 443 (https)');
	if (url.username || url.password) return no('url may not carry credentials');
	if (!url.hostname) return no('url has no host');
	url.hash = '';
	return { ok: true, value: url };
}

/* ---- Reading what came back -------------------------------------------- */

/** Statuses that mean the host is refusing this client. */
export const BLOCKED_STATUSES: ReadonlySet<number> = new Set([401, 403, 429, 503]);

/**
 * Whether a body is a bot challenge or a denial page rather than the
 * document asked for — Cloudflare's "Just a moment…", Akamai's "Access
 * Denied", a CAPTCHA form. Read from the start of the body only: a challenge
 * says what it is in its first few kilobytes, and an article that *mentions*
 * a CAPTCHA further down is not one.
 */
export function isChallenge(contentType: string | undefined, body: string): boolean {
	if (contentType && !/html|xml|text\/plain/i.test(contentType)) return false;
	const head = body.slice(0, 16_384);
	return (
		/<title>\s*Just a moment(?:\.{0,3}|…)\s*<\/title>/i.test(head) ||
		/cf-browser-verification|cf_chl_opt|cf-challenge/i.test(head) ||
		/<title>\s*Attention Required!?\s*\|\s*Cloudflare/i.test(head) ||
		/<title>\s*Access Denied\s*<\/title>/i.test(head) ||
		/You don't have permission to access .* on this server/i.test(head) ||
		/class=["'][^"']*\b(g-recaptcha|h-captcha|cf-turnstile)\b/i.test(head) ||
		/(google\.com\/recaptcha|hcaptcha\.com\/1\/api\.js|challenges\.cloudflare\.com\/turnstile)/i.test(head) ||
		/<title>[^<]*\b(captcha|are you a robot|verify you are human|bot check)\b[^<]*<\/title>/i.test(head)
	);
}

const JSON_PATH = /^[A-Za-z0-9_$-]+(?:\.[A-Za-z0-9_$-]+)*$/;

/**
 * A `json` target's fields: each dotted path read from the parsed body. A
 * string is itself, a number or boolean its text, an object or array its JSON;
 * with `all`, an array's elements each so. A path that reaches nothing, or
 * `null`, is `null` — never `""`.
 */
export function extractJsonFields(body: unknown, fields: Record<string, FieldRule>): Record<string, FieldValue> {
	const out: Record<string, FieldValue> = {};
	for (const [name, rule] of Object.entries(fields)) {
		const value = walk(body, rule.selector.split('.'));
		if (rule.all) {
			const list = Array.isArray(value) ? value.map(asText).filter((v): v is string => v !== undefined) : [];
			out[name] = list.length ? list : null;
		} else {
			out[name] = asText(value) ?? null;
		}
	}
	return out;
}

function walk(value: unknown, path: string[]): unknown {
	let at = value;
	for (const key of path) {
		if (Array.isArray(at) && /^\d+$/.test(key)) at = at[Number(key)];
		else if (isObject(at) && Object.hasOwn(at, key)) at = at[key];
		else return undefined;
	}
	return at;
}

function asText(v: unknown): string | undefined {
	if (v === undefined || v === null) return undefined;
	if (typeof v === 'string') return v;
	if (typeof v === 'number' || typeof v === 'boolean') return String(v);
	return JSON.stringify(v);
}

/* ---- The run ------------------------------------------------------------ */

/** The day a run is filed under: the New York date it started on. */
export function runDate(now: Date): string {
	return easternDate(now);
}

/** Epoch ms a run dated `date` expires: ninety days after that date, UTC midnight. */
export function runExpiry(date: string): number {
	return Date.parse(`${date}T00:00:00Z`) + SCRAPE_RETENTION_DAYS * 86_400_000;
}

/** Each target's share of `RUN_BUDGET_BYTES`. */
export function perTargetBudget(targets: number): number {
	return Math.floor(RUN_BUDGET_BYTES / Math.max(1, targets));
}

function isObject(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}
