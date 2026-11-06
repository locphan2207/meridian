import { describe, expect, it } from "vitest";

import type {
  ApiChamber,
  ApiChamberState,
  ApiCongressMember,
  ApiCongressTrade,
} from "$lib/data/api";
import {
  emptyLedger,
  type FilingEntry,
  type MonthPack,
  type PackRow,
} from "./congressArchive";
import {
  SENATE_ABSENT,
  activityLabel,
  amountLabel,
  assetName,
  bandSteps,
  delayCaption,
  delaySentence,
  emptySentence,
  feedSentence,
  filedSeatLabel,
  filerName,
  filingDelay,
  houseState,
  initials,
  isFeedWindow,
  kindLabel,
  matchesMember,
  monthsOf,
  mostActive,
  seatLabel,
  tradesOf,
  windowSince,
} from "./congressFeed";

const NOW = Date.parse("2026-11-01T13:20:00Z");
const DAY = 86_400_000;

const row = (over: Partial<PackRow>): PackRow => ({
  filing: "H-20030001",
  index: 0,
  filed: "2026-10-27",
  member: "S000250",
  traded: "2026-10-20",
  type: "S",
  band: 0,
  amount: "$1,001 - $15,000",
  asset: "Walt Disney Company (DIS) [ST]",
  assetType: "ST",
  ticker: "DIS",
  symbol: "DIS",
  ...over,
});

const entry = (over: Partial<FilingEntry>): FilingEntry => ({
  id: "H-20030001",
  filed: "2026-10-27",
  state: "read",
  year: 2026,
  member: "S000250",
  name: "Sessions, Pete",
  seat: "TX17",
  ...over,
});

const pack = (
  month: string,
  filings: FilingEntry[],
  rows: PackRow[],
): MonthPack => ({
  month,
  filings,
  rows,
  updatedAt: NOW,
  expireAt: NOW + 200 * DAY,
});

const url = (e: FilingEntry) => `https://example.test/${e.year}/${e.id}.pdf`;

const trade = (over: Partial<ApiCongressTrade>): ApiCongressTrade => ({
  id: "H-1#0",
  chamber: "house",
  filing: "H-1",
  url: "u",
  filer: "Pete Sessions",
  member: "S000250",
  filed: "2026-10-27",
  traded: "2026-10-20",
  kind: "sale",
  amount: "$1,001 - $15,000",
  band: 0,
  asset: "x",
  ...over,
});

const MEMBERS: Record<string, ApiCongressMember> = {
  S000250: {
    id: "S000250",
    name: "Pete Sessions",
    party: "R",
    chamber: "house",
    state: "TX",
    district: 17,
  },
  H001082: {
    id: "H001082",
    name: "Kevin Hern",
    party: "R",
    chamber: "house",
    state: "OK",
    district: 1,
  },
};

const HOUSE_ONLY: Record<ApiChamber, ApiChamberState> = {
  house: { state: "ok", through: "2026-10-30" },
  senate: SENATE_ABSENT,
};

describe("the window", () => {
  it("is 14D, 30D or 90D and nothing else", () => {
    expect(["14D", "30D", "90D"].every(isFeedWindow)).toBe(true);
    expect(
      ["1Y", "6M", "x", "", null, undefined, "14d"].some(isFeedWindow),
    ).toBe(false);
  });

  it("counts back from today, today included, and reads every month it touches", () => {
    expect(windowSince("2026-11-01", "14D")).toBe("2026-10-19");
    expect(windowSince("2026-11-01", "90D")).toBe("2026-08-04");
    expect(monthsOf("2026-08-04", "2026-11-01")).toEqual([
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
    ]);
    expect(monthsOf("2025-12-20", "2026-01-02")).toEqual([
      "2025-12",
      "2026-01",
    ]);
    expect(monthsOf("2026-10-19", "2026-10-31")).toEqual(["2026-10"]);
  });
});

describe("the rows a window shows", () => {
  const packs = [
    pack(
      "2026-10",
      [
        entry({}),
        entry({
          id: "H-20030002",
          filed: "2026-10-29",
          member: undefined,
          name: "Manning, Kathy",
          seat: "NC06",
        }),
        entry({ id: "H-8221234", filed: "2026-10-29", state: "paper" }),
        entry({ id: "H-20029000", filed: "2026-10-01" }),
      ],
      [
        row({}),
        row({
          index: 1,
          type: "P",
          owner: "SP",
          band: 1,
          amount: "$15,001 - $50,000",
        }),
        row({
          filing: "H-20030002",
          filed: "2026-10-29",
          member: undefined,
          type: "S (partial)",
        }),
        // Before the window.
        row({ filing: "H-20029000", filed: "2026-10-01" }),
        // Replaced by an amendment: hidden. The amending row is shown.
        row({ index: 2, mark: "R:H-20030002#1" }),
        row({
          filing: "H-20030002",
          index: 1,
          filed: "2026-10-29",
          status: "amended",
          mark: "A:H-20030001#2",
          member: undefined,
        }),
        // A filing the pack does not list.
        row({ filing: "H-20039999", filed: "2026-10-28" }),
      ],
    ),
    null,
  ];
  const trades = tradesOf(packs, "2026-10-19", "2026-11-01", url);

  it("keeps the window and the rows the amendment rule leaves standing, newest filing first", () => {
    expect(trades.map((t) => t.id)).toEqual([
      "H-20030002#0",
      "H-20030002#1",
      "H-20030001#0",
      "H-20030001#1",
    ]);
  });

  it("carries the filing's link, the filer as filed, and only what the row says", () => {
    const [unmatched, amending, first, second] = trades;
    expect(unmatched).toEqual({
      id: "H-20030002#0",
      chamber: "house",
      filing: "H-20030002",
      url: "https://example.test/2026/H-20030002.pdf",
      filer: "Kathy Manning",
      seat: "NC06",
      filed: "2026-10-29",
      traded: "2026-10-20",
      kind: "partial-sale",
      band: 0,
      amount: "$1,001 - $15,000",
      asset: "Walt Disney Company (DIS) [ST]",
      assetType: "ST",
      symbol: "DIS",
    });
    expect(unmatched.member).toBeUndefined();
    expect(amending.amendment).toBe("matched");
    expect(first).toMatchObject({ member: "S000250", kind: "sale" });
    expect(first.owner).toBeUndefined();
    expect(second).toMatchObject({
      kind: "purchase",
      owner: "spouse",
      band: 1,
    });
  });

  it("leaves a type it could not read absent rather than guessing one", () => {
    const [t] = tradesOf(
      [pack("2026-10", [entry({})], [row({ type: "X", unread: ["type"] })])],
      "2026-10-01",
      "2026-11-01",
      url,
    );
    expect(t.kind).toBeUndefined();
    expect(t.unread).toEqual(["type"]);
  });

  it("marks an amending row that matched nothing as standing on its own", () => {
    const [t] = tradesOf(
      [pack("2026-10", [entry({})], [row({ status: "amended", mark: "U" })])],
      "2026-10-01",
      "2026-11-01",
      url,
    );
    expect(t.amendment).toBe("unmatched");
  });
});

describe("the House's standing", () => {
  it("is absent before anything has run — not failed: nothing was asked", () => {
    expect(houseState(null, NOW)).toEqual({
      state: "absent",
      message: "Nothing has been collected yet.",
    });
  });

  it("is ok while the heartbeat is under three days old", () => {
    const l = {
      ...emptyLedger(),
      through: "2026-10-30",
      updatedAt: NOW - 10 * DAY,
      checkedAt: NOW - 2.9 * DAY,
    };
    expect(houseState(l, NOW)).toEqual({
      state: "ok",
      through: "2026-10-30",
      checkedAt: l.checkedAt,
    });
  });

  it("fails past three days, saying since when — a stopped scheduler, not a quiet index", () => {
    const l = {
      ...emptyLedger(),
      through: "2026-10-27",
      updatedAt: NOW - 9 * DAY,
      checkedAt: NOW - 4 * DAY,
    };
    expect(houseState(l, NOW)).toMatchObject({
      state: "failed",
      through: "2026-10-27",
      message:
        "House filings were last collected on October 28; anything filed since is missing.",
    });
  });

  it("reads a ledger from before the heartbeat by its last change", () => {
    expect(
      houseState({ ...emptyLedger(), updatedAt: NOW - DAY }, NOW).state,
    ).toBe("ok");
    expect(
      houseState({ ...emptyLedger(), updatedAt: NOW - 4 * DAY }, NOW).state,
    ).toBe("failed");
  });
});

describe("the header sentence", () => {
  const say = (trades: ApiCongressTrade[], chambers = HOUSE_ONLY) =>
    feedSentence({ trades, members: MEMBERS, since: "2026-10-20", chambers });
  const many = (n: number, over: Partial<ApiCongressTrade> = {}) =>
    Array.from({ length: n }, () => trade(over));

  it("is the design board's sentence, naming the one chamber it read", () => {
    const trades = [...many(7), ...many(2, { member: "H001082" })];
    expect(say(trades)).toBe(
      "Nine trades disclosed in the House since October 20, all of them sales — seven by Pete Sessions.",
    );
  });

  it("drops the chamber once both are read", () => {
    const both = {
      house: { state: "ok" as const },
      senate: { state: "ok" as const },
    };
    expect(say(many(2, { kind: "purchase" }), both)).toBe(
      "Two trades disclosed since October 20, all of them purchases by Pete Sessions.",
    );
  });

  it("counts a mix both ways, and names a leader only when one leads", () => {
    const trades = [
      ...many(3),
      trade({ kind: "purchase", member: "H001082" }),
      trade({ kind: "purchase", member: "H001082" }),
    ];
    expect(say(trades)).toBe(
      "Five trades disclosed in the House since October 20, two purchases and three sales — three by Pete Sessions.",
    );
    const tie = [
      ...many(2),
      ...many(2, { member: "H001082", kind: "purchase" }),
    ];
    expect(say(tie)).toBe(
      "Four trades disclosed in the House since October 20, two purchases and two sales.",
    );
  });

  it('says "all by" when one member made every trade', () => {
    expect(say([trade({}), trade({ kind: "purchase" })])).toBe(
      "Two trades disclosed in the House since October 20, all by Pete Sessions: one purchase and one sale.",
    );
  });

  it("handles one trade, an unmatched filer, a partial sale and a long count", () => {
    expect(
      say([
        trade({
          member: undefined,
          filer: "Kathy Manning",
          kind: "partial-sale",
        }),
      ]),
    ).toBe(
      "One trade disclosed in the House since October 20, a sale by Kathy Manning.",
    );
    expect(
      say([...many(30), ...many(13, { member: "H001082", kind: "purchase" })]),
    ).toBe(
      "43 trades disclosed in the House since October 20, 13 purchases and 30 sales — 30 by Pete Sessions.",
    );
  });

  it("ends on one full stop when the name ends on one", () => {
    const members = {
      ...MEMBERS,
      C001123: {
        ...MEMBERS.S000250,
        id: "C001123",
        name: "Gilbert Ray Cisneros, Jr.",
      },
    };
    const trades = [
      trade({ member: "C001123" }),
      trade({ member: "C001123" }),
      trade({}),
    ];
    expect(
      feedSentence({
        trades,
        members,
        since: "2026-10-20",
        chambers: HOUSE_ONLY,
      }),
    ).toBe(
      "Three trades disclosed in the House since October 20, all of them sales — two by Gilbert Ray Cisneros, Jr.",
    );
  });

  it("says there were none, rather than nothing", () => {
    expect(say([])).toBe("No trades disclosed in the House since October 20.");
  });

  it("speaks for the House while its stale rows are drawn, and for nobody when nothing was read", () => {
    const stale = {
      house: { state: "failed" as const, through: "2026-10-27" },
      senate: SENATE_ABSENT,
    };
    expect(say([], stale)).toBe(
      "No trades disclosed in the House since October 20.",
    );
    const none = { house: { state: "failed" as const }, senate: SENATE_ABSENT };
    expect(say([], none)).toBe("No trades disclosed since October 20.");
  });
});

describe("filters that match nothing", () => {
  it("name what was asked for", () => {
    expect(emptySentence({ chamber: "senate", party: "R", days: 14 })).toBe(
      "No trades disclosed by Senate Republicans in the last 14 days.",
    );
    expect(
      emptySentence({ side: "purchase", chamber: "house", days: 30 }),
    ).toBe("No purchases disclosed in the House in the last 30 days.");
    expect(emptySentence({ query: " pelosi ", side: "sale", days: 90 })).toBe(
      "No sales disclosed matching “pelosi” in the last 90 days.",
    );
  });
});

describe("most active", () => {
  it("ranks by trades, then name, and labels the side when it is one-sided", () => {
    const trades = [
      trade({}),
      trade({}),
      trade({ member: "H001082", kind: "purchase" }),
      trade({ member: "H001082", kind: "sale" }),
      trade({ member: undefined, filer: "Kathy Manning", kind: "purchase" }),
    ];
    const ranked = mostActive(trades, MEMBERS);
    expect(ranked.map((a) => [a.name, a.trades, activityLabel(a)])).toEqual([
      ["Kevin Hern", 2, "2 trades"],
      ["Pete Sessions", 2, "2 sales"],
      ["Kathy Manning", 1, "1 purchase"],
    ]);
    expect(ranked[2].member).toBeUndefined();
    expect(mostActive(trades, MEMBERS, 1)).toHaveLength(1);
  });
});

describe("filed after", () => {
  it("is the median against the 45-day limit, counting the late ones", () => {
    const d = filingDelay([
      trade({ traded: "2026-10-20", filed: "2026-10-27" }),
      trade({ traded: "2026-10-25", filed: "2026-10-26" }),
      trade({ traded: "2026-08-01", filed: "2026-10-01" }),
      trade({ traded: undefined }),
    ])!;
    expect(d).toEqual({ median: 7, count: 3, late: 1 });
    expect(delaySentence(d)).toBe("One filed after the 45-day limit.");
    expect(delayCaption(d)).toBe("days, median of three");
    expect(delaySentence({ median: 5, count: 9, late: 0 })).toBe(
      "None filed late.",
    );
  });

  it("takes the mean of the two middles, and is absent with no trade date to measure", () => {
    expect(
      filingDelay([
        trade({ traded: "2026-10-26" }),
        trade({ traded: "2026-10-21" }),
      ])?.median,
    ).toBe(4);
    expect(filingDelay([trade({ traded: undefined })])).toBeUndefined();
    expect(filingDelay([])).toBeUndefined();
  });
});

describe("cells", () => {
  it("prints a band short and an exact figure as filed", () => {
    expect(amountLabel({ band: 0, amount: "$1,001 - $15,000" })).toBe(
      "$1K–$15K",
    );
    expect(amountLabel({ band: 10, amount: "Spouse/DC Over $1,000,000" })).toBe(
      "Spouse/DC over $1M",
    );
    expect(amountLabel({ amount: "$823.45" })).toBe("$823.45");
  });

  it("lights the bar to the band, and the spouse box only to where a million starts", () => {
    expect([undefined, 0, 1, 9, 10, 11].map(bandSteps)).toEqual([
      0, 1, 2, 10, 7, 0,
    ]);
  });

  it("names trades, seats, filers, assets and initials", () => {
    expect(
      ["purchase", "sale", "partial-sale", "exchange", undefined].map((k) =>
        kindLabel(k as never),
      ),
    ).toEqual(["Buy", "Sell", "Partial sale", "Exchange", "—"]);
    expect(seatLabel("TX", 17)).toBe("TX-17");
    expect(seatLabel("AK")).toBe("AK");
    expect(filedSeatLabel("NC06")).toBe("NC-6");
    expect(filedSeatLabel("AK00")).toBe("AK");
    expect(filedSeatLabel(undefined)).toBeUndefined();
    expect(filerName("Manning, Kathy")).toBe("Kathy Manning");
    expect(filerName("Cher")).toBe("Cher");
    expect(assetName("Walt Disney Company (DIS) [ST]")).toBe(
      "Walt Disney Company",
    );
    expect(assetName("Berkshire Hathaway Inc. Class B (BRK.B) [ST]")).toBe(
      "Berkshire Hathaway Inc. Class B",
    );
    expect(assetName("US Treasury Bill [GS]")).toBe("US Treasury Bill");
    expect(assetName("REOF XXX, LLC")).toBe("REOF XXX, LLC");
    expect(initials("Pete Sessions")).toBe("PS");
    expect(initials("Nicholas J. Begich III")).toBe("NB");
    expect(initials("Cher")).toBe("C");
  });
});

describe("the member search", () => {
  const t = { filer: "Pete Sessions", seat: "TX17" };
  const m = MEMBERS.S000250;

  it("finds a member by name, state or seat, every word, accents ignored", () => {
    for (const q of [
      "",
      "sessions",
      "Pete Sess",
      "tx",
      "TX-17",
      "tx17",
      "tx 17",
    ])
      expect(matchesMember(t, m, q)).toBe(true);
    for (const q of ["hern", "ok", "TX-1", "sessions ca"])
      expect(matchesMember(t, m, q)).toBe(false);
    expect(
      matchesMember(
        { filer: "Linda Sánchez", seat: "CA38" },
        undefined,
        "sanchez",
      ),
    ).toBe(true);
  });

  it("searches an unmatched filer as filed", () => {
    expect(
      matchesMember(
        { filer: "Kathy Manning", seat: "NC06" },
        undefined,
        "manning nc-6",
      ),
    ).toBe(true);
  });
});
