import { describe, expect, it } from "vitest";

import type {
  ApiCongressFiling,
  ApiCongressMember,
  ApiCongressTrade,
} from "$lib/data/api";
import type { FilingEntry, MemberYearPack, PackRow } from "./congressArchive";
import type { StoredHoldings } from "./congressHoldings";
import {
  filingOf,
  holdingsLine,
  holdingsOf,
  issuersOf,
  memberSentence,
  memberStats,
  memberTradesOf,
  memberYearsOf,
  mostTraded,
  paperLine,
  timelineOf,
  valueLabel,
} from "./congressMember";
import { VALUE_BANDS } from "./houseAnnual";

const PELOSI: ApiCongressMember = {
  id: "P000197",
  name: "Nancy Pelosi",
  party: "D",
  chamber: "house",
  state: "CA",
  district: 11,
};

const row = (over: Partial<PackRow>): PackRow => ({
  filing: "H-20035143",
  index: 0,
  filed: "2026-08-21",
  member: "P000197",
  traded: "2026-07-23",
  type: "P",
  owner: "SP",
  band: 6,
  amount: "",
  asset: "Bloom Energy Corporation - Class A (BE) [ST]",
  assetType: "ST",
  symbol: "BE",
  ...over,
});

const pack = (
  year: number,
  rows: PackRow[],
  member = "P000197",
): MemberYearPack => ({
  member,
  year,
  rows,
  updatedAt: 0,
  expireAt: 0,
});

const entry = (over: Partial<FilingEntry>): FilingEntry => ({
  id: "H-20035143",
  filed: "2026-08-21",
  state: "read",
  year: 2026,
  member: "P000197",
  name: "Pelosi, Nancy",
  seat: "CA11",
  ...over,
});

const url = (e: FilingEntry) => `https://clerk/${e.year}/${e.id}.pdf`;

const trade = (over: Partial<ApiCongressTrade>): ApiCongressTrade => ({
  id: "H-1#0",
  chamber: "house",
  filing: "H-1",
  url: "u",
  member: "P000197",
  filer: "Nancy Pelosi",
  traded: "2026-07-23",
  filed: "2026-08-21",
  kind: "purchase",
  owner: "spouse",
  band: 5,
  amount: "$500,001 - $1,000,000",
  asset: "Bloom Energy Corporation - Class A (BE) [ST]",
  symbol: "BE",
  ...over,
});

describe("memberYearsOf", () => {
  it("reads the trade year before the cut-off’s, for a late filer’s December", () => {
    expect(memberYearsOf("2026-05-01", "2026-11-01")).toEqual([2025, 2026]);
    expect(memberYearsOf("2026-07-03", "2027-01-03")).toEqual([
      2025, 2026, 2027,
    ]);
  });
});

describe("memberTradesOf", () => {
  it("keeps rows filed in the window, standing, newest filing first", () => {
    const packs = [
      pack(2025, [
        row({
          filing: "H-20030001",
          filed: "2026-01-10",
          traded: "2025-12-20",
        }),
      ]),
      pack(2026, [
        row({ index: 0 }),
        row({ index: 1, asset: "Intel Corp (INTC) [ST]", symbol: "INTC" }),
        row({
          filing: "H-20035553",
          filed: "2026-10-02",
          traded: "2026-09-08",
        }),
        row({
          filing: "H-20035553",
          index: 1,
          filed: "2026-10-02",
          mark: "R:H-20035999#0",
        }),
      ]),
    ];
    const entries = new Map(
      [entry({}), entry({ id: "H-20035553", filed: "2026-10-02" })].map((e) => [
        e.id,
        e,
      ]),
    );
    const out = memberTradesOf(
      packs,
      PELOSI,
      entries,
      "2026-05-01",
      "2026-11-01",
      url,
    );
    expect(out.map((t) => t.id)).toEqual([
      "H-20035553#0",
      "H-20035143#0",
      "H-20035143#1",
    ]);
    expect(out[0].url).toBe("https://clerk/2026/H-20035553.pdf");
    expect(out[0].filer).toBe("Nancy Pelosi");
    expect(out[0].owner).toBe("spouse");
  });

  it("links a row its member document does not list by the filing year", () => {
    const out = memberTradesOf(
      [pack(2026, [row({})])],
      PELOSI,
      new Map(),
      "2026-05-01",
      "2026-11-01",
      url,
    );
    expect(out[0].url).toBe("https://clerk/2026/H-20035143.pdf");
    expect(out[0].seat).toBe("CA11");
    expect(out[0].filer).toBe("Nancy Pelosi");
  });

  it("draws nothing for paper, and nothing from another member’s pack", () => {
    const entries = new Map([[entry({}).id, entry({ state: "paper" })]]);
    expect(
      memberTradesOf(
        [pack(2026, [row({})])],
        PELOSI,
        entries,
        "2026-05-01",
        "2026-11-01",
        url,
      ),
    ).toEqual([]);
    expect(
      memberTradesOf(
        [pack(2026, [row({})], "K000389")],
        PELOSI,
        new Map(),
        "2026-05-01",
        "2026-11-01",
        url,
      ),
    ).toEqual([]);
  });

  it("skips a missing pack", () => {
    expect(
      memberTradesOf(
        [null, null],
        PELOSI,
        new Map(),
        "2026-05-01",
        "2026-11-01",
        url,
      ),
    ).toEqual([]);
  });
});

describe("filingOf and holdingsOf", () => {
  it("carries the self-check only when both counts are there", () => {
    const f = filingOf(entry({ pages: 2, expected: 7, read: 7 }), "u");
    expect(f).toEqual({
      id: "H-20035143",
      filed: "2026-08-21",
      url: "u",
      state: "read",
      pages: 2,
      rows: { expected: 7, read: 7 },
    });
    expect(filingOf(entry({ state: "paper" }), "u").rows).toBeUndefined();
  });

  it("turns owner codes into the wire’s words, a blank staying absent", () => {
    const stored: StoredHoldings = {
      id: "H-10075701",
      docId: "10075701",
      year: 2025,
      filed: "2026-05-15",
      url: "u",
      kind: "annual",
      state: "read",
      scheduleA: "table",
      expected: 2,
      read: 2,
      storedAt: 0,
      assets: [
        {
          page: 1,
          asset: "Visa Inc. (V) [ST]",
          owner: "SP",
          symbol: "V",
          valueBand: 9,
          value: "$5,000,001 - $25,000,000",
          subholding: "Schwab",
        },
        {
          page: 2,
          asset: "The Art of Power Book Contract [IP]",
          value: "Undetermined",
          assetType: "IP",
          unread: ["owner"],
        },
      ],
    };
    const h = holdingsOf(stored);
    expect(h.rows).toEqual({ expected: 2, read: 2 });
    expect(h.assets![0]).toMatchObject({
      owner: "spouse",
      symbol: "V",
      band: 9,
      account: "Schwab",
    });
    expect(h.assets![1].owner).toBeUndefined();
    expect(h.assets![1].band).toBeUndefined();
    expect(h.assets![1].unread).toEqual(["owner"]);
  });
});

describe("valueLabel", () => {
  it("has a short label for each of Schedule A’s thirteen steps", () => {
    for (let i = 0; i < VALUE_BANDS.length; i++)
      expect(valueLabel({ band: i, value: VALUE_BANDS[i].label })).not.toBe(
        "—",
      );
    expect(valueLabel({ band: 0, value: "None" })).toBe("None");
    expect(valueLabel({ band: 12, value: "Spouse/DC Over $1,000,000" })).toBe(
      "Spouse/DC over $1M",
    );
  });

  it("prints an exact figure or Undetermined as filed, and a blank as a dash", () => {
    expect(valueLabel({ value: "Undetermined" })).toBe("Undetermined");
    expect(valueLabel({ value: "$13,482" })).toBe("$13,482");
    expect(valueLabel({ value: "" })).toBe("—");
  });
});

describe("holdingsLine", () => {
  const h = {
    id: "H-1",
    year: 2025,
    filed: "2026-05-15",
    url: "u",
    kind: "annual" as const,
    state: "read" as const,
  };
  it("says which report, when filed, and that it is a year behind and not added to", () => {
    expect(holdingsLine(h)).toBe(
      "From the 2025 annual report, filed May 15, 2026. It is a year behind, and trades filed since are not added to it.",
    );
  });
  it("says paper is not transcribed", () => {
    expect(holdingsLine({ ...h, state: "paper", kind: "amendment" })).toBe(
      "The 2025 annual report (amended), filed May 15, 2026, is on paper and not transcribed.",
    );
  });
});

describe("issuers and most traded", () => {
  const trades = [
    trade({ id: "a" }),
    trade({ id: "b" }),
    trade({ id: "c", symbol: "INTC", asset: "Intel Corp (INTC) [ST]" }),
    trade({ id: "d", symbol: undefined, asset: "REOF XXX, LLC [AB]" }),
    trade({ id: "e", symbol: undefined, asset: "REOF XXX, LLC [AB]" }),
    trade({ id: "f", symbol: undefined, asset: "?", unread: ["asset"] }),
  ];

  it("counts an issuer by symbol, else by name, and never an unread asset", () => {
    const out = issuersOf(trades);
    expect(out.map((i) => [i.symbol ?? i.name, i.trades])).toEqual([
      ["BE", 2],
      ["REOF XXX, LLC", 2],
      ["INTC", 1],
    ]);
  });

  it("says what the list leaves out", () => {
    expect(mostTraded(trades, 2).rest).toEqual({ trades: 1, issuers: 1 });
    expect(mostTraded(trades).rest).toEqual({ trades: 0, issuers: 0 });
  });

  it("tiles count trades, every filing, issuers and the newest trade date", () => {
    const filings: ApiCongressFiling[] = [
      { id: "H-1", filed: "2026-08-21", url: "u", state: "read" },
      { id: "H-2", filed: "2026-09-01", url: "u", state: "paper" },
    ];
    expect(
      memberStats(
        [...trades, trade({ id: "g", traded: "2026-09-08" })],
        filings,
      ),
    ).toEqual({
      trades: 7,
      filings: 2,
      issuers: 3,
      lastTraded: "2026-09-08",
    });
    expect(memberStats([], []).lastTraded).toBeUndefined();
  });
});

describe("memberSentence", () => {
  const today = "2026-11-01";

  it("names the side, the dates, the leading issuer and a uniform owner — never an amount", () => {
    const trades = [
      trade({ id: "1", traded: "2026-07-23" }),
      trade({ id: "2", traded: "2026-07-23" }),
      trade({
        id: "3",
        traded: "2026-07-27",
        symbol: "INTC",
        asset: "Intel Corp (INTC) [ST]",
      }),
      trade({
        id: "4",
        traded: "2026-09-07",
        symbol: undefined,
        asset: "REOF XXX, LLC [AB]",
      }),
    ];
    const s = memberSentence({ name: "Nancy Pelosi", trades, paper: 0, today });
    expect(s).toBe(
      "Nancy Pelosi disclosed four trades in the last six months, all of them purchases made between July 23 and September 7 — two in Bloom Energy Corporation - Class A, every one in a spouse’s name.",
    );
    expect(s).not.toMatch(/\$/);
  });

  it("mixes, names no leader on a tie, and leaves a mixed owner out", () => {
    const trades = [
      trade({ id: "1", kind: "sale", owner: undefined }),
      trade({ id: "2", symbol: "INTC", asset: "Intel (INTC) [ST]" }),
    ];
    expect(memberSentence({ name: "Ro Khanna", trades, paper: 0, today })).toBe(
      "Ro Khanna disclosed two trades in the last six months, one purchase and one sale.",
    );
  });

  it("one trade, and the year when it is not this one", () => {
    expect(
      memberSentence({
        name: "X Y",
        trades: [trade({ traded: "2025-12-30", kind: "sale", owner: "joint" })],
        paper: 0,
        today,
      }),
    ).toBe(
      "X Y disclosed one trade in the last six months, a sale made on December 30, 2025 — in joint names.",
    );
  });

  it("says when everything was on paper, and when there is nothing", () => {
    expect(
      memberSentence({ name: "Ro Khanna", trades: [], paper: 3, today }),
    ).toBe(
      "Ro Khanna filed three reports in the last six months, all on paper, so none of the trades are itemised.",
    );
    expect(
      memberSentence({ name: "Ro Khanna", trades: [], paper: 0, today }),
    ).toBe("No trades disclosed by Ro Khanna in the last six months.");
  });
});

describe("memberSentence, failed", () => {
  it('never says "no trades" when the trades could not be read', () => {
    expect(
      memberSentence({
        name: "Nancy Pelosi",
        trades: [],
        paper: 0,
        today: "2026-11-01",
        failed: true,
      }),
    ).toBe(
      "Nancy Pelosi’s trades could not be read; the filings and holdings below stand on their own.",
    );
  });
});

describe("paperLine", () => {
  it("is empty for none, and counts reports", () => {
    const f = (state: ApiCongressFiling["state"]): ApiCongressFiling => ({
      id: "H",
      filed: "2026-08-01",
      url: "u",
      state,
    });
    expect(paperLine([f("read")])).toBe("");
    expect(paperLine([f("paper")])).toBe(
      "One report filed on paper, not itemised",
    );
    expect(paperLine([f("paper"), f("paper"), f("read")])).toBe(
      "2 reports filed on paper, not itemised",
    );
  });
});

describe("timelineOf", () => {
  it("places by date traded, purchases up, sales down, a day’s trades side by side", () => {
    const t = timelineOf(
      [
        trade({ id: "a", traded: "2026-05-01", band: 0 }),
        trade({ id: "b", traded: "2026-05-01", band: 10 }),
        trade({ id: "c", traded: "2026-05-01", kind: "sale", band: 9 }),
        trade({ id: "d", traded: undefined }),
        trade({
          id: "e",
          traded: "2026-11-01",
          kind: "exchange",
          band: undefined,
        }),
      ],
      "2026-05-01",
      "2026-11-01",
    );
    expect(t.marks.map((m) => [m.id, m.x, m.side, m.slot, m.steps])).toEqual([
      ["a", 0, "up", 0, 1],
      ["b", 0, "up", 1, 7],
      ["c", 0, "down", 0, 10],
      ["e", 1, "none", 0, 1],
    ]);
    expect(t.months.map((m) => m.month)).toEqual([
      "2026-06",
      "2026-07",
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
    ]);
    expect(t.months.at(-1)!.x).toBe(1);
  });

  it("reaches back for a late filing’s older trade", () => {
    const t = timelineOf(
      [trade({ traded: "2026-03-15" })],
      "2026-05-01",
      "2026-11-01",
    );
    expect(t.from).toBe("2026-03-15");
    expect(t.marks[0].x).toBe(0);
  });
});
