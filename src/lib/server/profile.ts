/**
 * The company profile — what the company is, where, since when, and who
 * runs it — for the top of the Overview tab.
 *
 * Three reads, **settled, not chained**, each authoritative for what it
 * publishes:
 *
 * - **Nasdaq's company profile** for the description and the website: the
 *   company's own words, as it gives them to the exchange's site. Read as the
 *   company's, and labelled so — Intel's is a sentence of promotion, NVIDIA's
 *   is one line — because nothing keyless publishes a neutral one as data.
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
 *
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
  summaryOf,
  wikidataPlaceOf,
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

      const nasdaqRead = companyProfile(sym);
      const [filerRes] = await Promise.allSettled([filerOf(sym)]);
      const filer: Filer | null | undefined = settle(filerRes, "sec");
      const [nasdaqRes, recordRes, wikiRes] = await Promise.allSettled([
        nasdaqRead,
        filer ? filerRecord(filer.cik) : Promise.resolve(null),
        wikidataRecord(filer?.cik, sym),
      ]);
      const nasdaq = settle(nasdaqRes, "nasdaq/profile");
      // One name for the SEC's two reads: the tab says "the SEC", not which file.
      const record = settle(recordRes, "sec");
      const wiki = settle(wikiRes, "wikidata");

      // The SEC answered only if both its reads did; skipping the record
      // because the map failed is not the record answering.
      const secAnswered = filer !== undefined && record !== undefined;
      if (
        failures.length &&
        nasdaq === undefined &&
        wiki === undefined &&
        !secAnswered
      )
        throw failures[0];

      return compose(
        sym,
        nasdaq ?? null,
        record ?? null,
        wiki ?? null,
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
  put("summary", summaryOf(nasdaq?.description), "nasdaq");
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
