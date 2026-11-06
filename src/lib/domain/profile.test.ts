import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  articleOf,
  ceoOf,
  current,
  employeesOf,
  entityOf,
  EXCERPT_CHARS,
  excerptOf,
  filedPlaceOf,
  foundersOf,
  hostOf,
  imageTypeOf,
  inceptionOf,
  leadOf,
  logoOf,
  partialDate,
  placeCase,
  statementsOf,
  wikidataPlaceOf,
  type SparqlResults,
  type Statement,
  type WikipediaSummary,
} from "./profile";

/* Recorded from query.wikidata.org on 2026-10-31, with the queries `server/sources/wikidata.ts` sends. */
const fixture = (name: string): SparqlResults =>
  JSON.parse(
    readFileSync(
      new URL(`./fixtures/profile/${name}.json`, import.meta.url),
      "utf8",
    ),
  );
const recorded = (symbol: string) =>
  statementsOf(fixture(`${symbol}.wikidata`));
const of = (symbol: string, prop: string) => recorded(symbol).get(prop) ?? [];

const TODAY = "2026-10-31";

const st = (over: Partial<Statement>): Statement => ({
  prop: "P169",
  value: "Q1",
  label: "Someone",
  preferred: false,
  ...over,
});

describe("the CEO, from recorded answers", () => {
  it("does not name Robert Noyce, or anyone, as Intel’s CEO", () => {
    // The trap: nine statements, every one ended or undated. Noyce
    // (1968–1975) comes back first in more than one ordering, and Michelle
    // Johnston Holthaus has no dates at all — she was interim co-CEO for
    // three months. Lip-Bu Tan is not there. Nothing is current.
    const ceos = of("INTC", "P169");
    expect(ceos.length).toBe(9);
    expect(ceos.map((s) => s.label)).toContain("Robert Noyce");
    expect(ceoOf(ceos, TODAY)).toBeUndefined();
  });

  it("takes Apple’s preferred statement once it has started, and Tim Cook’s term as ended", () => {
    expect(ceoOf(of("AAPL", "P169"), TODAY)).toEqual({
      name: "John Ternus",
      since: 2026,
    });
  });

  it("does not take a successor who has not started yet", () => {
    // The same answer read in July 2026: Cook's end is still ahead, so he is current.
    expect(ceoOf(of("AAPL", "P169"), "2026-07-01")).toEqual({
      name: "Tim Cook",
      since: 2011,
    });
  });

  it("takes a dated statement with no end when it is the only one", () => {
    expect(ceoOf(of("NVDA", "P169"), TODAY)).toEqual({
      name: "Jensen Huang",
      since: 1993,
    });
    expect(ceoOf(of("JPM", "P169"), TODAY)).toEqual({
      name: "Jamie Dimon",
      since: 2004,
    });
    expect(ceoOf(of("BRK", "P169"), TODAY)).toEqual({
      name: "Greg Abel",
      since: 2026,
    });
  });
});

describe("current", () => {
  it("rejects an unended statement that a later one superseded", () => {
    // Intel's Noyce with his end date missing: Moore started after him, so he is stale.
    const noyce = st({
      label: "Robert Noyce",
      value: "Q1",
      start: "1968-01-01T00:00:00Z",
    });
    const moore = st({
      label: "Gordon Moore",
      value: "Q2",
      start: "1975-01-01T00:00:00Z",
      end: "1987-01-01T00:00:00Z",
    });
    expect(current([noyce, moore], TODAY)).toBeUndefined();
  });

  it("takes the latest start among unended statements", () => {
    const a = st({ value: "Q1", label: "A", start: "2010-01-01T00:00:00Z" });
    const b = st({ value: "Q2", label: "B", start: "2020-01-01T00:00:00Z" });
    expect(current([a, b], TODAY)?.label).toBe("B");
  });

  it("refuses two equally current statements that disagree", () => {
    const a = st({ value: "Q1", preferred: true });
    const b = st({ value: "Q2", preferred: true });
    expect(current([a, b], TODAY)).toBeUndefined();
  });

  it("takes a lone undated statement only when asked to", () => {
    const only = st({ label: "Santa Clara" });
    expect(current([only], TODAY)).toBeUndefined();
    expect(current([only], TODAY, { undated: true })?.label).toBe(
      "Santa Clara",
    );
    expect(
      current([only, st({ value: "Q2" })], TODAY, { undated: true }),
    ).toBeUndefined();
  });
});

describe("the other Wikidata facts, from recorded answers", () => {
  it("keeps the precision an inception was given", () => {
    expect(inceptionOf(of("INTC", "P571"))).toBe("1968-07-18");
    // Berkshire: 1839, 1955 (preferred) and 1998 — the preferred one wins.
    expect(inceptionOf(of("BRK", "P571"))).toBe("1955");
  });

  it("gives no inception when unranked statements disagree", () => {
    // Walmart: 1962 (the first store) and 1969 (incorporated), both normal rank.
    expect(inceptionOf(of("WMT", "P571"))).toBeUndefined();
    expect(inceptionOf(of("JPM", "P571"))).toBeUndefined();
  });

  it("names the founders, sorted, and drops one with no name", () => {
    expect(foundersOf(of("INTC", "P112"))).toEqual([
      "Andrew Grove",
      "Gordon Moore",
      "Robert Noyce",
    ]);
    expect(foundersOf(of("JPM", "P112"))).toBeUndefined();
    expect(
      foundersOf([st({ label: "Q332591" }), st({ label: "Steve Jobs" })]),
    ).toEqual(["Steve Jobs"]);
  });

  it("takes the latest dated headcount", () => {
    expect(employeesOf(of("INTC", "P1128"))).toEqual({
      count: 121100,
      asOf: "2021",
    });
    expect(employeesOf([st({ prop: "P1128", value: "500" })])).toBeUndefined();
  });

  it("takes the preferred logo, else the dated one still in use", () => {
    expect(logoOf(of("INTC", "P154"), TODAY)?.file).toBe("Intel logo 2023.svg");
    expect(logoOf(of("WMT", "P154"), TODAY)?.file).toBe(
      "Walmart logo (2025).svg",
    );
    // Apple: "black" since 1998, "white" undated — the dated one.
    expect(logoOf(of("AAPL", "P154"), TODAY)).toEqual({
      file: "Apple logo black.svg",
      page: "https://commons.wikimedia.org/wiki/File:Apple_logo_black.svg",
    });
  });

  it("takes Wikidata’s headquarters where it is preferred or alone", () => {
    // Apple Park (undated) beside Cupertino (preferred since 2018).
    expect(wikidataPlaceOf(of("AAPL", "P159"), TODAY)).toBe("Cupertino");
    expect(wikidataPlaceOf(of("NVDA", "P159"), TODAY)).toBe("Santa Clara");
  });
});

describe("entityOf", () => {
  it("prefers the CIK, and falls back to the ticker", () => {
    expect(entityOf(fixture("INTC.entity"))).toBe("Q248");
    // LoveSac has no CIK on Wikidata; its Nasdaq ticker finds it.
    expect(entityOf(fixture("LOVE.entity"))).toBe("Q6690181");
    expect(entityOf(fixture("SPY.entity"))).toBeUndefined();
  });

  it("refuses a key that names two entities", () => {
    const row = (c: string, by: string) => ({
      c: { type: "uri", value: `http://www.wikidata.org/entity/${c}` },
      by: { type: "literal", value: by },
    });
    expect(
      entityOf({
        results: { bindings: [row("Q1", "ticker"), row("Q2", "ticker")] },
      }),
    ).toBeUndefined();
    expect(
      entityOf({
        results: {
          bindings: [
            row("Q1", "cik"),
            row("Q2", "ticker"),
            row("Q3", "ticker"),
          ],
        },
      }),
    ).toBe("Q1");
  });
});

describe("partialDate", () => {
  it("keeps exactly what the precision covers", () => {
    expect(partialDate("1968-07-18T00:00:00Z", 11)).toBe("1968-07-18");
    expect(partialDate("1976-04-01T00:00:00Z", 10)).toBe("1976-04");
    expect(partialDate("1968-01-01T00:00:00Z", 9)).toBe("1968");
    expect(partialDate("1800-01-01T00:00:00Z", 7)).toBeUndefined();
    expect(partialDate("-0500-01-01T00:00:00Z", 9)).toBeUndefined();
    expect(partialDate(undefined, 11)).toBeUndefined();
  });
});

describe("filedPlaceOf", () => {
  it("reads the business address the company files", () => {
    expect(
      filedPlaceOf(
        { city: "SANTA CLARA", stateOrCountry: "CA" },
        "Semiconductors & Related Devices",
      ),
    ).toBe("Santa Clara, CA");
    expect(
      filedPlaceOf(
        {
          city: "HSINCHU",
          stateOrCountry: null,
          country: "Taiwan",
          isForeignLocation: 1,
        },
        "Semiconductors",
      ),
    ).toBe("Hsinchu, Taiwan");
  });

  it("gives a trust no headquarters", () => {
    // SPY files from its administrator's address and has no industry code.
    expect(
      filedPlaceOf({ city: "NEW YORK", stateOrCountry: "NY" }, ""),
    ).toBeUndefined();
  });

  it("cases a city as it is written", () => {
    expect(placeCase("MCLEAN")).toBe("McLean");
    expect(placeCase("ST. LOUIS")).toBe("St. Louis");
    expect(placeCase("WINSTON-SALEM")).toBe("Winston-Salem");
  });
});

/* Recorded from en.wikipedia.org's REST `page/summary` on 2026-10-31. */
const summary = (name: string): WikipediaSummary =>
  JSON.parse(
    readFileSync(
      new URL(`./fixtures/profile/${name}.wikipedia.json`, import.meta.url),
      "utf8",
    ),
  );

describe("articleOf", () => {
  it("reads the English sitelink the entity query carries", () => {
    expect(articleOf(fixture("INTC.entity"), "Q248")).toBe("Intel");
    expect(articleOf(fixture("LOVE.entity"), "Q6690181")).toBe("LoveSac");
  });

  it("decodes the title and gives back its spaces", () => {
    const rows = {
      results: {
        bindings: [
          {
            c: { type: "uri", value: "http://www.wikidata.org/entity/Q312" },
            article: {
              type: "uri",
              value: "https://en.wikipedia.org/wiki/Apple_Inc.",
            },
          },
          {
            c: { type: "uri", value: "http://www.wikidata.org/entity/Q1" },
            article: {
              type: "uri",
              value: "https://en.wikipedia.org/wiki/Nestl%C3%A9",
            },
          },
        ],
      },
    };
    expect(articleOf(rows, "Q312")).toBe("Apple Inc.");
    expect(articleOf(rows, "Q1")).toBe("Nestlé");
  });

  it("is absent for an entity with no English article, never another entity's", () => {
    expect(articleOf(fixture("SPY.entity"), "Q1")).toBeUndefined();
    expect(articleOf(fixture("INTC.entity"), "Q6690181")).toBeUndefined();
    expect(
      articleOf(
        {
          results: {
            bindings: [
              {
                c: { type: "uri", value: "http://www.wikidata.org/entity/Q9" },
                by: { type: "literal", value: "ticker" },
              },
            ],
          },
        },
        "Q9",
      ),
    ).toBeUndefined();
  });
});

describe("leadOf", () => {
  it("is the article's first paragraph, as Wikipedia has it", () => {
    const intel = leadOf(summary("INTC"), "Q248");
    expect(intel).toEqual({
      text: summary("INTC").extract,
      title: "Intel",
      url: "https://en.wikipedia.org/wiki/Intel",
    });
    expect(intel!.text).toMatch(
      /^Intel Corporation is an American multinational/,
    );
    // Longer than the excerpt, so "More" has something to open.
    expect(intel!.text.length).toBeGreaterThan(EXCERPT_CHARS);
  });

  it("keeps the summary's own removal of the pronunciation, and edits nothing else", () => {
    const nvidia = leadOf(summary("NVDA"), "Q182477");
    expect(nvidia?.text).toMatch(/^Nvidia Corporation is an American/);
    expect(nvidia?.text).toContain("(GPUs)");
  });

  it("is absent for a disambiguation page", () => {
    const mercury = summary("Mercury");
    expect(mercury.type).toBe("disambiguation");
    expect(leadOf(mercury, mercury.wikibase_item!)).toBeUndefined();
  });

  it("is absent when the page is another entity's article", () => {
    // A sitelink that now redirects into a parent's page lands on the parent.
    expect(leadOf(summary("INTC"), "Q182477")).toBeUndefined();
    expect(
      leadOf({ ...summary("AAPL"), wikibase_item: undefined }, "Q312"),
    ).toBeUndefined();
  });

  it("is absent for nothing, and collapses only whitespace", () => {
    expect(leadOf(null, "Q248")).toBeUndefined();
    expect(
      leadOf({ ...summary("INTC"), extract: " \n " }, "Q248"),
    ).toBeUndefined();
    expect(
      leadOf({ ...summary("INTC"), type: "no-extract" }, "Q248"),
    ).toBeUndefined();
    expect(
      leadOf({ ...summary("INTC"), extract: "Intel  is\na company." }, "Q248")
        ?.text,
    ).toBe("Intel is a company.");
  });
});

describe("imageTypeOf", () => {
  const bytes = (s: string) => new TextEncoder().encode(s);

  it("serves bytes that are the type their name says", () => {
    expect(
      imageTypeOf(
        bytes(
          '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>',
        ),
        "Intel logo 2023.svg",
      ),
    ).toBe("image/svg+xml");
    expect(
      imageTypeOf(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]),
        "a.png",
      ),
    ).toBe("image/png");
  });

  it("refuses a mismatch, a page, or a name that is not an image", () => {
    expect(
      imageTypeOf(bytes("<!doctype html><html><svg></svg></html>"), "a.svg"),
    ).toBeUndefined();
    expect(
      imageTypeOf(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), "a.svg"),
    ).toBeUndefined();
    expect(imageTypeOf(bytes("<svg></svg>"), "a.pdf")).toBeUndefined();
  });
});

describe("on screen", () => {
  it("cuts a long description at a sentence, and leaves a short one whole", () => {
    const short = "NVIDIA is the world leader in AI and accelerated computing.";
    expect(excerptOf(short)).toEqual({ text: short, cut: false });
    const long = `${"A".repeat(200)}. ${"b ".repeat(100)}`;
    expect(excerptOf(long)).toEqual({ text: `${"A".repeat(200)}.`, cut: true });
  });

  it("names a website by its host", () => {
    expect(hostOf("https://www.intel.com")).toBe("intel.com");
    expect(hostOf("javascript:alert(1)")).toBeUndefined();
  });
});
