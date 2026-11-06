import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { parseGkgRow, type GkgArticle } from "./gkg";
import { isArticle, outletOf } from "./newsDomains";
import {
  buildNameIndex,
  companyIdOf,
  companyNamed,
  companyOf,
  normName,
  primaryOf,
  rulesTagger,
  type Listing,
} from "./newsTagger";

/**
 * The tagger, against real rows.
 *
 * `fixtures/news/gkg-2026-10-28.tsv` is twenty rows of GDELT's GKG files for
 * 28 October 2026, unedited except that the columns the parser does not read
 * are blanked and the extras XML is cut to its `PAGE_TITLE`. The listings are
 * Nasdaq's universe rows and the SEC's ticker-map rows for the companies those
 * headlines touch, as both answered on 29 October. Nothing here is written by
 * hand, so a rule that passes these is a rule that works on the feed.
 */

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/news/${name}`, import.meta.url), "utf8");

const listings = JSON.parse(fixture("listings-2026-10-29.json")) as Listing[];
const index = buildNameIndex(listings);
const tagger = rulesTagger(index);

const rows = fixture("gkg-2026-10-28.tsv")
  .split("\n")
  .map(parseGkgRow)
  .filter((a): a is GkgArticle => a !== null);

const row = (start: string) => {
  const found = rows.find((r) => r.title.startsWith(start));
  if (!found) throw new Error(`no fixture row starts "${start}"`);
  return found;
};

/** `GOOG/GOOGL:about` for each tag, sorted, to compare against. */
const tags = (start: string) =>
  tagger
    .tag(row(start))
    .map((t) => `${t.symbols.join("/")}:${t.tier}`)
    .sort();

describe("rulesTagger — accepted", () => {
  it("tags the company a headline names", () => {
    expect(tags("Wendy's Shares Jump")).toEqual(["WEN:about"]);
    expect(tags("Micron recruits")).toEqual(["MU:about"]);
    expect(tags("Ford beats third-quarter")).toEqual(["F:about"]);
  });

  it("reads an explicit ticker, either way round", () => {
    expect(tags("GE HealthCare stock rises")).toEqual(["GEHC:about"]);
    expect(tags("Seagate Stock Q1")).toEqual(["STX:about"]);
  });

  it("tags every share class of one company together, through the alias table", () => {
    expect(tags("Google Earnings")).toEqual(["GOOG/GOOGL:about"]);
  });

  it("tags each company in a headline that names several", () => {
    expect(tags("OpenAI Is Buying Google's")).toEqual([
      "GOOG/GOOGL:about",
      "NVDA:about",
    ]);
    expect(tags("Better Cruise Stock Buy")).toEqual([
      "CCL:about",
      "NCLH:about",
    ]);
  });

  it("tags an ambiguous name when GDELT agrees and the headline has context", () => {
    // "Apple" alone is a word; GDELT found `apple inc`, and "App Store" and
    // "Payment" are company news.
    expect(tags("South Korea Fines Google And Apple")).toEqual([
      "AAPL:about",
      "GOOG/GOOGL:about",
    ]);
  });

  it("tags a one-word name GDELT agrees on, with the site name trimmed off", () => {
    expect(row("Why Celestica Stock Jumped Today").title).toBe(
      "Why Celestica Stock Jumped Today",
    );
    expect(tags("Why Celestica Stock Jumped Today")).toEqual(["CLS:about"]);
  });

  it("tags a body-only company as mentions", () => {
    expect(tags("Here are the major earnings after the close")).toEqual([
      "F:mentions",
      "MSFT:mentions",
    ]);
  });
});

describe("rulesTagger — rejected", () => {
  it('reads a common word in lower case as the word: "shell companies"', () => {
    expect(tags("B.C.'s next premier")).toEqual([]);
  });

  it("does not read a person's surname as a company, in the headline or the body", () => {
    // GDELT lists `pearson` as an organisation here, and `allison pearson` as a person.
    expect(row("Allison Pearson").orgs).toContain("pearson");
    expect(tags("Allison Pearson")).toEqual([]);
  });

  it("needs GDELT to agree before a one-word name is tagged (strict rule 2)", () => {
    // GDELT found no organisation called Everest in a film review — and none
    // called Dropbox in this row, which is the cost of the strict rule.
    expect(tags("Everest: The Other Side review")).toEqual([]);
    expect(tags("Dropbox Drops the Layoffs Hammer")).toEqual([
      "GOOG/GOOGL:mentions",
    ]);
  });

  it("does not read the exchange in an explicit ticker as Nasdaq, Inc.", () => {
    expect(tags("Commercial Bancgroup")).not.toContain("NDAQ:about");
  });

  it('does not read "News & Analysis" as News Corp', () => {
    expect(tags("Revolution Medicines (RVMD)")).toEqual(["RVMD:about"]);
  });
});

describe("the outlet allow-list and the page filter", () => {
  it("keeps the business, trade and general press", () => {
    expect(outletOf("rttnews.com")).toBe("business");
    expect(outletOf("digitimes.com")).toBe("trade");
    expect(outletOf("theguardian.com")).toBe("general");
    expect(outletOf("asia.nikkei.com")).toBe("business");
  });

  it("drops syndication, generated pages, press-release wires", () => {
    expect(outletOf(row("FTC Sues Dollar General").domain)).toBeUndefined();
    expect(outletOf(row("Kaplan Fox").domain)).toBeUndefined();
    expect(outletOf(row("Commercial Bancgroup").domain)).toBeUndefined();
    expect(outletOf("co.uk")).toBeUndefined();
  });

  it("drops quote pages on listed outlets", () => {
    expect(isArticle(row("Revolution Medicines (RVMD)").url)).toBe(false);
    expect(isArticle(row("PCAR - PACCAR").url)).toBe(false);
    expect(isArticle(row("Wendy's Shares Jump").url)).toBe(true);
    // Seen in live files on 29 October 2026.
    expect(
      isArticle(
        "https://www.theglobeandmail.com/investing/markets/stocks/GOOG-T/",
      ),
    ).toBe(false);
    expect(isArticle("https://www.fool.com/quote/nyse/adt/")).toBe(false);
    expect(isArticle(row("Why Celestica Stock Jumped Today").url)).toBe(true);
  });
});

describe("companies", () => {
  it("gives share classes one id: the CIK, ten digits", () => {
    expect(companyOf(index, "GOOGL")?.id).toBe("0001652044");
    expect(companyOf(index, "GOOG")?.id).toBe("0001652044");
    expect(companyOf(index, "GOOG")?.symbols).toEqual(["GOOG", "GOOGL"]);
  });

  it("falls back to the primary ticker where the SEC has no row", () => {
    // TowneBank reports to its bank regulator, not the SEC.
    expect(listings.find((l) => l.symbol === "TOWN")?.cik).toBeUndefined();
    expect(companyOf(index, "TOWN")?.id).toBe("T-TOWN");
  });

  it("picks the primary ticker by length, then alphabet, ignoring separators", () => {
    expect(primaryOf(["GOOGL", "GOOG"])).toBe("GOOG");
    expect(primaryOf(["BRK.B", "BRK.A"])).toBe("BRK.A");
    expect(companyIdOf(undefined, ["NWSA", "NWS"])).toBe("T-NWS");
    expect(companyIdOf(1652044, ["GOOG"])).toBe("0001652044");
  });

  it("accepts any spelling of a share class, and answers nothing for an unknown ticker", () => {
    expect(companyOf(index, "nwsa")?.symbols).toEqual(["NWS", "NWSA"]);
    expect(companyOf(index, "ZZZZ")).toBeUndefined();
  });

  it("resolves a company by name the same way a headline does", () => {
    expect(companyNamed(index, "Google")?.id).toBe("0001652044");
    expect(companyNamed(index, "Alphabet Inc.")?.id).toBe("0001652044");
    expect(companyNamed(index, "Pearson")?.symbols).toEqual(["PSO"]);
  });

  it("names a company as Nasdaq names its primary listing, without the security", () => {
    expect(companyOf(index, "GOOGL")?.name).toBe("Alphabet Inc.");
  });
});

describe("normName", () => {
  it("drops legal forms, possessives, punctuation and the security", () => {
    expect(normName("Wendy's Company (The)")).toBe("wendy");
    expect(normName("Alphabet Inc. Class C Capital Stock")).toBe("alphabet");
    expect(normName("JPMorgan Chase & Co.")).toBe("jpmorgan chase");
    expect(normName("Amazon Labor Union")).toBe("amazon labor union");
  });
});
