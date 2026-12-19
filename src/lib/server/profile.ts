/**
 * The company profile — what the company is, where, since when, and who
 * runs it — for the top of the Overview tab.
 *
 * Four reads, **settled, not chained** — but for the one that cannot be:
 *
 * - **Nasdaq's company profile** for the name and the website, as the
 *   company gives them to the exchange's site. Its description is not read:
 *   Intel's is a sentence of promotion and NVIDIA's one line.
 * - **The SEC's submissions record** for the headquarters: the business
 *   address the company files, which is the company saying where it is.
 *   Wikidata has a headquarters too, and for Apple it is "Apple Park"
 *   beside "Cupertino"; the filing is preferred over the reference work, as
 *   everywhere here, and Wikidata's answers only for a listing the SEC does
 *   not carry.
 * - **Wikidata** for what neither publishes: inception, founders, the current
 *   chief executive, headcount, and the logo's file on Commons. Which of its
 *   statements is *current* is `domain/profile.ts`, and the answer is often
 *   none.
 * - **Wikipedia** for the summary: the lead of the article the Wikidata
 *   entity's English sitelink names (`sources/wikipedia.ts`). It is the only
 *   source of the summary — no article is no summary, never Nasdaq's blurb in
 *   its place. This read waits on Wikidata, because the sitelink is how the
 *   article is found; Wikidata failing therefore leaves it unasked, which is
 *   Wikidata's failure, and only a Wikipedia read that was made and failed
 *   names `wikipedia` in `partial`.

 * Wikidata is asked by CIK when the SEC's ticker map names a filer, and by
 * ticker otherwise — so the map failing narrows the match rather than
 * taking Wikidata with it.
 *
 * ## Caching
 *
 * Each read caches its own answer for a day. The composition is held for a
 * day too — **unless a read failed**, when it is held for five minutes
 * (`ttlOf`), so a refused minute upstream is not a day of profiles with a
 * hole in them. A read that answered with nothing is an answer and is held
 * like any other: a fund's missing founders are not a failure. If every read
 * failed there is nothing to say and the first failure is thrown, keeping its
 * status, rather than cached as a profile of nobody.
 */

import type {
  ApiProfile,
  ApiProfileFact,
  ApiProfileSource,
} from "$lib/data/api";
import {
  ceoOf,
  employeesOf,
  filedPlaceOf,
  foundersOf,
  inceptionOf,
  logoOf,
  wikidataPlaceOf,
  type WikipediaLead,
} from "$lib/domain/profile";
import { cached } from "./cache";
import { companyProfile, type CompanyProfile } from "./sources/nasdaq";
import {
  filerOf,
  filerRecord,
  type Filer,
  type FilerRecord,
} from "./sources/sec";
import { wikidataRecord, type WikidataRecord } from "./sources/wikidata";
import { wikipediaLead } from "./sources/wikipedia";

const DAY_MS = 24 * 60 * 60_000;
const RETRY_MS = 5 * 60_000;

/** How long a profile is fresh — here, and in seconds at the edge. */
export function ttlOf(profile: ApiProfile): number {
  return profile.partial.length ? RETRY_MS : DAY_MS;
}

const easternToday = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

export async function profile(symbol: string): Promise<ApiProfile> {
  const sym = symbol.toUpperCase();
  return cached(
    `profile:${sym}`,
    { ttl: ttlOf, staleWhileRevalidate: DAY_MS },
    async () => {
      const failures: unknown[] = [];
      const partial: string[] = [];
      const settle = <T>(
        r: PromiseSettledResult<T>,
        name: string,
      ): T | undefined => {
        if (r.status === "fulfilled") return r.value;
        partial.push(name);
        failures.push(r.reason);
        console.warn(
          `[profile] ${sym} ${name}: ${r.reason instanceof Error ? r.reason.message : r.reason}`,
        );
        return undefined;
      };

      // Nasdaq's read starts beside the SEC's map, and is settled the moment
      // it starts: a refusal (the gate cooling down rejects at once) must not
      // sit unheard while the map is awaited, which would be an unhandled
      // rejection and the end of the process. Its failure still lands below.
      const nasdaqRead = Promise.allSettled([companyProfile(sym)]);
      const [filerRes] = await Promise.allSettled([filerOf(sym)]);
      const filer: Filer | null | undefined = settle(filerRes, "sec");
      const [[nasdaqRes], [recordRes, wikiRes]] = await Promise.all([
        nasdaqRead,
        Promise.allSettled([
          filer ? filerRecord(filer.cik) : Promise.resolve(null),
          wikidataRecord(filer?.cik, sym),
        ]),
      ]);
      const nasdaq = settle(nasdaqRes, "nasdaq/profile");
      // One name for the SEC's two reads: the tab says "the SEC", not which file.
      const record = settle(recordRes, "sec");
      const wiki = settle(wikiRes, "wikidata");
      const [leadRes] = await Promise.allSettled([
        wiki?.article
          ? wikipediaLead(wiki.article, wiki.id)
          : Promise.resolve(null),
      ]);
      const lead = settle(leadRes, "wikipedia");

      // The SEC answered only if both its reads did; skipping the record
      // because the map failed is not the record answering.
      const secAnswered = filer !== undefined && record !== undefined;
      if (
        failures.length &&
        nasdaq === undefined &&
        wiki === undefined &&
        !lead &&
        !secAnswered
      )
        throw failures[0];

      return compose(
        sym,
        nasdaq ?? null,
        record ?? null,
        wiki ?? null,
        lead ?? null,
        [...new Set(partial)],
        easternToday(),
      );
    },
  );
}

/** The facts, each from the source that publishes it. Pure over its reads; exported for the tests. */
export function compose(
  symbol: string,
  nasdaq: CompanyProfile | null,
  record: FilerRecord | null,
  wiki: WikidataRecord | null,
  lead: WikipediaLead | null,
  partial: string[],
  today: string,
): ApiProfile {
  const sources: Partial<Record<ApiProfileFact, ApiProfileSource>> = {};
  const out: ApiProfile = { symbol, sources, partial, at: Date.now() };
  const put = <K extends ApiProfileFact>(
    key: K,
    value: ApiProfile[K] | undefined,
    source: ApiProfileSource,
  ) => {
    if (value === undefined || out[key] !== undefined) return;
    (out as unknown as Record<string, unknown>)[key] = value;
    sources[key] = source;
  };

  // Nasdaq's only: the SEC's is an index key, `SPDR S&P 500 ETF TRUST`, and
  // the tab falls back to the company record's name rather than case it.
  put("name", nasdaq?.name, "nasdaq");
  // Wikipedia's only. No article is no summary, not Nasdaq's blurb instead.
  if (lead) {
    put("summary", lead.text, "wikipedia");
    out.article = { title: lead.title, url: lead.url };
  }
  put("website", nasdaq?.url, "nasdaq");
  put("headquarters", filedPlaceOf(record?.address, record?.sic), "sec");

  const st = (p: string) => wiki?.statements.get(p) ?? [];
  if (wiki) {
    out.wikidata = wiki.id;
    put("headquarters", wikidataPlaceOf(st("P159"), today), "wikidata");
    put("founded", inceptionOf(st("P571")), "wikidata");
    put("founders", foundersOf(st("P112")), "wikidata");
    put("ceo", ceoOf(st("P169"), today), "wikidata");
    put("employees", employeesOf(st("P1128")), "wikidata");
    put("logo", logoOf(st("P154"), today), "wikidata");
  }
  return out;
}
