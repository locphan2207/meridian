import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  gkgTime,
  newestListed,
  parseGkgRow,
  slotFromKey,
  slotKey,
  slotOf,
  trimSiteName,
} from "./gkg";

/** Real rows of 28 October 2026 — see `newsTagger.test.ts` for what was trimmed. */
const lines = readFileSync(
  new URL("./fixtures/news/gkg-2026-10-28.tsv", import.meta.url),
  "utf8",
)
  .split("\n")
  .filter(Boolean);

describe("parseGkgRow", () => {
  it("reads every fixture row", () => {
    expect(lines).toHaveLength(20);
    expect(lines.map(parseGkgRow).every(Boolean)).toBe(true);
  });

  it("reads the date, domain, URL, organisations and people from their columns", () => {
    const row = parseGkgRow(lines[0])!;
    expect(row.domain).toBe("rttnews.com");
    expect(row.url).toMatch(/^https:\/\/www\.rttnews\.com\//);
    expect(row.orgs).toContain("wendy co");
    expect(row.persons).toContain("nelson peltz");
    expect(new Date(row.at).toISOString()).toMatch(/^2026-10-28T/);
  });

  it("decodes the entities GDELT writes into titles", () => {
    const everest = lines
      .map(parseGkgRow)
      .find((r) => r?.title.startsWith("Everest"))!;
    expect(everest.title).toContain("review – couple");
    expect(everest.title).not.toContain("&#x");
  });

  it("refuses a row that is not 27 columns, or has no title", () => {
    expect(parseGkgRow("")).toBeNull();
    expect(
      parseGkgRow(lines[0].split("\t").slice(0, 26).join("\t")),
    ).toBeNull();
    const untitled = lines[0].split("\t");
    untitled[26] = "";
    expect(parseGkgRow(untitled.join("\t"))).toBeNull();
  });
});

describe("trimSiteName", () => {
  it("drops a segment that names the site, and nothing else", () => {
    expect(
      trimSiteName(
        "Why Celestica Stock Jumped Today | The Motley Fool",
        "fool.com",
      ),
    ).toBe("Why Celestica Stock Jumped Today");
    expect(
      trimSiteName(
        "PCAR - PACCAR Inc Analysis | Morningstar",
        "morningstar.com",
      ),
    ).toBe("PCAR - PACCAR Inc Analysis");
    expect(
      trimSiteName(
        "FinancialContent - Hyatt Hotels (H) Q3 preview",
        "financialcontent.com",
      ),
    ).toBe("Hyatt Hotels (H) Q3 preview");
    expect(trimSiteName("Ranking 4 AI Power Stocks - Vertiv", "fool.com")).toBe(
      "Ranking 4 AI Power Stocks - Vertiv",
    );
  });
});

describe("slots", () => {
  it("names a slot as GDELT names its file", () => {
    const slot = Date.UTC(2026, 9, 29, 5, 15);
    expect(slotKey(slot)).toBe("20261029051500");
    expect(slotKey(slot + 14 * 60_000)).toBe("20261029051500");
    expect(slotFromKey("20261029051500")).toBe(slot);
    expect(slotFromKey("20261029051700")).toBeUndefined();
    expect(slotOf(slot + 60_000)).toBe(slot);
  });

  it("reads the newest GKG file from lastupdate.txt", () => {
    // As served on 29 October 2026.
    const text = [
      "50186 bfdb6b308fc7e11abe064cf775fb7850 http://data.gdeltproject.org/gdeltv2/20261029060000.export.CSV.zip",
      "64584 b5882980b1966fe633570c0962a5e3ce http://data.gdeltproject.org/gdeltv2/20261029060000.mentions.CSV.zip",
      "3179883 f31b353f40f6f9366d899e008f3f6562 http://data.gdeltproject.org/gdeltv2/20261029060000.gkg.csv.zip",
    ].join("\n");
    expect(newestListed(text)).toBe(Date.UTC(2026, 9, 29, 6, 0));
    expect(newestListed("nothing here")).toBeUndefined();
  });

  it("refuses a stamp that is not one", () => {
    expect(gkgTime("2026102906")).toBeUndefined();
  });
});
