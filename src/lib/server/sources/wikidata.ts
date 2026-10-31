/**
 * Wikidata — when a company was founded, by whom, who runs it now, how many
 * people it employs, and which file on Wikimedia Commons is its logo.
 *
 * Nothing else keyless publishes these as data. Nasdaq's profile carries a
 * description and a website; the SEC carries the filed address and nothing
 * about people. Wikidata is CC0, so the facts need no licence beyond saying
 * where they came from, which the tab does.
 *
 * ## Two queries against the SPARQL endpoint
 *
 * - **Which entity**, and its English Wikipedia article. By SEC CIK (P5531) first, because a CIK names one filer
 *   and Wikidata stores it zero-padded exactly as the SEC writes it; then by
 *   ticker (P249, a qualifier on "stock exchange", P414) on the three US
 *   exchanges, for a listing Wikidata has no CIK for — LoveSac has none.
 *   Two different entities under either key is no answer: the profile would
 *   be someone else's half the time. The same query carries the entity's
 *   English Wikipedia sitelink, which is how the summary finds its article
 *   (`sources/wikipedia.ts`) without a title search.
 * - **Its statements.** Every non-deprecated statement of six properties with
 *   its rank and the qualifiers that date it. Not `wdt:`, which gives only
 *   the "best" rank: Intel's nine CEOs are all normal rank, so `wdt:`
 *   would answer all nine and say nothing about which is current. Which is
 *   current is decided in `domain/profile.ts`, where it is tested.
 *
 * The batch form (several CIKs in one query) was measured at over sixty
 * seconds and timed out; one entity a query answers in about half a second.
 *
 * ## Fair use
 *
 * The query service allows five concurrent queries an address and a minute of
 * query time a minute, answers past that with a 429, and asks every client
 * for a User-Agent that names it and a way to reach whoever runs it — the
 * same request the SEC makes, so the same agent is sent (`secUserAgent`). Its
 * own gate in `http.ts`: two in flight, one start a second, and a cool-down
 * after a 429 or a 403.
 *
 * Both answers are cached for a day by their caller: an inception date does
 * not move, and a new CEO appears on Wikidata when an editor gets to it, not
 * when we ask.
 */

import {
  articleOf,
  entityOf,
  statementsOf,
  type SparqlResults,
  type Statement,
} from "$lib/domain/profile";
import { cached } from "../cache";
import { upstream } from "../http";
import { secUserAgent } from "./sec";

const ENDPOINT = "https://query.wikidata.org/sparql";
const DAY_MS = 24 * 60 * 60_000;

/** Nasdaq, the New York Stock Exchange and NYSE American. */
const US_EXCHANGES = ["Q82059", "Q13677", "Q846626"];

/** Inception, founders, headquarters, logo, chief executive, employees. */
export const PROPERTIES = [
  "P571",
  "P112",
  "P159",
  "P154",
  "P169",
  "P1128",
] as const;

/** A string literal, quoted for SPARQL. Only what reaches here is a ticker or a padded CIK. */
const literal = (s: string) => `"${s.replace(/["\\\n\r]/g, "")}"`;

export function entityQuery(cik: number | undefined, symbol: string): string {
  const byCik = cik
    ? `{ ?c wdt:P5531 ${literal(String(cik).padStart(10, "0"))} . BIND("cik" AS ?by) } UNION`
    : "";
  return `SELECT DISTINCT ?c ?by ?article WHERE {
  ${byCik}
  { VALUES ?ex { ${US_EXCHANGES.map((q) => `wd:${q}`).join(" ")} }
    ?c p:P414 ?s . ?s pq:P249 ${literal(symbol)} ; ps:P414 ?ex .
    FILTER NOT EXISTS { ?s pq:P582 ?end }
    BIND("ticker" AS ?by) }
  OPTIONAL { ?article schema:about ?c ; schema:isPartOf <https://en.wikipedia.org/> }
}`;
}

export function statementsQuery(qid: string): string {
  return `SELECT ?st ?prop ?v ?vLabel ?rank ?t ?prec ?start ?end ?pit WHERE {
  VALUES ?c { wd:${qid} }
  VALUES ?prop { ${PROPERTIES.map((p) => `wd:${p}`).join(" ")} }
  ?prop wikibase:claim ?claim ; wikibase:statementProperty ?ps ; wikibase:statementValue ?psv .
  ?c ?claim ?st . ?st ?ps ?v ; wikibase:rank ?rank .
  FILTER(?rank != wikibase:DeprecatedRank)
  OPTIONAL { ?st ?psv ?node . ?node wikibase:timeValue ?t ; wikibase:timePrecision ?prec }
  OPTIONAL { ?st pq:P580 ?start }
  OPTIONAL { ?st pq:P582 ?end }
  OPTIONAL { ?st pq:P585 ?pit }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
}`;
}

async function sparql(query: string): Promise<SparqlResults> {
  const url = `${ENDPOINT}?query=${encodeURIComponent(query)}`;
  return upstream<SparqlResults>(url, {
    source: "wikidata",
    timeoutMs: 20_000,
    headers: {
      "User-Agent": secUserAgent(),
      Accept: "application/sparql-results+json",
    },
  });
}

export interface WikidataRecord {
  /** The entity, `Q248`. */
  id: string;
  /**
   * The title of its English Wikipedia article — the entity's own sitelink,
   * so the article is exactly this entity and never a search's best guess.
   * Absent when the entity has none.
   */
  article?: string;
  statements: Map<string, Statement[]>;
}

/**
 * The entity behind a listing and its statements, or `null` when Wikidata
 * has no entity it can be sure of. A day at a time.
 */
export async function wikidataRecord(
  cik: number | undefined,
  symbol: string,
): Promise<WikidataRecord | null> {
  return cached(
    `wikidata:${cik ?? "-"}:${symbol}`,
    { ttl: DAY_MS },
    async () => {
      const entity = await sparql(entityQuery(cik, symbol));
      const id = entityOf(entity);
      if (!id) return null;
      const article = articleOf(entity, id);
      return {
        id,
        ...(article ? { article } : {}),
        statements: statementsOf(await sparql(statementsQuery(id))),
      };
    },
  );
}
