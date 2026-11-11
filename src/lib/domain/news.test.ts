import { describe, expect, it } from "vitest";

import type { Headline } from "$lib/data/provider";
import { linkName, newsFeed } from "./news";

const NOW = Date.parse("2026-10-21T15:00:00Z");

const headline = (over: Partial<Headline> = {}): Headline => ({
  id: "a",
  title: "Apple ships a thing",
  source: "Reuters",
  at: NOW - 41 * 60_000,
  url: "https://example.com/a",
  summary: "A summary.",
  related: ["AAPL"],
  ...over,
});

/**
 * A row is a link when the wire gave a URL, and says only what the wire said.
 */
describe("newsFeed", () => {
  it("carries the article link and nothing invented beside it", () => {
    const [row] = newsFeed("AAPL", [headline()], NOW).items;
    expect(row).toEqual({
      id: "a",
      tag: "",
      source: "Reuters",
      age: "41m",
      title: "Apple ships a thing",
      snippet: "A summary.",
      url: "https://example.com/a",
    });
  });

  it("leaves an absent source, time or link absent rather than filling it", () => {
    const [row] = newsFeed(
      "AAPL",
      [headline({ source: "", at: Number.NaN, url: "" })],
      NOW,
    ).items;
    expect(row.source).toBeUndefined();
    expect(row.age).toBeUndefined();
    expect(row.url).toBeUndefined();
  });

  it("keeps the wire order, which is newest first", () => {
    const items = newsFeed(
      "AAPL",
      [headline({ id: "new" }), headline({ id: "old", at: NOW - 86_400_000 })],
      NOW,
    ).items;
    expect(items.map((r) => r.id)).toEqual(["new", "old"]);
  });

  it("has no items when the wire has none", () => {
    expect(newsFeed("AAPL", [], NOW).items).toEqual([]);
    expect(newsFeed("AAPL", undefined, NOW).items).toEqual([]);
  });
});

describe("linkName", () => {
  it("names the outlet when the wire gave one", () => {
    expect(linkName("https://example.com/a", "Reuters")).toBe("Reuters");
  });
  it("falls back to the host, without a leading www.", () => {
    expect(linkName("https://www.reuters.com/x?y=1")).toBe("reuters.com");
    expect(linkName("https://markets.ft.com/x", "")).toBe("markets.ft.com");
  });
  it("is absent for an address that cannot be parsed", () => {
    expect(linkName("not a url")).toBeUndefined();
  });
});
