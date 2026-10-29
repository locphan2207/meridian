/**
 * GDELT's Global Knowledge Graph, read one 15-minute file at a time.
 *
 * GDELT publishes every article it has processed as a row of a tab-separated
 * file, one file per quarter hour, named by the slot it covers:
 * `gdeltv2/20261029051500.gkg.csv.zip`. The names are deterministic, which is
 * what makes a gap recoverable — the job does not have to have seen a file
 * listed to know it should exist (`planRun` in `newsArchive.ts`).
 *
 * ## The columns, from the GKG 2.1 codebook
 *
 * 27 columns, no header, no quoting (a field never contains a tab, and a `"`
 * is literal — `QUOTE_NONE` in the codebook's own Python). The ones read here,
 * zero-based:
 *
 * | # | Codebook name                 | Holds                                   |
 * | - | ----------------------------- | --------------------------------------- |
 * | 1 | `V2.1DATE`                    | `YYYYMMDDHHMMSS`, when GDELT saw it, UTC |
 * | 3 | `V2SOURCECOMMONNAME`          | the publisher's domain                  |
 * | 4 | `V2DOCUMENTIDENTIFIER`        | the article's URL                       |
 * | 11| `V1PERSONS`                   | `;`-joined, lowercase, de-duplicated    |
 * | 13| `V1ORGANIZATIONS`             | the same, for organisations             |
 * | 26| `V2EXTRASXML`                 | `<PAGE_TITLE>…</PAGE_TITLE>` among others |
 *
 * Column 14, `V2ENHANCEDORGANIZATIONS`, is the same list with a character
 * offset per mention (`Alphabet Inc,1364`). It was checked as the way to tell a
 * headline from a body and it cannot: the offsets index GDELT's extracted body
 * text, which may or may not begin with the headline. Sampled across eight of
 * the 28 October files, of 5,523 mentions of an organisation whose name is in
 * the page title, 586 had an offset inside the title's length. So the
 * headline is read from `PAGE_TITLE` and the body's organisations
 * from the de-duplicated V1 list, and "is it in the headline" is decided by
 * matching the title text itself (`domain/newsTagger.ts`).
 *
 * ## What is kept, and the licence that decides it
 *
 * GDELT's data is free for any use with a citation and a link to
 * gdeltproject.org — the News tab carries both. The headline belongs to its
 * publisher, so what this keeps is what a link needs: the title, the URL, the
 * domain and the time. No article text exists in the file and none is ever
 * fetched; a row opens the publisher's page.
 */

export const SLOT_MS = 15 * 60_000;

/** Columns in a GKG 2.1 row. A row with any other count is malformed. */
export const GKG_COLUMNS = 27;

const COL = { date: 1, domain: 3, url: 4, persons: 11, orgs: 13, extras: 26 } as const;

/** One article as the file describes it, before any tagging. */
export interface GkgArticle {
	/** When GDELT processed it, epoch ms. GDELT carries no publication time. */
	at: number;
	/** The publisher's domain, lowercase: `siliconangle.com`. */
	domain: string;
	url: string;
	/** The page's own title, entities decoded and the site's name trimmed off. */
	title: string;
	/** Organisations GDELT found anywhere in the article, lowercase. */
	orgs: string[];
	/** People GDELT found, lowercase — read only to stop a surname tagging a company. */
	persons: string[];
}

/** `YYYYMMDDHHMMSS` → epoch ms, or `undefined` when it is not one. */
export function gkgTime(stamp: string): number | undefined {
	const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(stamp);
	if (!m) return undefined;
	const [, y, mo, d, h, mi, s] = m.map(Number);
	const at = Date.UTC(y, mo - 1, d, h, mi, s);
	return Number.isFinite(at) ? at : undefined;
}

const ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' ',
	rsquo: '’',
	lsquo: '‘',
	ldquo: '“',
	rdquo: '”',
	ndash: '–',
	mdash: '—',
	hellip: '…'
};

/** GDELT writes titles with numeric entities (`&#x2014;`) and a few named ones. */
function decode(text: string): string {
	return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
		if (body[0] === '#') {
			const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
			return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
		}
		return ENTITIES[body.toLowerCase()] ?? whole;
	});
}

const letters = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * A page title without the site's own name around it.
 *
 * Pages title themselves `Why Celestica Stock Jumped Today | The Motley Fool`
 * and `FinancialContent - Hyatt Hotels (H) Q3 earnings report preview`. The
 * site's name is not part of the headline, and left in it would be matched like
 * any other words — `… Analysis | Morningstar` would tag Morningstar, Inc. So a
 * leading or trailing segment is dropped when its letters and the domain's
 * name contain one another (`themotleyfool` ⊃ `fool`). Only that segment: a
 * separator is also ordinary punctuation inside a headline, and a segment that
 * does not name the site is left alone.
 */
export function trimSiteName(title: string, domain: string): string {
	const root = letters(domain.replace(/^www\./, '').split('.')[0] ?? '');
	if (root.length < 3) return title.trim();

	const names = (seg: string) => {
		const l = letters(seg);
		return l.length >= 3 && (l.includes(root) || root.includes(l));
	};

	let text = title.trim();
	const seps = () => [...text.matchAll(/\s+[|–—-]\s+/g)];

	let found = seps();
	const last = found[found.length - 1];
	if (last?.index !== undefined && names(text.slice(last.index + last[0].length))) {
		text = text.slice(0, last.index);
	}
	found = seps();
	const first = found[0];
	if (first?.index !== undefined && names(text.slice(0, first.index))) {
		text = text.slice(first.index + first[0].length);
	}
	return text.trim();
}

const list = (field: string | undefined) =>
	field ? [...new Set(field.split(';').map((s) => s.trim()).filter(Boolean))] : [];

/**
 * One line of a GKG file, or `null` when it cannot be a usable article.
 *
 * Unusable is: not 27 columns, no parseable date, no http(s) URL, or no title.
 * The last is the common one outside English pages, and an article with no
 * headline has nothing the News tab could print.
 */
export function parseGkgRow(line: string): GkgArticle | null {
	const c = line.split('\t');
	if (c.length !== GKG_COLUMNS) return null;

	const at = gkgTime(c[COL.date]);
	const url = c[COL.url];
	const domain = c[COL.domain].trim().toLowerCase();
	if (at === undefined || !/^https?:\/\//i.test(url) || !domain) return null;

	const raw = /<PAGE_TITLE>([\s\S]*?)<\/PAGE_TITLE>/.exec(c[COL.extras])?.[1];
	const title = raw ? trimSiteName(decode(raw).replace(/\s+/g, ' '), domain) : '';
	if (!title) return null;

	return { at, domain, url, title, orgs: list(c[COL.orgs]), persons: list(c[COL.persons]) };
}

/* ---- Slots --------------------------------------------------------------- */

/** The quarter hour `at` falls in, epoch ms. */
export function slotOf(at: number): number {
	return Math.floor(at / SLOT_MS) * SLOT_MS;
}

/** The slot's name as GDELT writes it: `20261029051500`. */
export function slotKey(slot: number): string {
	return new Date(slotOf(slot)).toISOString().replace(/[-:T]/g, '').slice(0, 12) + '00';
}

/** The slot a GDELT key names, or `undefined` when it does not name one. */
export function slotFromKey(key: string): number | undefined {
	const at = gkgTime(key);
	return at !== undefined && at % SLOT_MS === 0 ? at : undefined;
}

/** The newest slot named in `lastupdate.txt`, or `undefined` if none is. */
export function newestListed(lastupdate: string): number | undefined {
	const m = /\/(\d{14})\.gkg\.csv\.zip/.exec(lastupdate);
	return m ? slotFromKey(m[1]) : undefined;
}

/**
 * How many slots one run reads at most: two hours.
 *
 * Wide enough that a file GDELT lists minutes before it serves it, or a
 * missed scheduler run, is picked up by a later run rather than becoming a
 * hole; narrow enough that a run after a long outage reads two hours, not the
 * outage. `planRun` in `domain/newsArchive.ts` applies it, and records what
 * falls outside it as gaps.
 */
export const CATCH_UP_SLOTS = 8;
