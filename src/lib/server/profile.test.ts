import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { statementsOf } from "$lib/domain/profile";
import { clearCache } from "./cache";

/**
 * The profile is four reads settled, not chained — Wikipedia's after
 * Wikidata's, whose sitelink names the article. These pin that each fact
 * comes from the source that publishes it, that the summary is Wikipedia's
 * or nothing, that a failed read is named and
 * held for minutes while an empty one is an answer held for a day, and that
 * every read failing throws rather than caching a profile of nobody.
 */

const reads = {
  nasdaq: vi.fn(),
  filer: vi.fn(),
  record: vi.fn(),
  wikidata: vi.fn(),
  wikipedia: vi.fn(),
};

/**
 * A read that is not a `vi.fn`, for the one case that needs it: a spy records
 * every promise it returns, which attaches a handler and so hides a rejection
 * nobody else is listening to.
 */
let bareNasdaq: ((s: string) => Promise<unknown>) | undefined;

vi.mock("./sources/nasdaq", () => ({
  companyProfile: (s: string) => (bareNasdaq ?? reads.nasdaq)(s),
}));
vi.mock("./sources/sec", () => ({
  filerOf: (s: string) => reads.filer(s),
  filerRecord: (cik: number) => reads.record(cik),
}));
vi.mock("./sources/wikidata", () => ({
  wikidataRecord: (cik: number | undefined, s: string) =>
    reads.wikidata(cik, s),
}));
vi.mock("./sources/wikipedia", () => ({
  wikipediaLead: (title: string, entity: string) =>
    reads.wikipedia(title, entity),
}));

const { profile, ttlOf } = await import("./profile");

const intel = statementsOf(
  JSON.parse(
    readFileSync(
      new URL("../domain/fixtures/profile/INTC.wikidata.json", import.meta.url),
      "utf8",
    ),
  ),
);

beforeEach(() => {
  clearCache();
  vi.clearAllMocks();
  bareNasdaq = undefined;
  vi.spyOn(console, "warn").mockImplementation(() => {});
  reads.nasdaq.mockResolvedValue({
    name: "Intel Corporation",
    // Nasdaq's answer still carries the blurb; nothing may read it.
    description: "Intel designs semiconductors. Learn more at intel.com .",
    url: "https://www.intel.com",
  });
  reads.filer.mockResolvedValue({ cik: 50863, title: "INTEL CORP" });
  reads.record.mockResolvedValue({
    sic: "Semiconductors",
    address: { city: "SANTA CLARA", stateOrCountry: "CA" },
  });
  reads.wikidata.mockResolvedValue({
    id: "Q248",
    article: "Intel",
    statements: intel,
  });
  reads.wikipedia.mockResolvedValue(LEAD);
});

const LEAD = {
  text: "Intel Corporation is an American multinational technology company headquartered in Santa Clara, California.",
  title: "Intel",
  url: "https://en.wikipedia.org/wiki/Intel",
};

describe("profile", () => {
  it("takes each fact from the source that publishes it", async () => {
    const p = await profile("intc");
    expect(reads.wikidata).toHaveBeenCalledWith(50863, "INTC");
    expect(reads.wikipedia).toHaveBeenCalledWith("Intel", "Q248");
    expect(p).toMatchObject({
      name: "Intel Corporation",
      summary: LEAD.text,
      article: { title: "Intel", url: "https://en.wikipedia.org/wiki/Intel" },
      website: "https://www.intel.com",
      headquarters: "Santa Clara, CA",
      founded: "1968-07-18",
      founders: ["Andrew Grove", "Gordon Moore", "Robert Noyce"],
      logo: { file: "Intel logo 2023.svg" },
      wikidata: "Q248",
      partial: [],
    });
    expect(p.sources).toMatchObject({
      name: "nasdaq",
      website: "nasdaq",
      summary: "wikipedia",
      headquarters: "sec",
      founded: "wikidata",
    });
    // The Noyce trap, end to end: no CEO, and no source claimed for one.
    expect(p.ceo).toBeUndefined();
    expect(p.sources.ceo).toBeUndefined();
    expect(ttlOf(p)).toBe(24 * 60 * 60_000);
  });

  it("asks Wikidata by ticker alone when the SEC map failed, and says the SEC did not answer", async () => {
    reads.filer.mockRejectedValue(new Error("sec 403"));
    const p = await profile("INTC");
    expect(reads.wikidata).toHaveBeenCalledWith(undefined, "INTC");
    expect(reads.record).not.toHaveBeenCalled();
    expect(p.partial).toEqual(["sec"]);
    expect(p.headquarters).toBe("Santa Clara");
    expect(p.sources.headquarters).toBe("wikidata");
    expect(ttlOf(p)).toBe(5 * 60_000);
  });

  it("holds a profile with a failed read for minutes, and an empty one for a day", async () => {
    reads.wikidata.mockRejectedValue(new Error("wikidata 429"));
    const failed = await profile("INTC");
    expect(failed.partial).toEqual(["wikidata"]);
    expect(failed.founded).toBeUndefined();
    expect(ttlOf(failed)).toBe(5 * 60_000);

    clearCache();
    reads.wikidata.mockResolvedValue(null);
    const empty = await profile("INTC");
    expect(empty.partial).toEqual([]);
    expect(ttlOf(empty)).toBe(24 * 60 * 60_000);
  });

  it("has no summary when the entity has no article — not Nasdaq's in its place", async () => {
    reads.wikidata.mockResolvedValue({ id: "Q248", statements: intel });
    const p = await profile("INTC");
    expect(reads.wikipedia).not.toHaveBeenCalled();
    expect(p.summary).toBeUndefined();
    expect(p.article).toBeUndefined();
    expect(p.sources.summary).toBeUndefined();
    expect(p.website).toBe("https://www.intel.com");
    expect(p.partial).toEqual([]);
    expect(ttlOf(p)).toBe(24 * 60 * 60_000);
  });

  it("holds a disambiguation page or a missing article as an answer: absent, for a day", async () => {
    reads.wikipedia.mockResolvedValue(null);
    const p = await profile("INTC");
    expect(p.summary).toBeUndefined();
    expect(p.article).toBeUndefined();
    expect(p.partial).toEqual([]);
    expect(ttlOf(p)).toBe(24 * 60 * 60_000);
  });

  it("names a failed Wikipedia read, keeps the rest, and holds it for minutes", async () => {
    reads.wikipedia.mockRejectedValue(new Error("wikipedia 429"));
    const p = await profile("INTC");
    expect(p.partial).toEqual(["wikipedia"]);
    expect(p.summary).toBeUndefined();
    expect(p.sources.summary).toBeUndefined();
    expect(p.founded).toBe("1968-07-18");
    expect(ttlOf(p)).toBe(5 * 60_000);
  });

  it("does not ask Wikipedia when Wikidata failed, and blames Wikidata alone", async () => {
    reads.wikidata.mockRejectedValue(new Error("wikidata 429"));
    const p = await profile("INTC");
    expect(reads.wikipedia).not.toHaveBeenCalled();
    expect(p.partial).toEqual(["wikidata"]);
    expect(p.summary).toBeUndefined();
  });

  it("answers a fund with its facts absent, not an error", async () => {
    reads.nasdaq.mockResolvedValue(null);
    reads.filer.mockResolvedValue({
      cik: 884394,
      title: "SPDR S&P 500 ETF TRUST",
    });
    reads.record.mockResolvedValue({
      address: { city: "NEW YORK", stateOrCountry: "NY" },
    });
    reads.wikidata.mockResolvedValue(null);
    const p = await profile("SPY");
    expect(p).toMatchObject({ symbol: "SPY", sources: {}, partial: [] });
    expect(p.headquarters).toBeUndefined();
    expect(p.name).toBeUndefined();
  });

  it("throws the first failure when every read failed, rather than caching nobody", async () => {
    const down = new Error("refused");
    reads.nasdaq.mockRejectedValue(down);
    reads.filer.mockRejectedValue(down);
    reads.wikidata.mockRejectedValue(down);
    await expect(profile("INTC")).rejects.toBe(down);
  });

  it("leaves no rejection unheard while Nasdaq refuses at once and the SEC is still answering", async () => {
    // The gate cooling down after a 403 rejects the Nasdaq read on the spot,
    // while the SEC's read takes a round trip. Nobody listening to the first
    // for that long is an unhandled rejection, which ends a Node process.
    const unheard: unknown[] = [];
    const listen = (reason: unknown) => unheard.push(reason);
    process.on("unhandledRejection", listen);
    try {
      const refused = Object.assign(new Error("nasdaq/profile not sent: 403"), { status: 403 });
      bareNasdaq = () => Promise.reject(refused);
      reads.filer.mockImplementation(
        () => new Promise((r) => setTimeout(() => r({ cik: 50863, title: "INTEL CORP" }), 20)),
      );
      const p = await profile("INTC");
      // The refusal still reaches the caller: named, and held for minutes.
      expect(p.partial).toEqual(["nasdaq/profile"]);
      expect(ttlOf(p)).toBe(5 * 60_000);

      await new Promise((r) => setTimeout(r, 10));
      expect(unheard).toEqual([]);
    } finally {
      process.off("unhandledRejection", listen);
    }
  });
});
