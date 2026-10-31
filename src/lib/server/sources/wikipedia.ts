/**
 * English Wikipedia — the lead of the article about a company, for the
 * profile's summary.
 *
 * ## Which article
 *
 * Exactly the one the Wikidata entity's English sitelink names
 * (`sources/wikidata.ts` carries it beside the entity), never a title search:
 * a search for "Mercury" or "Target" lands somewhere plausible and wrong. The
 * answer then has to agree — `leadOf` in `domain/profile.ts` takes a page
 * only when it is a standard article whose own `wikibase_item` is that
 * entity — so a sitelink that has since become a redirect into another
 * article is no summary rather than someone else's.
 *
 * ## Which endpoint
 *
 * The REST `page/summary/{title}`, rather than the Action API's
 * `prop=extracts&exintro&explaintext`, for three reasons measured on the
 * day:
 *
 * - **It is served from Wikimedia's edge cache.** From a shared address the
 *   Action API answered every request with a 429 while the summary of any
 *   page its cache held still answered. Production reaches every upstream
 *   from one address, as that sandbox did.
 * - **It says what the page is.** `type` is `disambiguation` for one, and
 *   `wikibase_item` names the entity, in the same answer — the Action API
 *   needs `pageprops` asked for both.
 * - **It follows redirects itself** and answers with the canonical title,
 *   which is what the attribution links to.
 *
 * What it gives up is length: the first paragraph of the lead, not the whole
 * of it. Intel's is about 520 characters, past the excerpt's 260, so "More"
 * still has something to open — and the first paragraph is the summary.
 * Wikipedia's summary also drops the pronunciation parenthetical from the
 * first sentence ("Nvidia Corporation ( en-VID-ee-ə) is…"), so nothing here
 * edits the text.
 *
 * ## Fair use
 *
 * Wikimedia asks every client for a User-Agent that names it and a way to
 * reach it, the same request as Wikidata's, so the same agent is sent. Its
 * own gate in `http.ts`, the shape of the Wikidata and Commons ones. A page
 * that does not exist is a 404, and that is an answer — no article — not a
 * failure; anything else that is not a 200 is a failure and is thrown, so it
 * is never cached as an absence.
 *
 * The text is CC BY-SA 4.0. The tab carries the attribution under it: the
 * article, linked, and the licence.
 */

import { leadOf, type WikipediaLead, type WikipediaSummary } from '$lib/domain/profile';
import { cached } from '../cache';
import { upstream, UpstreamError } from '../http';
import { secUserAgent } from './sec';

const ENDPOINT = 'https://en.wikipedia.org/api/rest_v1/page/summary/';
const DAY_MS = 24 * 60 * 60_000;

/** `Apple Inc.` -> `Apple_Inc.`, encoded as one path segment. */
export function summaryUrl(title: string): string {
	return ENDPOINT + encodeURIComponent(title.trim().replace(/ /g, '_'));
}

/**
 * The lead of the article `title`, provided it is `entity`'s article, or
 * `null` when there is none to show. A day at a time, like the rest of the
 * profile: a lead is edited, not rewritten by the hour.
 */
export async function wikipediaLead(title: string, entity: string): Promise<WikipediaLead | null> {
	return cached(`wikipedia:${entity}:${title}`, { ttl: DAY_MS }, async () => {
		let summary: WikipediaSummary;
		try {
			summary = await upstream<WikipediaSummary>(summaryUrl(title), {
				source: 'wikipedia',
				headers: { 'User-Agent': secUserAgent(), Accept: 'application/json' }
			});
		} catch (e) {
			// No such page: the sitelink names an article that is not there.
			if (e instanceof UpstreamError && e.status === 404) return null;
			throw e;
		}
		return leadOf(summary, entity) ?? null;
	});
}
