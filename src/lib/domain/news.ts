import type { Headline } from '$lib/data/provider';
import { ago } from './format';

/**
 * What the News tab renders, from whichever source answered.
 *
 * The rule here is the one the data README already sets for search: **the wire
 * replaces the written set rather than joining it.** A real article and a
 * simulated one under the same heading is precisely the confusion the
 * disclosure exists to prevent.
 *
 * It also decides what a row can carry. The simulated items were written with
 * desk analytics attached — move since publication, volume versus average, a
 * sentiment call — and none of the three exists for a real article. Scoring one
 * would mean inventing a number and printing it beside a real headline, so real
 * rows simply don't have those fields and the reading pane drops the footer
 * that shows them. What a real row has instead is a link, which is the only
 * place the full text exists: this vendor returns a summary, never a body.
 */

export interface NewsRow {
	id: string;
	/** Chip text. Empty when there is nothing worth categorising by. */
	tag: string;
	source: string;
	/** Relative age — "41m", "3d". */
	age: string;
	title: string;
	snippet: string;
	/** Paragraphs for the reading pane. */
	body: string[];
	/** The publisher's article. Real rows only. */
	url?: string;
	/** Simulated desk analytics. Present together, or not at all. */
	move?: number;
	rvol?: string;
	senti?: string;
}

/**
 * A symbol's headlines.
 *
 * Carried a `real: boolean` that was assigned `true` at both construction
 * sites, kept as a marker while the `sim` tag was being retired. Both are gone
 * now: items are published articles or there are no items, and a field that
 * cannot be false is a question the reader is invited to ask and shouldn't.
 */
export interface NewsFeed {
	items: NewsRow[];
}

/** Vendor categories that say nothing a reader doesn't already know. */
const DULL = new Set(['', 'company', 'company news', 'top news', 'markets']);

/**
 * The chip over a headline: the publisher's own category, at its most specific.
 *
 * Nasdaq sends these as a comma-joined path from broad to narrow —
 * `Markets,Stocks,Options`, `Markets,Stocks,ETFs` — and this used to render the
 * whole string, so a chip could read `MARKETS,STOCKS,ETFS`. The last segment is
 * the informative one (`Options`, `ETFs`, `Commodities`); the leading ones are
 * the same two words on nearly every article, which is why `markets` joins the
 * dull set rather than being shown 46 times a page.
 *
 * Empty when nothing specific survives, and the chip is then not drawn at all —
 * an uncategorised article is not a category.
 */
function tagOf(h: Headline): string {
	const specific = (h.category ?? '')
		.split(',')
		.map((c) => c.trim())
		.filter((c) => c && !DULL.has(c.toLowerCase()))
		.pop();

	if (!specific) return '';
	return specific.charAt(0).toUpperCase() + specific.slice(1);
}

/**
 * A summary as paragraphs.
 *
 * Vendor summaries are usually one block and occasionally carry hard breaks;
 * splitting on blank lines matches how the written items store their bodies, so
 * the reading pane doesn't need to know which kind it is showing.
 */
function paragraphs(summary: string): string[] {
	return summary
		.split(/\n{2,}/)
		.map((p) => p.trim())
		.filter(Boolean);
}

export function newsFeed(symbol: string, wire: Headline[] | undefined, now = Date.now()): NewsFeed {
	if (wire?.length) {
		return {
			items: wire.map(
				(h): NewsRow => ({
					id: h.id,
					tag: tagOf(h),
					source: h.source,
					age: ago(h.at, now),
					title: h.title,
					snippet: h.summary,
					body: paragraphs(h.summary),
					url: h.url
				})
			)
		};
	}

	/*
	 * No wire, no items.
	 *
	 * This used to fall back to a hand-written set — four articles each for three
	 * symbols, and templated prose generated from the fixture's own numbers for
	 * everything else. That was the right call while the wire needed an API key
	 * that might not be set, because the alternative was an empty tab.
	 *
	 * It is the wrong call now. The wire needs no key, so an empty result means
	 * one of two real things: the request has not landed yet, or this company has
	 * no recent coverage. Both are worth saying, and neither is improved by
	 * showing invented headlines under a real company's name.
	 */
	return { items: [] };
}

/*
 * `isDeskTag` stood here, deciding whether a chip was drawn in the accent
 * colour: it matched a tag against `DESK`, `FLOW`, `EARNINGS`, `GUIDANCE`,
 * `MACRO` and `RATINGS` — the desks the *simulated* news set was written
 * around.
 *
 * Tags come from Nasdaq now, and Nasdaq's vocabulary is `Markets`, `Stocks`,
 * `Technology`, `Options`, `ETFs`, `After-Hours`. The two sets do not
 * intersect, so the accent branch had been unreachable since the wire went
 * live and every chip drew in the neutral style.
 *
 * The distinction is dropped rather than remapped. Sorting a publisher's
 * categories into "our desks" and "theirs" would be inventing an editorial
 * taxonomy and presenting it as provenance, which is the class of thing this
 * migration existed to remove. What the chip can honestly say is which
 * category the publisher filed the article under, so that is all it says.
 */
