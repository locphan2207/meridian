/**
 * What each page is called — in a browser tab, and in a link's unfurl.
 *
 * One table for two audiences (#423, #424). The tab's title is set in the
 * browser by each route's `<svelte:head>`; the unfurl is the page shell the
 * server sends, because the app is `ssr = false` and a crawler (X, Slack,
 * Discord, iMessage) never runs the bundle, so nothing a component puts in
 * `<svelte:head>` reaches it. `src/app.html` carries the site-wide tags and
 * `hooks.server.ts` rewrites them per route from the path alone (`headFor`,
 * `rewriteHead`). Both read the words here, so a tab and an unfurl cannot
 * word one page two ways.
 *
 * Every title ends `· Meridian`: "Meridian" alone is also a bank, an energy
 * company and a fund, and a tab that says only that does not say what it is.
 *
 * ## The terminal's tab follows the headline
 *
 * `NVDA 122.55 +2.79% · Meridian`: the price and move the header shows, from
 * the same snapshot (`quoteOf`), in the header's own formatters — a true minus,
 * two places. While the price is pending, or the move is absent, it is the
 * symbol alone; never a dash in a tab. The headline is the regular session's
 * at every hour, so neither is the extended or overnight print.
 *
 * ## The unfurl is words only
 *
 * The server's per-route tags come from the path and what it already holds in
 * memory — a company's name where the roster is held (`nasdaq.heldName`), the
 * symbol alone where it is not. No upstream read and no await: a crawler's
 * request must never wait on, or spend, Nasdaq. No price is in an unfurl, since
 * a crawler caches the card for days and the figure would be a stale one
 * under a fresh-looking title. A malformed symbol or an unknown path gets the
 * site-wide tags.
 */

import { pctOr, numOr } from './format';
import { SYMBOL } from './account';

export const SITE_NAME = 'Meridian';

/** Production's origin. An unfurl's URLs are absolute, and only this one is the site. */
export const SITE_URL = 'https://meridianstock.app';

/** The root's and every untitled page's title. */
export const SITE_TITLE = 'Meridian — the stock terminal that tells you what it thinks';

export const SITE_DESCRIPTION =
	'Meridian is a free stock terminal that reads eleven checks on a name into one sentence, beside the S&P 500 map, a screener over every listing and the option chain.';

/** The brand card, drawn by `scripts/brand-images.mjs` from `/dev/brand/og`. */
export const OG_IMAGE = {
	path: '/og.png',
	width: 1200,
	height: 630,
	alt: 'The Meridian mark and wordmark over the line “A terminal that tells you what it thinks.”'
} as const;

/** `Screener` → `Screener · Meridian`. */
export const titled = (...parts: string[]): string => [...parts, SITE_NAME].join(' · ');

/** The views with a fixed name, by their first path segment. */
const VIEWS = {
	map: {
		name: 'S&P 500 map',
		description:
			'The S&P 500 by sector, each company sized by its weight in the index and coloured by its last session’s move.'
	},
	screener: {
		name: 'Screener',
		description:
			'Every US-listed common stock, filtered and sorted on price, move, market cap, P/E, yield, beta, RSI and analyst consensus.'
	},
	macro: {
		name: 'Macro',
		description:
			'The Federal Reserve’s meeting schedule and target range, the Committee’s median path, the economic releases and the Treasury curve.'
	},
	politicians: {
		name: 'Congress',
		description: 'Stock trades filed by members of the House, by filing date, and each member’s latest annual holdings.'
	}
} as const;

export type View = keyof typeof VIEWS;

/** A fixed view's tab title. */
export const viewTitle = (view: View): string => titled(VIEWS[view].name);

/**
 * The terminal's tab: the symbol, then the headline's price and move when both
 * are there. No symbol yet (a bare `/terminal` waiting on the account's list)
 * is the site's title.
 */
export function terminalTitle(symbol: string, px?: number, pct?: number): string {
	if (!symbol) return SITE_TITLE;
	if (px === undefined || pct === undefined || !Number.isFinite(px) || !Number.isFinite(pct)) return titled(symbol);
	return titled(`${symbol} ${numOr(px)} ${pctOr(pct)}`);
}

/** A member's page: their name once the page has it, else the feed's title. */
export const memberTitle = (name?: string): string =>
	name?.trim() ? titled(name.trim(), VIEWS.politicians.name) : viewTitle('politicians');

/* ---- The unfurl --------------------------------------------------------- */

export interface HeadTags {
	title: string;
	description: string;
	/** Absolute. */
	url: string;
}

export const SITE_HEAD: HeadTags = { title: SITE_TITLE, description: SITE_DESCRIPTION, url: `${SITE_URL}/` };

/**
 * The tags for a path. `nameOf` answers a symbol's company name where the
 * server holds one, synchronously; anything it cannot answer is the symbol
 * alone. `/terminal/NVDA/earnings` and `/signals` are the share cards' links
 * and open the same terminal, so they unfurl as it does, at their own URL.
 */
export function headFor(pathname: string, nameOf: (symbol: string) => string | undefined = () => undefined): HeadTags {
	const parts = pathname.split('/').filter(Boolean);
	const [first, second, third] = parts;

	if (first === 'terminal' && second && (parts.length === 2 || (parts.length === 3 && (third === 'earnings' || third === 'signals')))) {
		const symbol = decoded(second)?.toUpperCase();
		if (!symbol || !SYMBOL.test(symbol)) return SITE_HEAD;
		const name = nameOf(symbol)?.trim();
		const subject = name ? `${name} (${symbol})` : symbol;
		return {
			title: titled(symbol),
			description: `${subject} on Meridian: the price and chart, the option chain, and eleven checks read into one sentence.`,
			url: `${SITE_URL}/terminal/${symbol}${third ? `/${third}` : ''}`
		};
	}

	if (first && first in VIEWS && parts.length === 1) {
		const view = VIEWS[first as View];
		return { title: titled(view.name), description: view.description, url: `${SITE_URL}/${first}` };
	}

	// A member's page: no member's name is held by the server, so the feed's words.
	if (first === 'politicians' && parts.length === 2 && /^[A-Z]\d{6}$/.test(second ?? '')) {
		return { title: viewTitle('politicians'), description: VIEWS.politicians.description, url: `${SITE_URL}/politicians/${second}` };
	}

	return SITE_HEAD;
}

function decoded(segment: string): string | undefined {
	try {
		return decodeURIComponent(segment);
	} catch {
		return undefined;
	}
}

/** Text or an attribute value, safe to splice into HTML. */
export function escapeHtml(s: string): string {
	return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * The tags a page's head carries that differ by route, exactly as
 * `src/app.html` writes the site-wide ones — `rewriteHead` finds them by that
 * spelling, and a test reads `app.html` for each.
 */
export function routeTags(tags: HeadTags): string[] {
	const t = escapeHtml(tags.title);
	const d = escapeHtml(tags.description);
	return [
		`<title>${t}</title>`,
		`<meta name="description" content="${d}" />`,
		`<meta property="og:title" content="${t}" />`,
		`<meta property="og:description" content="${d}" />`,
		`<meta property="og:url" content="${escapeHtml(tags.url)}" />`
	];
}

/**
 * The page shell with a route's tags in place of the site-wide ones. A tag the
 * shell does not carry as `routeTags(SITE_HEAD)` spells it is left alone, so
 * the worst a drift can do is an unfurl with the site's words.
 */
export function rewriteHead(html: string, tags: HeadTags): string {
	if (tags === SITE_HEAD) return html;
	const site = routeTags(SITE_HEAD);
	const route = routeTags(tags);
	return site.reduce((out, tag, i) => out.replace(tag, () => route[i]), html);
}
