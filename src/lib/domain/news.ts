import { news as simulatedNews } from '$lib/data/mock/news';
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

export interface NewsFeed {
	/** These are published articles, not the written set. */
	real: boolean;
	items: NewsRow[];
}

/** Vendor categories that say nothing a reader doesn't already know. */
const DULL = new Set(['', 'company', 'company news', 'top news']);

function tagOf(h: Headline): string {
	const c = (h.category ?? '').trim();
	if (DULL.has(c.toLowerCase())) return '';
	return c.charAt(0).toUpperCase() + c.slice(1);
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
			real: true,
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

	return {
		real: false,
		items: simulatedNews(symbol).map(
			(n): NewsRow => ({
				// The written set has no ids and its titles are unique per symbol,
				// which is what the list was already keying on.
				id: n.title,
				tag: n.tag,
				source: n.src,
				age: n.time,
				title: n.title,
				snippet: n.snippet,
				body: n.body.split('\n\n'),
				move: n.move,
				rvol: n.rvol,
				senti: n.senti
			})
		)
	};
}
