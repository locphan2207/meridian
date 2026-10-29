/**
 * Which listed companies a GDELT article is about, from its headline and the
 * organisations GDELT found in its body.
 *
 * GDELT does not know what a ticker is. It reads an article and writes the
 * organisations it recognised — `trian fund management;wendy;wendy co` — and
 * everything here exists to turn that, and the page's title, into companies
 * without inventing a connection the article does not make. The examples
 * below are rows of 28 October 2026, kept in `fixtures/news/` and tested.
 *
 * ## Two tiers
 *
 * - **about** — the company is named in the headline: "Wendy's Shares Jump On
 *   $1.4 Bln Takeover Offer From Trian Group" (RTTNews) is about WEN.
 * - **mentions** — GDELT found the company in the body and the headline does
 *   not name it: "Here are the major earnings after the close Wednesday"
 *   (Seeking Alpha) mentions Ford and Microsoft.
 *
 * The tier is stored on every item. The News tab shows both — the owner's
 * call: an article that mentions a company is that company's news.
 *
 * ## The matching rules, in order
 *
 * Names are matched **exactly, never as substrings**: normalised (`normName`
 * — case, punctuation, accents, `&`, and the legal forms `Inc`, `Corp`, `Ltd`,
 * `plc`, `The` and their kin) and compared whole, longest first. "Amazon Labor
 * Union" is `amazon labor union`, which is no company.
 *
 * 1. **An explicit ticker is an answer.** `(NASDAQ: NVDA)` and `(GEHC:NASDAQ)`
 *    in a headline name the listing outright, and the exchange's name in them
 *    is then not read as Nasdaq, Inc.
 * 2. **A one-word name needs GDELT to agree.** "Pearson" or "Celestica" in a
 *    headline is tagged only when GDELT's own entity extraction found that
 *    organisation in the article. A name of two words or more — "Baker
 *    Hughes", "Dollar General" — is specific enough alone. This is the strict
 *    form, and the owner's choice (October 2026): it misses "Dropbox Drops the
 *    Layoffs Hammer", whose row lists only Google, rather than admit "Nov. 5"
 *    as NOV Inc. GDELT's extraction is trusted over our guess.
 * 3. **A name inside someone else's name is not the company.** When GDELT
 *    found a person or organisation whose name contains the match and is not
 *    the company — "Allison Pearson" — the match is dropped.
 * 4. **A one-word name in lower case is the word**: "shell companies".
 * 5. **Common words need context** (`AMBIGUOUS`). "Apple", "Target", "Visa"
 *    are words before they are companies. Alone, such a word is tagged only
 *    with GDELT's agreement *and* a headline that reads as company news — a
 *    business word, or one of the company's own products or people. Some are
 *    never tagged from the bare word: "Nasdaq" in a headline is the index.
 *
 * ## Companies, not tickers
 *
 * A company is every listing under one SEC filer, so GOOGL and GOOG are one
 * company with one id (`companyIdOf`) and one stored document. Where the SEC
 * map has no row, listings whose names normalise alike are grouped instead.
 *
 * ## A port, so it can be replaced
 *
 * `NewsTagger` is the seam. These rules are one driver; a model that reads
 * the headline could be another. Every stored item records the tagger's
 * `name@version`, so the archive can be re-tagged when either changes rather
 * than silently mixing two judgements.
 */

import type { GkgArticle } from './gkg';

export type NewsTier = 'about' | 'mentions';

/** One company an article was tagged with. */
export interface NewsTag {
	/** The company's id — see `companyIdOf`. */
	companyId: string;
	/** Every listed share class, terminal spelling (`BRK.B`), sorted. */
	symbols: string[];
	tier: NewsTier;
}

export interface NewsTagger {
	readonly name: string;
	/** Bumped whenever the rules change what a given article would be tagged. */
	readonly version: number;
	tag(article: Pick<GkgArticle, 'title' | 'orgs' | 'persons'>): NewsTag[];
}

/** A listing the index is built from: Nasdaq's name, and the SEC's if it has one. */
export interface Listing {
	/** Nasdaq's spelling is accepted (`BRK/B`) and stored as the terminal's (`BRK.B`). */
	symbol: string;
	name: string;
	/** The SEC filer, which is what joins share classes into one company. */
	cik?: number;
	/** The SEC's name for the filer, a second spelling to match. */
	title?: string;
}

/* ---- Normalising -------------------------------------------------------- */

/**
 * Words that say what kind of legal entity, or what kind of security, and
 * never which company. Dropped wherever they appear.
 */
const LEGAL = new Set([
	'the',
	'inc',
	'incorporated',
	'corp',
	'corporation',
	'co',
	'cos',
	'company',
	'companies',
	'ltd',
	'limited',
	'plc',
	'llc',
	'lp',
	'sa',
	'nv',
	'ag',
	'se',
	'spa',
	'asa',
	'ab',
	'oyj',
	'com',
	'holding',
	'holdings',
	'group'
]);

/**
 * Words a company's name ends with that its headlines usually leave off:
 * "Marvell Technology" is "Marvell", "Lennox International" is "Lennox". The
 * shorter form is indexed as well as the full one — and, being one word, is
 * only ever tagged with GDELT's agreement (rule 2).
 */
const DESCRIPTORS = new Set([
	'technology',
	'technologies',
	'international',
	'industries',
	'enterprises',
	'systems',
	'solutions',
	'brands',
	'entertainment',
	'communications',
	'networks',
	'therapeutics',
	'pharmaceuticals',
	'biosciences',
	'worldwide'
]);

/** A name without its trailing descriptors, or `undefined` if that leaves nothing. */
function shortForm(name: string): string | undefined {
	const w = name.split(' ');
	let end = w.length;
	while (end > 1 && DESCRIPTORS.has(w[end - 1])) end--;
	return end < w.length ? w.slice(0, end).join(' ') : undefined;
}

/** Where a Nasdaq name stops naming the company and starts naming the security. */
const SECURITY = /\b(class [a-z]\b|common stock|ordinary shares?|american depositary|depositary|ads\b|adr\b|units?\b|warrants?\b|series [a-z0-9]+\b|sponsored)/i;

function split(text: string, lower: boolean): string[] {
	const folded = text.normalize('NFKD').replace(/\p{M}/gu, '');
	return (lower ? folded.toLowerCase() : folded)
		.replace(/['’]s\b/gi, '')
		.replace(/&/g, ' and ')
		.replace(/[^A-Za-z0-9]+/g, ' ')
		.split(' ')
		.filter(Boolean);
}

/** Lowercase words, `&` spelled out, possessives and accents gone. */
export function words(text: string): string[] {
	return split(text, true);
}

/**
 * A name reduced to what identifies it: `Apple Inc.` → `apple`,
 * `JPMorgan Chase & Co.` → `jpmorgan chase and`… → `jpmorgan chase`.
 *
 * A trailing `and` is what a dropped `& Co.` leaves, and goes with it.
 */
export function normName(name: string): string {
	const cut = name.split(SECURITY)[0] ?? name;
	const kept = words(cut).filter((w) => !LEGAL.has(w));
	while (kept.length && kept[kept.length - 1] === 'and') kept.pop();
	while (kept.length && kept[0] === 'and') kept.shift();
	return kept.join(' ');
}

/** `BRK/B`, `BRK-B` → `BRK.B`, the drawer's spelling. */
export function terminalSymbol(symbol: string): string {
	return symbol.trim().toUpperCase().replace(/[/-]/g, '.');
}

/* ---- The reviewed tables ------------------------------------------------ */

/**
 * Short forms GDELT and headlines use that no filing name contains.
 *
 * Each maps to a symbol the company already lists under; the index resolves it
 * to the whole company, so `google` reaches GOOG as well as GOOGL. Only forms
 * that mean the listed company and nothing else belong here — `youtube` and
 * `instagram` are products with news of their own, not the parent.
 */
export const ALIASES: Readonly<Record<string, string>> = {
	google: 'GOOGL',
	ford: 'F',
	alphabet: 'GOOGL',
	facebook: 'META',
	'meta platforms': 'META',
	aws: 'AMZN',
	'amazon web services': 'AMZN',
	'amazon com': 'AMZN',
	tsmc: 'TSM',
	amd: 'AMD',
	ibm: 'IBM',
	exxon: 'XOM',
	exxonmobil: 'XOM',
	disney: 'DIS',
	goldman: 'GS',
	citi: 'C',
	jpmorgan: 'JPM',
	'jp morgan': 'JPM',
	'j p morgan': 'JPM',
	'bank of america': 'BAC',
	bofa: 'BAC',
	berkshire: 'BRK.B',
	'eli lilly': 'LLY',
	lilly: 'LLY',
	'johnson and johnson': 'JNJ',
	'j and j': 'JNJ',
	'procter and gamble': 'PG',
	'p and g': 'PG',
	'coca cola': 'KO',
	'mcdonald': 'MCD',
	'walmart': 'WMT',
	unitedhealth: 'UNH',
	'at and t': 'T',
	verizon: 'VZ',
	'ge aerospace': 'GE',
	'ge vernova': 'GEV',
	'ge healthcare': 'GEHC',
	'general electric': 'GE',
	'american airlines': 'AAL',
	'united airlines': 'UAL',
	'delta air lines': 'DAL',
	'southwest airlines': 'LUV'
};

/**
 * One-word names that are ordinary words, and what it takes to read them as
 * the company.
 *
 * Built from data, then read by hand: every one-word name in the index that
 * appeared *lower-case* somewhere in a day of GDELT headlines (28 October
 * 2026, 120,123 titles) — "people" 584 times, "target" 197, "visa" 56,
 * "apple" 6 — plus the few whose capitalised use is mostly not the company
 * ("Ford" is as often Harrison or Doug as the automaker).
 *
 * `cue`: the bare word is tagged when GDELT agrees *and* the headline carries
 * one of `BUSINESS` or one of the company's own words listed with it.
 *
 * `never`: the bare word is never read as the company. The company is still
 * tagged by a fuller form ("Nasdaq Inc.", "Post Holdings") or its ticker.
 */
const NEVER = { kind: 'never' } as const;

export const AMBIGUOUS: Readonly<Record<string, { kind: 'never' } | { kind: 'cue'; own: string[] }>> = {
	// Words first, companies second: tagged with agreement and context.
	apple: { kind: 'cue', own: ['iphone', 'ipad', 'mac', 'macbook', 'ios', 'app store', 'tim cook', 'vision pro', 'airpods', 'siri'] },
	amazon: { kind: 'cue', own: ['aws', 'prime', 'alexa', 'bezos', 'jassy', 'kuiper', 'leo', 'whole foods'] },
	meta: { kind: 'cue', own: ['facebook', 'instagram', 'whatsapp', 'zuckerberg', 'llama', 'threads', 'muse'] },
	ford: { kind: 'cue', own: ['f 150', 'mustang', 'farley', 'automaker', 'ev', 'evs', 'recall'] },
	target: { kind: 'cue', own: ['retailer', 'stores', 'shoppers'] },
	visa: { kind: 'cue', own: ['payments', 'card', 'cards', 'mastercard'] },
	gap: { kind: 'cue', own: ['old navy', 'banana republic', 'athleta', 'retailer'] },
	shell: { kind: 'cue', own: ['oil', 'gas', 'lng', 'refinery', 'energy'] },
	block: { kind: 'cue', own: ['square', 'cash app', 'dorsey', 'afterpay'] },
	snap: { kind: 'cue', own: ['snapchat', 'spiegel'] },
	sea: { kind: 'cue', own: ['shopee', 'garena', 'monee'] },
	arm: { kind: 'cue', own: ['chip', 'chips', 'chipmaker', 'softbank', 'haas'] },
	trip: { kind: 'cue', own: ['ctrip', 'travel', 'booking'] },
	match: { kind: 'cue', own: ['tinder', 'hinge', 'dating'] },
	carnival: { kind: 'cue', own: ['cruise', 'cruises', 'cruise line'] },
	booking: { kind: 'cue', own: ['priceline', 'travel', 'hotels'] },
	strategy: { kind: 'cue', own: ['bitcoin', 'saylor', 'btc'] },
	southern: { kind: 'cue', own: ['utility', 'georgia power', 'nuclear'] },
	progressive: { kind: 'cue', own: ['insurer', 'insurance'] },
	travelers: { kind: 'cue', own: ['insurer', 'insurance'] },
	frontier: { kind: 'cue', own: ['airline', 'airlines', 'flights'] },
	crown: { kind: 'cue', own: ['cans', 'packaging'] },
	ball: { kind: 'cue', own: ['cans', 'packaging'] },
	intel: { kind: 'cue', own: ['chip', 'chips', 'chipmaker', 'foundry', 'xeon', 'core ultra', 'lip bu tan', 'fab'] },
	oracle: { kind: 'cue', own: ['oci', 'cloud', 'ellison', 'database', 'tiktok'] },
	fox: { kind: 'cue', own: ['fox news', 'murdoch', 'tubi'] },
	root: { kind: 'cue', own: ['insurer', 'insurance'] },
	rocket: { kind: 'cue', own: ['mortgage', 'redfin', 'mr cooper'] },
	upstart: { kind: 'cue', own: ['lender', 'lending', 'loans'] },
	lemonade: { kind: 'cue', own: ['insurer', 'insurance'] },
	toast: { kind: 'cue', own: ['restaurants', 'restaurant', 'payments'] },
	affirm: { kind: 'cue', own: ['bnpl', 'buy now pay later', 'lender'] },
	chewy: { kind: 'cue', own: ['pet', 'pets'] },
	tapestry: { kind: 'cue', own: ['coach', 'kate spade', 'capri'] },
	figs: { kind: 'cue', own: ['scrubs', 'apparel'] },
	charter: { kind: 'cue', own: ['cable', 'spectrum', 'broadband'] },
	mosaic: { kind: 'cue', own: ['fertilizer', 'potash'] },
	// Too common to read as the company at all. "Nasdaq" is the index, "Dow"
	// the average, "News" a word; each is still tagged by a fuller form or ticker.
	nasdaq: NEVER, dow: NEVER, news: NEVER, people: NEVER, star: NEVER, city: NEVER,
	bill: NEVER, icon: NEVER, post: NEVER, team: NEVER, here: NEVER, hub: NEVER, gold: NEVER,
	coffee: NEVER, founder: NEVER, popular: NEVER, eastern: NEVER, alarm: NEVER, box: NEVER,
	joint: NEVER, cars: NEVER, citizens: NEVER, fossil: NEVER, waters: NEVER, freedom: NEVER,
	sound: NEVER, highway: NEVER, fold: NEVER, troops: NEVER, strive: NEVER, employers: NEVER,
	outdoor: NEVER, happen: NEVER, pool: NEVER, honest: NEVER, intelligent: NEVER,
	genius: NEVER, quantum: NEVER, bullish: NEVER, pattern: NEVER, reliance: NEVER,
	wise: NEVER, commerce: NEVER, grab: NEVER, ten: NEVER, cheer: NEVER, eve: NEVER,
	fluent: NEVER, enhanced: NEVER, aware: NEVER, crane: NEVER, stem: NEVER, cadre: NEVER,
	flex: NEVER, inter: NEVER, repay: NEVER, stride: NEVER, porch: NEVER, innovate: NEVER,
	click: NEVER, nip: NEVER, navigator: NEVER, snail: NEVER, universal: NEVER, buckle: NEVER,
	gravity: NEVER, bandwidth: NEVER, lion: NEVER, interface: NEVER, decent: NEVER,
	nice: NEVER, allot: NEVER,
	next: NEVER, power: NEVER, turn: NEVER, service: NEVER, air: NEVER, research: NEVER,
	summit: NEVER, digital: NEVER, gain: NEVER, restaurant: NEVER, fate: NEVER,
	milestone: NEVER, outlook: NEVER, forward: NEVER, figure: NEVER, inspired: NEVER,
	driven: NEVER, silence: NEVER, design: NEVER, distribution: NEVER, rush: NEVER,
	century: NEVER, northern: NEVER, reading: NEVER, alliance: NEVER, mind: NEVER,
	versus: NEVER, priority: NEVER, extreme: NEVER, ribbon: NEVER, solid: NEVER,
	lifetime: NEVER, advantage: NEVER, assembly: NEVER, flexible: NEVER, universe: NEVER,
	designer: NEVER, structure: NEVER, shuttle: NEVER, freight: NEVER, castle: NEVER,
	insight: NEVER, jazz: NEVER, minerals: NEVER, wrap: NEVER, perspective: NEVER,
	alpha: NEVER, maze: NEVER, spectrum: NEVER, caring: NEVER, united: NEVER,
	frontline: NEVER
};

/**
 * Words that make a headline read as news about a company.
 *
 * The cue for an ambiguous name, and deliberately the vocabulary of a
 * business desk — results, deals, people, the stock — rather than anything a
 * headline about fruit or a shooting target would use.
 */
export const BUSINESS = new Set([
	'shares',
	'stock',
	'stocks',
	'earnings',
	'revenue',
	'revenues',
	'profit',
	'profits',
	'sales',
	'quarter',
	'quarterly',
	'q1',
	'q2',
	'q3',
	'q4',
	'results',
	'ceo',
	'cfo',
	'chief',
	'executive',
	'executives',
	'investors',
	'investor',
	'analyst',
	'analysts',
	'upgrade',
	'downgrade',
	'dividend',
	'buyback',
	'acquire',
	'acquires',
	'acquisition',
	'deal',
	'merger',
	'layoffs',
	'employees',
	'workers',
	'workforce',
	'lawsuit',
	'sues',
	'sued',
	'antitrust',
	'ftc',
	'doj',
	'regulators',
	'ipo',
	'valuation',
	'guidance',
	'outlook',
	'forecast',
	'billion',
	'million',
	'market',
	'wall'
]);

/* ---- The index ---------------------------------------------------------- */

/** One company: every share class under one filer. */
export interface Company {
	/** See `companyIdOf`. */
	id: string;
	/** As Nasdaq names its primary listing, without the security's description. */
	name: string;
	/** Terminal spelling, sorted. */
	symbols: string[];
}

/**
 * A company's id: the SEC's CIK, zero-padded to ten digits as EDGAR writes
 * it (`0001652044` for Alphabet), or `T-` and the primary ticker where the SEC
 * has no row.
 *
 * The CIK because it is the filer key the index already joins share classes
 * by, so GOOGL and GOOG are one id and one stored document. The fallback is
 * for the handful of listings the SEC does not carry — on 29 October 2026, 7
 * of 5,716, six of them banks that report to their bank regulator instead
 * (TowneBank, First Bank, Hingham Institution for Savings).
 */
export function companyIdOf(cik: number | undefined, symbols: readonly string[]): string {
	return cik !== undefined ? String(cik).padStart(10, '0') : `T-${primaryOf(symbols)}`;
}

/**
 * The primary listing of a group: the shortest symbol, ties broken
 * alphabetically, compared without separators.
 *
 * Chosen to be stable rather than meaningful. A rule on market cap would move
 * a `T-` id — and orphan the company's stored document — whenever two classes
 * swapped places.
 */
export function primaryOf(symbols: readonly string[]): string {
	const bare = (s: string) => s.replace(/[./-]/g, '');
	return [...symbols].sort((a, b) => bare(a).length - bare(b).length || (bare(a) < bare(b) ? -1 : 1))[0] ?? '';
}

/** A Nasdaq name without the security it describes: `Alphabet Inc.`. */
function displayName(name: string): string {
	return (name.split(SECURITY)[0] ?? name).replace(/[\s,;:-]+$/, '').trim() || name.trim();
}

export interface NameIndex {
	/** Normalised name → company. */
	readonly names: ReadonlyMap<string, Company>;
	/** Terminal spelling, and the separator-less one, → company. */
	readonly tickers: ReadonlyMap<string, Company>;
	/** The longest name in words, so matching knows how far to look. */
	readonly longest: number;
}

/**
 * Every listed company under every name it is known by.
 *
 * A name two companies share — two filers that normalise alike — belongs to
 * neither and is dropped: tagging both would be a guess presented twice.
 */
export function buildNameIndex(listings: readonly Listing[], aliases: Readonly<Record<string, string>> = ALIASES): NameIndex {
	const groups = new Map<string, { cik?: number; symbols: Map<string, string>; names: Set<string> }>();

	for (const l of listings) {
		const symbol = terminalSymbol(l.symbol);
		const primary = normName(l.name);
		if (!symbol || !primary) continue;
		const key = l.cik !== undefined ? `cik:${l.cik}` : `name:${primary}`;
		const g = groups.get(key) ?? { cik: l.cik, symbols: new Map(), names: new Set() };
		g.symbols.set(symbol, l.name);
		for (const n of [primary, l.title ? normName(l.title) : '']) {
			if (!n) continue;
			g.names.add(n);
			const short = shortForm(n);
			if (short) g.names.add(short);
		}
		groups.set(key, g);
	}

	const names = new Map<string, Company>();
	const shared = new Set<string>();
	const tickers = new Map<string, Company>();

	for (const g of groups.values()) {
		const symbols = [...g.symbols.keys()].sort();
		const primary = primaryOf(symbols);
		const company: Company = {
			id: companyIdOf(g.cik, symbols),
			name: displayName(g.symbols.get(primary) ?? ''),
			symbols
		};
		for (const s of company.symbols) {
			tickers.set(s, company);
			tickers.set(s.replace(/\./g, ''), company);
		}
		for (const n of g.names) {
			// Two letters is an abbreviation, not a name — "GE" and "HP" mean too
			// many things to be matched as words.
			if (n.length < 3) continue;
			if (names.has(n) && names.get(n) !== company) shared.add(n);
			else names.set(n, company);
		}
	}
	for (const n of shared) names.delete(n);

	for (const [alias, symbol] of Object.entries(aliases)) {
		const company = tickers.get(terminalSymbol(symbol));
		if (company && !names.has(alias)) names.set(alias, company);
	}

	let longest = 1;
	for (const n of names.keys()) longest = Math.max(longest, n.split(' ').length);

	return { names, tickers, longest };
}

/**
 * The company a ticker belongs to, in any spelling (`BRK.B`, `BRK/B`,
 * `BRK-B`), or `undefined` for one the index does not list — never a guess.
 *
 * This is the whole of the News tab's lookup: ticker → company → one stored
 * document.
 */
export function companyOf(index: NameIndex, symbol: string): Company | undefined {
	const s = terminalSymbol(symbol);
	return index.tickers.get(s) ?? index.tickers.get(s.replace(/\./g, ''));
}

/**
 * The company a name means, normalised exactly as a headline is — "Alphabet",
 * "Alphabet Inc." and "Google" all reach Alphabet. No route asks this yet; it
 * is here so one added later uses the same index rather than a second mapping.
 */
export function companyNamed(index: NameIndex, name: string): Company | undefined {
	const n = normName(name);
	return n ? index.names.get(n) : undefined;
}

/* ---- Tagging ------------------------------------------------------------ */

const EXCHANGE = '(?:NASDAQ|NYSE|NYSEARCA|NYSEAMERICAN|NYSE AMERICAN|AMEX|CBOE|BATS)';
const TICKER = '([A-Z]{1,5}(?:[./][A-Z])?)';
/** `NASDAQ: NVDA`, `NYSE:GS` and Seeking Alpha's `(BKR:NASDAQ)`. */
const EXPLICIT = new RegExp(`\\b${EXCHANGE}\\s*:\\s*${TICKER}\\b|\\(${TICKER}\\s*:\\s*${EXCHANGE}\\)`, 'g');

interface Match {
	company: Company;
	/** Word positions in the headline, end exclusive. */
	from: number;
	to: number;
	/** The normalised name it matched. */
	name: string;
}

/** Where `needle` occurs as a run of words in `hay`. */
function occurrences(hay: string[], needle: string[]): number[] {
	const out: number[] = [];
	outer: for (let i = 0; i + needle.length <= hay.length; i++) {
		for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
		out.push(i);
	}
	return out;
}

/** Longest-first, non-overlapping name matches over the headline's words. */
function nameMatches(index: NameIndex, tokens: string[]): Match[] {
	const out: Match[] = [];
	const taken = new Array<boolean>(tokens.length).fill(false);
	const span = Math.min(index.longest + 3, tokens.length);

	for (let n = span; n >= 1; n--) {
		for (let i = 0; i + n <= tokens.length; i++) {
			if (taken.slice(i, i + n).some(Boolean)) continue;
			// A run that starts on a legal word is the shorter run's match,
			// found later; matching it here would claim words like "the". One
			// that starts or ends on "and" is two names, or a name and a word:
			// "News & Analysis" is not News Corp.
			if (LEGAL.has(tokens[i]) && n > 1) continue;
			if (tokens[i] === 'and' || tokens[i + n - 1] === 'and') continue;
			const name = normName(tokens.slice(i, i + n).join(' '));
			const company = name ? index.names.get(name) : undefined;
			if (!company) continue;
			out.push({ company, from: i, to: i + n, name });
			for (let k = i; k < i + n; k++) taken[k] = true;
		}
	}
	return out;
}

/**
 * The companies GDELT's organisation list names, keyed to how bare the name was.
 *
 * An organisation whose words are all inside a person GDELT also found is
 * that person misread: the Guardian's "Allison Pearson said to be negotiating
 * exit from Daily Telegraph" lists `pearson` among its organisations and
 * `allison pearson` among its people, and is not Pearson plc's news.
 */
function bodyCompanies(index: NameIndex, orgs: readonly string[], persons: readonly string[]): Map<Company, boolean> {
	const out = new Map<Company, boolean>();
	const people = persons.map(words).filter((p) => p.length > 1);
	for (const org of orgs) {
		const name = normName(org);
		const company = name ? index.names.get(name) : undefined;
		if (!company) continue;
		const w = words(org);
		if (people.some((p) => p.length > w.length && occurrences(p, w).length)) continue;
		const bare = Object.hasOwn(AMBIGUOUS, name) && words(org).join(' ') === name;
		if (bare && AMBIGUOUS[name].kind === 'never') continue;
		// "Unambiguous" wins: one `apple inc` makes the company plainly present.
		out.set(company, (out.get(company) ?? true) && bare);
	}
	return out;
}

/** Whether the headline reads as company news for an ambiguous name. */
function cued(name: string, tokens: string[]): boolean {
	const entry = AMBIGUOUS[name];
	if (!entry || entry.kind !== 'cue') return false;
	if (tokens.some((t) => BUSINESS.has(t))) return true;
	const text = ` ${tokens.join(' ')} `;
	return (entry.own ?? []).some((w) => text.includes(` ${w} `));
}

export const RULES_TAGGER_VERSION = 1;

export function rulesTagger(index: NameIndex): NewsTagger {
	return {
		name: 'rules',
		version: RULES_TAGGER_VERSION,

		tag(article) {
			const found = new Map<Company, NewsTier>();

			// Rule 1: an explicit listing, then the headline without it, so the
			// exchange's name is not read as a company.
			let title = article.title;
			for (const m of article.title.matchAll(EXPLICIT)) {
				const symbol = m[1] ?? m[2];
				const company = symbol ? index.tickers.get(terminalSymbol(symbol)) : undefined;
				if (company) found.set(company, 'about');
			}
			title = title.replace(EXPLICIT, ' ');

			const tokens = words(title);
			const cased = split(title, false);
			// A headline in capitals says nothing about which words are names.
			const shouting = title === title.toUpperCase();
			const body = bodyCompanies(index, article.orgs, article.persons);
			const others = [...article.persons, ...article.orgs].map(words).filter((w) => w.length > 1);

			for (const m of nameMatches(index, tokens)) {
				const bare = Object.hasOwn(AMBIGUOUS, m.name) && tokens.slice(m.from, m.to).join(' ') === m.name;

				// Rule 5, the strict half; then rule 4, a one-word name written in
				// lower case ("shell companies", "power") is the word.
				if (bare && AMBIGUOUS[m.name].kind === 'never') continue;
				const single = m.name.split(' ').length === 1;
				if ((bare || single) && !shouting && !/^[A-Z0-9]/.test(cased[m.from] ?? '')) continue;

				// Rule 3: inside a longer entity that is somebody else.
				const inside = others.some((entity) => {
					if (entity.length <= m.to - m.from) return false;
					if (index.names.get(normName(entity.join(' '))) === m.company) return false;
					return occurrences(tokens, entity).some((at) => at <= m.from && at + entity.length >= m.to);
				});
				if (inside) continue;

				// Rule 2: one word needs GDELT to have found the organisation.
				if ((single || bare) && !body.has(m.company)) continue;

				// Rule 5, the contextual half.
				if (bare && !cued(m.name, tokens)) continue;

				found.set(m.company, 'about');
			}

			// The body: every company GDELT found that the headline did not name,
			// unless the only evidence is a bare common word.
			for (const [company, bare] of body) {
				if (!found.has(company) && !bare) found.set(company, 'mentions');
			}

			return [...found].map(([company, tier]) => ({ companyId: company.id, symbols: company.symbols, tier }));
		}
	};
}
