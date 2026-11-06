import { describe, expect, it } from "vitest";

import type { ApiNews } from "$lib/data/api";
import { SLOT_MS } from "./gkg";
import {
  mergeCompany,
  mergeItems,
  mergeSlot,
  mergeWire,
  NEWS_WINDOW_MS,
  nextGaps,
  normaliseUrl,
  planRun,
  readable,
  unpackCompany,
  type CompanyNews,
  type StoredNews,
} from "./newsArchive";

const T0 = Date.UTC(2026, 9, 28, 23, 30);
const slot = (n: number) => T0 + n * SLOT_MS;

// Real items of 28 October 2026, from the fixture rows.
const google: StoredNews = {
  url: "https://www.businessinsider.com/google-q3-2026-earnings-ai-advancements-search-revenue-lags-2026-10",
  title: "Google Earnings: Search Revenue Miss Is a Big Red Flag",
  domain: "businessinsider.com",
  at: T0,
  tier: "about",
  tagger: "rules@1",
};
const chips: StoredNews = {
  url: "https://247wallst.com/investing/2026/10/28/openai-is-buying-googles-ai-chips-a-hit-to-nvidias-biggest-customer-bond/",
  title:
    "OpenAI Is Buying Google's AI Chips, a Hit to Nvidia's Biggest Customer Bond",
  domain: "247wallst.com",
  at: T0 - 11 * 60 * 60_000,
  tier: "about",
  tagger: "rules@1",
};

const alphabet = (
  items: Record<string, StoredNews>,
): Omit<CompanyNews, "expireAt"> => ({
  companyId: "0001652044",
  name: "Alphabet Inc.",
  symbols: ["GOOG", "GOOGL"],
  updatedAt: T0,
  items,
});

describe("normaliseUrl", () => {
  it("ignores the scheme, www., the fragment and a trailing slash", () => {
    expect(normaliseUrl("https://www.businessinsider.com/a-story/")).toBe(
      "businessinsider.com/a-story",
    );
    expect(normaliseUrl("http://businessinsider.com/a-story#top")).toBe(
      "businessinsider.com/a-story",
    );
    expect(normaliseUrl("https://WWW.BusinessInsider.com:443/a-story")).toBe(
      "businessinsider.com/a-story",
    );
  });

  it("drops tracking parameters and keeps the rest, sorted", () => {
    expect(
      normaliseUrl("https://www.cnbc.com/x.html?utm_source=a&mod=b&fbclid=c"),
    ).toBe("cnbc.com/x.html");
    expect(
      normaliseUrl(
        "https://www.rttnews.com/story.aspx?Id=3612345&utm_medium=x&cat=1",
      ),
    ).toBe("rttnews.com/story.aspx?Id=3612345&cat=1");
  });

  it("keeps the case of the path, and refuses what is not http(s)", () => {
    expect(normaliseUrl("https://example.com/A/B")).toBe("example.com/A/B");
    expect(normaliseUrl("ftp://example.com/a")).toBeUndefined();
    expect(normaliseUrl("not a url")).toBeUndefined();
  });
});

describe("mergeItems — every run adds", () => {
  it("keeps what it does not carry, and replaces only the same key", () => {
    const merged = mergeItems({ a: google }, { b: chips }, T0);
    expect(Object.keys(merged).sort()).toEqual(["a", "b"]);
  });

  it("is idempotent: merging the same items again changes nothing", () => {
    const once = mergeItems({}, { a: google, b: chips }, T0);
    expect(mergeItems(once, { a: google, b: chips }, T0)).toEqual(once);
  });

  it("drops only what has aged past the window", () => {
    const old = { ...chips, at: T0 - NEWS_WINDOW_MS - 1 };
    expect(Object.keys(mergeItems({ old, a: google }, {}, T0))).toEqual(["a"]);
  });
});

describe("mergeCompany", () => {
  it("expires fourteen days after its newest item", () => {
    const doc = mergeCompany(null, alphabet({ a: google, b: chips }), T0);
    expect(doc.expireAt).toBe(T0 + NEWS_WINDOW_MS);
  });

  it("merges into what is there rather than replacing it", () => {
    const first = mergeCompany(null, alphabet({ b: chips }), T0);
    const second = mergeCompany(first, alphabet({ a: google }), T0);
    expect(Object.keys(second.items).sort()).toEqual(["a", "b"]);
  });
});

describe("mergeSlot", () => {
  it("adds items to a pack already written", () => {
    const pack = {
      slot: T0,
      key: "20261028233000",
      read: T0,
      rows: 1,
      kept: 1,
      expireAt: T0 + NEWS_WINDOW_MS,
    };
    const item = { ...google, orgs: ["google"], persons: [], tags: [] };
    const merged = mergeSlot(
      { ...pack, items: { a: item } },
      { ...pack, items: { b: { ...item, title: "b" } } },
    );
    expect(Object.keys(merged.items).sort()).toEqual(["a", "b"]);
  });
});

describe("planRun — the cursor", () => {
  it("reads the slots after the cursor up to the newest", () => {
    expect(planRun(slot(0), slot(2))).toEqual({
      slots: [slot(1), slot(2)],
      skipped: [],
    });
  });

  it("reads nothing when nothing is newer", () => {
    expect(planRun(slot(2), slot(2))).toEqual({ slots: [], skipped: [] });
  });

  it("starts a first run from now, never from history", () => {
    const { slots, skipped } = planRun(undefined, slot(20));
    expect(slots).toEqual(Array.from({ length: 8 }, (_, i) => slot(13 + i)));
    expect(skipped).toEqual([]);
  });

  it("caps a run after an outage at eight slots, and counts the rest as gaps", () => {
    const { slots, skipped } = planRun(slot(0), slot(20));
    expect(slots[0]).toBe(slot(13));
    expect(slots).toHaveLength(8);
    expect(skipped).toEqual(Array.from({ length: 12 }, (_, i) => slot(1 + i)));
  });

  it("retries a late slot first, and gives it up once it is out of the window", () => {
    // The cursor stopped before slot 1, which 404'd.
    expect(planRun(slot(0), slot(3)).slots[0]).toBe(slot(1));
    // Two hours on it is still missing: skipped, as a gap.
    expect(planRun(slot(0), slot(9)).skipped).toEqual([slot(1)]);
  });

  it("keeps gaps for the window, without repeats", () => {
    const gaps = nextGaps(
      [T0 - NEWS_WINDOW_MS - SLOT_MS, slot(1)],
      [slot(1), slot(2)],
      T0 + SLOT_MS * 3,
    );
    expect(gaps).toEqual([slot(1), slot(2)]);
  });
});

describe("readable", () => {
  it("is newest first, and ignores anything past the window even if still stored", () => {
    const doc = {
      ...alphabet({
        b: chips,
        a: google,
        old: { ...chips, at: T0 - NEWS_WINDOW_MS - 1 },
      }),
      expireAt: 0,
    };
    expect(readable(doc, T0).map((i) => i.key)).toEqual(["a", "b"]);
    expect(readable(null, T0)).toEqual([]);
  });
});

describe("unpackCompany", () => {
  it("keeps the items it can read and drops the rest", () => {
    const doc = unpackCompany({
      ...alphabet({ a: google }),
      items: { a: google, bad: { url: 1 } },
      expireAt: 5,
    });
    expect(Object.keys(doc!.items)).toEqual(["a"]);
    expect(unpackCompany({})).toBeNull();
  });
});

describe("mergeWire", () => {
  const nasdaq = (over: Partial<ApiNews>): ApiNews => ({
    id: "n",
    title: "Alphabet results",
    url: "https://www.nasdaq.com/articles/alphabet",
    summary: "A summary.",
    related: ["GOOGL"],
    at: T0 - 60_000,
    ...over,
  });
  const gdelt = (over: Partial<ApiNews>): ApiNews => ({
    id: "g",
    title: google.title,
    source: google.domain,
    url: google.url,
    summary: "",
    related: ["GOOG", "GOOGL"],
    at: T0,
    origin: "gdelt",
    tier: "about",
    ...over,
  });

  it("interleaves the two, newest first, undated last", () => {
    const merged = mergeWire(
      [
        nasdaq({}),
        nasdaq({
          id: "u",
          title: "Undated",
          url: "https://x.com/u",
          at: undefined,
        }),
      ],
      [gdelt({})],
      10,
    );
    expect(merged.map((a) => a.id)).toEqual(["g", "n", "u"]);
  });

  it("draws one story once, keeping Nasdaq's copy", () => {
    const sameUrl = mergeWire(
      [nasdaq({ url: `${google.url}?utm_source=nasdaq` })],
      [gdelt({})],
      10,
    );
    expect(sameUrl.map((a) => a.id)).toEqual(["n"]);
    const sameTitle = mergeWire(
      [nasdaq({ title: google.title })],
      [gdelt({})],
      10,
    );
    expect(sameTitle.map((a) => a.id)).toEqual(["n"]);
  });

  it("caps the list", () => {
    expect(mergeWire([nasdaq({})], [gdelt({})], 1)).toHaveLength(1);
  });
});
