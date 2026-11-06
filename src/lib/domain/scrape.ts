/**
 * The daily scrape: the targets it reads, the documents a run leaves, when a
 * run is due, and how it reads what a host sent back.
 *
 * Every morning at 06:20 New York time the server runs it itself
 * (`server/scrape.ts`, started from `hooks.server.ts` `init`), and
 * `POST /api/ingest/scrape` starts the same run by hand. It fetches every
 * target in `scrape/targets.json` — a list checked into the repository and
 * reviewed like code — and replaces the previous run's documents. Nothing a
 * caller sends chooses a URL: the file is the only place one comes from.
 * Nothing reads a run back yet (the owner's choice, 6 November 2026).
 *
 * It is a polite, honest scraper. It says who it is (`SCRAPE_USER_AGENT`,
 * fixed), obeys robots.txt, and treats a page that refuses it as refused: a
 * 401, 403, 429 or 503, or a page that is a bot challenge rather than the
 * document, is stored as **blocked** and never retried around. Nothing here,
 * or anywhere the scraper calls, imitates a browser — no borrowed User-Agent
 * or header set, no cookie or token dance, no other address to ask from.
 *
 * Pure: the file's validation, a template's expansion, the challenge test,
 * the JSON-path read, the packing of results into parts, and the schedule.
 */

import { easternDate } from './extendedBasis';

export const SCRAPE_USER_AGENT = 'MeridianScraper/1.0 (+https://meridianstock.app)';
/** The product token robots.txt groups are matched against. */
export const SCRAPE_AGENT_TOKEN = 'MeridianScraper';

/* ---- The targets file --------------------------------------------------- */

/**
 * `html` (the default): each field is a CSS `selector`, or a `label` — the
 * text of the table cell after the cell that reads exactly that. `json`: the
 * body is parsed and each `selector` is a dotted path into it
 * (`data.rows.0.price`; `all` reads an array).
 */
export type ScrapeFormat = 'html' | 'json';

export interface FieldRule {
	/** A CSS selector (html) or a dotted path (json). Exactly one of this and `label`. */
	selector?: string;
	/**
	 * html only: the cell after the one whose trimmed text is this. For a
	 * label-then-value table, which CSS cannot address by its label. A value
	 * cell reading `-` or nothing is `null`.
	 */
	label?: string;
	/** html selectors only: the attribute to read instead of the element's text. */
	attr?: string;
	/** Selectors only: every match, rather than the first. */
	all?: boolean;
}

/**
 * `listings` is every common-stock listing the price store holds (the
 * screener's roster, ~5,300 names); a list is those symbols. Either way each
 * symbol's share-class separator is written as `classSeparator` (`BRK/B`
 * becomes `BRK-B` with `-`, which is finviz's spelling).
 */
export type SymbolSet = 'listings' | string[];
export type ClassSeparator = '-' | '.' | '/';

interface TargetBase {
	/** A slug, unique in the file: the documents' key. */
	id: string;
	fields: Record<string, FieldRule>;
	format?: ScrapeFormat;
}

/** One page. */
export interface PageTarget extends TargetBase {
	url: string;
}

/** One page a symbol: `urlTemplate` with `{symbol}` in it, once. */
export interface TemplateTarget extends TargetBase {
	urlTemplate: string;
	symbols: SymbolSet;
	classSeparator: ClassSeparator;
}

export type ScrapeTarget = PageTarget | TemplateTarget;

export const isTemplate = (t: ScrapeTarget): t is TemplateTarget => 'urlTemplate' in t;

/** What one field read: text, every match's text, or nothing. */
export type FieldValue = string | string[] | null;

export interface ScrapeFailure {
	message: string;
	/** Who said no: the host, `robots.txt`, `address`, `scrape`. */
	source: string;
	/** The kind, so a reader can count without parsing prose. */
	kind: 'blocked' | 'robots' | 'refused' | 'not-found' | 'timeout' | 'too-large' | 'failed';
}

/** One page's outcome in a run. Exactly one of `fields` and `error`. */
export interface ScrapeResult {
	/** The target's id. */
	id: string;
	/** For a template target, the symbol as the template was given it. */
	symbol?: string;
	url: string;
	/** Where the last answering redirect landed; absent when nothing answered. */
	finalUrl?: string;
	/** The host's status; absent when it never answered (refused, unreachable, timed out). */
	status?: number;
	/** When the read finished, ISO. */
	fetchedAt: string;
	fields?: Record<string, FieldValue>;
	error?: ScrapeFailure;
}

export const MAX_TARGETS = 100;
export const MAX_FIELDS = 50;
export const MAX_SYMBOLS = 10_000;

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const ATTR_NAME = /^[A-Za-z_:][A-Za-z0-9_:.-]{0,63}$/;
const JSON_PATH = /^[A-Za-z0-9_$-]+(?:\.[A-Za-z0-9_$-]+)*$/;
/** A ticker with at most one class suffix, in any of the three spellings. */
const SYMBOL = /^[A-Z]{1,6}(?:[./-][A-Z]{1,2})?$/;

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

const PAGE_KEYS = ['id', 'url', 'fields', 'format'];
const TEMPLATE_KEYS = ['id', 'urlTemplate', 'symbols', 'classSeparator', 'fields', 'format'];

function parseOne(raw: unknown): Parsed<ScrapeTarget> {
	if (!isObject(raw)) return no('must be an object of { id, url | urlTemplate, fields, ... }');
	if ('url' in raw === 'urlTemplate' in raw) return no('needs exactly one of url and urlTemplate');
	const template = 'urlTemplate' in raw;
	for (const key of Object.keys(raw)) {
		if (!(template ? TEMPLATE_KEYS : PAGE_KEYS).includes(key)) return no(`unknown key "${key}"`);
	}
	if (typeof raw.id !== 'string' || raw.id.length > 64 || !ID.test(raw.id)) {
		return no('id must be a lower-case slug (letters, digits and single hyphens), at most 64 characters');
	}

	let format: ScrapeFormat | undefined;
	if (raw.format !== undefined) {
		if (raw.format !== 'html' && raw.format !== 'json') return no('format must be "html" or "json"');
		format = raw.format;
	}

	if (!isObject(raw.fields)) return no('fields must be an object of { selector | label, attr?, all? }');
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
	const base = { id: raw.id, fields, ...(format ? { format } : {}) };

	if (!template) {
		const url = parseTarget(raw.url);
		if (!url.ok) return no(url.reason);
		return { ok: true, value: { ...base, url: url.value.href } };
	}

	if (typeof raw.urlTemplate !== 'string') return no('urlTemplate must be a string');
	if (raw.urlTemplate.split('{symbol}').length !== 2) return no('urlTemplate must hold {symbol} exactly once');
	if (/[{}]/.test(raw.urlTemplate.replace('{symbol}', ''))) return no('urlTemplate may hold no braces but {symbol}');
	const sample = parseTarget(raw.urlTemplate.replace('{symbol}', 'AAPL'));
	if (!sample.ok) return no(`urlTemplate: ${sample.reason}`);

	let symbols: SymbolSet;
	if (raw.symbols === 'listings') symbols = 'listings';
	else if (Array.isArray(raw.symbols)) {
		if (raw.symbols.length === 0) return no('symbols is empty');
		if (raw.symbols.length > MAX_SYMBOLS) return no(`at most ${MAX_SYMBOLS} symbols`);
		const bad = raw.symbols.find((s) => typeof s !== 'string' || !SYMBOL.test(s));
		if (bad !== undefined) return no(`symbol ${JSON.stringify(bad)} is not a ticker`);
		if (new Set(raw.symbols).size !== raw.symbols.length) return no('symbols repeats a ticker');
		symbols = [...(raw.symbols as string[])];
	} else return no('symbols must be "listings" or a list of tickers');

	const sep = raw.classSeparator ?? '/';
	if (sep !== '-' && sep !== '.' && sep !== '/') return no('classSeparator must be "-", "." or "/"');

	return {
		ok: true,
		value: { ...base, urlTemplate: raw.urlTemplate, symbols, classSeparator: sep }
	};
}

function parseField(name: string, raw: unknown, format: ScrapeFormat): Parsed<FieldRule> {
	const at = `field "${name}"`;
	if (!isObject(raw)) return no(`${at} must be an object of { selector | label, attr?, all? }`);
	for (const key of Object.keys(raw)) {
		if (!['selector', 'label', 'attr', 'all'].includes(key)) return no(`${at}: unknown key "${key}"`);
	}
	if ((raw.selector === undefined) === (raw.label === undefined)) return no(`${at} needs exactly one of selector and label`);

	if (raw.label !== undefined) {
		if (format === 'json') return no(`${at}: label applies to html only`);
		if (typeof raw.label !== 'string' || !raw.label.trim() || raw.label.length > 128) {
			return no(`${at}: label must be a non-empty string of at most 128 characters`);
		}
		if (raw.attr !== undefined || raw.all !== undefined) return no(`${at}: a label takes no attr or all`);
		return { ok: true, value: { label: raw.label.trim() } };
	}

	if (typeof raw.selector !== 'string' || !raw.selector.trim() || raw.selector.length > 512) {
		return no(`${at}: selector must be a non-empty string of at most 512 characters`);
	}
	if (format === 'json' && !JSON_PATH.test(raw.selector)) {
		return no(`${at}: a json selector is a dotted path, like data.rows.0.price`);
	}
	if (raw.attr !== undefined) {
		if (format === 'json') return no(`${at}: attr applies to html only`);
		if (typeof raw.attr !== 'string' || !ATTR_NAME.test(raw.attr)) return no(`${at}: attr must be an attribute name`);
	}
	if (raw.all !== undefined && typeof raw.all !== 'boolean') return no(`${at}: all must be a boolean`);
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

/** `BRK/B` in `sep`'s spelling: `BRK-B` for `-`. */
export function spellSymbol(symbol: string, sep: ClassSeparator): string {
	return symbol.toUpperCase().replace(/[./-]/, sep);
}

/** A template's page for one symbol, the symbol spelled and URL-encoded. */
export function expandTemplate(t: TemplateTarget, symbol: string): string {
	return t.urlTemplate.replace('{symbol}', encodeURIComponent(spellSymbol(symbol, t.classSeparator)));
}

/** A roster's symbols that the file's ticker rule accepts, in order, once each. */
export function listingSymbols(roster: readonly string[]): string[] {
	const out = new Set<string>();
	for (const s of roster) {
		const up = s.trim().toUpperCase();
		if (SYMBOL.test(up)) out.add(up);
	}
	return [...out];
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

/**
 * A `json` target's fields: each dotted path read from the parsed body. A
 * string is itself, a number or boolean its text, an object or array its JSON;
 * with `all`, an array's elements each so. A path that reaches nothing, or
 * `null`, is `null` — never `""`.
 */
export function extractJsonFields(body: unknown, fields: Record<string, FieldRule>): Record<string, FieldValue> {
	const out: Record<string, FieldValue> = {};
	for (const [name, rule] of Object.entries(fields)) {
		const value = walk(body, (rule.selector ?? '').split('.'));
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

/* ---- The documents a run leaves ----------------------------------------- */

/**
 * Only the latest run is kept, overwritten in place (owner, 6 November 2026:
 * "it can replace the old snapshot"). A target's documents are
 *
 * ```
 * scrapeRuns/{id}-latest-0 … -{n}   its results, packed in order, each part
 *                                   dated with the run that wrote it
 * scrapeRuns/{id}-latest            the header, written last
 * ```
 *
 * The shape of `screenColumns`, for the same reason: a part is at most
 * `PART_BYTES` of results, under Firestore's 1 MiB ceiling, so a finviz run
 * over ~5,300 listings is two parts. Parts are written as they fill, so a
 * restart mid-run loses only the results not yet written, and the header goes
 * last, so a reader trusts only parts carrying the header's `startedAt` — a
 * run that died part-way leaves the previous header, whose parts the dead run
 * has partly overwritten, and those overwritten parts are not its. Parts past
 * the new run's count are deleted after the header. No TTL: one overwritten
 * set has nothing to accumulate.
 */
export interface ScrapePart {
	targetId: string;
	part: number;
	/** The run that wrote this part: its New York date and start. */
	runDate: string;
	startedAt: string;
	results: ScrapeResult[];
}

export interface ScrapeHeader {
	targetId: string;
	runDate: string;
	startedAt: string;
	finishedAt: string;
	/** How many parts this run wrote, 0 … parts − 1. */
	parts: number;
	pages: number;
	ok: number;
	blocked: number;
	failed: number;
	/** Why the run stopped before its last page, when it did. */
	stopped?: string;
}

/** The most results one part holds, serialised. Firestore's ceiling is 1 MiB. */
export const PART_BYTES = 900_000;

export const partId = (targetId: string, part: number) => `${targetId}-latest-${part}`;
export const headerId = (targetId: string) => `${targetId}-latest`;

const bytesOf = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).byteLength;

/**
 * Packs results into parts as they arrive. `add` answers a full part to write
 * when the next result would not fit; `flush` answers the last one. A result
 * too large for any part is the caller's to turn into an error first
 * (`fitsAPart`).
 */
export class PartPacker {
	#results: ScrapeResult[] = [];
	#bytes = 2;
	#next = 0;

	constructor(
		readonly targetId: string,
		readonly runDate: string,
		readonly startedAt: string,
		readonly limit = PART_BYTES
	) {}

	/** How many parts have been handed out. */
	get parts(): number {
		return this.#next;
	}

	add(result: ScrapeResult): ScrapePart | undefined {
		const size = bytesOf(result) + 1;
		const full = this.#results.length > 0 && this.#bytes + size > this.limit ? this.#take() : undefined;
		this.#results.push(result);
		this.#bytes += size;
		return full;
	}

	flush(): ScrapePart | undefined {
		return this.#results.length ? this.#take() : undefined;
	}

	#take(): ScrapePart {
		const part: ScrapePart = {
			targetId: this.targetId,
			part: this.#next++,
			runDate: this.runDate,
			startedAt: this.startedAt,
			results: this.#results
		};
		this.#results = [];
		this.#bytes = 2;
		return part;
	}
}

/** Whether one result fits a part on its own, with room for the part's own keys. */
export function fitsAPart(result: ScrapeResult, limit = PART_BYTES): boolean {
	return bytesOf(result) <= limit - 1_000;
}

/** Blocked pages in a row on one target before its run stops asking. */
export const BLOCK_STREAK_LIMIT = 20;

/* ---- When a run is due --------------------------------------------------- */

/** The run's daily time, New York wall clock, in minutes after midnight. */
export const RUN_AT_MINUTES = 6 * 60 + 20;

/** New York's date and wall-clock minutes for an instant. */
export function newYorkClock(now: Date): { date: string; minutes: number } {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: 'America/New_York',
		hourCycle: 'h23',
		hour: '2-digit',
		minute: '2-digit'
	}).formatToParts(now);
	const part = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
	return { date: easternDate(now), minutes: part('hour') * 60 + part('minute') };
}

/**
 * Whether a run is due at `now`: it is 06:20 or later in New York, and the
 * last run's date — the oldest of the targets' headers, or none — is before
 * today's New York date. The same test is the daily run and the catch-up
 * after a restart: a server that was down at 06:20 runs as soon as it is up.
 * New York's own clock decides, so the changeover to and from daylight
 * saving moves nothing: 06:20 is 06:20 local on either side of it.
 */
export function runDue(now: Date, lastRunDate: string | undefined): boolean {
	const { date, minutes } = newYorkClock(now);
	if (minutes < RUN_AT_MINUTES) return false;
	return lastRunDate === undefined || lastRunDate < date;
}

/** The day a run is filed under: the New York date it started on. */
export function runDate(now: Date): string {
	return easternDate(now);
}

function isObject(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}
